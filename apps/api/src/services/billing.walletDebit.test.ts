import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// T-071: the wallet-debit path — assertCanAffordMessage (pre-send affordability
// gate) and debitMessage (post-send ledger write). This is the ledger-
// correctness seam every send path (campaign, flow, drip, AI agent, ...)
// funnels through, per CLAUDE.md's wallet review checklist: balance changes
// must be ledger-based, and deductions happen after the external send
// succeeds, never before.

const mocks = vi.hoisted(() => ({
  walletFindUnique: vi.fn(),
  adjustWalletIdempotent: vi.fn(),
  creditRuleFindMany: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    wallet: { findUnique: mocks.walletFindUnique },
    creditRule: { findMany: mocks.creditRuleFindMany },
  },
}));

vi.mock("./wallet.service", () => ({
  adjustWalletIdempotent: mocks.adjustWalletIdempotent,
  ensureWallet: vi.fn(),
}));

vi.mock("./creditRule.service", () => ({
  resolveCost: vi.fn(() => null),
  KNOWN_CREDIT_ACTIONS: [],
}));

import { assertCanAffordMessage, debitMessage } from "./billing.service";

const originalEnv = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.adjustWalletIdempotent.mockResolvedValue(undefined);
  mocks.creditRuleFindMany.mockResolvedValue([]);
  process.env = {
    ...originalEnv,
    WALLET_BILLING_ENABLED: "true",
    WHATSAPP_MESSAGE_COST_CREDITS: "1",
  };
});

afterEach(() => {
  process.env = { ...originalEnv };
});

function wallet(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "wallet_1",
    tenantId: "t1",
    type: "WHATSAPP_USAGE",
    status: "ACTIVE",
    billingMode: "PREPAID",
    balanceCredits: 10,
    creditLimit: 0,
    ...overrides,
  };
}

describe("assertCanAffordMessage", () => {
  it("skips the NexaFlow wallet for a direct Meta send even when wallet billing is enabled", async () => {
    const billing = { metaBillingDirect: true };
    await expect(assertCanAffordMessage("t1", billing)).resolves.toBeUndefined();
    await debitMessage("t1", "wamid.direct", billing);
    expect(mocks.walletFindUnique).not.toHaveBeenCalled();
    expect(mocks.adjustWalletIdempotent).not.toHaveBeenCalled();
  });

  it("no-ops when billing is disabled — no query, no throw", async () => {
    process.env.WALLET_BILLING_ENABLED = "false";
    await expect(assertCanAffordMessage("t1")).resolves.toBeUndefined();
    expect(mocks.walletFindUnique).not.toHaveBeenCalled();
  });

  it("refuses a send when the tenant has no wallet row at all", async () => {
    mocks.walletFindUnique.mockResolvedValue(null);
    await expect(assertCanAffordMessage("t1")).rejects.toMatchObject({ statusCode: 402 });
  });

  it("refuses a send when the wallet is suspended, regardless of balance", async () => {
    mocks.walletFindUnique.mockResolvedValue(wallet({ status: "SUSPENDED", balanceCredits: 999 }));
    await expect(assertCanAffordMessage("t1")).rejects.toMatchObject({ statusCode: 403 });
  });

  it("refuses a PREPAID send that would push the balance below zero", async () => {
    mocks.walletFindUnique.mockResolvedValue(wallet({ billingMode: "PREPAID", balanceCredits: 0 }));
    await expect(assertCanAffordMessage("t1")).rejects.toMatchObject({ statusCode: 402 });
  });

  it("allows a PREPAID send that leaves the balance at exactly zero", async () => {
    mocks.walletFindUnique.mockResolvedValue(wallet({ billingMode: "PREPAID", balanceCredits: 1 }));
    await expect(assertCanAffordMessage("t1")).resolves.toBeUndefined();
  });

  it("allows a POSTPAID send that goes negative but stays within the credit line", async () => {
    mocks.walletFindUnique.mockResolvedValue(
      wallet({ billingMode: "POSTPAID", balanceCredits: -49, creditLimit: 50 }),
    );
    await expect(assertCanAffordMessage("t1")).resolves.toBeUndefined();
  });

  it("refuses a POSTPAID send that would exceed the credit line", async () => {
    mocks.walletFindUnique.mockResolvedValue(
      wallet({ billingMode: "POSTPAID", balanceCredits: -50, creditLimit: 50 }),
    );
    await expect(assertCanAffordMessage("t1")).rejects.toMatchObject({ statusCode: 402 });
  });

  it("scopes the wallet lookup to the tenant + WHATSAPP_USAGE wallet type", async () => {
    mocks.walletFindUnique.mockResolvedValue(wallet());
    await assertCanAffordMessage("t1");
    expect(mocks.walletFindUnique).toHaveBeenCalledWith({
      where: { tenantId_type: { tenantId: "t1", type: "WHATSAPP_USAGE" } },
    });
  });
});

describe("debitMessage", () => {
  it("no-ops when billing is disabled", async () => {
    process.env.WALLET_BILLING_ENABLED = "false";
    await debitMessage("t1", "wamid.1");
    expect(mocks.adjustWalletIdempotent).not.toHaveBeenCalled();
  });

  it("no-ops without a provider message id — can't be idempotent without one", async () => {
    await debitMessage("t1", "");
    expect(mocks.adjustWalletIdempotent).not.toHaveBeenCalled();
  });

  it("writes an idempotent MESSAGE_DEBIT ledger entry keyed on the provider message id", async () => {
    await debitMessage("t1", "wamid.abc", { actorUserId: "u1" });
    expect(mocks.adjustWalletIdempotent).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        actorUserId: "u1",
        type: "MESSAGE_DEBIT",
        walletType: "WHATSAPP_USAGE",
        direction: "DEBIT",
        amountCredits: 1,
        referenceType: "Message",
        referenceId: "wamid.abc",
        allowNegativeBalance: true,
      }),
    );
  });

  it("never throws even if the ledger write fails — the send already happened", async () => {
    mocks.adjustWalletIdempotent.mockRejectedValue(new Error("db down"));
    await expect(debitMessage("t1", "wamid.err")).resolves.toBeUndefined();
  });

  it("a replay with the same message id is left to the DB's unique-index idempotency (no app-level dedupe check)", async () => {
    await debitMessage("t1", "wamid.dup");
    await debitMessage("t1", "wamid.dup");
    expect(mocks.adjustWalletIdempotent).toHaveBeenCalledTimes(2);
    expect(mocks.adjustWalletIdempotent).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ referenceId: "wamid.dup" }),
    );
    expect(mocks.adjustWalletIdempotent).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ referenceId: "wamid.dup" }),
    );
  });
});
