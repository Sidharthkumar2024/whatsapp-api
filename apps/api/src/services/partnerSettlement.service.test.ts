import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class FakePrismaError extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  }
  return {
    settlementFindUnique: vi.fn(),
    settlementFindFirst: vi.fn(),
    settlementFindMany: vi.fn(),
    settlementCreate: vi.fn(),
    settlementUpdate: vi.fn(),
    settlementUpdateMany: vi.fn(),
    tenantFindFirst: vi.fn(),
    taxFindUnique: vi.fn(),
    taxUpsert: vi.fn(),
    taxUpdate: vi.fn(),
    commissionFindMany: vi.fn(),
    commissionUpdateMany: vi.fn(),
    transaction: vi.fn(),
    FakePrismaError,
  };
});

vi.mock("@nexaflow/db", () => ({
  prisma: {
    partnerSettlement: {
      findUnique: mocks.settlementFindUnique,
      findFirst: mocks.settlementFindFirst,
      findMany: mocks.settlementFindMany,
      create: mocks.settlementCreate,
      update: mocks.settlementUpdate,
      updateMany: mocks.settlementUpdateMany,
    },
    tenant: { findFirst: mocks.tenantFindFirst },
    partnerTaxProfile: {
      findUnique: mocks.taxFindUnique,
      upsert: mocks.taxUpsert,
      update: mocks.taxUpdate,
    },
    partnerCommission: {
      findMany: mocks.commissionFindMany,
      updateMany: mocks.commissionUpdateMany,
    },
    $transaction: mocks.transaction,
  },
  Prisma: {
    JsonNull: "JSON_NULL",
    PrismaClientKnownRequestError: mocks.FakePrismaError,
    TransactionIsolationLevel: { Serializable: "Serializable" },
  },
  PartnerSettlementStatus: {
    DRAFT: "DRAFT",
    APPROVED: "APPROVED",
    PROCESSING: "PROCESSING",
    PAID: "PAID",
    RECONCILED: "RECONCILED",
    FAILED: "FAILED",
    CANCELLED: "CANCELLED",
  },
}));

import { PartnerSettlementStatus } from "@nexaflow/db";
import {
  calculateSettlementAmounts,
  createPartnerSettlement,
  dispatchPartnerSettlement,
  recordPartnerSettlementPaid,
  reconcilePartnerSettlement,
  signPartnerPayoutPayload,
  verifyPartnerPayoutSignature,
} from "./partnerSettlement.service";

const START = new Date("2026-07-01T00:00:00.000Z");
const END = new Date("2026-08-01T00:00:00.000Z");

function settlement(overrides: Record<string, unknown> = {}) {
  return {
    id: "settlement_1",
    partnerTenantId: "partner_1",
    idempotencyKey: "partner_1:2026-07",
    periodStart: START,
    periodEnd: END,
    currency: "INR",
    grossAmount: 10_000,
    withholdingRate: 10,
    taxWithheldAmount: 1_000,
    netAmount: 9_000,
    commissionCount: 2,
    status: "DRAFT",
    payoutProvider: "MANUAL",
    payoutRef: null,
    paidAmount: null,
    discrepancyAmount: null,
    failureReason: null,
    reconciliationNote: null,
    taxDocumentNumber: "NFX-TDS-202607-ABC",
    taxDocument: {},
    createdById: "owner",
    approvedById: null,
    approvedAt: null,
    processingAt: null,
    paidAt: null,
    reconciledById: null,
    reconciledAt: null,
    cancelledAt: null,
    createdAt: END,
    updatedAt: END,
    partnerTenant: { id: "partner_1", name: "Partner One" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.PARTNER_PAYOUT_WEBHOOK_URL;
  delete process.env.PARTNER_PAYOUT_WEBHOOK_SECRET;
  mocks.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn({
      partnerSettlement: {
        findUnique: mocks.settlementFindUnique,
        create: mocks.settlementCreate,
        update: mocks.settlementUpdate,
      },
      tenant: { findFirst: mocks.tenantFindFirst },
      partnerTaxProfile: { findUnique: mocks.taxFindUnique },
      partnerCommission: {
        findMany: mocks.commissionFindMany,
        updateMany: mocks.commissionUpdateMany,
      },
    }),
  );
});

describe("calculateSettlementAmounts", () => {
  it("uses integer minor units and floors withholding", () => {
    expect(calculateSettlementAmounts(10_001, 10)).toEqual({
      taxWithheldAmount: 1_000,
      netAmount: 9_001,
    });
  });

  it("rejects invalid rates", () => {
    expect(() => calculateSettlementAmounts(100, 101)).toThrow(/between 0 and 100/i);
  });
});

