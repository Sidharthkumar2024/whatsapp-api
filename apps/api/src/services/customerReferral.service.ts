// =====================================================================
// Customer refer-and-earn (ADR-080).
//
// A direct business shares /signup?ref=CODE (same code column and link as
// partner referrals). A new direct business that signs up with it is tagged
// with the referrer. For CUSTOMER_REFERRAL_MONTHS (default 12) after that,
// each confirmed payment the referred business makes earns the referrer
// CUSTOMER_REFERRAL_PERCENT (default 10) %.
//
// Ledger rules (same as partner commissions):
//   - one row per payment, idempotent on (sourceType, sourceId);
//   - amounts and the % are snapshots and never change;
//   - status moves ACCRUED → PAID (wallet credit or bank) or ACCRUED → VOID;
//   - a wallet-credit payout claims the rows and writes the wallet ledger
//     entry in one serializable transaction, so rows can't be paid twice.
// =====================================================================
import crypto from "node:crypto";
import { prisma, Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, WalletTransactionDirection, WalletTransactionType } from "@nexaflow/shared";
import { newReferralCode, REFERRAL_CODE_PATTERN, referralShare } from "./partnerReferral.service";
import { applyWalletEntryInTransaction } from "./wallet.service";

const DIRECT_TYPES = ["DIRECT", "BUSINESS"] as const;
/** Wallet credits are in the ledger currency's smallest unit (INR paise). */
export const WALLET_PAYOUT_CURRENCY = "INR";

export function customerReferralConfig(env = process.env): { percent: number; months: number } {
  const percent = Number(env.CUSTOMER_REFERRAL_PERCENT ?? 10);
  const months = Number(env.CUSTOMER_REFERRAL_MONTHS ?? 12);
  return {
    percent: Number.isFinite(percent) ? Math.min(Math.max(percent, 0), 50) : 0,
    months: Number.isFinite(months) ? Math.min(Math.max(Math.floor(months), 1), 60) : 12,
  };
}

/** Pure: "Asha Clinic" → "As•• C•••••". Referrers see who joined, not full names. */
export function maskBusinessName(name: string): string {
  return name.trim().split(/\s+/).slice(0, 3).map((w, i) => (i === 0 ? w.slice(0, 2) : w.slice(0, 1)) + "•".repeat(Math.max(1, Math.min(w.length - (i === 0 ? 2 : 1), 6)))).join(" ");
}

async function directBusiness(tenantId: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, type: true, status: true, parentTenantId: true, referralCode: true } });
  if (!t || !(DIRECT_TYPES as readonly string[]).includes(t.type) || t.parentTenantId) return null;
  return t;
}

export async function ensureCustomerReferralCode(tenantId: string): Promise<string | null> {
  const t = await directBusiness(tenantId);
  if (!t) return null;
  if (t.referralCode) return t.referralCode;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const updated = await prisma.tenant.updateMany({ where: { id: tenantId, referralCode: null }, data: { referralCode: newReferralCode() } });
      const row = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { referralCode: true } });
      if (updated.count === 1 || row?.referralCode) return row?.referralCode ?? null;
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    }
  }
  throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 500, "Could not create a referral code. Try again.");
}

/**
 * Tag a new direct business with the business behind `code`. Quietly does
 * nothing for unknown codes, inactive or partner-owned referrers, itself,
 * when referrals are off, or when the new business already has a referrer.
 */
export async function attachCustomerReferral(newTenantId: string, code: string | null | undefined, now = new Date()): Promise<boolean> {
  const normalized = code?.trim().toUpperCase();
  if (!normalized || !REFERRAL_CODE_PATTERN.test(normalized) || customerReferralConfig().percent <= 0) return false;
  const referrer = await prisma.tenant.findFirst({
    where: { referralCode: normalized, type: { in: [...DIRECT_TYPES] }, status: "ACTIVE", parentTenantId: null },
    select: { id: true },
  });
  if (!referrer || referrer.id === newTenantId) return false;
  const tagged = await prisma.tenant.updateMany({
    where: { id: newTenantId, type: { in: [...DIRECT_TYPES] }, parentTenantId: null, referredByPartnerId: null, referredByCustomerId: null },
    data: { referredByCustomerId: referrer.id, referredByCustomerAt: now },
  });
  return tagged.count === 1;
}

