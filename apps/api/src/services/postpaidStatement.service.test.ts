import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  walletFindMany: vi.fn(),
  txGroupBy: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    wallet: { findMany: mocks.walletFindMany },
    walletTransaction: { groupBy: mocks.txGroupBy },
  },
  WalletBillingMode: { PREPAID: "PREPAID", POSTPAID: "POSTPAID" },
  WalletTransactionDirection: { CREDIT: "CREDIT", DEBIT: "DEBIT" },
  WalletTransactionType: {
    MESSAGE_DEBIT: "MESSAGE_DEBIT",
    AI_DEBIT: "AI_DEBIT",
    WORKFLOW_DEBIT: "WORKFLOW_DEBIT",
  },
}));

import {
  computeCycleBounds,
  getPostpaidCycleStatement,
} from "./postpaidStatement.service";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("computeCycleBounds", () => {
  it("returns the UTC calendar-month window containing the instant", () => {
    const { cycleStart, cycleEnd } = computeCycleBounds(
      new Date("2026-07-13T09:30:00Z"),
    );
    expect(cycleStart.toISOString()).toBe("2026-07-01T00:00:00.000Z");
    expect(cycleEnd.toISOString()).toBe("2026-08-01T00:00:00.000Z");
  });

  it("rolls the year boundary correctly in December", () => {
    const { cycleStart, cycleEnd } = computeCycleBounds(
      new Date("2026-12-31T23:59:59Z"),
    );
    expect(cycleStart.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(cycleEnd.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("treats the first instant of the month as in-cycle", () => {
    const { cycleStart } = computeCycleBounds(new Date("2026-07-01T00:00:00Z"));
    expect(cycleStart.toISOString()).toBe("2026-07-01T00:00:00.000Z");
  });
});

describe("getPostpaidCycleStatement", () => {
  const NOW = new Date("2026-07-13T12:00:00Z");

  it("reports isPostpaid=false and no wallets for a prepaid-only tenant", async () => {
    mocks.walletFindMany.mockResolvedValue([]);
    const s = await getPostpaidCycleStatement("t1", NOW);
    expect(s.isPostpaid).toBe(false);
    expect(s.wallets).toEqual([]);
    expect(s.totalUsageThisCycleCredits).toBe(0);
    // No wallets → we never query the ledger.
    expect(mocks.txGroupBy).not.toHaveBeenCalled();
  });

  it("sums metered usage per type and totals across the cycle", async () => {
    mocks.walletFindMany.mockResolvedValue([
      { id: "w1", type: "WHATSAPP_USAGE", creditLimit: 1000, balanceCredits: -350 },
    ]);
    mocks.txGroupBy.mockResolvedValue([
      { type: "MESSAGE_DEBIT", _sum: { amountCredits: 300 }, _count: { _all: 300 } },
      { type: "AI_DEBIT", _sum: { amountCredits: 50 }, _count: { _all: 25 } },
    ]);

    const s = await getPostpaidCycleStatement("t1", NOW);
    expect(s.isPostpaid).toBe(true);
    expect(s.wallets).toHaveLength(1);
    const w = s.wallets[0];
    expect(w.usageThisCycleCredits).toBe(350);
    expect(w.byType).toEqual([
      { type: "MESSAGE_DEBIT", credits: 300, count: 300 },
      { type: "AI_DEBIT", credits: 50, count: 25 },
    ]);
    // remaining line = limit + (negative) balance = 1000 + (-350) = 650
    expect(w.remainingCreditLine).toBe(650);
    expect(s.totalUsageThisCycleCredits).toBe(350);
  });

  it("scopes the ledger query to the wallet, DEBIT direction, usage types, and the cycle window", async () => {
    mocks.walletFindMany.mockResolvedValue([
      { id: "w1", type: "WHATSAPP_USAGE", creditLimit: 500, balanceCredits: 0 },
    ]);
    mocks.txGroupBy.mockResolvedValue([]);

    await getPostpaidCycleStatement("t1", NOW);
    const arg = mocks.txGroupBy.mock.calls[0][0];
    expect(arg.where.walletId).toBe("w1");
    expect(arg.where.direction).toBe("DEBIT");
    expect(arg.where.type).toEqual({
      in: ["MESSAGE_DEBIT", "AI_DEBIT", "WORKFLOW_DEBIT"],
    });
    expect(arg.where.createdAt.gte.toISOString()).toBe("2026-07-01T00:00:00.000Z");
    expect(arg.where.createdAt.lt.toISOString()).toBe("2026-08-01T00:00:00.000Z");
  });

  it("never reports a negative remaining credit line (over-limit clamps to 0)", async () => {
    mocks.walletFindMany.mockResolvedValue([
      { id: "w1", type: "WHATSAPP_USAGE", creditLimit: 100, balanceCredits: -250 },
    ]);
    mocks.txGroupBy.mockResolvedValue([
      { type: "MESSAGE_DEBIT", _sum: { amountCredits: 250 }, _count: { _all: 250 } },
    ]);
    const s = await getPostpaidCycleStatement("t1", NOW);
    expect(s.wallets[0].remainingCreditLine).toBe(0);
  });

  it("handles a wallet with no usage this cycle (zero, not undefined)", async () => {
    mocks.walletFindMany.mockResolvedValue([
      { id: "w1", type: "WHATSAPP_USAGE", creditLimit: 500, balanceCredits: 0 },
    ]);
    mocks.txGroupBy.mockResolvedValue([]);
    const s = await getPostpaidCycleStatement("t1", NOW);
    expect(s.wallets[0].usageThisCycleCredits).toBe(0);
    expect(s.wallets[0].byType).toEqual([]);
    expect(s.totalUsageThisCycleCredits).toBe(0);
  });
});
