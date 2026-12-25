import { prisma, type Plan, type Prisma, type Subscription } from "@nexaflow/db";
import { ApiError, ErrorCodes, PlanName, SubscriptionStatus, TenantStatus, TenantType } from "@nexaflow/shared";
import { logAudit, type AuditInput } from "./audit.service";
import { lockCustomerPlanCatalog, lockTenantPlans } from "./customerPlanLock.service";
import { addPlanMonths, customerPlanPeriodMonths, directPlanRank } from "./customerPlanUpgrade.service";
import { isLifetimeCycle } from "../lib/planPeriod";
import { selectCurrentCustomerCatalogPlans } from "./customerCatalogRevision";

const directPlans = [PlanName.STARTER, PlanName.SOLO, PlanName.GROWTH, PlanName.PRO, PlanName.PRO_PLUS];
const directWorkspace = { type: TenantType.DIRECT, status: TenantStatus.ACTIVE, parentTenantId: null } as const;
type Actor = Pick<AuditInput, "userId" | "ipAddress" | "userAgent">;
type PlanChoice = Pick<Plan, "id" | "name" | "priceInPaisa" | "billingCycle" | "displayName">;
type PlanTerms = Pick<PlanChoice, "name" | "priceInPaisa" | "billingCycle">;

const planChoice = { id: true, name: true, priceInPaisa: true, billingCycle: true, displayName: true } as const;

export function canScheduleDirectDowngrade(source: PlanTerms, target: PlanTerms) {
  const from = directPlanRank(source.name);
  const to = directPlanRank(target.name);
  if (source.priceInPaisa <= 0 || source.name === PlanName.STARTER || from === undefined || to === undefined || to >= from) return false;
  // A lifetime plan has no end of term to move at.
  if (isLifetimeCycle(source.billingCycle)) return false;
  if (target.name === PlanName.STARTER) return target.priceInPaisa === 0;
  const months = customerPlanPeriodMonths(source.billingCycle);
  return target.priceInPaisa > 0 && months !== null && months === customerPlanPeriodMonths(target.billingCycle);
}

function readLatestSubscription(tx: Prisma.TransactionClient, tenantId: string) {
  return tx.subscription.findFirst({
    where: { tenantId, status: { in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.EXPIRED] } },
    orderBy: [{ currentPeriodStart: "desc" }, { createdAt: "desc" }, { id: "asc" }],
    include: { plan: { select: planChoice } },
  });
}

async function readDowngrade(tx: Prisma.TransactionClient, tenantId: string, now: Date) {
  const [tenant, subscription, plans, saved, openCheckout] = await Promise.all([
    tx.tenant.findFirst({ where: { id: tenantId, ...directWorkspace }, select: { id: true } }),
    readLatestSubscription(tx, tenantId),
    tx.plan.findMany({ where: { name: { in: directPlans } }, select: planChoice }),
    tx.customerPlanDowngrade.findUnique({ where: { tenantId } }),
    tx.customerPlanCheckout.findFirst({
      where: { tenantId, status: { in: ["CREATED", "PENDING", "REVIEW"] } }, select: { id: true },
    }),
  ]);
  if (!tenant) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This workspace uses a managed billing arrangement.");

  const matchingPlans = subscription && !subscription.isTrial
    ? selectCurrentCustomerCatalogPlans(plans).filter(plan => canScheduleDirectDowngrade(subscription.plan, plan))
    : [];
  const active = subscription?.status === SubscriptionStatus.ACTIVE &&
    subscription.currentPeriodStart <= now && subscription.currentPeriodEnd > now;
  const eligiblePlanIds = active && !openCheckout ? matchingPlans.map(({ id }) => id) : [];
  // A saved schedule remains inspectable/cancellable at its original terms.
  const target = plans.find(plan => plan.id === saved?.targetPlanId && subscription && canScheduleDirectDowngrade(subscription.plan, plan));
  const scheduled = saved && target && subscription && subscription.id === saved.subscriptionId &&
      subscription.planId === saved.sourcePlanId && subscription.currentPeriodEnd.getTime() === saved.effectiveAt.getTime()
    ? { targetPlanId: target.id, planName: target.displayName, effectiveAt: saved.effectiveAt }
    : null;
  return { state: { scheduled, eligiblePlanIds }, subscription, plans, saved, openCheckout };
}

export async function getCustomerPlanDowngrade(tenantId: string, now = new Date()) {
  return prisma.$transaction(async tx => (await readDowngrade(tx, tenantId, now)).state, { isolationLevel: "RepeatableRead" });
}