/** Pure: floor so we never over-credit a fraction. */
export function referralCommission(amount: number, percent: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(percent) || amount <= 0 || percent <= 0) return 0;
  return Math.floor((amount * Math.min(percent, 100)) / 100);
}

/** Earn on a confirmed payment. Best-effort for callers; idempotent. */
export async function accrueCustomerReferral(args: {
  customerTenantId: string;
  sourceType: "RECHARGE";
  sourceId: string;
  amount: number;
  currency: string;
  paidAt?: Date;
}): Promise<{ accrued: boolean; commissionAmount?: number }> {
  const t = await prisma.tenant.findUnique({
    where: { id: args.customerTenantId },
    select: { referredByCustomerId: true, referredByCustomerAt: true, parentTenantId: true },
  });
  if (!t?.referredByCustomerId || t.parentTenantId) return { accrued: false };
  const referrer = await prisma.tenant.findUnique({ where: { id: t.referredByCustomerId }, select: { id: true, status: true } });
  if (!referrer || referrer.status !== "ACTIVE") return { accrued: false };
  const { percent, months } = customerReferralConfig();
  const share = referralShare({ referredAt: t.referredByCustomerAt, paidAt: args.paidAt ?? new Date(), referralPercent: percent, referralMonths: months });
  const commissionAmount = referralCommission(args.amount, share);
  if (commissionAmount <= 0) return { accrued: false };
  try {
    await prisma.customerReferralCommission.create({
      data: {
        referrerTenantId: referrer.id, referredTenantId: args.customerTenantId, sourceType: args.sourceType, sourceId: args.sourceId,
        amount: args.amount, currency: args.currency.toUpperCase(), commissionPercent: share, commissionAmount,
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { accrued: false, commissionAmount };
    throw err;
  }
  return { accrued: true, commissionAmount };
}

type Totals = Record<string, { accrued: number; paid: number; void: number }>;

function totalsOf(rows: Array<{ currency: string; status: string; _sum: { commissionAmount: number | null } }>): Totals {
  const out: Totals = {};
  for (const r of rows) {
    const t = (out[r.currency] ??= { accrued: 0, paid: 0, void: 0 });
    const key = r.status === "PAID" ? "paid" : r.status === "VOID" ? "void" : "accrued";
    t[key] += r._sum.commissionAmount ?? 0;
  }
  return out;
}

/** What a business sees on Refer & earn. */
export async function getCustomerReferralOverview(tenantId: string, webUrl: string, now = new Date()) {
  const { percent, months } = customerReferralConfig();
  const eligible = percent > 0 && !!(await directBusiness(tenantId));
  const code = eligible ? await ensureCustomerReferralCode(tenantId) : null;
  const referred = await prisma.tenant.findMany({
    where: { referredByCustomerId: tenantId },
    orderBy: { referredByCustomerAt: "desc" },
    take: 500,
    select: { id: true, name: true, referredByCustomerAt: true },
  });
  const [byReferred, byStatus] = await Promise.all([
    referred.length
      ? prisma.customerReferralCommission.groupBy({
          by: ["referredTenantId"], where: { referrerTenantId: tenantId, status: { not: "VOID" } }, _sum: { commissionAmount: true },
        })
      : Promise.resolve([] as Array<{ referredTenantId: string; _sum: { commissionAmount: number | null } }>),
    prisma.customerReferralCommission.groupBy({ by: ["currency", "status"], where: { referrerTenantId: tenantId }, _sum: { commissionAmount: true } }),
  ]);
  const earnedBy = new Map(byReferred.map((e) => [e.referredTenantId, e._sum.commissionAmount ?? 0]));
  return {
    eligible,
    code,
    link: code ? `${webUrl}/signup?ref=${code}` : null,
    percent,
    months,
    totals: totalsOf(byStatus),
    referrals: referred.map((r) => {
      const until = r.referredByCustomerAt ? new Date(r.referredByCustomerAt) : null;
      if (until) until.setUTCMonth(until.getUTCMonth() + months);
      return {
        id: r.id,
        name: maskBusinessName(r.name),
        joinedAt: r.referredByCustomerAt?.toISOString() ?? null,
        earningUntil: until?.toISOString() ?? null,
        earning: !!until && until > now,
        earned: earnedBy.get(r.id) ?? 0,
      };
    }),
  };
}

// ---------------------------------------------------------------------
// Super Admin
// ---------------------------------------------------------------------

export async function listReferrers() {
  const rows = await prisma.customerReferralCommission.groupBy({
    by: ["referrerTenantId", "currency", "status"], _sum: { commissionAmount: true }, _count: { _all: true },
  });
  const ids = [...new Set(rows.map((r) => r.referrerTenantId))];
  const tenants = ids.length ? await prisma.tenant.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, status: true } }) : [];
  const referredCounts = ids.length
    ? await prisma.tenant.groupBy({ by: ["referredByCustomerId"], where: { referredByCustomerId: { in: ids } }, _count: { _all: true } })
    : [];
  return ids.map((id) => ({
    tenantId: id,
    name: tenants.find((t) => t.id === id)?.name ?? "Deleted account",
    status: tenants.find((t) => t.id === id)?.status ?? null,
    referred: referredCounts.find((c) => c.referredByCustomerId === id)?._count._all ?? 0,
    totals: totalsOf(rows.filter((r) => r.referrerTenantId === id)),
  }));
}

