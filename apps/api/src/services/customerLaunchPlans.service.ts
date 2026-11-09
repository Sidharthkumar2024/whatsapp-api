import type { Prisma } from "@nexaflow/db";

const paidPlans = [
  {
    name: "GROWTH",
    displayName: "Growth",
    priceInPaisa: 399_900,
    billingCycle: "annual",
    connectedNumberLimit: 3,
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
    priceInPaisa: 699_900,
    billingCycle: "annual",
    connectedNumberLimit: 10,
    agentLimit: 8,
    contactLimit: 20_000,
    messageQuota: 1_000_000,
    campaignLimit: 100,
    aiCreditsPerMonth: 0,
    chatbotEnabled: true,
    apiAccessEnabled: true,
  },
] satisfies Prisma.PlanCreateInput[];

/** Called inside the production initializer's serializable transaction. */
export async function publishCustomerLaunchPlans(tx: Prisma.TransactionClient, userId: string) {
  const plans = await tx.plan.findMany({
    where: { name: { in: ["STARTER", "GROWTH", "PRO"] } },
    select: { id: true, name: true, displayName: true, priceInPaisa: true, connectedNumberLimit: true },
  });
  const freePlans = plans.filter(({ name, priceInPaisa }) => name === "STARTER" && priceInPaisa === 0);
  if (freePlans.length !== 1 || paidPlans.some(({ name }) => plans.filter((plan) => plan.name === name).length > 1)) {
    throw new Error("Review the Free, Growth and Pro catalog entries before publishing launch plans.");
  }

  const free = freePlans[0];
  if (free.displayName === "Free Forever" && free.connectedNumberLimit === null) {
    await tx.plan.update({ where: { id: free.id }, data: { connectedNumberLimit: 1 } });
    await tx.auditLog.create({ data: {
      userId,
      action: "UPDATE",
      resource: "Plan",
      resourceId: free.id,
      oldValues: JSON.stringify({ connectedNumberLimit: null }),
      newValues: JSON.stringify({ connectedNumberLimit: 1 }),
      userAgent: "production-customer-plan-publisher",
    } });
  }

  for (const plan of paidPlans) {
    if (plans.some(({ name }) => name === plan.name)) continue;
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
