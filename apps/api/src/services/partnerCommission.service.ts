// ============================================================================
// Partner commissions (T-031).
//
// When a child customer of a WHITE_LABEL partner completes a wallet
// recharge, the partner earns `Tenant.partnerCommissionPercent` % of the
// payment. Accrual is:
//   - best-effort (a commission hiccup never blocks the customer credit),
//   - idempotent on (sourceType, sourceId) so webhook retries can't
//     double-accrue,
//   - snapshot-based (the % at accrual time is stored — later rate
//     changes don't rewrite history).
// Payouts flip rows ACCRUED → PAID with a payout reference; amounts are
// never mutated.
// ============================================================================

import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { referralShare } from "./partnerReferral.service";

export interface CommissionComputation {
  eligible: boolean;
  partnerTenantId?: string;
  commissionPercent?: number;
  commissionAmount?: number;
}

/** Pure: floor to avoid ever over-crediting fractions of the smallest unit. */
export function computeCommission(
  amount: number,
  percent: number,
): number {
  if (!Number.isFinite(amount) || !Number.isFinite(percent)) return 0;
  if (amount <= 0 || percent <= 0) return 0;
  return Math.floor((amount * Math.min(percent, 100)) / 100);
}

/**
 * Accrue a commission for a commissionable event. Returns what happened —
 * callers log but never fail their own flow on this.
 */
export async function accruePartnerCommission(args: {
  customerTenantId: string;
  sourceType: "RECHARGE";
  sourceId: string;
  amount: number; // smallest currency unit
  currency: string;
  /** When the customer paid; defaults to now. */
  paidAt?: Date;
}): Promise<CommissionComputation & { accrued: boolean }> {
  const customer = await prisma.tenant.findUnique({
    where: { id: args.customerTenantId },
    select: {
      parentTenantId: true,
      parentTenant: {
        select: { id: true, type: true, partnerCommissionPercent: true },
      },
      referredAt: true,
      referredByPartner: {
        select: { id: true, type: true, partnerTier: { select: { referralPercent: true, referralMonths: true } } },
      },
    },
  });
  // A partner-owned customer earns its parent's commission; a direct customer
  // that came through a referral link earns the referring partner's tier share
  // for the referral period.
  let partner: { id: string; partnerCommissionPercent: number } | null = null;
  const parent = customer?.parentTenant;
  if (parent && parent.type === "WHITE_LABEL" && (parent.partnerCommissionPercent ?? 0) > 0) {
    partner = { id: parent.id, partnerCommissionPercent: parent.partnerCommissionPercent! };
  } else if (!customer?.parentTenantId && customer?.referredByPartner?.type === "WHITE_LABEL") {
    const share = referralShare({
      referredAt: customer.referredAt,
      paidAt: args.paidAt ?? new Date(),
      referralPercent: customer.referredByPartner.partnerTier?.referralPercent,
      referralMonths: customer.referredByPartner.partnerTier?.referralMonths,
    });
    if (share > 0) partner = { id: customer.referredByPartner.id, partnerCommissionPercent: share };
  }
  if (!partner) {
    return { eligible: false, accrued: false };
  }

  const commissionAmount = computeCommission(
    args.amount,
    partner.partnerCommissionPercent,
  );
  if (commissionAmount <= 0) {
    return { eligible: false, accrued: false };
  }

  try {
    await prisma.partnerCommission.create({
      data: {
        partnerTenantId: partner.id,
        customerTenantId: args.customerTenantId,
        sourceType: args.sourceType,
        sourceId: args.sourceId,
        amount: args.amount,
        currency: args.currency,
        commissionPercent: partner.partnerCommissionPercent,
        commissionAmount,
      },
    });
  } catch (err) {
    // P2002 unique violation = retry of an already-accrued event.
    if (
      typeof err === "object" &&
      err !== null &&
      (err as { code?: string }).code === "P2002"
    ) {
      return {
        eligible: true,
        accrued: false,
        partnerTenantId: partner.id,
        commissionPercent: partner.partnerCommissionPercent,
        commissionAmount,
      };
    }
    throw err;
  }

  return {
    eligible: true,
    accrued: true,
    partnerTenantId: partner.id,
    commissionPercent: partner.partnerCommissionPercent,
    commissionAmount,
  };
}