export async function listReferralCommissions(referrerTenantId: string) {
  return prisma.customerReferralCommission.findMany({ where: { referrerTenantId }, orderBy: { createdAt: "desc" }, take: 500 });
}

/**
 * Pay every ACCRUED earning of one referrer in one currency. WALLET_CREDIT
 * (INR only) credits the referrer's WhatsApp wallet; BANK records an outside
 * transfer by reference. All-or-nothing.
 */
export async function payReferrer(args: {
  referrerTenantId: string;
  currency: string;
  method: "WALLET_CREDIT" | "BANK";
  payoutRef?: string | null;
  actorUserId: string;
}) {
  const currency = args.currency.toUpperCase();
  if (args.method === "WALLET_CREDIT" && currency !== WALLET_PAYOUT_CURRENCY) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Wallet credit is only for ${WALLET_PAYOUT_CURRENCY} earnings. Pay by bank instead.`);
  }
  if (args.method === "BANK" && !args.payoutRef?.trim()) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter the bank transfer reference.");
  }
  const payoutId = `refpay_${crypto.randomUUID()}`;
  return prisma.$transaction(async (tx) => {
    const due = await tx.customerReferralCommission.findMany({
      where: { referrerTenantId: args.referrerTenantId, currency, status: "ACCRUED" },
      select: { id: true, commissionAmount: true },
    });
    if (due.length === 0) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Nothing to pay for this currency.");
    const total = due.reduce((sum, r) => sum + r.commissionAmount, 0);
    const paidAt = new Date();
    const claimed = await tx.customerReferralCommission.updateMany({
      where: { id: { in: due.map((r) => r.id) }, status: "ACCRUED" },
      data: { status: "PAID", payoutMethod: args.method, payoutRef: args.method === "BANK" ? args.payoutRef!.trim().slice(0, 120) : payoutId, paidAt },
    });
    if (claimed.count !== due.length) throw new ApiError(ErrorCodes.CONFLICT, 409, "Earnings changed while paying. Reload and try again.");
    let walletTransactionId: string | null = null;
    if (args.method === "WALLET_CREDIT") {
      const { transaction } = await applyWalletEntryInTransaction(tx, {
        tenantId: args.referrerTenantId,
        actorUserId: args.actorUserId,
        type: WalletTransactionType.REFERRAL_PAYOUT,
        direction: WalletTransactionDirection.CREDIT,
        amountCredits: total,
        reason: `Refer & earn payout (${due.length} earning${due.length === 1 ? "" : "s"})`,
        referenceType: "REFERRAL_PAYOUT",
        referenceId: payoutId,
      });
      walletTransactionId = transaction.id;
      await tx.customerReferralCommission.updateMany({ where: { id: { in: due.map((r) => r.id) } }, data: { walletTransactionId } });
    }
    return { paid: due.length, total, currency, method: args.method, payoutRef: args.method === "BANK" ? args.payoutRef!.trim() : payoutId, walletTransactionId };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

/** Cancel one unpaid earning, e.g. after the payment was refunded. */
export async function voidReferralCommission(id: string, reason: string) {
  const done = await prisma.customerReferralCommission.updateMany({
    where: { id, status: "ACCRUED" },
    data: { status: "VOID", voidReason: reason.trim().slice(0, 300) },
  });
  if (done.count !== 1) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Only an unpaid earning can be cancelled.");
  return prisma.customerReferralCommission.findUnique({ where: { id } });
}