export async function scheduleCustomerPlanDowngrade(tenantId: string, planId: string, actor: Actor, now = new Date()) {
  return prisma.$transaction(async tx => {
    await lockCustomerPlanCatalog(tx);
    await lockTenantPlans(tx, tenantId);
    const { state, subscription, plans, saved, openCheckout } = await readDowngrade(tx, tenantId, now);
    if (state.scheduled?.targetPlanId === planId) return state;
    if (openCheckout) throw new ApiError(ErrorCodes.CONFLICT, 409, "Resolve the open plan checkout before scheduling a downgrade.");
    const target = plans.find(({ id }) => id === planId);
    if (!subscription || !target || !state.eligiblePlanIds.includes(planId)) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This plan cannot be scheduled as a downgrade from your current paid term.");
    }
    const terms = { subscriptionId: subscription.id, sourcePlanId: subscription.planId, targetPlanId: target.id, effectiveAt: subscription.currentPeriodEnd, createdByUserId: actor.userId };
    await tx.customerPlanDowngrade.upsert({
      where: { tenantId }, create: { tenantId, ...terms }, update: terms,
    });
    await logAudit({
      ...actor, tenantId, action: saved ? "UPDATE" : "CREATE", resource: "CustomerPlanDowngrade", resourceId: tenantId,
      oldValues: saved, newValues: terms,
    }, tx);
    return { ...state, scheduled: { targetPlanId: target.id, planName: target.displayName, effectiveAt: terms.effectiveAt } };
  });
}

export async function cancelCustomerPlanDowngrade(tenantId: string, actor: Actor, now = new Date()) {
  return prisma.$transaction(async tx => {
    await lockTenantPlans(tx, tenantId);
    const { state, saved } = await readDowngrade(tx, tenantId, now);
    if (saved) {
      await tx.customerPlanDowngrade.delete({ where: { tenantId } });
      await logAudit({ ...actor, tenantId, action: "DELETE", resource: "CustomerPlanDowngrade", resourceId: tenantId, oldValues: saved }, tx);
    }
    return { ...state, scheduled: null };
  });
}

/** Called after expiring the source subscription inside the shared billing lock. */
export async function applyDueFreePlanDowngrade(
  tx: Prisma.TransactionClient,
  subscription: Pick<Subscription, "id" | "tenantId" | "planId" | "currentPeriodEnd">,
  now: Date,
) {
  const { tenantId, id, planId, currentPeriodEnd } = subscription;
  const saved = await tx.customerPlanDowngrade.findUnique({ where: { tenantId } });
  if (!saved || saved.subscriptionId !== id || saved.sourcePlanId !== planId ||
      saved.effectiveAt > now || saved.effectiveAt.getTime() !== currentPeriodEnd.getTime()) return false;

  const limits = { messageQuotaPerMonth: true, contactLimit: true, agentLimit: true, campaignLimit: true, aiCreditsPerMonth: true } as const;
  const [before, source, target, active] = await Promise.all([
    tx.tenant.findFirst({ where: { id: tenantId, ...directWorkspace }, select: limits }),
    tx.plan.findUnique({ where: { id: planId } }),
    tx.plan.findFirst({ where: { id: saved.targetPlanId, name: PlanName.STARTER, priceInPaisa: 0 } }),
    tx.subscription.findFirst({ where: { tenantId, status: SubscriptionStatus.ACTIVE }, select: { id: true } }),
  ]);
  if (!before || !source || !target || active || !canScheduleDirectDowngrade(source, target)) return false;

  const updated = await tx.tenant.updateMany({
    where: { id: tenantId, ...directWorkspace, ...before },
    data: {
      contactLimit: before.contactLimit === source.contactLimit ? target.contactLimit : before.contactLimit,
      agentLimit: before.agentLimit === source.agentLimit ? target.agentLimit : before.agentLimit,
      campaignLimit: before.campaignLimit === source.campaignLimit ? target.campaignLimit : before.campaignLimit,
      aiCreditsPerMonth: before.aiCreditsPerMonth === source.aiCreditsPerMonth ? target.aiCreditsPerMonth : before.aiCreditsPerMonth,
      messageQuotaPerMonth: before.messageQuotaPerMonth === source.messageQuota ? target.messageQuota : before.messageQuotaPerMonth,
    },
  });
  if (!updated.count) throw new ApiError(ErrorCodes.CONFLICT, 409, "Workspace limits changed while applying the scheduled downgrade.");
  const replacement = await tx.subscription.create({
    data: {
      tenantId, planId: target.id, status: SubscriptionStatus.ACTIVE,
      currentPeriodStart: saved.effectiveAt,
      currentPeriodEnd: addPlanMonths(now, customerPlanPeriodMonths(target.billingCycle) ?? 1),
    },
    select: { id: true },
  });
  await tx.customerPlanDowngrade.delete({ where: { tenantId } });
  await logAudit({
    tenantId, userId: saved.createdByUserId, action: "UPDATE", resource: "CustomerPlanDowngrade", resourceId: tenantId,
    oldValues: saved, newValues: { automatic: true, subscriptionId: replacement.id, planId: target.id, effectiveAt: saved.effectiveAt },
  }, tx);
  return true;
}
