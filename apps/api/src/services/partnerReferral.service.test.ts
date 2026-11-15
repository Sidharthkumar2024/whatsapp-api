import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ tenantFindFirst: vi.fn(), tenantUpdateMany: vi.fn(), tenantFindUnique: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  prisma: { tenant: { findFirst: m.tenantFindFirst, updateMany: m.tenantUpdateMany, findUnique: m.tenantFindUnique } },
}));

import { attachReferral, ensureReferralCode, newReferralCode, REFERRAL_CODE_PATTERN, referralShare } from "./partnerReferral.service";

beforeEach(() => {
  vi.clearAllMocks();
  m.tenantUpdateMany.mockResolvedValue({ count: 1 });
});

describe("referral codes", () => {
  it("are 8 characters without look-alike letters", () => {
    for (let i = 0; i < 50; i++) expect(newReferralCode()).toMatch(REFERRAL_CODE_PATTERN);
    expect(newReferralCode(Buffer.alloc(8, 0))).toBe("AAAAAAAA");
  });

  it("is created once and reused", async () => {
    m.tenantFindFirst.mockResolvedValue({ id: "p1", referralCode: "ABCDEFGH", partnerTier: null });
    expect(await ensureReferralCode("p1")).toBe("ABCDEFGH");
    expect(m.tenantUpdateMany).not.toHaveBeenCalled();
  });

  it("retries on a code collision", async () => {
    m.tenantFindFirst.mockResolvedValue({ id: "p1", referralCode: null, partnerTier: null });
    m.tenantUpdateMany.mockRejectedValueOnce(Object.assign(new Error("dup"), { code: "P2002" })).mockResolvedValueOnce({ count: 1 });
    expect(await ensureReferralCode("p1")).toMatch(REFERRAL_CODE_PATTERN);
    expect(m.tenantUpdateMany).toHaveBeenCalledTimes(2);
    expect(m.tenantUpdateMany.mock.calls[0][0].where).toEqual({ id: "p1", referralCode: null });
  });
});

describe("referralShare", () => {
  const referredAt = new Date("2026-01-15T00:00:00Z");
  it("applies only between sign-up and the end of the referral months", () => {
    expect(referralShare({ referredAt, paidAt: new Date("2026-03-01T00:00:00Z"), referralPercent: 20, referralMonths: 12 })).toBe(20);
    expect(referralShare({ referredAt, paidAt: new Date("2027-01-15T00:00:00Z"), referralPercent: 20, referralMonths: 12 })).toBe(0);
    expect(referralShare({ referredAt, paidAt: new Date("2026-01-01T00:00:00Z"), referralPercent: 20, referralMonths: 12 })).toBe(0);
    expect(referralShare({ referredAt: null, paidAt: new Date(), referralPercent: 20, referralMonths: 12 })).toBe(0);
    expect(referralShare({ referredAt, paidAt: new Date("2026-03-01T00:00:00Z"), referralPercent: 0, referralMonths: 12 })).toBe(0);
  });
});

describe("attachReferral", () => {
  it("tags only an untagged direct customer of an active partner with a referral share", async () => {
    m.tenantFindFirst.mockResolvedValue({ id: "p1", partnerTier: { referralPercent: 20 } });
    expect(await attachReferral("c1", " abcdefgh ")).toBe(true);
    expect(m.tenantFindFirst.mock.calls[0][0].where).toEqual({ referralCode: "ABCDEFGH", type: "WHITE_LABEL", status: "ACTIVE" });
    expect(m.tenantUpdateMany.mock.calls[0][0].where).toEqual({
      id: "c1", type: { in: ["DIRECT", "BUSINESS"] }, parentTenantId: null, referredByPartnerId: null,
    });
  });

  it("ignores malformed codes, unknown partners and tiers without a share", async () => {
    expect(await attachReferral("c1", "bad")).toBe(false);
    expect(m.tenantFindFirst).not.toHaveBeenCalled();
    m.tenantFindFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "p1", partnerTier: { referralPercent: 0 } });
    expect(await attachReferral("c1", "ABCDEFGH")).toBe(false);
    expect(await attachReferral("c1", "ABCDEFGH")).toBe(false);
    expect(m.tenantUpdateMany).not.toHaveBeenCalled();
  });
});
