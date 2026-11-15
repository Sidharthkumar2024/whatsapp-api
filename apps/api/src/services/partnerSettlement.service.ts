import crypto from "node:crypto";
import {
  prisma,
  Prisma,
  PartnerSettlementStatus,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getApiUrl } from "./platformSettings.service";

const PAYOUT_CALLBACK_WINDOW_SECONDS = 300;
// Upper bound on commissions swept into a single settlement. We fetch one more
// than this so an overflow can be DETECTED and refused rather than silently
// producing an understated settlement + tax document.
const SETTLEMENT_COMMISSION_CAP = 25_000;

function payoutWebhookConfig() {
  const url = process.env.PARTNER_PAYOUT_WEBHOOK_URL?.trim();
  const secret = process.env.PARTNER_PAYOUT_WEBHOOK_SECRET?.trim();
  if (!url || !secret || secret.length < 16) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Partner payout orchestrator is not configured.",
    );
  }
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && process.env.NODE_ENV === "production") {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Partner payout webhook must use HTTPS.");
  }
  return { url: parsed.toString(), secret };
}

export function signPartnerPayoutPayload(
  timestamp: string,
  rawBody: string,
  secret: string,
) {
  return crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function verifyPartnerPayoutSignature(args: {
  timestamp: string | undefined;
  signature: string | undefined;
  rawBody: string;
  nowMs?: number;
}) {
  if (!args.timestamp || !args.signature || !/^\d{10}$/.test(args.timestamp)) return false;
  const age = Math.abs((args.nowMs ?? Date.now()) - Number(args.timestamp) * 1000);
  if (age > PAYOUT_CALLBACK_WINDOW_SECONDS * 1000) return false;
  let secret: string;
  try {
    secret = payoutWebhookConfig().secret;
  } catch {
    return false;
  }
  const expected = signPartnerPayoutPayload(args.timestamp, args.rawBody, secret);
  const actualBuffer = Buffer.from(args.signature);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

export function calculateSettlementAmounts(
  grossAmount: number,
  withholdingRate: number,
): { taxWithheldAmount: number; netAmount: number } {
  if (!Number.isInteger(grossAmount) || grossAmount < 0) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Invalid gross amount.");
  }
  if (!Number.isFinite(withholdingRate) || withholdingRate < 0 || withholdingRate > 100) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Withholding rate must be between 0 and 100.");
  }
  const taxWithheldAmount = Math.floor((grossAmount * withholdingRate) / 100);
  return { taxWithheldAmount, netAmount: grossAmount - taxWithheldAmount };
}

function settlementDocumentNumber(idempotencyKey: string, periodEnd: Date): string {
  const period = periodEnd.toISOString().slice(0, 7).replace("-", "");
  const digest = crypto.createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 10).toUpperCase();
  return `NFX-TDS-${period}-${digest}`;
}

const settlementInclude = {
  partnerTenant: { select: { id: true, name: true } },
} satisfies Prisma.PartnerSettlementInclude;

type SettlementRow = Prisma.PartnerSettlementGetPayload<{
  include: typeof settlementInclude;
}>;