describe("payout callback signatures", () => {
  it("uses a timestamped HMAC and rejects replay outside the five-minute window", () => {
    process.env.PARTNER_PAYOUT_WEBHOOK_URL = "http://localhost:9999/payout";
    process.env.PARTNER_PAYOUT_WEBHOOK_SECRET = "test-payout-signing-secret";
    const timestamp = "1787880000";
    const rawBody = '{"settlementId":"settlement_1","status":"PAID"}';
    const signature = signPartnerPayoutPayload(timestamp, rawBody, "test-payout-signing-secret");
    expect(verifyPartnerPayoutSignature({
      timestamp,
      signature,
      rawBody,
      nowMs: Number(timestamp) * 1000 + 60_000,
    })).toBe(true);
    expect(verifyPartnerPayoutSignature({
      timestamp,
      signature,
      rawBody,
      nowMs: Number(timestamp) * 1000 + 600_000,
    })).toBe(false);
    delete process.env.PARTNER_PAYOUT_WEBHOOK_URL;
    delete process.env.PARTNER_PAYOUT_WEBHOOK_SECRET;
  });
});

describe("settlement lifecycle", () => {
  it("keeps an approved settlement retryable when payout orchestration is not configured", async () => {
    mocks.settlementFindUnique.mockResolvedValue(
      settlement({ status: PartnerSettlementStatus.APPROVED }),
    );

    await expect(
      dispatchPartnerSettlement({ id: "settlement_1", payoutProvider: "BANK" }),
    ).rejects.toThrow(/not configured/i);

    expect(mocks.settlementUpdateMany).not.toHaveBeenCalled();
  });

  it("reserves the exact commission snapshot in a serializable draft", async () => {
    mocks.settlementFindUnique.mockResolvedValue(null);
    mocks.tenantFindFirst.mockResolvedValue({ id: "partner_1", name: "Partner One" });
    mocks.taxFindUnique.mockResolvedValue({
      status: "VERIFIED",
      withholdingRate: 10,
      legalName: "Partner One Pvt Ltd",
      country: "IN",
      taxId: null,
      gstin: "GST123",
      pan: "PAN123",
    });
    mocks.commissionFindMany.mockResolvedValue([
      { id: "commission_1", commissionAmount: 4_000 },
      { id: "commission_2", commissionAmount: 6_000 },
    ]);
    mocks.settlementCreate.mockResolvedValue(settlement());
    mocks.commissionUpdateMany.mockResolvedValue({ count: 2 });

    const result = await createPartnerSettlement({
      partnerTenantId: "partner_1",
      periodStart: START,
      periodEnd: END,
      currency: "INR",
      idempotencyKey: "partner_1:2026-07",
      actorUserId: "owner",
    });

    expect(result).toMatchObject({ grossAmount: 10_000, netAmount: 9_000, commissionCount: 2 });
    expect(mocks.commissionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: "RESERVED", settlementId: "settlement_1" },
      }),
    );
    expect(mocks.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ isolationLevel: "Serializable" }),
    );
  });

  it("marks all reserved rows paid and snapshots any discrepancy", async () => {
    mocks.settlementFindUnique.mockResolvedValue(
      settlement({ status: PartnerSettlementStatus.PROCESSING }),
    );
    mocks.commissionUpdateMany.mockResolvedValue({ count: 2 });
    mocks.settlementUpdate.mockResolvedValue(
      settlement({
        status: PartnerSettlementStatus.PAID,
        payoutRef: "UTR123",
        paidAmount: 8_990,
        discrepancyAmount: -10,
        paidAt: END,
      }),
    );
    const result = await recordPartnerSettlementPaid({
      id: "settlement_1",
      payoutRef: "UTR123",
      paidAmount: 8_990,
    });
    expect(result).toMatchObject({ status: "PAID", discrepancyAmount: -10 });
    expect(mocks.commissionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "PAID", payoutRef: "UTR123" }) }),
    );
  });

  it("requires a sign-off note when paid and expected amounts differ", async () => {
    mocks.settlementFindUnique.mockResolvedValue(
      settlement({ status: "PAID", paidAmount: 8_990, discrepancyAmount: -10 }),
    );
    await expect(
      reconcilePartnerSettlement({ id: "settlement_1", actorUserId: "finance" }),
    ).rejects.toThrow(/note is required/i);
  });
});
