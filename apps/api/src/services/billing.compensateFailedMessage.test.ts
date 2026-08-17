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

import { compensateFailedMessage, releasePaidNotification } from "./billing.service";

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.walletTransactionFindFirst.mockResolvedValue(null);
  mocks.adjustWalletIdempotent.mockResolvedValue(undefined);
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

  it("uses a distinct idempotency namespace for review-request refunds", async () => {
    mocks.walletTransactionFindFirst.mockResolvedValue({ amountCredits: 2.5 });

    await compensateFailedMessage("t1", "wamid.review", {
      reason: "Ask for Reviews credit return: Meta delivery failed",
      referenceType: "ReviewMessageCompensation",
    });

    expect(mocks.adjustWalletIdempotent).toHaveBeenCalledWith(
      expect.objectContaining({
        amountCredits: 2.5,
        reason: "Ask for Reviews credit return: Meta delivery failed",
        referenceType: "ReviewMessageCompensation",
        referenceId: "wamid.review",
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

describe("releasePaidNotification", () => {
  it("returns the exact reservation using a separate idempotency namespace", async () => {
    mocks.walletTransactionFindFirst.mockResolvedValue({ amountCredits: 4 });

    await releasePaidNotification("t1", "delivery_1", "Meta delivery failed");

    expect(mocks.walletTransactionFindFirst).toHaveBeenCalledWith({
      where: {
        tenantId: "t1",
        referenceType: "NotificationReservation",
        referenceId: "delivery_1",
      },
      select: { amountCredits: true },
    });
    expect(mocks.adjustWalletIdempotent).toHaveBeenCalledWith(
      expect.objectContaining({
        direction: "CREDIT",
        amountCredits: 4,
        referenceType: "NotificationCompensation",
        referenceId: "delivery_1",
        reason: "Meta delivery failed",
      }),
    );
  });

  it("does not invent a refund when no reservation ledger row exists", async () => {
    mocks.walletTransactionFindFirst.mockResolvedValue(null);

    await releasePaidNotification("t1", "delivery_missing");

    expect(mocks.adjustWalletIdempotent).not.toHaveBeenCalled();
  });
});