function toPublic(row: SettlementRow) {
  return {
    id: row.id,
    partnerTenantId: row.partnerTenantId,
    partnerName: row.partnerTenant.name,
    periodStart: row.periodStart.toISOString(),
    periodEnd: row.periodEnd.toISOString(),
    currency: row.currency,
    grossAmount: row.grossAmount,
    withholdingRate: row.withholdingRate,
    taxWithheldAmount: row.taxWithheldAmount,
    netAmount: row.netAmount,
    commissionCount: row.commissionCount,
    status: row.status,
    payoutProvider: row.payoutProvider,
    payoutRef: row.payoutRef,
    paidAmount: row.paidAmount,
    discrepancyAmount: row.discrepancyAmount,
    failureReason: row.failureReason,
    reconciliationNote: row.reconciliationNote,
    taxDocumentNumber: row.taxDocumentNumber,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    processingAt: row.processingAt?.toISOString() ?? null,
    paidAt: row.paidAt?.toISOString() ?? null,
    reconciledAt: row.reconciledAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getPartnerTaxProfile(partnerTenantId: string) {
  return prisma.partnerTaxProfile.findUnique({ where: { partnerTenantId } });
}

export async function upsertPartnerTaxIdentity(args: {
  partnerTenantId: string;
  legalName: string;
  country: string;
  taxId?: string | null;
  gstin?: string | null;
  pan?: string | null;
  billingAddress?: Record<string, unknown> | null;
}) {
  const partner = await prisma.tenant.findFirst({
    where: { id: args.partnerTenantId, type: "WHITE_LABEL" },
    select: { id: true },
  });
  if (!partner) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Partner tenant not found.");
  }
  const identity = {
    legalName: args.legalName.trim(),
    country: args.country.trim().toUpperCase(),
    taxId: args.taxId?.trim() || null,
    gstin: args.gstin?.trim().toUpperCase() || null,
    pan: args.pan?.trim().toUpperCase() || null,
    billingAddress:
      args.billingAddress === null || args.billingAddress === undefined
        ? Prisma.JsonNull
        : (args.billingAddress as Prisma.InputJsonValue),
    status: "PENDING",
    verifiedAt: null,
    verifiedById: null,
    rejectionReason: null,
  };
  return prisma.partnerTaxProfile.upsert({
    where: { partnerTenantId: partner.id },
    create: { partnerTenantId: partner.id, ...identity },
    update: identity,
  });
}

export async function reviewPartnerTaxProfile(args: {
  partnerTenantId: string;
  actorUserId: string;
  status: "VERIFIED" | "REJECTED";
  withholdingRate: number;
  rejectionReason?: string | null;
}) {
  if (args.withholdingRate < 0 || args.withholdingRate > 100) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Withholding rate must be between 0 and 100.");
  }
  const existing = await prisma.partnerTaxProfile.findUnique({
    where: { partnerTenantId: args.partnerTenantId },
  });
  if (!existing) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Partner tax profile not found.");
  }
  if (args.status === "REJECTED" && !args.rejectionReason?.trim()) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A rejection reason is required.");
  }
  return prisma.partnerTaxProfile.update({
    where: { partnerTenantId: args.partnerTenantId },
    data: {
      status: args.status,
      withholdingRate: args.withholdingRate,
      verifiedAt: args.status === "VERIFIED" ? new Date() : null,
      verifiedById: args.status === "VERIFIED" ? args.actorUserId : null,
      rejectionReason: args.status === "REJECTED" ? args.rejectionReason?.trim() : null,
    },
  });
}

