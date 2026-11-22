/**
 * Public "Become a partner" applications and the Super Admin review queue.
 * Approving one creates the partner account (WHITE_LABEL tenant + owner user)
 * and returns a one-time set-password link; nobody ever picks a password for
 * the partner.
 */
import crypto from "node:crypto";
import { prisma, PartnerModel } from "@nexaflow/db";
import { ApiError, ErrorCodes, TenantStatus, TenantType, UserRole, UserStatus } from "@nexaflow/shared";
import { authService } from "./auth.service";
import { sendEmail } from "./email.service";
import { reserveManagedResellerSubdomainInTransaction } from "./managedResellerSubdomain.service";
import { partnerCommerceTransaction } from "./partnerCommerceTransaction";

const WEB_URL = process.env.WEB_URL ?? "http://localhost:3000";
const INVITE_HOURS = 72;

export type ApplicationStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface ApplicationInput {
  name: string;
  email: string;
  phone: string;
  company: string;
  city?: string | null;
  website?: string | null;
  tierCode?: string | null;
  expectedCustomers?: number | null;
  message?: string | null;
}

function hashIp(ip: string | undefined): string | null {
  return ip ? crypto.createHash("sha256").update(ip).digest("hex").slice(0, 32) : null;
}

/**
 * Stores an application. A second submission from the same email while one is
 * still pending returns the pending one, so double-clicks and resubmits never
 * pile up. The reply never says whether the email already has an account.
 */
export async function submitPartnerApplication(input: ApplicationInput, ip?: string): Promise<{ id: string; duplicate: boolean }> {
  const email = input.email.trim().toLowerCase();
  const pending = await prisma.partnerApplication.findFirst({ where: { email, status: "PENDING" }, select: { id: true } });
  if (pending) return { id: pending.id, duplicate: true };

  const tier = input.tierCode
    ? await prisma.partnerTier.findFirst({ where: { code: input.tierCode, isActive: true }, select: { code: true } })
    : null;
  const created = await prisma.partnerApplication.create({
    data: {
      name: input.name.trim(),
      email,
      phone: input.phone.trim(),
      company: input.company.trim(),
      city: input.city?.trim() || null,
      website: input.website?.trim() || null,
      tierCode: tier?.code ?? null,
      expectedCustomers: input.expectedCustomers ?? null,
      message: input.message?.trim() || null,
      ipHash: hashIp(ip),
    },
    select: { id: true },
  });
  return { id: created.id, duplicate: false };
}

export async function listPartnerApplications(status?: ApplicationStatus) {
  const [applications, counts] = await Promise.all([
    prisma.partnerApplication.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: "desc" },
      take: 200,
      select: {
        id: true, name: true, email: true, phone: true, company: true, city: true, website: true,
        tierCode: true, expectedCustomers: true, message: true, status: true, reviewNote: true,
        reviewedAt: true, partnerTenantId: true, createdAt: true,
      },
    }),
    prisma.partnerApplication.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  return {
    applications,
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count._all])) as Partial<Record<ApplicationStatus, number>>,
  };
}

async function claimPending(id: string, reviewerId: string, status: "APPROVED" | "REJECTED", note: string | null) {
  // Atomic: two admins clicking at once can't both approve.
  const claimed = await prisma.partnerApplication.updateMany({
    where: { id, status: "PENDING" },
    data: { status, reviewedById: reviewerId, reviewedAt: new Date(), reviewNote: note },
  });
  if (claimed.count === 0) {
    const exists = await prisma.partnerApplication.findUnique({ where: { id }, select: { status: true } });
    if (!exists) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Application not found.");
    throw new ApiError(ErrorCodes.CONFLICT, 409, `This application was already ${exists.status.toLowerCase()}.`);
  }
}

export async function rejectPartnerApplication(id: string, reviewerId: string, note: string | null) {
  await claimPending(id, reviewerId, "REJECTED", note);
  return prisma.partnerApplication.findUniqueOrThrow({ where: { id } });
}

export interface ApproveOptions {
  tierCode?: string | null;
  partnerModel?: PartnerModel;
  note?: string | null;
}

export async function approvePartnerApplication(id: string, reviewerId: string, opts: ApproveOptions) {
  const app = await prisma.partnerApplication.findUnique({ where: { id } });
  if (!app) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Application not found.");
  if (app.status !== "PENDING") throw new ApiError(ErrorCodes.CONFLICT, 409, `This application was already ${app.status.toLowerCase()}.`);
  const tierCode = opts.tierCode === undefined ? app.tierCode : opts.tierCode;

  const password = await authService.hashPassword(crypto.randomBytes(48).toString("base64url"));
  const { raw, hash } = authService.generateUrlSafeToken();

  const result = await partnerCommerceTransaction(async (tx) => {
    if (await tx.user.findFirst({ where: { email: app.email }, select: { id: true } })) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This email already has an account. Reject the application or ask them to use another email.");
    }
    const tier = tierCode ? await tx.partnerTier.findFirst({ where: { code: tierCode, isActive: true }, select: { id: true } }) : null;
    if (tierCode && !tier) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose an active partner tier before approving this application.");
    const claimed = await tx.partnerApplication.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "APPROVED", reviewedById: reviewerId, reviewedAt: new Date(), reviewNote: opts.note ?? null },
    });
    if (claimed.count === 0) throw new ApiError(ErrorCodes.CONFLICT, 409, "This application was already reviewed.");
    const tenant = await tx.tenant.create({
      data: {
        name: app.company,
        type: TenantType.WHITE_LABEL,
        status: TenantStatus.ACTIVE,
        partnerModel: opts.partnerModel ?? PartnerModel.RESELLER,
        partnerTierId: tier?.id ?? null,
        partnerTierSince: tier ? new Date() : null,
      },
      select: { id: true, name: true, partnerModel: true, partnerTierId: true },
    });
    const owner = await tx.user.create({
      data: {
        tenantId: tenant.id,
        email: app.email,
        name: app.name,
        password,
        role: UserRole.WHITE_LABEL_ADMIN,
        partnerRole: "OWNER",
        status: UserStatus.PENDING_EMAIL_VERIFICATION,
      },
      select: { id: true, email: true },
    });
    await tx.passwordResetToken.create({
      data: { userId: owner.id, tenantId: tenant.id, tokenHash: hash, expiresAt: new Date(Date.now() + INVITE_HOURS * 3600_000) },
    });
    await tx.partnerApplication.update({ where: { id }, data: { partnerTenantId: tenant.id } });
    const managedSubdomain = tierCode === "RESELLER" && tenant.partnerModel === PartnerModel.RESELLER
      ? await reserveManagedResellerSubdomainInTransaction(tx, tenant.id, { userId: reviewerId }) : null;
    return { tenant, owner, managedSubdomain };
  });

  const inviteUrl = `${WEB_URL}/reset-password?token=${raw}&invite=1`;
  let emailed = true;
  try {
    await sendEmail({
      tenantId: result.tenant.id,
      to: app.email,
      subject: "Your partner account is approved",
      text:
        `Hi ${app.name},\n\nYour partner application for ${app.company} has been approved.\n\n` +
        `Set your password to open your partner portal (link expires in ${INVITE_HOURS} hours):\n${inviteUrl}\n`,
    });
  } catch {
    emailed = false;
  }
  return { ...result, inviteUrl, emailed };
}
