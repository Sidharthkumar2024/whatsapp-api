import type { Prisma } from "@nexaflow/db";

const dayMs = 86_400_000;
const historicalActivationWindowMs = 10 * 60_000;
const ranks = ["STARTER", "SOLO", "GROWTH", "PRO", "PRO_PLUS"];

export type UpgradeFunding = {
  checkoutId: string;
  subscriptionId: string;
  planId: string;
  subscriptionPeriodStart: string;
  periodStart: string;
  periodEnd: string;
  fundedInPaisa: number;
};

type ActiveSubscription = {
  id: string;
  planId: string;
  isTrial: boolean;
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  plan: { name: string; billingCycle: string; priceInPaisa: number };
};

export function directPlanRank(name: string): number | undefined {
  const rank = ranks.indexOf(name);
  return rank < 0 ? undefined : rank;
}

export function customerPlanPeriodMonths(cycle: string) {
  switch (cycle.trim().toLowerCase()) {
    case "annual":
    case "yearly":
      return 12;
    case "quarterly":
      return 3;
    case "monthly":
      return 1;
    default:
      return null;
  }
}

export function addPlanMonths(start: Date, months: number) {
  const end = new Date(start);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months);
  const lastDay = new Date(end);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  end.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return end;
}

export async function readUpgradeFunding(
  db: Pick<Prisma.TransactionClient, "customerPlanCheckout">,
  tenantId: string,
  subscription: ActiveSubscription | null,
  now: Date,
): Promise<UpgradeFunding | null> {
  if (!subscription || subscription.isTrial || subscription.plan.priceInPaisa <= 0 ||
    !directPlanRank(subscription.plan.name) || subscription.currentPeriodStart > now ||
    subscription.currentPeriodEnd <= now) return null;

  const rows = await db.customerPlanCheckout.findMany({
    where: {
      tenantId, subscriptionId: subscription.id, status: "PAID",
      OR: [{ paidPeriodEnd: null }, { paidPeriodEnd: { gt: now } }],
    },
    select: {
      id: true, planId: true, gatewayLinkId: true, paidAt: true, updatedAt: true,
      periodMonths: true, paidPeriodStart: true, paidPeriodEnd: true,
      subtotalInPaisa: true, taxInPaisa: true, amountInPaisa: true, currency: true,
      creditInPaisa: true, planPriceInPaisa: true,
    },
    take: 2,
  });
  if (rows.length !== 1) return null;
  const [payment] = rows;
  if (!payment.gatewayLinkId || !payment.paidAt || payment.paidAt > now ||
    payment.currency !== "INR" || payment.planId !== subscription.planId || payment.subtotalInPaisa <= 0 ||
    payment.taxInPaisa < 0 || payment.amountInPaisa !== payment.subtotalInPaisa + payment.taxInPaisa ||
    payment.creditInPaisa < 0 || payment.periodMonths !== customerPlanPeriodMonths(subscription.plan.billingCycle)) return null;

  // Recorded service periods also distinguish early renewals that reuse the same subscription row.
  // For older orders, infer only a single full term that starts at recorded activation.
  const periodStart = payment.paidPeriodStart ?? subscription.currentPeriodStart;
  const periodEnd = payment.paidPeriodEnd ?? subscription.currentPeriodEnd;
  if (Boolean(payment.paidPeriodStart) !== Boolean(payment.paidPeriodEnd) ||
    (!payment.paidPeriodStart && (subscription.currentPeriodStart < payment.paidAt ||
      subscription.currentPeriodStart > payment.updatedAt ||
      payment.updatedAt.getTime() - subscription.currentPeriodStart.getTime() > historicalActivationWindowMs)) ||
    periodStart < subscription.currentPeriodStart || periodStart > now ||
    periodEnd.getTime() !== subscription.currentPeriodEnd.getTime() ||
    addPlanMonths(periodStart, payment.periodMonths).getTime() !== periodEnd.getTime()) return null;

  const fundedInPaisa = payment.subtotalInPaisa + payment.creditInPaisa;
  if (payment.planPriceInPaisa !== null && payment.planPriceInPaisa !== fundedInPaisa ||
    payment.planPriceInPaisa === null && payment.creditInPaisa !== 0) return null;
  return {
    checkoutId: payment.id,
    subscriptionId: subscription.id,
    planId: subscription.planId,
    subscriptionPeriodStart: subscription.currentPeriodStart.toISOString(),
    periodStart: periodStart.toISOString(),
    periodEnd: periodEnd.toISOString(),
    fundedInPaisa,
  };
}

export function unusedTermCredit(funding: UpgradeFunding, now: Date): number {
  const start = Date.parse(funding.periodStart);
  const end = Date.parse(funding.periodEnd);
  const termDays = Math.ceil((end - start) / dayMs);
  const unusedDays = Math.max(0, Math.min(termDays, Math.floor((end - now.getTime()) / dayMs)));
  if (termDays <= 0) return 0;
  const days = BigInt(termDays);
  return Number((BigInt(funding.fundedInPaisa) * BigInt(unusedDays) + days / 2n) / days);
}

export function matchesUpgradeFunding(snapshot: Prisma.JsonValue, funding: UpgradeFunding | null) {
  if (!funding || !snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return false;
  return Object.entries(funding).every(([key, value]) => snapshot[key] === value);
}
