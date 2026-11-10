import { expect, it, vi } from "vitest";
import { getPlatformSummary } from "./analyticsSummary.service";

const mocks = vi.hoisted(() => ({ subscriptions: vi.fn(), aiUsage: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  prismaRead: {
    $transaction: (queries: Promise<unknown>[]) => Promise.all(queries),
    tenant: { count: vi.fn().mockResolvedValue(0) },
    contact: { count: vi.fn().mockResolvedValue(0) },
    campaign: { count: vi.fn().mockResolvedValue(0), groupBy: vi.fn().mockResolvedValue([]) },
    conversation: { count: vi.fn().mockResolvedValue(0) },
    message: { count: vi.fn().mockResolvedValue(0) },
    aiUsage: { aggregate: mocks.aiUsage },
    subscription: { findMany: mocks.subscriptions },
  },
}));
vi.mock("./sendThrottle.service", () => ({ getTenantSendStats: vi.fn() }));

it("normalizes annual subscriptions to monthly revenue and keeps AI usage in USD cents", async () => {
  mocks.subscriptions.mockResolvedValue([
    { plan: { priceInPaisa: 399_900, billingCycle: "annual" } },
    { plan: { priceInPaisa: 9_900, billingCycle: "monthly" } },
  ]);
  mocks.aiUsage.mockResolvedValue({ _sum: { inputTokens: 50, outputTokens: 30, costInCents: 1234 } });

  expect((await getPlatformSummary()).totals).toMatchObject({
    mrrInPaisa: 43_225,
    aiCostInCentsThisMonth: 1234,
  });
  expect(mocks.subscriptions).toHaveBeenCalledWith({
    where: { status: "ACTIVE" },
    select: { plan: { select: { priceInPaisa: true, billingCycle: true } } },
  });
});
