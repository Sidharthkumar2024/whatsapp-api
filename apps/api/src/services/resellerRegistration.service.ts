import { PartnerModel, Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, TenantStatus, TenantType, UserRole, UserStatus } from "@nexaflow/shared";
import { getRedis } from "../lib/redis";
import { loginWebOrigin } from "../lib/webOrigins";
import { authService } from "./auth.service";
import { sendEmail } from "./email.service";
import { reserveManagedResellerSubdomainInTransaction } from "./managedResellerSubdomain.service";
import { partnerCommerceTransaction } from "./partnerCommerceTransaction";

const RESELLER = "RESELLER";
const TOKEN_PREFIX = "reseller_";
const TOKEN_HOURS = 72;
const TOKEN_TTL_SECONDS = TOKEN_HOURS * 60 * 60;
const RESEND_INTERVAL_SECONDS = 120;
const eligibleResellerTier = { code: RESELLER, isActive: true, feePaise: 0, whiteLabel: false };

interface RegistrationInput {
  name: string;
  email: string;
  company: string;
  phone?: string;
  website?: string;
}

interface PendingRegistration extends RegistrationInput {
  expiresAt: number;
}

const signupUnavailable = () => new ApiError(
  ErrorCodes.CONFLICT, 409, "Online reseller activation is unavailable. Apply for reseller access instead.",
);

const invalidSetupLink = () => new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Setup link is invalid or expired.");

const tokenKey = (hash: string) => `auth:reseller-setup:${hash}`;

export function isResellerSetupToken(token: string): boolean {
  return token.startsWith(TOKEN_PREFIX);
}

export async function requestResellerRegistration(input: RegistrationInput): Promise<void> {
  const email = input.email.toLowerCase();
  const [tier, existing] = await Promise.all([
    prisma.partnerTier.findFirst({ where: eligibleResellerTier, select: { id: true } }),
    prisma.user.findFirst({ where: { email }, select: { id: true } }),
  ]);
  if (!tier) throw signupUnavailable();
  if (existing) return;

  const redis = await getRedis();
  const cooldownKey = `auth:reseller-setup-cooldown:${authService.hashOpaqueToken(email)}`;
  if (!await redis.set(cooldownKey, "1", { NX: true, EX: RESEND_INTERVAL_SECONDS })) return;

  const token = `${TOKEN_PREFIX}${authService.generateUrlSafeToken().raw}`;
  const hash = authService.hashOpaqueToken(token);
  const pending: PendingRegistration = { ...input, email, expiresAt: Date.now() + TOKEN_TTL_SECONDS * 1_000 };
  await redis.set(tokenKey(hash), JSON.stringify(pending), { EX: TOKEN_TTL_SECONDS });

  const url = new URL("/reset-password", loginWebOrigin());
  url.search = new URLSearchParams({ token, invite: "1", portal: "reseller" }).toString();
  await sendEmail({
    authentication: true,
    to: email,
    subject: "Activate your Nexa Flow reseller account",
    text: `Set your password to activate your Nexa Flow reseller account. The reseller plan has no platform fee.\n\n${url.href}\n\nThis link expires in ${TOKEN_HOURS} hours. If you did not request it, you can ignore this email.`,
  }).catch(() => {
    // SMTP can time out after accepting a message. Keep the existing link valid
    // and let the recipient request another link after the cooldown.
    console.warn("[reseller-registration] Account setup email delivery was unavailable.");
  });
}

export async function activateResellerRegistration(
  token: string,
  newPassword: string,
  meta: { ipAddress: string; userAgent: string },
): Promise<void> {
  if (!/^reseller_[A-Za-z0-9_-]{43}$/.test(token)) throw invalidSetupLink();
  const hash = authService.hashOpaqueToken(token);
  const redis = await getRedis();
  const stored = await redis.get(tokenKey(hash));
  if (!stored) throw invalidSetupLink();

  const pending: PendingRegistration = JSON.parse(stored);
  if (pending.expiresAt <= Date.now()) throw invalidSetupLink();
  const password = await authService.hashPassword(newPassword);

  try {
    await partnerCommerceTransaction(async (tx) => {
      const now = new Date();
      if (pending.expiresAt <= now.getTime()) throw invalidSetupLink();
      const existing = await tx.user.findFirst({ where: { email: pending.email }, select: { id: true } });
      if (existing) throw invalidSetupLink();
      const tier = await tx.partnerTier.findFirst({ where: eligibleResellerTier, select: { id: true } });
      if (!tier) throw signupUnavailable();

      const tenant = await tx.tenant.create({
        data: {
          name: pending.company, website: pending.website || null,
          type: TenantType.WHITE_LABEL, status: TenantStatus.ACTIVE, partnerModel: PartnerModel.RESELLER,
          partnerTierId: tier.id, partnerTierSince: now,
        },
        select: { id: true },
      });
      const owner = await tx.user.create({
        data: {
          tenantId: tenant.id, email: pending.email, name: pending.name, password,
          role: UserRole.WHITE_LABEL_ADMIN, partnerRole: "OWNER", status: UserStatus.ACTIVE, emailVerified: now,
        },
        select: { id: true },
      });
      // Persist the used token in the same transaction as the account. Its
      // unique hash prevents a replay even if Redis cleanup fails later.
      await tx.passwordResetToken.create({
        data: { userId: owner.id, tenantId: tenant.id, tokenHash: hash, expiresAt: new Date(pending.expiresAt), usedAt: now },
      });

      const application = await tx.partnerApplication.findFirst({
        where: { email: pending.email, status: "PENDING", tierCode: RESELLER }, select: { id: true },
      });
      const approval = {
        status: "APPROVED", reviewedAt: now, reviewNote: "Activated through verified reseller registration.", partnerTenantId: tenant.id,
      };
      if (application) {
        await tx.partnerApplication.update({ where: { id: application.id }, data: approval });
      } else {
        await tx.partnerApplication.create({
          data: {
            ...approval, name: pending.name, email: pending.email, phone: pending.phone ?? "",
            company: pending.company, website: pending.website || null, tierCode: RESELLER,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          ...meta, tenantId: tenant.id, userId: owner.id, action: "RESELLER_REGISTRATION_ACTIVATED",
          resource: "Tenant", resourceId: tenant.id, newValues: JSON.stringify({ tierId: tier.id }),
        },
      });
      await reserveManagedResellerSubdomainInTransaction(tx, tenant.id, { userId: owner.id, ...meta });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw invalidSetupLink();
    throw error;
  }
  await redis.del(tokenKey(hash)).catch(() => undefined);
}
