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
const WHITE_LABEL_TOKEN_PREFIX = "whitelabel_";
const TOKEN_HOURS = 72;
const TOKEN_TTL_SECONDS = TOKEN_HOURS * 60 * 60;
const RESEND_INTERVAL_SECONDS = 120;
const eligibleResellerTier = { code: RESELLER, isActive: true, feePaise: 0, whiteLabel: false };
const eligibleWhiteLabelTier = { isActive: true, feePaise: { gt: 0 }, whiteLabel: true };

interface RegistrationInput {
  name: string;
  email: string;
  company: string;
  phone?: string;
  website?: string;
}

interface PendingRegistration extends RegistrationInput {
  expiresAt: number;
  tierCode?: string;
}

const signupUnavailable = () => new ApiError(
  ErrorCodes.CONFLICT, 409, "Online reseller activation is unavailable. Apply for reseller access instead.",
);
const whiteLabelSignupUnavailable = () => new ApiError(
  ErrorCodes.CONFLICT, 409, "This White-label plan is currently unavailable for registration.",
);

const invalidSetupLink = () => new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Setup link is invalid or expired.");

const tokenKey = (hash: string, whiteLabel: boolean) => `auth:${whiteLabel ? "white-label" : "reseller"}-setup:${hash}`;
const registrationTier = (tierCode?: string) => tierCode ? { ...eligibleWhiteLabelTier, code: tierCode } : eligibleResellerTier;

export function isResellerSetupToken(token: string): boolean {
  return token.startsWith(TOKEN_PREFIX);
}

export function isWhiteLabelSetupToken(token: string): boolean {
  return token.startsWith(WHITE_LABEL_TOKEN_PREFIX);
}

export async function listPaidWhiteLabelRegistrationTiers() {
  const tiers = await prisma.partnerTier.findMany({
    where: eligibleWhiteLabelTier,
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    select: { code: true, name: true, feePaise: true, termMonths: true },
  });
  return { tiers };
}

async function requestPartnerRegistration(input: RegistrationInput, tierCode?: string): Promise<void> {
  const whiteLabel = Boolean(tierCode);
  const email = input.email.toLowerCase();
  const [tier, existing] = await Promise.all([
    prisma.partnerTier.findFirst({ where: registrationTier(tierCode), select: { id: true } }),
    prisma.user.findFirst({ where: { email }, select: { id: true } }),
  ]);
  if (!tier) throw whiteLabel ? whiteLabelSignupUnavailable() : signupUnavailable();
  if (existing) return;

  const redis = await getRedis();
  const cooldownKey = `auth:reseller-setup-cooldown:${authService.hashOpaqueToken(email)}`;
  if (!await redis.set(cooldownKey, "1", { NX: true, EX: RESEND_INTERVAL_SECONDS })) return;

  const token = `${whiteLabel ? WHITE_LABEL_TOKEN_PREFIX : TOKEN_PREFIX}${authService.generateUrlSafeToken().raw}`;
  const hash = authService.hashOpaqueToken(token);
  const pending: PendingRegistration = { ...input, tierCode, email, expiresAt: Date.now() + TOKEN_TTL_SECONDS * 1_000 };
  await redis.set(tokenKey(hash, whiteLabel), JSON.stringify(pending), { EX: TOKEN_TTL_SECONDS });

  const url = new URL("/reset-password", loginWebOrigin());
  url.search = new URLSearchParams({ token, invite: "1", portal: whiteLabel ? "partner" : "reseller" }).toString();
  const account = whiteLabel ? "White-label account" : "reseller account";
  const plan = whiteLabel ? "Pay for your selected tier from your partner wallet before completing White-label setup." :
    "The reseller plan has no platform fee.";
  await sendEmail({
    authentication: true,
    to: email,
    subject: `Activate your Nexa Flow ${account}`,
    text: `Set your password to activate your Nexa Flow ${account}. ${plan}\n\n${url.href}\n\nThis link expires in ${TOKEN_HOURS} hours. If you did not request it, you can ignore this email.`,
  }).catch(() => {
    // SMTP can time out after accepting a message. Keep the existing link valid
    // and let the recipient request another link after the cooldown.
    console.warn("[partner-registration] Account setup email delivery was unavailable.");
  });
}

