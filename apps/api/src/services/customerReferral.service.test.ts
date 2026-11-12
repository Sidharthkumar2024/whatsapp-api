import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tenantFindFirst: vi.fn(), tenantFindUnique: vi.fn(), tenantUpdateMany: vi.fn(),
  crCreate: vi.fn(), crFindMany: vi.fn(), crUpdateMany: vi.fn(), transaction: vi.fn(), applyEntry: vi.fn(),
}));
vi.mock("@nexaflow/db", async () => {
  const actual = await vi.importActual<typeof import("@nexaflow/db")>("@nexaflow/db");
  const tx = { customerReferralCommission: { findMany: m.crFindMany, updateMany: m.crUpdateMany } };
  return {
    Prisma: actual.Prisma,
    prisma: {
      tenant: { findFirst: m.tenantFindFirst, findUnique: m.tenantFindUnique, updateMany: m.tenantUpdateMany },
      customerReferralCommission: { create: m.crCreate, updateMany: m.crUpdateMany, findUnique: vi.fn() },
      $transaction: (fn: (t: typeof tx) => unknown) => fn(tx),
    },
  };
});
vi.mock("./wallet.service", () => ({ applyWalletEntryInTransaction: m.applyEntry }));

import { Prisma } from "@nexaflow/db";
import { accrueCustomerReferral, attachCustomerReferral, customerReferralConfig, maskBusinessName, payReferrer, referralCommission, voidReferralCommission } from "./customerReferral.service";

const NOW = new Date("2026-11-13T10:00:00Z");
beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.CUSTOMER_REFERRAL_PERCENT;
  delete process.env.CUSTOMER_REFERRAL_MONTHS;
});

describe("rules", () => {
  it("defaults to 10% for 12 months and clamps bad settings", () => {
    expect(customerReferralConfig({})).toEqual({ percent: 10, months: 12 });
    expect(customerReferralConfig({ CUSTOMER_REFERRAL_PERCENT: "0" })).toMatchObject({ percent: 0 });
    expect(customerReferralConfig({ CUSTOMER_REFERRAL_PERCENT: "90", CUSTOMER_REFERRAL_MONTHS: "abc" })).toEqual({ percent: 50, months: 12 });
  });
  it("floors the commission", () => {
    expect(referralCommission(99_999, 10)).toBe(9_999);
    expect(referralCommission(0, 10)).toBe(0);
  });
  it("masks referred business names", () => {
    expect(maskBusinessName("Asha Dental Clinic")).toBe("As•• D••••• C•••••");
    expect(maskBusinessName("Om")).toBe("Om•");
  });
});

describe("attachCustomerReferral", () => {
  it("tags a new direct business with the referrer", async () => {
    m.tenantFindFirst.mockResolvedValue({ id: "ref1" });
    m.tenantUpdateMany.mockResolvedValue({ count: 1 });
    expect(await attachCustomerReferral("new1", "abcd2345", NOW)).toBe(true);
    expect(m.tenantFindFirst.mock.calls[0][0].where).toMatchObject({ referralCode: "ABCD2345", status: "ACTIVE", parentTenantId: null });
    expect(m.tenantUpdateMany.mock.calls[0][0]).toEqual({
      where: { id: "new1", type: { in: ["DIRECT", "BUSINESS"] }, parentTenantId: null, referredByPartnerId: null, referredByCustomerId: null },
      data: { referredByCustomerId: "ref1", referredByCustomerAt: NOW },
    });
  });
  it("ignores bad codes, self-referral and switched-off referrals", async () => {
    expect(await attachCustomerReferral("new1", "nope")).toBe(false);
    m.tenantFindFirst.mockResolvedValue({ id: "new1" });
    expect(await attachCustomerReferral("new1", "ABCD2345")).toBe(false);
    process.env.CUSTOMER_REFERRAL_PERCENT = "0";
    expect(await attachCustomerReferral("new1", "ABCD2345")).toBe(false);
    expect(m.tenantUpdateMany).not.toHaveBeenCalled();
  });
});