export interface CommissionSummary {
  accruedAmount: number;
  reservedAmount: number;
  paidAmount: number;
  accruedCount: number;
  reservedCount: number;
  paidCount: number;
  currency: string | null;
}

export async function getPartnerCommissionSummary(
  partnerTenantId: string,
): Promise<CommissionSummary> {
  // One currency at a time (unpaid money first): a payout settles a single
  // currency, so rupees and dollars must never be added together.
  const unpaid = await prisma.partnerCommission.findFirst({
    where: { partnerTenantId, status: { in: ["ACCRUED", "RESERVED"] } },
    orderBy: { createdAt: "asc" },
    select: { currency: true },
  });
  const anyRow = unpaid ?? await prisma.partnerCommission.findFirst({
    where: { partnerTenantId },
    orderBy: { createdAt: "desc" },
    select: { currency: true },
  });
  const grouped = await prisma.partnerCommission.groupBy({
    by: ["status"],
    where: { partnerTenantId, ...(anyRow ? { currency: anyRow.currency } : {}) },
    _sum: { commissionAmount: true },
    _count: { _all: true },
  });
  const summary: CommissionSummary = {
    accruedAmount: 0,
    reservedAmount: 0,
    paidAmount: 0,
    accruedCount: 0,
    reservedCount: 0,
    paidCount: 0,
    currency: anyRow?.currency ?? null,
  };
  for (const g of grouped) {
    if (g.status === "ACCRUED") {
      summary.accruedAmount = g._sum.commissionAmount ?? 0;
      summary.accruedCount = g._count._all;
    } else if (g.status === "RESERVED") {
      summary.reservedAmount = g._sum.commissionAmount ?? 0;
      summary.reservedCount = g._count._all;
    } else if (g.status === "PAID") {
      summary.paidAmount = g._sum.commissionAmount ?? 0;
      summary.paidCount = g._count._all;
    }
  }
  return summary;
}

export interface PartnerCommissionOverview {
  partnerTenantId: string;
  name: string;
  commissionPercent: number;
  accruedAmount: number;
  reservedAmount: number;
  paidAmount: number;
  currency: string | null;
  taxProfileStatus: string | null;
  withholdingRate: number | null;
}

/**
 * SuperAdmin payout console: every WHITE_LABEL partner with its rate and
 * accrued/paid totals in one call.
 */
export async function listPartnersWithCommissions(): Promise<
  PartnerCommissionOverview[]
> {
  const partners = await prisma.tenant.findMany({
    where: { type: "WHITE_LABEL" },
    select: { id: true, name: true, partnerCommissionPercent: true },
    orderBy: { name: "asc" },
  });
  const grouped = await prisma.partnerCommission.groupBy({
    by: ["partnerTenantId", "status", "currency"],
    _sum: { commissionAmount: true },
  });
  const [currencies, taxProfiles] = await Promise.all([
    // "ACCRUED" sorts first, so the currency still owed is the one shown.
    prisma.partnerCommission.findMany({
      where: { partnerTenantId: { in: partners.map((p) => p.id) } },
      distinct: ["partnerTenantId"],
      orderBy: [{ partnerTenantId: "asc" }, { status: "asc" }, { createdAt: "asc" }],
      select: { partnerTenantId: true, currency: true },
    }),
    prisma.partnerTaxProfile.findMany({
      where: { partnerTenantId: { in: partners.map((p) => p.id) } },
      select: { partnerTenantId: true, status: true, withholdingRate: true },
    }),
  ]);
  const currencyByPartner = new Map(
    currencies.map((c) => [c.partnerTenantId, c.currency]),
  );
  const taxByPartner = new Map(
    taxProfiles.map((profile) => [profile.partnerTenantId, profile]),
  );

  return partners.map((p) => {
    const accrued = grouped.find(
      (g) => g.partnerTenantId === p.id && g.currency === currencyByPartner.get(p.id) && g.status === "ACCRUED",
    );
    const paid = grouped.find(
      (g) => g.partnerTenantId === p.id && g.currency === currencyByPartner.get(p.id) && g.status === "PAID",
    );
    const reserved = grouped.find(
      (g) => g.partnerTenantId === p.id && g.currency === currencyByPartner.get(p.id) && g.status === "RESERVED",
    );
    const tax = taxByPartner.get(p.id);
    return {
      partnerTenantId: p.id,
      name: p.name,
      commissionPercent: p.partnerCommissionPercent,
      accruedAmount: accrued?._sum.commissionAmount ?? 0,
      reservedAmount: reserved?._sum.commissionAmount ?? 0,
      paidAmount: paid?._sum.commissionAmount ?? 0,
      currency: currencyByPartner.get(p.id) ?? null,
      taxProfileStatus: tax?.status ?? null,
      withholdingRate: tax?.withholdingRate ?? null,
    };
  });
}

