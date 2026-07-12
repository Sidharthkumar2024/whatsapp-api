import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  walletTransactionFindFirst: vi.fn(),
  adjustWalletIdempotent: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    walletTransaction: { findFirst: mocks.walletTransactionFindFirst },
  },
}));

vi.mock("./wallet.service", () => ({
  adjustWalletIdempotent: mocks.adjustWalletIdempotent,
  ensureWallet: vi.fn(),
}));

vi.mock("./creditRule.service", () => ({
  resolveCost: vi.fn(),
  KNOWN_CREDIT_ACTIONS: [],
}));

import { compensateFailedMessage } from "./billing.service";

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  process.env = { ...originalEnv, WALLET_BILLING_ENABLED: "true" };
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("compensateFailedMessage", () => {
  it("credits back the exact amount of the original debit", async () => {
    mocks.walletTransactionFindFirst.mockResolvedValue({ amountCredits: 3 });

    await compensateFailedMessage("t1", "wamid.123");

    expect(mocks.walletTransactionFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: "t1", referenceType: "Message", referenceId: "wamid.123" },
      }),
    );
    expect(mocks.adjustWalletIdempotent).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        type: "CREDIT_REVERSAL",
        direction: "CREDIT",
        amountCredits: 3,
        referenceType: "MessageCompensation",
        referenceId: "wamid.123",
      }),
    );
  });

  it("no-ops when no original debit is found (nothing to reverse)", async () => {
    mocks.walletTransactionFindFirst.mockResolvedValue(null);

    await compensateFailedMessage("t1", "wamid.999");

    expect(mocks.adjustWalletIdempotent).not.toHaveBeenCalled();
  });

  it("no-ops when billing is disabled", async () => {
    process.env.WALLET_BILLING_ENABLED = "false";

    await compensateFailedMessage("t1", "wamid.123");

    expect(mocks.walletTransactionFindFirst).not.toHaveBeenCalled();
    expect(mocks.adjustWalletIdempotent).not.toHaveBeenCalled();
  });

  it("no-ops without a message id", async () => {
    await compensateFailedMessage("t1", "");
    expect(mocks.walletTransactionFindFirst).not.toHaveBeenCalled();
  });

  it("swallows errors from adjustWalletIdempotent rather than throwing", async () => {
    mocks.walletTransactionFindFirst.mockResolvedValue({ amountCredits: 1 });
    mocks.adjustWalletIdempotent.mockRejectedValue(new Error("db down"));

    await expect(compensateFailedMessage("t1", "wamid.err")).resolves.toBeUndefined();
  });
});
