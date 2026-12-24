import { Prisma, prisma } from "@nexaflow/db";
import { SubscriptionStatus } from "@nexaflow/shared";

export function billingRequestSnapshot(raw: string | null): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(raw ?? "null");
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch { return null; }
}

export function billingRequestSourceMatches(
  request: { tenantId: string | null; resourceId: string | null; oldValues: string | null; createdAt: Date },
  subscription: { id: string; planId: string; updatedAt: Date } | null | undefined,
): boolean {
  if (!subscription) return request.resourceId === request.tenantId && request.oldValues === null;
  return request.resourceId === subscription.id && billingRequestSnapshot(request.oldValues)?.planId === subscription.planId && subscription.updatedAt <= request.createdAt;
}

export const RECENT_PLAN_REQUESTS = {
  where: { action: "BILLING_PLAN_REQUEST" },
  take: 20,
  orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  include: {
    tenant: { select: { id: true, name: true, status: true } },
    user: { select: { id: true, name: true, email: true } },
  },
} satisfies Prisma.AuditLogFindManyArgs;

/** Works out which plan requests still wait, from the customer's current subscription and past activations. */
export async function resolvePlanRequests(
  planRequests: Array<Prisma.AuditLogGetPayload<typeof RECENT_PLAN_REQUESTS>>,
  availablePlans: ReadonlySet<string>,
) {
  const requestTenantIds = [...new Set(planRequests.map(request => request.tenantId).filter((id): id is string => Boolean(id)))];
  const now = new Date();
  const [requestSubscriptions, activations] = await Promise.all([requestTenantIds.length ? prisma.subscription.findMany({
    where: { tenantId: { in: requestTenantIds }, status: SubscriptionStatus.ACTIVE },
    orderBy: [{ tenantId: "asc" }, { updatedAt: "desc" }, { id: "desc" }], distinct: ["tenantId"],
    select: { id: true, tenantId: true, planId: true, currentPeriodStart: true, currentPeriodEnd: true, updatedAt: true, plan: { select: { name: true, displayName: true } } },
  }) : Promise.resolve([]), planRequests.length ? prisma.auditLog.findMany({
    where: { action: "CREATE", resource: "BillingPlanRequestActivation", resourceId: { in: planRequests.map(request => request.id) }, tenantId: { in: requestTenantIds } },
    select: { resourceId: true, newValues: true },
  }) : Promise.resolve([])]);
  const currentRequests = new Set<string>();
  return planRequests.map(request => {
    const requestedPlan = billingRequestSnapshot(request.newValues);
    const sourceSubscription = requestSubscriptions.find(subscription => subscription.tenantId === request.tenantId);
    const current = sourceSubscription && sourceSubscription.currentPeriodStart <= now && sourceSubscription.currentPeriodEnd > now ? sourceSubscription : null;
    const activation = activations.find(entry => entry.resourceId === request.id);
    const activatedSubscriptionId = activation ? billingRequestSnapshot(activation.newValues)?.subscriptionId : null;
    const latest = Boolean(request.tenantId && !currentRequests.has(request.tenantId));
    if (request.tenantId) currentRequests.add(request.tenantId);
    return {
      id: request.id, tenant: request.tenant, user: request.user, resourceId: request.resourceId, requestedPlan, createdAt: request.createdAt,
      currentPlan: current ? { planId: current.planId, planName: current.plan.name, displayName: current.plan.displayName } : null,
      activationStatus: !request.tenant || request.tenant.status === "DELETED" || typeof requestedPlan?.requestedPlanId !== "string" || !availablePlans.has(requestedPlan.requestedPlanId)
        ? "UNAVAILABLE" : !latest || (activation && activatedSubscriptionId !== current?.id) ? "SUPERSEDED" : current?.planId === requestedPlan.requestedPlanId ? "ACTIVE"
          : !billingRequestSourceMatches(request, sourceSubscription) ? "SUPERSEDED" : "REQUESTED",
    };
  });
}
