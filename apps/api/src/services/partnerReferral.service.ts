/**
 * Partner referral links. A partner whose tier has a referral share gets a
 * code; a business that signs up at /signup?ref=CODE becomes a direct
 * customer tagged with that partner. For the tier's referral months, each of
 * that customer's recharges accrues a PartnerCommission (see
 * partnerCommission.service), with the same idempotency and snapshot rules as
 * commissions on partner-owned customers.
 */
import crypto from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

// No 0/O/1/I so codes survive being read aloud or typed from a poster.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const REFERRAL_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;

export function newReferralCode(bytes: Buffer = crypto.randomBytes(8)): string {
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

/** Pure: the share a referral earns on a payment made at `paidAt`, or 0. */
export function referralShare(args: {
  referredAt: Date | null; paidAt: Date; referralPercent: number | null | undefined; referralMonths: number | null | undefined;
}): number {
  const percent = args.referralPercent ?? 0;
  if (!args.referredAt || percent <= 0) return 0;
  const until = addMonths(args.referredAt, args.referralMonths ?? 12);
  return args.paidAt >= args.referredAt && args.paidAt < until ? percent : 0;
}

async function referralPartner(partnerTenantId: string) {
  const partner = await prisma.tenant.findFirst({
    where: { id: partnerTenantId, type: "WHITE_LABEL" },
    select: { id: true, referralCode: true, partnerTier: { select: { name: true, referralPercent: true, referralMonths: true } } },
  });
  if (!partner) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Partner not found.");
  return partner;
}

/** Returns the partner's code, creating one the first time. */
export async function ensureReferralCode(partnerTenantId: string): Promise<string> {
  const partner = await referralPartner(partnerTenantId);
  if (partner.referralCode) return partner.referralCode;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newReferralCode();
    try {
      // Only set when still empty, so two first visits agree on one code.
      const set = await prisma.tenant.updateMany({ where: { id: partner.id, referralCode: null }, data: { referralCode: code } });
      if (set.count === 1) return code;
      const now = await prisma.tenant.findUnique({ where: { id: partner.id }, select: { referralCode: true } });
      if (now?.referralCode) return now.referralCode;
    } catch (err) {
      if ((err as { code?: string }).code !== "P2002") throw err; // collision: try another code
    }
  }
  throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 500, "Could not create a referral code. Try again.");
}

/**
 * Tags a newly created direct customer with the partner behind `code`. Quietly
 * does nothing for unknown codes, partners that aren't active or whose tier has
 * no referral share, partner-owned customers, and customers already tagged.
 */
export async function attachReferral(customerTenantId: string, code: string | null | undefined, now = new Date()): Promise<boolean> {
  const normalized = code?.trim().toUpperCase();
  if (!normalized || !REFERRAL_CODE_PATTERN.test(normalized)) return false;
  const partner = await prisma.tenant.findFirst({
    where: { referralCode: normalized, type: "WHITE_LABEL", status: "ACTIVE" },
    select: { id: true, partnerTier: { select: { referralPercent: true } } },
  });
  if (!partner || !partner.partnerTier || partner.partnerTier.referralPercent <= 0) return false;
  const tagged = await prisma.tenant.updateMany({
    where: { id: customerTenantId, type: { in: ["DIRECT", "BUSINESS"] }, parentTenantId: null, referredByPartnerId: null },
    data: { referredByPartnerId: partner.id, referredAt: now },
  });
  return tagged.count === 1;
}

export async function getReferralOverview(partnerTenantId: string, webUrl: string, now = new Date()) {
  const partner = await referralPartner(partnerTenantId);
  const tier = partner.partnerTier;
  const eligible = !!tier && tier.referralPercent > 0;
  const code = eligible ? await ensureReferralCode(partner.id) : partner.referralCode;
  const customers = await prisma.tenant.findMany({
    where: { referredByPartnerId: partner.id },
    orderBy: { referredAt: "desc" },
    take: 500,
    select: { id: true, name: true, status: true, referredAt: true },
  });
  const earned = customers.length
    ? await prisma.partnerCommission.groupBy({
        by: ["customerTenantId"],
        where: { partnerTenantId: partner.id, customerTenantId: { in: customers.map((c) => c.id) } },
        _sum: { commissionAmount: true },
      })
    : [];
  const earnedBy = new Map(earned.map((e) => [e.customerTenantId, e._sum.commissionAmount ?? 0]));
  const months = tier?.referralMonths ?? 12;
  return {
    eligible,
    code,
    link: code ? `${webUrl}/signup?ref=${code}` : null,
    referralPercent: tier?.referralPercent ?? 0,
    referralMonths: months,
    tierName: tier?.name ?? null,
    customers: customers.map((c) => {
      const until = c.referredAt ? addMonths(c.referredAt, months) : null;
      return {
        id: c.id, name: c.name, status: c.status, referredAt: c.referredAt, earningUntil: until,
        earning: !!until && until > now, commissionEarned: earnedBy.get(c.id) ?? 0,
      };
    }),
  };
}
