import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  walletFindMany: vi.fn(),
  walletUpdateMany: vi.fn(),
  walletUpdate: vi.fn(),
  auditLogCreate: vi.fn(),
  userFindFirst: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    wallet: {
      findMany: mocks.walletFindMany,
      updateMany: mocks.walletUpdateMany,
      update: mocks.walletUpdate,
    },
    auditLog: { create: mocks.auditLogCreate },
    user: { findFirst: mocks.userFindFirst },
    $queryRaw: vi.fn(),
  },
}));

vi.mock("./email.service", () => ({
  buildLowBalanceEmail: vi.fn(),
  sendEmail: vi.fn(),
}));
vi.mock("./platformSettings.service", () => ({ getWebUrl: vi.fn() }));
vi.mock("../lib/queue", () => ({
  getQueueConnection: () => ({}),
  getWalletReconciliationQueue: () => ({}),
  trackWorker: vi.fn(),
}));

import { scanZeroBalanceSuspensions } from "./walletAlerts.service";

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  process.env = { ...originalEnv, WALLET_ZERO_BALANCE_SUSPEND_GRACE_HOURS: "72" };
  mocks.userFindFirst.mockResolvedValue({ id: "admin_1" });
  mocks.walletUpdateMany.mockResolvedValue({ count: 0 });
  mocks.walletFindMany.mockResolvedValue([]);
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("scanZeroBalanceSuspensions", () => {
  it("stamps wallets newly at zero, suspends none yet", async () => {
    // First call (newly-empty query) returns one wallet; subsequent
    // findMany calls (grace-expired, suspended-with-history) return [].
    mocks.walletFindMany
      .mockResolvedValueOnce([{ id: "w1" }]) // step 1: newly empty
      .mockResolvedValueOnce([]) // step 2: grace expired
      .mockResolvedValueOnce([]); // step 3: suspended with history

    const result = await scanZeroBalanceSuspensions();

    expect(mocks.walletUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ["w1"] } },
        data: { zeroBalanceSince: expect.any(Date) },
      }),
    );
    expect(result.stamped).toBe(1);
    expect(result.suspended).toEqual([]);
  });

  it("suspends a wallet whose grace period has elapsed with no auto-recharge", async () => {
    mocks.walletFindMany
      .mockResolvedValueOnce([]) // step 1: newly empty
      .mockResolvedValueOnce([
        { id: "w1", tenantId: "t1", balanceCredits: -5, zeroBalanceSince: new Date() },
      ]) // step 2: grace expired
      .mockResolvedValueOnce([]); // step 3: suspended with history

    const result = await scanZeroBalanceSuspensions();

    expect(mocks.walletUpdate).toHaveBeenCalledWith({
      where: { id: "w1" },
      data: { status: "SUSPENDED" },
    });
    expect(mocks.auditLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: "t1",
          action: "WALLET_AUTO_SUSPENDED",
          resource: "Wallet",
          resourceId: "w1",
        }),
      }),
    );
    expect(result.suspended).toEqual(["w1"]);
  });

  it("reactivates a suspended wallet once balance recovers past its threshold", async () => {
    mocks.walletFindMany
      .mockResolvedValueOnce([]) // step 1
      .mockResolvedValueOnce([]) // step 2
      .mockResolvedValueOnce([
        { id: "w1", tenantId: "t1", balanceCredits: 500, lowBalanceThreshold: 100 },
      ]); // step 3: suspended with history, now above threshold

    const result = await scanZeroBalanceSuspensions();

    expect(mocks.walletUpdate).toHaveBeenCalledWith({
      where: { id: "w1" },
      data: { status: "ACTIVE", zeroBalanceSince: null },
    });
    expect(mocks.auditLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "WALLET_AUTO_REACTIVATED" }),
      }),
    );
    expect(result.reactivated).toEqual(["w1"]);
  });

  it("does NOT reactivate a suspended wallet still under its threshold", async () => {
    mocks.walletFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: "w1", tenantId: "t1", balanceCredits: 50, lowBalanceThreshold: 100 },
      ]);

    const result = await scanZeroBalanceSuspensions();

    expect(mocks.walletUpdate).not.toHaveBeenCalled();
    expect(result.reactivated).toEqual([]);
  });
});
