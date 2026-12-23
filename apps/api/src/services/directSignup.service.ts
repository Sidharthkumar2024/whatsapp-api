import { prisma } from "@nexaflow/db";
import {
  ApiError, ErrorCodes, PlanName, SubscriptionStatus, TenantStatus, TenantType, UserRole, UserStatus,
} from "@nexaflow/shared";
import { CONFIRMED_GOOGLE_PROVIDER } from "./connectedAccounts.service";
import { federatedPasswordHash } from "../lib/localPassword";

export function normalizeRequestedPlanName(value: string | undefined): PlanName | null {
  if (!value) return null;
  const normalized = value.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  return Object.values(PlanName).includes(normalized as PlanName) ? normalized as PlanName : null;
}

function planPeriodEnd(start: Date, billingCycle: string): Date {
  const end = new Date(start);
  if (billingCycle.toLowerCase().includes("annual")) end.setFullYear(end.getFullYear() + 1);
  else end.setMonth(end.getMonth() + 1);
  return end;
}

interface SignupInput {
  email: string;
  name: string;
  companyName: string;
  passwordHash: string;
  selectedPlanName?: string;
  google?: { subject: string; picture: string | null };
  meta: { ipAddress: string; userAgent: string };
}

const existingAccount = () => new ApiError(ErrorCodes.CONFLICT, 409, "An account with this email already exists.");
const existingGoogleAccount = () => new ApiError(ErrorCodes.CONFLICT, 409, "This Google account is already registered. Sign in to continue.");

export async function provisionDirectWorkspace(input: SignupInput) {
  const { email, name, companyName, passwordHash, selectedPlanName, google, meta } = input;
  const normalizedEmail = email.toLowerCase();

  // User email uniqueness is scoped to its workspace. Both public signup
  // methods must check the email inside the same serializable write pattern.
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const existing = await tx.user.findFirst({ where: { email: normalizedEmail } });
        if (existing) {
          if (google || existing.status !== UserStatus.PENDING_EMAIL_VERIFICATION || !existing.tenantId) {
            throw existingAccount();
          }
          return { kind: "pending" as const, user: existing };
        }
        if (google) {
          const linked = await tx.oAuthAccount.findFirst({
            where: { provider: { in: ["google", CONFIRMED_GOOGLE_PROVIDER] }, providerAccountId: google.subject },
            select: { id: true },
          });
          if (linked) throw existingGoogleAccount();
        }
        const freePlan = await tx.plan.findFirst({
          where: { name: PlanName.STARTER, priceInPaisa: 0 },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });
        if (!freePlan) throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 503, "Free account signup is temporarily unavailable.");

        const requestedPlanEnum = normalizeRequestedPlanName(selectedPlanName);
        const requestedPlan = selectedPlanName ? await tx.plan.findFirst({
          where: { OR: [
            { id: selectedPlanName },
            ...(requestedPlanEnum ? [{ name: requestedPlanEnum }] : []),
            { displayName: { equals: selectedPlanName, mode: "insensitive" } },
          ] },
        }) : null;
        const tenant = await tx.tenant.create({
          data: {
            name: companyName,
            type: TenantType.DIRECT,
            status: TenantStatus.ACTIVE,
            messageQuotaPerMonth: freePlan.messageQuota,
            contactLimit: freePlan.contactLimit,
            agentLimit: freePlan.agentLimit,
            aiCreditsPerMonth: freePlan.aiCreditsPerMonth,
            campaignLimit: freePlan.campaignLimit,
          },
        });
        const now = new Date();
        const user = await tx.user.create({
          data: {
            email: normalizedEmail,
            name,
            password: google ? federatedPasswordHash(passwordHash) : passwordHash,
            role: UserRole.BUSINESS_ADMIN,
            status: google ? UserStatus.ACTIVE : UserStatus.PENDING_EMAIL_VERIFICATION,
            tenantId: tenant.id,
            ...(google && { emailVerified: now }),
          },
        });
        if (google) {
          await tx.oAuthAccount.create({
            data: {
              provider: CONFIRMED_GOOGLE_PROVIDER,
              providerAccountId: google.subject,
              userId: user.id,
              email: user.email,
              name,
              image: google.picture,
            },
          });
        }
        const subscription = await tx.subscription.create({
          data: {
            tenantId: tenant.id,
            planId: freePlan.id,
            status: SubscriptionStatus.ACTIVE,
            currentPeriodStart: now,
            currentPeriodEnd: planPeriodEnd(now, freePlan.billingCycle),
          },
        });
        await tx.auditLog.create({
          data: {
            ...meta,
            tenantId: tenant.id,
            userId: user.id,
            action: "SIGNUP",
            resource: "User",
            resourceId: user.id,
            newValues: JSON.stringify({
              email: user.email,
              role: user.role,
              method: google ? "google" : "password",
              requestedPlan: normalizeRequestedPlanName(selectedPlanName) ?? requestedPlan?.id ?? selectedPlanName ?? null,
              selectedPlan: { id: freePlan.id, name: freePlan.name, displayName: freePlan.displayName },
              subscriptionId: subscription.id,
            }),
          },
        });
        return { kind: "created" as const, user, freePlan, requestedPlan };
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if (google && code === "P2002") throw existingGoogleAccount();
      if (code !== "P2034" || attempt >= 2) throw error;
    }
  }
}
