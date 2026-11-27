import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), wallet: vi.fn() }));
vi.mock("./wallet.service", () => ({ applyWalletEntryInTransaction: mocks.wallet }));
vi.mock("@nexaflow/db", async (original) => ({
  ...await original<typeof import("@nexaflow/db")>(),
  prisma: { $transaction: mocks.transaction },
}));
beforeEach(() => vi.resetAllMocks());

import { FEE_GRACE_DAYS, payTierFee, tierFeeStatus } from "./partnerProgram.service";

const tier = { feePaise: 1_999_900, termMonths: 12 };
const now = new Date("2026-11-12T00:00:00Z");
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);

describe("tierFeeStatus", () => {
  it("has nothing due for free tiers", () => {
    expect(tierFeeStatus({ feePaise: 0, termMonths: 12 }, null, now)).toMatchObject({ overdue: false, canPay: false });
    expect(tierFeeStatus(null, null, now)).toMatchObject({ overdue: false, canPay: false });
  });

  it("gives a new paid tier a grace period before the first fee", () => {
    expect(tierFeeStatus(tier, null, now, days(-(FEE_GRACE_DAYS - 1)))).toMatchObject({ overdue: false, canPay: true });
    expect(tierFeeStatus(tier, null, now, days(-FEE_GRACE_DAYS))).toMatchObject({ overdue: true, canPay: true });
  });

  it("lets a paid partner renew only in the last 30 days, extending from the paid date", () => {
    expect(tierFeeStatus(tier, days(60), now)).toMatchObject({ overdue: false, canPay: false });
    const early = tierFeeStatus(tier, days(20), now);
    expect(early).toMatchObject({ overdue: false, canPay: true });
    expect(early.nextPaidUntil!.toISOString()).toBe("2027-12-02T00:00:00.000Z");
  });

  it("restarts the term from today once it has lapsed", () => {
    const lapsed = tierFeeStatus(tier, days(-10), now);
    expect(lapsed).toMatchObject({ overdue: true, canPay: true });
    expect(lapsed.nextPaidUntil!.toISOString()).toBe("2027-11-12T00:00:00.000Z");
  });
});


it("requires a self-registered White-label term immediately without changing legacy grace", () => {
  expect(tierFeeStatus(tier, null, now, days(-1), true)).toMatchObject({
    overdue: true, canPay: true, firstPaymentRequired: true,
  });
  expect(tierFeeStatus(tier, null, now, days(-1))).toMatchObject({ overdue: false, firstPaymentRequired: false });
  expect(tierFeeStatus(tier, days(60), now, days(-1), true)).toMatchObject({ overdue: false, firstPaymentRequired: false });
});

it("unlocks the first term only with the atomic wallet debit and paid-until update", async () => {
  const partner = {
    id: "partner-1", partnerTier: { ...tier, id: "tier-1", name: "White-label" },
    partnerTierPaidUntil: null, partnerTierSince: days(-1), partnerFirstTermPaymentRequired: true,
  };
  const tx = { tenant: { findFirst: vi.fn().mockResolvedValue(partner), update: vi.fn() } };
  mocks.transaction.mockImplementation(async work => work(tx));
  mocks.wallet.mockResolvedValue({ transaction: { id: "ledger-1" } });
  const paidUntil = new Date("2027-11-12T00:00:00Z");
  expect(await payTierFee(partner.id, "owner-1", now)).toEqual({ paidUntil, chargedPaise: tier.feePaise, walletTransactionId: "ledger-1" });
  expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
  expect(mocks.wallet).toHaveBeenCalledWith(tx, expect.objectContaining({ tenantId: partner.id, amountCredits: tier.feePaise }));
  expect(tx.tenant.update).toHaveBeenCalledWith({ where: { id: partner.id }, data: { partnerTierPaidUntil: paidUntil } });
  expect(tierFeeStatus(tier, paidUntil, now, partner.partnerTierSince, true).firstPaymentRequired).toBe(false);
});

it("does not mark the first term paid if the partner wallet rejects the debit", async () => {
  const tx = { tenant: { findFirst: vi.fn().mockResolvedValue({
    id: "partner-1", partnerTier: { ...tier, id: "tier-1", name: "White-label" },
    partnerTierPaidUntil: null, partnerTierSince: now, partnerFirstTermPaymentRequired: true,
  }), update: vi.fn() } };
  mocks.transaction.mockImplementation(async work => work(tx));
  mocks.wallet.mockRejectedValue(new Error("Insufficient partner credit"));
  await expect(payTierFee("partner-1", "owner-1", now)).rejects.toThrow("Insufficient partner credit");
  expect(tx.tenant.update).not.toHaveBeenCalled();
});

describe("partner tier fee quote", () => {
  const quote = { tierId: "tier-1", amountPaise: tier.feePaise, termMonths: 12, paidUntil: null as Date | null };

  it.each([
    { tierId: "old-tier" },
    { amountPaise: tier.feePaise - 100 },
    { termMonths: 24 },
    { paidUntil: days(1) },
  ])("rejects stale terms before debiting the wallet: %j", async (change) => {
    const tx = { tenant: { findFirst: vi.fn().mockResolvedValue({
      id: "partner-1", partnerTier: { ...tier, id: "tier-1", isActive: true }, partnerTierPaidUntil: null,
    }), update: vi.fn() } };
    mocks.transaction.mockImplementation(async work => work(tx));
    await expect(payTierFee("partner-1", "owner-1", now, { ...quote, ...change })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.wallet).not.toHaveBeenCalled();
    expect(tx.tenant.update).not.toHaveBeenCalled();
  });

  it("does not charge an inactive tier even if the quote matches", async () => {
    const tx = { tenant: { findFirst: vi.fn().mockResolvedValue({
      id: "partner-1", partnerTier: { ...tier, id: "tier-1", isActive: false }, partnerTierPaidUntil: null,
    }), update: vi.fn() } };
    mocks.transaction.mockImplementation(async work => work(tx));
    await expect(payTierFee("partner-1", "owner-1", now, quote)).rejects.toThrow("inactive");
    expect(mocks.wallet).not.toHaveBeenCalled();
  });
});
