import type { Prisma } from "@nexaflow/db";
import { selectCurrentCustomerCatalogPlans } from "./customerCatalogRevision";
import { lockCustomerPlanCatalog } from "./customerPlanLock.service";

const paidPlans = [
  {
    name: "SOLO",
    displayName: "Solo",
    priceInPaisa: 499_900,
    billingCycle: "annual",
    connectedNumberLimit: 1,
    agentLimit: 1,
    contactLimit: 1_000,
    messageQuota: 1_000_000,
    campaignLimit: 10,
    aiCreditsPerMonth: 0,
    chatbotEnabled: true,
    apiAccessEnabled: true,
  },
  {
    name: "GROWTH",
    displayName: "Growth",
    priceInPaisa: 699_900,
    billingCycle: "annual",
    connectedNumberLimit: 5,
    agentLimit: 3,
    contactLimit: 5_000,
    messageQuota: 1_000_000,
    campaignLimit: 25,
    aiCreditsPerMonth: 0,
    chatbotEnabled: true,
  },
  {
    name: "PRO",
    displayName: "Pro",
    priceInPaisa: 849_900,
    billingCycle: "annual",
    connectedNumberLimit: 10,
    agentLimit: 6,
    contactLimit: 20_000,
    messageQuota: 1_000_000,
    campaignLimit: 100,
    aiCreditsPerMonth: 0,
    chatbotEnabled: true,
    apiAccessEnabled: true,
  },
  {
    name: "PRO_PLUS",
    displayName: "Pro Plus",
    priceInPaisa: 1_500_000,
    billingCycle: "annual",
    connectedNumberLimit: 10,
    agentLimit: 12,
    contactLimit: 20_000,
    messageQuota: 1_000_000,
    campaignLimit: 100,
    aiCreditsPerMonth: 0,
    chatbotEnabled: true,
    apiAccessEnabled: true,
  },
] as const satisfies readonly Prisma.PlanCreateInput[];

const previousPaidTerms = {
  SOLO: [{ priceInPaisa: 279_900, connectedNumberLimit: 1 }, { priceInPaisa: 399_900, connectedNumberLimit: 1 }],
  GROWTH: [
    { priceInPaisa: 399_900, connectedNumberLimit: 3 },
    { priceInPaisa: 399_900, connectedNumberLimit: 5 },
    { priceInPaisa: 599_900, connectedNumberLimit: 5 },
  ],
  PRO_PLUS: [],
  PRO: [
    { priceInPaisa: 699_900, connectedNumberLimit: 10 },
    { priceInPaisa: 499_900, connectedNumberLimit: 10 },
    { priceInPaisa: 749_900, connectedNumberLimit: 10 },
  ],
} as const;

function termsMatch(
  existing: { priceInPaisa: number; connectedNumberLimit: number | null },
  proposed: { priceInPaisa: number; connectedNumberLimit: number },
) {
  return existing.priceInPaisa === proposed.priceInPaisa &&
    existing.connectedNumberLimit === proposed.connectedNumberLimit;
}

/** Called inside the production initializer's serializable transaction. */
export async function publishCustomerLaunchPlans(tx: Prisma.TransactionClient, userId: string) {
  await lockCustomerPlanCatalog(tx);
  const allPlans = await tx.plan.findMany({
    where: { name: { in: ["STARTER", ...paidPlans.map(({ name }) => name)] } },
    select: {
      id: true,
      name: true,
      displayName: true,
      billingCycle: true,
      priceInPaisa: true,
      connectedNumberLimit: true,
      _count: { select: { subscriptions: true, planCheckouts: true, partnerRetailPrices: true, partnerRetailCheckouts: true } },
    },
  });
  const plans = selectCurrentCustomerCatalogPlans(allPlans);
  const freePlans = plans.filter(({ name, priceInPaisa }) => name === "STARTER" && priceInPaisa === 0);
  if (freePlans.length !== 1 || paidPlans.some(({ name }) => plans.filter((plan) => plan.name === name).length > 1)) {
    throw new Error("Review the Free, Solo, Growth and Pro catalog entries before publishing launch plans.");
  }

  const free = freePlans[0];
  if (free.displayName !== "Free Forever" || (free.connectedNumberLimit !== null && free.connectedNumberLimit !== 1)) {
    throw new Error("Free Forever has customized catalog terms. Review them before publishing.");
  }

  const updates: Array<{
    existing: (typeof plans)[number];
    data: { priceInPaisa?: number; connectedNumberLimit: number };
  }> = [];
  const creates = [];
  if (free.connectedNumberLimit === null) {
    updates.push({ existing: free, data: { connectedNumberLimit: 1 } });
  }

  for (const plan of paidPlans) {
    // Existing catalogs must use the guarded two-row seat publisher.
    if (plan.name === "PRO_PLUS" && plans.some(p => p.name === "PRO") && !plans.some(p => p.name === plan.name)) continue;
    const existing = plans.find(({ name }) => name === plan.name);
    if (!existing) {
      creates.push(plan);
      continue;
    }

    if (existing.displayName !== plan.displayName || existing.billingCycle !== plan.billingCycle) {
      throw new Error(`${plan.displayName} has customized catalog terms. Review them before publishing.`);
    }
    if (termsMatch(existing, plan)) continue;
    if (!previousPaidTerms[plan.name].some((previous) => termsMatch(existing, previous))) {
      throw new Error(`${plan.displayName} has customized catalog terms. Review them before publishing.`);
    }
    updates.push({
      existing,
      data: { priceInPaisa: plan.priceInPaisa, connectedNumberLimit: plan.connectedNumberLimit },
    });
  }

  for (const { existing } of updates) {
    if (existing._count.subscriptions > 0) {
      throw new Error(`${existing.displayName} has linked subscriptions. Review their existing terms before publishing.`);
    }
    if (existing._count.planCheckouts > 0 || existing._count.partnerRetailPrices > 0 || existing._count.partnerRetailCheckouts > 0) {
      throw new Error(`${existing.displayName} has linked billing records. Use the reviewed additive catalog repricer to preserve their terms.`);
    }
  }

  for (const { existing, data } of updates) {
    const result = await tx.plan.updateMany({
      where: {
        id: existing.id,
        displayName: existing.displayName,
        billingCycle: existing.billingCycle,
        priceInPaisa: existing.priceInPaisa,
        connectedNumberLimit: existing.connectedNumberLimit,
        subscriptions: { none: {} },
        planCheckouts: { none: {} },
        partnerRetailPrices: { none: {} },
        partnerRetailCheckouts: { none: {} },
      },
      data,
    });
    if (result.count !== 1) {
      throw new Error(`${existing.displayName} changed during publishing. Review the catalog and retry.`);
    }
    await tx.auditLog.create({ data: {
      userId,
      action: "UPDATE",
      resource: "Plan",
      resourceId: existing.id,
      oldValues: JSON.stringify({
        ...(data.priceInPaisa !== undefined ? { priceInPaisa: existing.priceInPaisa } : {}),
        connectedNumberLimit: existing.connectedNumberLimit,
      }),
      newValues: JSON.stringify(data),
      userAgent: "production-customer-plan-publisher",
    } });
  }

  for (const plan of creates) {
    const created = await tx.plan.create({ data: plan, select: { id: true } });
    await tx.auditLog.create({ data: {
      userId,
      action: "CREATE",
      resource: "Plan",
      resourceId: created.id,
      newValues: JSON.stringify(plan),
      userAgent: "production-customer-plan-publisher",
    } });
  }
}
