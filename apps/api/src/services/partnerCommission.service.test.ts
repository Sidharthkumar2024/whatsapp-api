// T-031: partner commissions — computation, eligibility, idempotent
// accrual, and the payout flip.

import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  tenantFindFirst: vi.fn(),
  commissionCreate: vi.fn(),
  commissionGroupBy: vi.fn(),
  commissionFindFirst: vi.fn(),
  commissionFindMany: vi.fn(),
  commissionCount: vi.fn(),
  commissionUpdateMany: vi.fn(),
  transaction: vi.fn(),
}));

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
}));

import {
  computeCommission,
  accruePartnerCommission,
  markPartnerCommissionsPaid,
} from "./partnerCommission.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.commissionCreate.mockResolvedValue({});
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
  it("flips accrued rows and reports the payout total", async () => {
    mocks.commissionFindMany.mockResolvedValue([
      { commissionAmount: 5000 },
      { commissionAmount: 2500 },
    ]);
    mocks.commissionUpdateMany.mockResolvedValue({ count: 2 });

    const result = await markPartnerCommissionsPaid({
      partnerTenantId: "partner-1",
      payoutRef: "NEFT-2026-07-001",
    });

    expect(result).toEqual({ count: 2, totalAmount: 7500 });
    expect(mocks.commissionUpdateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        partnerTenantId: "partner-1",
        status: "ACCRUED",
      }),
      data: expect.objectContaining({
        status: "PAID",
        payoutRef: "NEFT-2026-07-001",
      }),
    });
  });

  it("rejects an empty payout reference", async () => {
    await expect(
      markPartnerCommissionsPaid({ partnerTenantId: "p", payoutRef: "  " }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});