export async function createPartnerSettlement(args: {
  partnerTenantId: string;
  periodStart: Date;
  periodEnd: Date;
  currency: string;
  idempotencyKey: string;
  actorUserId: string;
}) {
  if (!(args.periodStart < args.periodEnd) || args.periodEnd > new Date()) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Settlement period must be a completed date range.");
  }
  try {
    const row = await prisma.$transaction(
      async (tx) => {
        const replay = await tx.partnerSettlement.findUnique({
          where: { idempotencyKey: args.idempotencyKey },
          include: settlementInclude,
        });
        if (replay) return replay;

        const [partner, taxProfile, commissions] = await Promise.all([
          tx.tenant.findFirst({
            where: { id: args.partnerTenantId, type: "WHITE_LABEL" },
            select: { id: true, name: true },
          }),
          tx.partnerTaxProfile.findUnique({
            where: { partnerTenantId: args.partnerTenantId },
          }),
          tx.partnerCommission.findMany({
            where: {
              partnerTenantId: args.partnerTenantId,
              status: "ACCRUED",
              settlementId: null,
              currency: args.currency.toUpperCase(),
              createdAt: { gte: args.periodStart, lte: args.periodEnd },
            },
            select: { id: true, commissionAmount: true },
            orderBy: { createdAt: "asc" },
            take: SETTLEMENT_COMMISSION_CAP + 1,
          }),
        ]);
        if (!partner) {
          throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Partner tenant not found.");
        }
        if (!taxProfile || taxProfile.status !== "VERIFIED") {
          throw new ApiError(ErrorCodes.CONFLICT, 409, "A verified partner tax profile is required.");
        }
        if (commissions.length === 0) {
          throw new ApiError(ErrorCodes.CONFLICT, 409, "No eligible accrued commissions in this period.");
        }
        // Refuse rather than silently understate: an overflow means the tax
        // document would omit commissions. Force a narrower settlement window.
        if (commissions.length > SETTLEMENT_COMMISSION_CAP) {
          throw new ApiError(
            ErrorCodes.CONFLICT,
            409,
            `Too many accrued commissions (> ${SETTLEMENT_COMMISSION_CAP}) in this period; settle a narrower date range.`,
          );
        }
        const grossAmount = commissions.reduce((sum, item) => sum + item.commissionAmount, 0);
        const amounts = calculateSettlementAmounts(grossAmount, taxProfile.withholdingRate);
        const taxDocumentNumber = settlementDocumentNumber(args.idempotencyKey, args.periodEnd);
        const settlement = await tx.partnerSettlement.create({
          data: {
            partnerTenantId: partner.id,
            idempotencyKey: args.idempotencyKey,
            periodStart: args.periodStart,
            periodEnd: args.periodEnd,
            currency: args.currency.toUpperCase(),
            grossAmount,
            withholdingRate: taxProfile.withholdingRate,
            taxWithheldAmount: amounts.taxWithheldAmount,
            netAmount: amounts.netAmount,
            commissionCount: commissions.length,
            taxDocumentNumber,
            taxDocument: {
              documentNumber: taxDocumentNumber,
              partnerName: partner.name,
              legalName: taxProfile.legalName,
              country: taxProfile.country,
              taxId: taxProfile.taxId,
              gstin: taxProfile.gstin,
              pan: taxProfile.pan,
              periodStart: args.periodStart.toISOString(),
              periodEnd: args.periodEnd.toISOString(),
              currency: args.currency.toUpperCase(),
              grossAmount,
              withholdingRate: taxProfile.withholdingRate,
              taxWithheldAmount: amounts.taxWithheldAmount,
              netAmount: amounts.netAmount,
            },
            createdById: args.actorUserId,
          },
          include: settlementInclude,
        });
        const reserved = await tx.partnerCommission.updateMany({
          where: {
            id: { in: commissions.map((item) => item.id) },
            status: "ACCRUED",
            settlementId: null,
          },
          data: { status: "RESERVED", settlementId: settlement.id },
        });
        if (reserved.count !== commissions.length) {
          throw new ApiError(ErrorCodes.CONFLICT, 409, "Commission reservation changed concurrently; retry.");
        }
        return settlement;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return toPublic(row);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Settlement generation conflicted; retry.");
    }
    throw error;
  }
}

export async function listPartnerSettlements(args: {
  partnerTenantId?: string;
  status?: PartnerSettlementStatus;
  limit?: number;
}) {
  const rows = await prisma.partnerSettlement.findMany({
    where: {
      ...(args.partnerTenantId ? { partnerTenantId: args.partnerTenantId } : {}),
      ...(args.status ? { status: args.status } : {}),
    },
    include: settlementInclude,
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(args.limit ?? 100, 1), 250),
  });
  return rows.map(toPublic);
}

async function requireSettlement(id: string) {
  const row = await prisma.partnerSettlement.findUnique({
    where: { id },
    include: settlementInclude,
  });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Settlement not found.");
  return row;
}

