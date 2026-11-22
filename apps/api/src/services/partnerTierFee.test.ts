import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ transaction: vi.fn(), applyWalletEntry: vi.fn() }));
vi.mock("./wallet.service", () => ({ applyWalletEntryInTransaction: mocks.applyWalletEntry }));
vi.mock("@nexaflow/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@nexaflow/db")>()),
  prisma: { $transaction: mocks.transaction },
}));

import { FEE_GRACE_DAYS, payTierFee, tierFeeStatus } from "./partnerProgram.service";

const tier = { feePaise: 1_999_900, termMonths: 12 };
const now = new Date("2026-11-12T00:00:00Z");
const days = (n: number) => new Date(now.getTime() + n * 86_400_000);

beforeEach(() => vi.resetAllMocks());

describe("tierFeeStatus", () => {
  it("has nothing due for free tiers", () => {
    expect(tierFeeStatus({ feePaise: 0, termMonths: 12 }, null, now)).toMatchObject({ overdue: false, canPay: false });
    expect(tierFeeStatus(null, null, now)).toMatchObject({ overdue: false, canPay: false });
  });

  it("gives a new paid tier a grace period before the first fee", () => {
    expect(tierFeeStatus(tier, null, now, days(-(FEE_GRACE_DAYS - 1)))).toMatchObject({ overdue: false, canPay: true });
    expect(tierFeeStatus(tier, null, now, days(-FEE_GRACE_DAYS))).toMatchObject({ overdue: true, canPay: true });
  });

  it("requires payment immediately for a self-registered White-label plan while leaving the fee payable", () => {
    expect(tierFeeStatus(tier, null, now, days(-1), true)).toMatchObject({
      dueBy: days(-1), overdue: true, canPay: true, firstPaymentRequired: true,
    });
    expect(tierFeeStatus(tier, days(60), now, days(-1), true)).toMatchObject({
      overdue: false, canPay: false, firstPaymentRequired: false,
    });
    expect(tierFeeStatus(tier, days(-1), now, days(-60), true)).toMatchObject({
      overdue: true, canPay: true, firstPaymentRequired: false,
    });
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

it.each([
  { paidFrom: days(20), previousPaidUntil: days(20), firstPaidTerm: false },
  { paidFrom: now, previousPaidUntil: null, firstPaidTerm: true },
])("keeps the Partner plan receipt and flags the first term as $firstPaidTerm", async ({ paidFrom, previousPaidUntil, firstPaidTerm }) => {
  const partner = {
    id: "partner-1",
    partnerTier: { ...tier, id: "tier-1", name: "White label", isActive: true },
    partnerTierPaidUntil: previousPaidUntil,
    partnerTierSince: days(-300),
    partnerFirstTermPaymentRequired: firstPaidTerm,
  };
  const tx = {
    tenant: { findFirst: vi.fn().mockResolvedValue(partner), update: vi.fn() },
  };
  mocks.transaction.mockImplementation(async (callback) => callback(tx));
  mocks.applyWalletEntry.mockResolvedValue({ transaction: { id: "ledger-1" } });

  const paidUntil = new Date(firstPaidTerm ? "2027-11-12T00:00:00.000Z" : "2027-12-02T00:00:00.000Z");
  expect(await payTierFee(partner.id, "owner-1", now)).toEqual({
    receipt: { paidUntil, chargedPaise: tier.feePaise, walletTransactionId: "ledger-1" }, firstPaidTerm,
  });
  expect(mocks.applyWalletEntry).toHaveBeenCalledWith(tx, expect.objectContaining({
    tenantId: partner.id,
    referenceType: "partner_tier_fee",
    referenceId: `${partner.id}:${paidUntil.toISOString()}`,
    metadata: { tierId: "tier-1", paidFrom: paidFrom.toISOString(), paidUntil: paidUntil.toISOString() },
  }));
  expect(tx.tenant.update).toHaveBeenCalledWith({ where: { id: partner.id }, data: { partnerTierPaidUntil: paidUntil } });
});

describe("confirmed Partner plan terms", () => {
  const previousPaidUntil = days(20);
  const confirmed = { tierId: "tier-1", amountPaise: tier.feePaise, termMonths: tier.termMonths, paidUntil: previousPaidUntil };
  const partner = {
    id: "partner-1", partnerTier: { ...tier, id: confirmed.tierId, name: "White label", isActive: true },
    partnerTierPaidUntil: previousPaidUntil, partnerTierSince: days(-300),
  };
  const setup = (record: typeof partner) => {
    const tx = { tenant: { findFirst: vi.fn().mockResolvedValue(record), update: vi.fn() } };
    mocks.transaction.mockImplementation(async work => work(tx));
    return tx;
  };

  it("charges the exact amount and keeps the existing receipt when the quote matches", async () => {
    const tx = setup(partner);
    mocks.applyWalletEntry.mockResolvedValue({ transaction: { id: "ledger-1" } });
    const result = await payTierFee(partner.id, "owner-1", now, confirmed);
    expect(result).toMatchObject({ receipt: { chargedPaise: confirmed.amountPaise, walletTransactionId: "ledger-1" }, firstPaidTerm: false });
    expect(mocks.transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: "Serializable" });
    expect(mocks.applyWalletEntry).toHaveBeenCalledTimes(1);
    expect(mocks.applyWalletEntry).toHaveBeenCalledWith(tx, expect.objectContaining({ amountCredits: confirmed.amountPaise }));
  });

  it.each([
    { tierId: "old-tier" }, { amountPaise: tier.feePaise - 1 }, { termMonths: tier.termMonths - 1 }, { paidUntil: null },
  ])("does not debit the wallet when a confirmed field changed: %j", async (oldTerms) => {
    const tx = setup(partner);
    await expect(payTierFee(partner.id, "owner-1", now, { ...confirmed, ...oldTerms })).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.applyWalletEntry).not.toHaveBeenCalled();
    expect(tx.tenant.update).not.toHaveBeenCalled();
  });

  it.each([undefined, confirmed])("blocks a deactivated tier whether or not a quote was supplied", async (expected) => {
    const tx = setup({ ...partner, partnerTier: { ...partner.partnerTier, isActive: false } });
    await expect(payTierFee(partner.id, "owner-1", now, expected)).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.applyWalletEntry).not.toHaveBeenCalled();
    expect(tx.tenant.update).not.toHaveBeenCalled();
  });
});