describe("accrueCustomerReferral", () => {
  const referred = (at: string) => ({ referredByCustomerId: "ref1", referredByCustomerAt: new Date(at), parentTenantId: null });
  it("earns 10% on a payment inside the window", async () => {
    m.tenantFindUnique.mockResolvedValueOnce(referred("2026-06-01T00:00:00Z")).mockResolvedValueOnce({ id: "ref1", status: "ACTIVE" });
    expect(await accrueCustomerReferral({ customerTenantId: "c1", sourceType: "RECHARGE", sourceId: "po1", amount: 250_000, currency: "inr", paidAt: NOW })).toEqual({ accrued: true, commissionAmount: 25_000 });
    expect(m.crCreate.mock.calls[0][0].data).toEqual({
      referrerTenantId: "ref1", referredTenantId: "c1", sourceType: "RECHARGE", sourceId: "po1", amount: 250_000, currency: "INR", commissionPercent: 10, commissionAmount: 25_000,
    });
  });
  it("earns nothing after 12 months or for an inactive referrer", async () => {
    m.tenantFindUnique.mockResolvedValueOnce(referred("2025-10-01T00:00:00Z")).mockResolvedValueOnce({ id: "ref1", status: "ACTIVE" });
    expect((await accrueCustomerReferral({ customerTenantId: "c1", sourceType: "RECHARGE", sourceId: "po1", amount: 1000, currency: "INR", paidAt: NOW })).accrued).toBe(false);
    m.tenantFindUnique.mockResolvedValueOnce(referred("2026-06-01T00:00:00Z")).mockResolvedValueOnce({ id: "ref1", status: "SUSPENDED" });
    expect((await accrueCustomerReferral({ customerTenantId: "c1", sourceType: "RECHARGE", sourceId: "po1", amount: 1000, currency: "INR", paidAt: NOW })).accrued).toBe(false);
    expect(m.crCreate).not.toHaveBeenCalled();
  });
  it("records a payment once even if the webhook repeats", async () => {
    m.tenantFindUnique.mockResolvedValueOnce(referred("2026-06-01T00:00:00Z")).mockResolvedValueOnce({ id: "ref1", status: "ACTIVE" });
    m.crCreate.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" }));
    expect(await accrueCustomerReferral({ customerTenantId: "c1", sourceType: "RECHARGE", sourceId: "po1", amount: 1000, currency: "INR", paidAt: NOW })).toEqual({ accrued: false, commissionAmount: 100 });
  });
});

describe("payReferrer", () => {
  const due = [{ id: "e1", commissionAmount: 2500 }, { id: "e2", commissionAmount: 1000 }];
  it("credits the wallet with the total and marks every earning paid, in one transaction", async () => {
    m.crFindMany.mockResolvedValue(due);
    m.crUpdateMany.mockResolvedValue({ count: 2 });
    m.applyEntry.mockResolvedValue({ transaction: { id: "wt1" } });
    const out = await payReferrer({ referrerTenantId: "ref1", currency: "inr", method: "WALLET_CREDIT", actorUserId: "admin1" });
    expect(out).toMatchObject({ paid: 2, total: 3500, walletTransactionId: "wt1" });
    expect(m.crFindMany.mock.calls[0][0].where).toEqual({ referrerTenantId: "ref1", currency: "INR", status: "ACCRUED" });
    expect(m.crUpdateMany.mock.calls[0][0].where).toEqual({ id: { in: ["e1", "e2"] }, status: "ACCRUED" });
    expect(m.applyEntry.mock.calls[0][1]).toMatchObject({ tenantId: "ref1", type: "REFERRAL_PAYOUT", direction: "CREDIT", amountCredits: 3500, referenceType: "REFERRAL_PAYOUT" });
  });
  it("fails without crediting when another payout claimed some earnings first", async () => {
    m.crFindMany.mockResolvedValue(due);
    m.crUpdateMany.mockResolvedValue({ count: 1 });
    await expect(payReferrer({ referrerTenantId: "ref1", currency: "INR", method: "WALLET_CREDIT", actorUserId: "a" })).rejects.toMatchObject({ statusCode: 409 });
    expect(m.applyEntry).not.toHaveBeenCalled();
  });
  it("only credits wallets for INR and needs a reference for bank payouts", async () => {
    await expect(payReferrer({ referrerTenantId: "ref1", currency: "USD", method: "WALLET_CREDIT", actorUserId: "a" })).rejects.toThrow(/only for INR/);
    await expect(payReferrer({ referrerTenantId: "ref1", currency: "USD", method: "BANK", actorUserId: "a" })).rejects.toThrow(/reference/);
    m.crFindMany.mockResolvedValue([]);
    await expect(payReferrer({ referrerTenantId: "ref1", currency: "INR", method: "BANK", payoutRef: "UTR1", actorUserId: "a" })).rejects.toThrow(/Nothing to pay/);
    expect(m.applyEntry).not.toHaveBeenCalled();
  });
  it("records a bank payout without touching the wallet", async () => {
    m.crFindMany.mockResolvedValue(due);
    m.crUpdateMany.mockResolvedValue({ count: 2 });
    const out = await payReferrer({ referrerTenantId: "ref1", currency: "USD", method: "BANK", payoutRef: " UTR123 ", actorUserId: "a" });
    expect(out).toMatchObject({ paid: 2, payoutRef: "UTR123", walletTransactionId: null });
    expect(m.applyEntry).not.toHaveBeenCalled();
  });
});

describe("voidReferralCommission", () => {
  it("only cancels unpaid earnings", async () => {
    m.crUpdateMany.mockResolvedValueOnce({ count: 0 });
    await expect(voidReferralCommission("e1", "refunded")).rejects.toThrow(/unpaid/);
    expect(m.crUpdateMany.mock.calls[0][0].where).toEqual({ id: "e1", status: "ACCRUED" });
  });
});