export function requestResellerRegistration(input: RegistrationInput) {
  return requestPartnerRegistration(input);
}

export function requestWhiteLabelRegistration(input: RegistrationInput & { tierCode: string }) {
  const { tierCode, ...registration } = input;
  return requestPartnerRegistration(registration, tierCode);
}

async function activatePartnerRegistration(
  token: string,
  newPassword: string,
  meta: { ipAddress: string; userAgent: string },
  whiteLabel: boolean,
): Promise<void> {
  const expectedToken = whiteLabel ? /^whitelabel_[A-Za-z0-9_-]{43}$/ : /^reseller_[A-Za-z0-9_-]{43}$/;
  if (!expectedToken.test(token)) throw invalidSetupLink();
  const hash = authService.hashOpaqueToken(token);
  const redis = await getRedis();
  const stored = await redis.get(tokenKey(hash, whiteLabel));
  if (!stored) throw invalidSetupLink();

  const pending: PendingRegistration = JSON.parse(stored);
  if (pending.expiresAt <= Date.now() || Boolean(pending.tierCode) !== whiteLabel) throw invalidSetupLink();
  const tierCode = pending.tierCode ?? RESELLER;
  const password = await authService.hashPassword(newPassword);

  try {
    await partnerCommerceTransaction(async (tx) => {
      const now = new Date();
      if (pending.expiresAt <= now.getTime()) throw invalidSetupLink();
      const existing = await tx.user.findFirst({ where: { email: pending.email }, select: { id: true } });
      if (existing) throw invalidSetupLink();
      const tier = await tx.partnerTier.findFirst({ where: registrationTier(pending.tierCode), select: { id: true } });
      if (!tier) throw whiteLabel ? whiteLabelSignupUnavailable() : signupUnavailable();

      const tenant = await tx.tenant.create({
        data: {
          name: pending.company, website: pending.website || null,
          type: TenantType.WHITE_LABEL, status: TenantStatus.ACTIVE, partnerModel: PartnerModel.RESELLER,
          partnerTierId: tier.id, partnerTierSince: now,
          partnerFirstTermPaymentRequired: whiteLabel,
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
        where: { email: pending.email, status: "PENDING", tierCode }, select: { id: true },
      });
      const approval = {
        status: "APPROVED", reviewedAt: now, partnerTenantId: tenant.id,
        reviewNote: whiteLabel ? "Activated through verified White-label registration." : "Activated through verified reseller registration.",
      };
      if (application) {
        await tx.partnerApplication.update({ where: { id: application.id }, data: approval });
      } else {
        await tx.partnerApplication.create({
          data: {
            ...approval, name: pending.name, email: pending.email, phone: pending.phone ?? "",
            company: pending.company, website: pending.website || null, tierCode,
          },
        });
      }
      await tx.auditLog.create({
        data: {
          ...meta, tenantId: tenant.id, userId: owner.id,
          action: whiteLabel ? "WHITE_LABEL_REGISTRATION_ACTIVATED" : "RESELLER_REGISTRATION_ACTIVATED",
          resource: "Tenant", resourceId: tenant.id, newValues: JSON.stringify({ tierId: tier.id }),
        },
      });
      if (!whiteLabel) await reserveManagedResellerSubdomainInTransaction(tx, tenant.id, { userId: owner.id, ...meta });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw invalidSetupLink();
    throw error;
  }
  await redis.del(tokenKey(hash, whiteLabel)).catch(() => undefined);
}

export function activateResellerRegistration(token: string, newPassword: string, meta: { ipAddress: string; userAgent: string }) {
  return activatePartnerRegistration(token, newPassword, meta, false);
}

export function activateWhiteLabelRegistration(token: string, newPassword: string, meta: { ipAddress: string; userAgent: string }) {
  return activatePartnerRegistration(token, newPassword, meta, true);
}