export async function approvePartnerSettlement(args: { id: string; actorUserId: string }) {
  const current = await requireSettlement(args.id);
  if (current.status !== PartnerSettlementStatus.DRAFT) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Only draft settlements can be approved.");
  }
  const row = await prisma.partnerSettlement.update({
    where: { id: args.id },
    data: {
      status: PartnerSettlementStatus.APPROVED,
      approvedById: args.actorUserId,
      approvedAt: new Date(),
    },
    include: settlementInclude,
  });
  return toPublic(row);
}

export async function dispatchPartnerSettlement(args: {
  id: string;
  payoutProvider: string;
}) {
  const current = await requireSettlement(args.id);
  if (current.status !== PartnerSettlementStatus.APPROVED) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Only approved settlements can be dispatched.");
  }
  const provider = args.payoutProvider.trim().toUpperCase();
  // Validate external payout configuration before claiming the settlement. A
  // missing orchestrator must leave an approved settlement retryable instead
  // of stranding it in PROCESSING without any outbound request evidence.
  const config = provider === "MANUAL" ? null : payoutWebhookConfig();
  const claimed = await prisma.partnerSettlement.updateMany({
    where: { id: args.id, status: PartnerSettlementStatus.APPROVED },
    data: {
      status: PartnerSettlementStatus.PROCESSING,
      payoutProvider: provider,
      processingAt: new Date(),
    },
  });
  if (claimed.count !== 1) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Settlement dispatch changed concurrently.");
  }
  if (provider === "MANUAL") return toPublic(await requireSettlement(args.id));
  const rawBody = JSON.stringify({
    event: "partner.settlement.requested",
    settlementId: current.id,
    partnerTenantId: current.partnerTenantId,
    currency: current.currency,
    amount: current.netAmount,
    idempotencyKey: current.idempotencyKey,
    callbackUrl: `${(await getApiUrl()).replace(/\/+$/, "")}/webhooks/partner-payout`,
  });
  const timestamp = Math.floor(Date.now() / 1000).toString();
  try {
    const response = await fetch(config!.url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-nexaflow-timestamp": timestamp,
        "x-nexaflow-signature": signPartnerPayoutPayload(timestamp, rawBody, config!.secret),
      },
      body: rawBody,
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
    const payload = await response.json().catch(() => ({})) as { payoutRef?: string; error?: string };
    if (!response.ok || !payload.payoutRef?.trim()) {
      throw new Error(payload.error || `Payout orchestrator returned HTTP ${response.status}.`);
    }
    const row = await prisma.partnerSettlement.update({
      where: { id: current.id },
      data: { payoutRef: payload.payoutRef.trim(), failureReason: null },
      include: settlementInclude,
    });
    return toPublic(row);
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Payout dispatch failed.";
    await prisma.partnerSettlement.updateMany({
      where: { id: current.id, status: PartnerSettlementStatus.PROCESSING },
      data: { status: PartnerSettlementStatus.FAILED, failureReason: message },
    });
    throw error;
  }
}

export async function applyPartnerPayoutCallback(args: {
  settlementId: string;
  payoutRef: string;
  status: "PAID" | "FAILED";
  paidAmount?: number;
  error?: string;
}) {
  const current = await requireSettlement(args.settlementId);
  if (current.status !== PartnerSettlementStatus.PROCESSING) {
    if (
      (args.status === "PAID" &&
        (current.status === PartnerSettlementStatus.PAID ||
          current.status === PartnerSettlementStatus.RECONCILED)) ||
      (args.status === "FAILED" && current.status === PartnerSettlementStatus.FAILED)
    ) return toPublic(current);
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Settlement is not awaiting a payout callback.");
  }
  if (current.payoutRef && current.payoutRef !== args.payoutRef.trim()) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Payout reference does not match dispatch evidence.");
  }
  if (args.status === "FAILED") {
    const row = await prisma.partnerSettlement.update({
      where: { id: current.id },
      data: {
        status: PartnerSettlementStatus.FAILED,
        payoutRef: args.payoutRef.trim(),
        failureReason: args.error?.trim().slice(0, 500) || "Payout provider reported failure.",
      },
      include: settlementInclude,
    });
    return toPublic(row);
  }
  return recordPartnerSettlementPaid({
    id: current.id,
    payoutRef: args.payoutRef,
    paidAmount: args.paidAmount ?? current.netAmount,
  });
}

