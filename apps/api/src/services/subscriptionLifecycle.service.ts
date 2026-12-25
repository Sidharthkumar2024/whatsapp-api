import { createHash } from "node:crypto";
import { prisma, type Prisma, type SubscriptionLifecycleEmail } from "@nexaflow/db";
import { SubscriptionStatus, TenantType, UserRole, UserStatus } from "@nexaflow/shared";
import { sendEmail } from "./email.service";
import { applyDueFreePlanDowngrade } from "./customerPlanDowngrade.service";
import { lockTenantPlans } from "./customerPlanLock.service";

type Event = "ACTIVATED" | "EXPIRED";
type SubscriptionSnapshot = {
  id: string;
  tenantId: string;
  planId: string;
  isTrial: boolean;
  status: string;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  plan: { displayName: string; priceInPaisa: number };
  tenant: { type: string; parentTenantId: string | null };
};

const directPaid = {
  isTrial: false,
  plan: { priceInPaisa: { gt: 0 } },
  tenant: { type: TenantType.DIRECT, parentTenantId: null },
} as const;

const lifecycleRelations = {
  plan: { select: { displayName: true, priceInPaisa: true } },
  tenant: { select: { type: true, parentTenantId: true } },
} as const;

function eventId(subscription: SubscriptionSnapshot, event: Event) {
  return createHash("sha256").update(JSON.stringify([
    subscription.id, event, subscription.planId, subscription.currentPeriodStart.toISOString(), subscription.currentPeriodEnd.toISOString(),
  ])).digest("hex");
}

export async function queueSubscriptionLifecycleEmail(
  tx: Prisma.TransactionClient,
  subscription: SubscriptionSnapshot,
  event: Event,
  now = new Date(),
) {
  if (subscription.tenant.type !== TenantType.DIRECT || subscription.tenant.parentTenantId ||
    subscription.plan.priceInPaisa <= 0 || subscription.isTrial) return;
  const id = eventId(subscription, event);
  await tx.subscriptionLifecycleEmail.upsert({
    where: { id },
    update: {},
    create: {
      id, subscriptionId: subscription.id, event, planName: subscription.plan.displayName,
      periodStart: subscription.currentPeriodStart, periodEnd: subscription.currentPeriodEnd,
      availableAt: event === "ACTIVATED" && subscription.currentPeriodStart > now ? subscription.currentPeriodStart : now,
    },
  });
}

export async function expireDirectSubscriptions(now = new Date()) {
  const candidates = await prisma.subscription.findMany({
    where: { ...directPaid, status: SubscriptionStatus.ACTIVE, currentPeriodEnd: { lte: now } },
    include: lifecycleRelations,
    orderBy: [{ currentPeriodEnd: "asc" }, { id: "asc" }],
    take: 100,
  });
  for (const subscription of candidates) {
    try {
      await prisma.$transaction(async tx => {
        await lockTenantPlans(tx, subscription.tenantId);
        const transition = await tx.subscription.updateMany({
          where: {
            ...directPaid, id: subscription.id, tenantId: subscription.tenantId, planId: subscription.planId,
            status: SubscriptionStatus.ACTIVE, currentPeriodStart: subscription.currentPeriodStart, currentPeriodEnd: subscription.currentPeriodEnd,
          },
          data: { status: SubscriptionStatus.EXPIRED },
        });
        if (transition.count && !await applyDueFreePlanDowngrade(tx, subscription, now)) {
          await queueSubscriptionLifecycleEmail(tx, subscription, "EXPIRED", now);
        }
      });
    } catch (error) {
      console.warn("[subscription-lifecycle] expiry transition failed", subscription.id, error instanceof Error ? error.name : "UnknownError");
    }
  }
}