export async function listPartnerCommissions(args: {
  partnerTenantId: string;
  status?: "ACCRUED" | "RESERVED" | "PAID";
  page?: number;
  limit?: number;
}) {
  const page = args.page ?? 1;
  const limit = args.limit ?? 25;
  const where = {
    partnerTenantId: args.partnerTenantId,
    ...(args.status ? { status: args.status } : {}),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.partnerCommission.count({ where }),
    prisma.partnerCommission.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);
  // Hydrate customer names for the report (soft reference — no join).
  const customerIds = [...new Set(rows.map((r) => r.customerTenantId))];
  const customers = customerIds.length
    ? await prisma.tenant.findMany({
        where: { id: { in: customerIds } },
        select: { id: true, name: true },
      })
    : [];
  const nameById = new Map(customers.map((c) => [c.id, c.name]));
  return {
    total,
    page,
    limit,
    items: rows.map((r) => ({
      ...r,
      customerName: nameById.get(r.customerTenantId) ?? r.customerTenantId,
    })),
  };
}

/**
 * SuperAdmin payout: flips every ACCRUED row for the partner (up to the
 * cutoff) to PAID with a payout reference. Returns the payout total so
 * the operator can match it against the actual transfer.
 */
export async function markPartnerCommissionsPaid(args: {
  partnerTenantId: string;
  payoutRef: string;
  /** A payout settles ONE currency — amounts of different currencies must
   *  never be summed into a single total. Required. */
  currency: string;
  until?: Date;
}): Promise<{ count: number; totalAmount: number; currency: string }> {
  const payoutRef = args.payoutRef.trim();
  if (!payoutRef) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "payoutRef is required.");
  }
  const currency = args.currency.trim().toUpperCase();
  if (!currency) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "currency is required.");
  }
  const where = {
    partnerTenantId: args.partnerTenantId,
    status: "ACCRUED",
    currency,
    ...(args.until ? { createdAt: { lte: args.until } } : {}),
  };
  try {
    return await prisma.$transaction(
      async (tx) => {
        // Snapshot the exact rows to pay, then flip THOSE ids (not a
        // re-evaluated `where`). This closes the TOCTOU where a commission
        // accrued between the read and the update would be flipped to PAID
        // yet excluded from the returned total — silently underpaying the
        // partner. The count guard + serializable isolation reject a
        // concurrent change instead of returning a wrong total.
        const rows = await tx.partnerCommission.findMany({
          where,
          select: { id: true, commissionAmount: true },
        });
        if (rows.length === 0) {
          return { count: 0, totalAmount: 0, currency };
        }
        const ids = rows.map((r) => r.id);
        const totalAmount = rows.reduce((s, r) => s + r.commissionAmount, 0);
        const result = await tx.partnerCommission.updateMany({
          where: { id: { in: ids }, status: "ACCRUED" },
          data: { status: "PAID", paidAt: new Date(), payoutRef },
        });
        if (result.count !== ids.length) {
          throw new ApiError(
            ErrorCodes.CONFLICT,
            409,
            "Commissions changed concurrently; retry the payout.",
          );
        }
        return { count: result.count, totalAmount, currency };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    ) {
      throw new ApiError(
        ErrorCodes.CONFLICT,
        409,
        "Payout conflicted with a concurrent change; retry.",
      );
    }
    throw error;
  }
}