export async function recordPartnerSettlementPaid(args: {
  id: string;
  payoutRef: string;
  paidAmount: number;
}) {
  const now = new Date();
  const row = await prisma.$transaction(async (tx) => {
    const current = await tx.partnerSettlement.findUnique({
      where: { id: args.id },
      include: settlementInclude,
    });
    if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Settlement not found.");
    if (
      current.status !== PartnerSettlementStatus.APPROVED &&
      current.status !== PartnerSettlementStatus.PROCESSING
    ) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Settlement is not ready for payment confirmation.");
    }
    const paid = await tx.partnerCommission.updateMany({
      where: { settlementId: current.id, status: "RESERVED" },
      data: { status: "PAID", paidAt: now, payoutRef: args.payoutRef.trim() },
    });
    if (paid.count !== current.commissionCount) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Reserved commission count does not match the settlement snapshot.");
    }
    return tx.partnerSettlement.update({
      where: { id: current.id },
      data: {
        status: PartnerSettlementStatus.PAID,
        payoutRef: args.payoutRef.trim(),
        paidAmount: args.paidAmount,
        discrepancyAmount: args.paidAmount - current.netAmount,
        paidAt: now,
      },
      include: settlementInclude,
    });
  });
  return toPublic(row);
}

export async function reconcilePartnerSettlement(args: {
  id: string;
  actorUserId: string;
  note?: string | null;
}) {
  const current = await requireSettlement(args.id);
  if (current.status !== PartnerSettlementStatus.PAID) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Only paid settlements can be reconciled.");
  }
  if ((current.discrepancyAmount ?? 0) !== 0 && !args.note?.trim()) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A reconciliation note is required for a payout discrepancy.");
  }
  const row = await prisma.partnerSettlement.update({
    where: { id: current.id },
    data: {
      status: PartnerSettlementStatus.RECONCILED,
      reconciledById: args.actorUserId,
      reconciledAt: new Date(),
      reconciliationNote: args.note?.trim() || "Matched expected net payout.",
    },
    include: settlementInclude,
  });
  return toPublic(row);
}

export async function cancelPartnerSettlement(args: {
  id: string;
  reason: string;
  failed?: boolean;
}) {
  const now = new Date();
  const row = await prisma.$transaction(async (tx) => {
    const current = await tx.partnerSettlement.findUnique({
      where: { id: args.id },
      include: settlementInclude,
    });
    if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Settlement not found.");
    if (
      current.status === PartnerSettlementStatus.PAID ||
      current.status === PartnerSettlementStatus.RECONCILED ||
      current.status === PartnerSettlementStatus.CANCELLED
    ) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This settlement can no longer be cancelled.");
    }
    await tx.partnerCommission.updateMany({
      where: { settlementId: current.id, status: "RESERVED" },
      data: { status: "ACCRUED", settlementId: null },
    });
    return tx.partnerSettlement.update({
      where: { id: current.id },
      data: {
        status: args.failed ? PartnerSettlementStatus.FAILED : PartnerSettlementStatus.CANCELLED,
        failureReason: args.reason.trim(),
        cancelledAt: now,
      },
      include: settlementInclude,
    });
  });
  return toPublic(row);
}

export async function getSettlementTaxDocument(id: string, partnerTenantId?: string) {
  const settlement = await prisma.partnerSettlement.findFirst({
    where: { id, ...(partnerTenantId ? { partnerTenantId } : {}) },
    select: { id: true, taxDocumentNumber: true, taxDocument: true },
  });
  if (!settlement) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Settlement not found.");
  return settlement;
}
