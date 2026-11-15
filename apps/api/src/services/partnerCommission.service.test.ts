// T-031: partner commissions — computation, eligibility, idempotent
// accrual, and the payout flip.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => {
  class FakePrismaError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  return {
    tenantFindUnique: vi.fn(),
    tenantFindFirst: vi.fn(),
    commissionCreate: vi.fn(),
    commissionGroupBy: vi.fn(),
    commissionFindFirst: vi.fn(),
    commissionFindMany: vi.fn(),
    commissionCount: vi.fn(),
    commissionUpdateMany: vi.fn(),
    transaction: vi.fn(),
    FakePrismaError,
  };
});

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: {
      findUnique: mocks.tenantFindUnique,
      findFirst: mocks.tenantFindFirst,
      findMany: vi.fn().mockResolvedValue([]),
    },
    partnerCommission: {
      create: mocks.commissionCreate,
      groupBy: mocks.commissionGroupBy,
      findFirst: mocks.commissionFindFirst,
      findMany: mocks.commissionFindMany,
      count: mocks.commissionCount,
      updateMany: mocks.commissionUpdateMany,
    },
    $transaction: mocks.transaction,
  },
  Prisma: {
    PrismaClientKnownRequestError: mocks.FakePrismaError,
    TransactionIsolationLevel: { Serializable: "Serializable" },
  },
}));

import {
  computeCommission,
  accruePartnerCommission,
  markPartnerCommissionsPaid,
} from "./partnerCommission.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.commissionCreate.mockResolvedValue({});
  // markPartnerCommissionsPaid runs a serializable interactive transaction;
  // invoke the callback with a tx that delegates to the same mocks.
  mocks.transaction.mockImplementation((fn: unknown) =>
    typeof fn === "function"
      ? (fn as (tx: unknown) => unknown)({
          partnerCommission: {
            findMany: mocks.commissionFindMany,
            updateMany: mocks.commissionUpdateMany,
          },
        })
      : undefined,
  );
});

describe("computeCommission", () => {
  it("floors to the smallest currency unit", () => {
    expect(computeCommission(9999, 10)).toBe(999); // 999.9 → 999
    expect(computeCommission(50000, 12.5)).toBe(6250);
  });

  it("returns 0 for non-positive inputs and caps at 100%", () => {
    expect(computeCommission(0, 10)).toBe(0);
    expect(computeCommission(1000, 0)).toBe(0);
    expect(computeCommission(1000, -5)).toBe(0);
    expect(computeCommission(1000, 250)).toBe(1000); // capped
  });
});

describe("accruePartnerCommission", () => {
  const args = {
    customerTenantId: "cust-1",
    sourceType: "RECHARGE" as const,
    sourceId: "order-1",
    amount: 50000,
    currency: "INR",
  };

  const referred = (referredAt: Date) => ({
    parentTenantId: null,
    parentTenant: null,
    referredAt,
    referredByPartner: { id: "ref-partner", type: "WHITE_LABEL", partnerTier: { referralPercent: 20, referralMonths: 12 } },
  });

  it("pays the referring partner's tier share inside the referral period", async () => {
    mocks.tenantFindUnique.mockResolvedValue(referred(new Date("2026-01-01T00:00:00Z")));
    const result = await accruePartnerCommission({ ...args, paidAt: new Date("2026-06-01T00:00:00Z") });
    expect(result).toMatchObject({ eligible: true, accrued: true, partnerTenantId: "ref-partner", commissionPercent: 20, commissionAmount: 10000 });
  });

  it("pays nothing on a referral once the period has ended", async () => {
    mocks.tenantFindUnique.mockResolvedValue(referred(new Date("2026-01-01T00:00:00Z")));
    expect(await accruePartnerCommission({ ...args, paidAt: new Date("2027-01-01T00:00:00Z") })).toMatchObject({ eligible: false });
    expect(mocks.commissionCreate).not.toHaveBeenCalled();
  });

  it("accrues for a white-label parent with a rate", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      parentTenantId: "partner-1",
      parentTenant: {
        id: "partner-1",
        type: "WHITE_LABEL",
        partnerCommissionPercent: 10,
      },
    });

    const result = await accruePartnerCommission(args);

    expect(result).toMatchObject({
      eligible: true,
      accrued: true,
      partnerTenantId: "partner-1",
      commissionAmount: 5000,
    });
    expect(mocks.commissionCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        partnerTenantId: "partner-1",
        customerTenantId: "cust-1",
        sourceId: "order-1",
        commissionPercent: 10,
        commissionAmount: 5000,
      }),
    });
  });

  it("skips tenants without a white-label parent", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      parentTenantId: null,
      parentTenant: null,
    });
    const result = await accruePartnerCommission(args);
    expect(result).toEqual({ eligible: false, accrued: false });
    expect(mocks.commissionCreate).not.toHaveBeenCalled();
  });

  it("skips partners with a zero rate", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      parentTenantId: "partner-1",
      parentTenant: {
        id: "partner-1",
        type: "WHITE_LABEL",
        partnerCommissionPercent: 0,
      },
    });
    const result = await accruePartnerCommission(args);
    expect(result.accrued).toBe(false);
  });

  it("treats a unique violation as an idempotent replay", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      parentTenantId: "partner-1",
      parentTenant: {
        id: "partner-1",
        type: "WHITE_LABEL",
        partnerCommissionPercent: 10,
      },
    });
    mocks.commissionCreate.mockRejectedValue({ code: "P2002" });

    const result = await accruePartnerCommission(args);
    expect(result).toMatchObject({ eligible: true, accrued: false });
  });
});

describe("markPartnerCommissionsPaid", () => {
  it("flips exactly the snapshotted rows (by id) and reports the payout total", async () => {
    mocks.commissionFindMany.mockResolvedValue([
      { id: "c1", commissionAmount: 5000 },
      { id: "c2", commissionAmount: 2500 },
    ]);
    mocks.commissionUpdateMany.mockResolvedValue({ count: 2 });

    const result = await markPartnerCommissionsPaid({
      partnerTenantId: "partner-1",
      payoutRef: "NEFT-2026-07-001",
      currency: "INR",
    });

    expect(result).toEqual({ count: 2, totalAmount: 7500, currency: "INR" });
    // The snapshot read is currency-scoped...
    expect(mocks.commissionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          partnerTenantId: "partner-1",
          status: "ACCRUED",
          currency: "INR",
        }),
      }),
    );
    // ...and the flip targets exactly those ids (not a re-evaluated where).
    expect(mocks.commissionUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["c1", "c2"] }, status: "ACCRUED" },
      data: expect.objectContaining({
        status: "PAID",
        payoutRef: "NEFT-2026-07-001",
      }),
    });
  });

  it("409s when a commission changed concurrently (count != snapshot)", async () => {
    mocks.commissionFindMany.mockResolvedValue([
      { id: "c1", commissionAmount: 5000 },
      { id: "c2", commissionAmount: 2500 },
    ]);
    mocks.commissionUpdateMany.mockResolvedValue({ count: 1 }); // one slipped away
    await expect(
      markPartnerCommissionsPaid({
        partnerTenantId: "partner-1",
        payoutRef: "NEFT-2026-07-002",
        currency: "INR",
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("rejects an empty payout reference", async () => {
    await expect(
      markPartnerCommissionsPaid({
        partnerTenantId: "p",
        payoutRef: "  ",
        currency: "INR",
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("rejects a missing currency", async () => {
    await expect(
      markPartnerCommissionsPaid({
        partnerTenantId: "p",
        payoutRef: "NEFT-1",
        currency: "  ",
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