export function buildSubscriptionLifecycleEmail(event: Event, planName: string, periodEnd: Date) {
  const name = planName.replace(/\s+/g, " ").trim();
  if (event === "ACTIVATED") {
    // Paid once: a date a century away would only confuse.
    if (periodEnd.getTime() - Date.now() > 50 * 365 * 86_400_000) {
      return { subject: "Your Nexadly plan is active", text: `Your ${name} plan is active. You paid once, so there is nothing to renew. You can view your plan and invoice in Billing.` };
    }
    const end = new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" }).format(periodEnd);
    return { subject: "Your Nexadly plan is active", text: `Your ${name} plan is active through ${end} (India time). You can view your plan and billing details in Billing.` };
  }
  return { subject: "Your Nexadly plan has expired", text: `Your ${name} plan has expired. Open Billing in Nexadly to request a renewal or choose another plan.` };
}

const CLAIM_LEASE_MS = 15 * 60_000;

async function sendLifecycleEmail(event: SubscriptionLifecycleEmail, now: Date) {
  const subscription = await prisma.subscription.findUnique({ where: { id: event.subscriptionId }, include: lifecycleRelations });
  if (!subscription || subscription.tenant.type !== TenantType.DIRECT || subscription.tenant.parentTenantId) return "SUPERSEDED";
  if (event.event === "ACTIVATED") {
    if (subscription.status !== SubscriptionStatus.ACTIVE || subscription.currentPeriodEnd <= now || eventId(subscription, "ACTIVATED") !== event.id) return "SUPERSEDED";
  } else if (event.event === "EXPIRED") {
    if (subscription.status !== SubscriptionStatus.EXPIRED || eventId(subscription, "EXPIRED") !== event.id) return "SUPERSEDED";
    const active = await prisma.subscription.findFirst({
      where: { ...directPaid, tenantId: subscription.tenantId, status: SubscriptionStatus.ACTIVE, currentPeriodStart: { lte: now }, currentPeriodEnd: { gt: now } },
      select: { id: true },
    });
    if (active) return "SUPERSEDED";
  } else {
    return "SUPERSEDED";
  }
  const recipient = await prisma.user.findFirst({
    where: { tenantId: subscription.tenantId, role: UserRole.BUSINESS_ADMIN, status: UserStatus.ACTIVE, emailVerified: { not: null } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { email: true },
  });
  if (!recipient) return "NO_RECIPIENT";
  await sendEmail({
    ...buildSubscriptionLifecycleEmail(event.event, event.planName, event.periodEnd),
    to: recipient.email, tenantId: subscription.tenantId, requireDelivery: true, idempotencyKey: `subscription-${event.id}`,
  });
  return "ACCEPTED";
}

export async function dispatchSubscriptionLifecycleEmails(now = new Date()) {
  const eligible = {
    completedAt: null, availableAt: { lte: now },
    OR: [{ claimedAt: null }, { claimedAt: { lte: new Date(now.getTime() - CLAIM_LEASE_MS) } }],
  };
  const events = await prisma.subscriptionLifecycleEmail.findMany({
    where: eligible, orderBy: [{ availableAt: "asc" }, { id: "asc" }], take: 50,
  });
  for (const event of events) {
    const claim = await prisma.subscriptionLifecycleEmail.updateMany({
      where: { ...eligible, id: event.id }, data: { claimedAt: now, attempts: { increment: 1 } },
    });
    if (!claim.count) continue;
    let outcome: string;
    try {
      outcome = await sendLifecycleEmail(event, now);
    } catch (error) {
      const retryAt = new Date(now.getTime() + Math.min(60, 5 * 2 ** Math.min(event.attempts, 4)) * 60_000);
      await prisma.subscriptionLifecycleEmail.updateMany({
        where: { id: event.id, claimedAt: now, completedAt: null },
        data: { claimedAt: null, availableAt: retryAt, outcome: "RETRY" },
      });
      console.warn("[subscription-lifecycle] email delivery failed", event.id, error instanceof Error ? error.name : "UnknownError");
      continue;
    }
    await prisma.subscriptionLifecycleEmail.updateMany({
      where: { id: event.id, claimedAt: now, completedAt: null }, data: { completedAt: new Date(), outcome },
    });
  }
}
