import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getPartnerDashboardUsage,
  monthlyPriceInPaisa,
  normalizePartnerMarginBps,
  summarizePartnerBilling,
} from "./partnerDashboard.service";

const usageQueries = vi.hoisted(() => ({ messageCount: vi.fn(), aiUsageAggregate: vi.fn() }));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    message: { count: usageQueries.messageCount },
    aiUsage: { aggregate: usageQueries.aiUsageAggregate },
  },
}));

describe("partner dashboard usage", () => {
  const now = new Date(2026, 10, 9, 12);
  const customerIds = ["child-a", "child-b"];
  const customerScope = { tenantId: { in: customerIds } };

  beforeEach(() => {
    vi.clearAllMocks();
    usageQueries.messageCount.mockResolvedValue(23);
    usageQueries.aiUsageAggregate.mockResolvedValue({ _sum: { costInCents: 147 } });
  });

  it.each([
    ["7d", 7],
    ["30d", 30],
  ] as const)("filters %s counts and cost by the same client scope and date range", async (period, days) => {
    const createdAt = { gte: new Date(now.getTime() - days * 86_400_000), lte: now };

    await expect(getPartnerDashboardUsage(customerIds, period, now)).resolves.toEqual({
      messages: 23,
      aiCostInCents: 147,
    });
    expect(usageQueries.messageCount).toHaveBeenCalledWith({ where: { createdAt, conversation: customerScope } });
    expect(usageQueries.aiUsageAggregate).toHaveBeenCalledWith({ where: { ...customerScope, createdAt }, _sum: { costInCents: true } });
  });

  it("keeps the default calendar-month boundary and removes only the date filter for all time", async () => {
    await getPartnerDashboardUsage(customerIds, undefined, now);
    expect(usageQueries.messageCount).toHaveBeenLastCalledWith({
      where: { createdAt: { gte: new Date(2026, 10, 1) }, conversation: customerScope },
    });

    await getPartnerDashboardUsage(customerIds, "all", now);
    expect(usageQueries.messageCount).toHaveBeenLastCalledWith({
      where: { createdAt: undefined, conversation: customerScope },
    });
    expect(usageQueries.aiUsageAggregate).toHaveBeenLastCalledWith({
      where: { ...customerScope, createdAt: undefined }, _sum: { costInCents: true },
    });
  });

  it("returns zeros for an empty portfolio without querying outside it", async () => {
    await expect(getPartnerDashboardUsage([], "all", now)).resolves.toEqual({ messages: 0, aiCostInCents: 0 });
    expect(usageQueries.messageCount).not.toHaveBeenCalled();
    expect(usageQueries.aiUsageAggregate).not.toHaveBeenCalled();
  });
});

describe("partnerDashboard.service", () => {
  it("normalizes annual pricing into monthly recurring revenue", () => {
    expect(monthlyPriceInPaisa(120_000, "annual")).toBe(10_000);
    expect(monthlyPriceInPaisa(120_000, "YEARLY")).toBe(10_000);
    expect(monthlyPriceInPaisa(4_500, "monthly")).toBe(4_500);
    expect(monthlyPriceInPaisa(213_750, "quarterly")).toBe(71_250);
  });

  it("dedupes each customer to the latest active subscription and groups plans", () => {
    const summary = summarizePartnerBilling(
      [
        {
          tenantId: "tenant-a",
          planId: "starter",
          planName: "STARTER",
          displayName: "Starter Suite",
          priceInPaisa: 2_500,
          billingCycle: "monthly",
          updatedAt: "2026-01-01T00:00:00Z",
        },
        {
          tenantId: "tenant-a",
          planId: "growth",
          planName: "GROWTH",
          displayName: "Growth Booster",
          priceInPaisa: 5_000,
          billingCycle: "monthly",
          updatedAt: "2026-02-01T00:00:00Z",
        },
        {
          tenantId: "tenant-b",
          planId: "growth",
          planName: "GROWTH",
          displayName: "Growth Booster",
          priceInPaisa: 60_000,
          billingCycle: "annual",
          updatedAt: "2026-02-02T00:00:00Z",
        },
        {
          tenantId: "tenant-c",
          planId: "pro",
          planName: "PRO",
          displayName: "Pro",
          priceInPaisa: 10_000,
          billingCycle: "monthly",
          updatedAt: "2026-02-03T00:00:00Z",
        },
      ],
      { partnerMarginEnabled: true, partnerMarginBps: 1500 },
    );

    expect(summary.activeSubscriptionCount).toBe(3);
    expect(summary.baseMrrInPaisa).toBe(20_000);
    expect(summary.agencyProfitInPaisa).toBe(3_000);
    expect(summary.planDistribution).toEqual([
      {
        planId: "growth",
        name: "Growth Booster",
        count: 2,
        percentage: 66.7,
        mrrInPaisa: 10_000,
      },
      {
        planId: "pro",
        name: "Pro",
        count: 1,
        percentage: 33.3,
        mrrInPaisa: 10_000,
      },
    ]);
  });

  it("turns off agency profit when partner margin is disabled", () => {
    const summary = summarizePartnerBilling(
      [
        {
          tenantId: "tenant-a",
          planId: "growth",
          planName: "GROWTH",
          displayName: "Growth",
          priceInPaisa: 5_000,
          billingCycle: "monthly",
        },
      ],
      { partnerMarginEnabled: false, partnerMarginBps: 1500 },
    );

    expect(summary.partnerMarginBps).toBe(0);
    expect(summary.agencyProfitInPaisa).toBe(0);
  });

  it("clamps invalid margin values", () => {
    expect(normalizePartnerMarginBps(-20)).toBe(0);
    expect(normalizePartnerMarginBps(20_000)).toBe(10_000);
    expect(normalizePartnerMarginBps(Number.NaN)).toBe(1500);
  });
});
