/**
 * Sign-ups on a partner's custom domain. The new business belongs to that
 * partner: a BUSINESS workspace under it, starting as a capped trial on the
 * partner's sign-up plan. The partner activates it (and is charged) later,
 * exactly like a customer it created itself.
 *
 * Sign-ups are open only when the partner is ACTIVE, its domain is awake, it
 * has a tier (tiers carry the trial cap) and it has a free trial slot.
 */
import { selectCurrentCustomerCatalogPlans } from "./customerCatalogRevision";
import { levelOf } from "./partnerPricing";
import { prisma, PartnerModel } from "@nexaflow/db";
import { ApiError, ErrorCodes, SubscriptionStatus, TenantStatus, TenantType, UserRole, UserStatus } from "@nexaflow/shared";
import { defaultCustomerConfigFor } from "./partnerModel.service";
import { trialSlotsLeft, trialSubscriptionFields, recordPartnerActivationDeadline } from "./partnerProgram.service";
import { notifyPartnerOwners } from "./partnerDomainSleep.service";

export const SIGNUPS_CLOSED = "Sign-ups are closed on this site for now.";
export const SIGNUPS_FULL = "Sign-ups are full right now. Please try again later or contact us.";

export type SignupPartner = {
  id: string; name: string; status: string; domainAsleepSince: Date | null;
  branding: { brandName: string | null } | null;
};

/** Whether a partner's domain takes sign-ups now. */
export async function partnerSignupsOpen(partner: { id: string; status: string; domainAsleepSince: Date | null }, now = new Date()) {
  if (partner.status !== "ACTIVE" || partner.domainAsleepSince) return false;
  return (await trialSlotsLeft(partner.id, now)) > 0;
}

/**
 * The partner's chosen sign-up plan, else the cheapest FULL plan on sale today
 * (no level counts as FULL, like levelOf), else the cheapest plan. Partner
 * accounts run for a year, so a yearly plan comes before other periods.
 */
export async function signupPlanFor(partnerTenantId: string) {
  const partner = await prisma.tenant.findUnique({ where: { id: partnerTenantId }, select: { partnerSignupPlanId: true } });
  if (partner?.partnerSignupPlanId) {
    const chosen = await prisma.plan.findUnique({ where: { id: partner.partnerSignupPlanId } });
    if (chosen) return chosen;
  }
  const plans = selectCurrentCustomerCatalogPlans(await prisma.plan.findMany({ orderBy: [{ priceInPaisa: "asc" }, { id: "asc" }] }));
  const full = plans.filter(plan => plan.priceInPaisa > 0 && levelOf(plan) === "FULL");
  return full.find(plan => ["annual", "yearly"].includes(plan.billingCycle.toLowerCase())) ?? full[0] ?? plans[0] ?? null;
}

const existingAccount = () => new ApiError(ErrorCodes.CONFLICT, 409, "An account with this email already exists.");

export async function provisionPartnerTrialWorkspace(input: {
  partner: SignupPartner;
  email: string; name: string; companyName: string; passwordHash: string;
  meta: { ipAddress: string; userAgent: string };
}) {
  const { partner, meta } = input;
  const email = input.email.toLowerCase();
  if (!(await partnerSignupsOpen(partner))) throw new ApiError(ErrorCodes.FORBIDDEN, 403, SIGNUPS_CLOSED);
  const plan = await signupPlanFor(partner.id);
  if (!plan) throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 503, SIGNUPS_CLOSED);
  const partnerRow = await prisma.tenant.findUnique({ where: { id: partner.id }, select: { partnerModel: true } });
  const { providerOwnership, creditSource } = defaultCustomerConfigFor(partnerRow?.partnerModel ?? PartnerModel.RESELLER);

  for (let attempt = 0; ; attempt += 1) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const pending = await tx.user.findFirst({
          where: {
            email, role: UserRole.BUSINESS_ADMIN, status: UserStatus.PENDING_EMAIL_VERIFICATION,
            tenant: { type: TenantType.BUSINESS, parentTenantId: partner.id, status: TenantStatus.ACTIVE },
          },
        });
        if (pending) return { kind: "pending" as const, user: pending };
        const existing = await tx.user.findFirst({ where: { email }, select: { id: true } });
        if (existing) throw existingAccount();
        const now = new Date();
        let trial;
        try {
          trial = await trialSubscriptionFields(tx, partner.id, now);
        } catch {
          throw new ApiError(ErrorCodes.CONFLICT, 409, SIGNUPS_FULL);
        }
        if (!trial) throw new ApiError(ErrorCodes.FORBIDDEN, 403, SIGNUPS_CLOSED);
        const tenant = await tx.tenant.create({
          data: {
            name: input.companyName,
            type: TenantType.BUSINESS,
            status: TenantStatus.ACTIVE,
            parentTenantId: partner.id,
            messageQuotaPerMonth: plan.messageQuota,
            contactLimit: plan.contactLimit,
            agentLimit: plan.agentLimit,
            aiCreditsPerMonth: plan.aiCreditsPerMonth,
            campaignLimit: plan.campaignLimit,
            providerOwnership,
            creditSource,
          },
        });
        const user = await tx.user.create({
          data: {
            email, name: input.name, password: input.passwordHash, role: UserRole.BUSINESS_ADMIN,
            status: UserStatus.PENDING_EMAIL_VERIFICATION, tenantId: tenant.id,
          },
        });
        const subscription = await tx.subscription.create({
          data: { tenantId: tenant.id, planId: plan.id, status: SubscriptionStatus.ACTIVE, ...trial },
        });
        const activationDueAt = await recordPartnerActivationDeadline(tx, partner.id, tenant.id, now);
        await tx.auditLog.create({
          data: {
            ...meta, tenantId: tenant.id, userId: user.id, action: "SIGNUP", resource: "User", resourceId: user.id,
            newValues: JSON.stringify({
              activationDueAt,
              email, role: user.role, method: "password", partnerTenantId: partner.id,
              plan: { id: plan.id, name: plan.name }, trialEndsAt: trial.trialEndsAt, subscriptionId: subscription.id,
            }),
          },
        });
        return { kind: "created" as const, user, plan, trialEndsAt: trial.trialEndsAt, tenantName: tenant.name };
      }, { isolationLevel: "Serializable" });

      if (result.kind === "created") {
        void notifyPartnerOwners(partner.id, `New trial sign-up: ${result.tenantName}`,
          `${result.tenantName} (${email}) signed up on your domain and started a trial on ${result.plan.displayName}.\n\n` +
          `The trial ends on ${result.trialEndsAt.toISOString().slice(0, 10)}. Activate them from Customers to keep them going.`).catch(() => undefined);
      }
      return result;
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? (error as { code?: string }).code : null;
      if (code !== "P2034" || attempt >= 2) throw error;
    }
  }
}

/** Verification email for a partner-domain sign-up: the partner's name, a link back to its domain. */
export function buildPartnerVerifyEmail(to: string, verifyUrl: string, brandName: string) {
  const subject = `Verify your email for ${brandName}`;
  return {
    to,
    subject,
    text:
      `${brandName}\n\nConfirm your email address to start your free trial.\n\nVerify email\n${verifyUrl}\n\n` +
      "This link expires in 24 hours. If you didn't sign up, you can ignore this email.",
  };
}
