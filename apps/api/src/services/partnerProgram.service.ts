import { prisma, Prisma, SubscriptionStatus } from "@nexaflow/db";
import { ApiError, ErrorCodes, WalletTransactionDirection, WalletTransactionType, WalletType } from "@nexaflow/shared";
import { applyWalletEntryInTransaction } from "./wallet.service";
import { levelOf, normalizeDiscounts, quoteUpgrade, quoteYear, type PartnerLevel, type Quote } from "./partnerPricing";

/**
 * Partner programme: tiers, trials and the yearly wholesale charge for each
 * customer account a partner sells.
 *
 * Partners without a tier keep the earlier behaviour (no trials, no charges).
 * With a tier, new customers start as trials (capped per tier); activating or
 * renewing debits the partner's PARTNER_CREDIT wallet in the same serializable
 * transaction that writes the PartnerAccountCharge and the subscription, so the
 * ledger and the account state cannot disagree. Free accounts and volume
 * discounts come from the tier.
 */

type Tx = Prisma.TransactionClient;
const YEAR_MONTHS = 12;
const RENEW_WINDOW_DAYS = 30;

function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

// ---------------------------------------------------------------------------
// Tiers (Super Admin)
// ---------------------------------------------------------------------------

export async function listPartnerTiers() {
  return prisma.partnerTier.findMany({
    orderBy: { sortOrder: "asc" },
    include: { _count: { select: { partners: true } } },
  });
}

export interface TierInput {
  name?: string; description?: string | null; feePaise?: number; termMonths?: number; whiteLabel?: boolean;
  basicPricePaise?: number; fullPricePaise?: number; freeAccounts?: number; maxTrials?: number; trialDays?: number;
  referralPercent?: number; referralMonths?: number; volumeDiscounts?: unknown; conditions?: string | null; isActive?: boolean;
}

export async function updatePartnerTier(id: string, input: TierInput) {
  const existing = await prisma.partnerTier.findUnique({ where: { id } });
  if (!existing) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tier not found.");
  const { volumeDiscounts, ...rest } = input;
  const data: Prisma.PartnerTierUpdateInput = { ...rest };
  if (volumeDiscounts !== undefined) data.volumeDiscounts = normalizeDiscounts(volumeDiscounts) as Prisma.InputJsonValue;
  return prisma.partnerTier.update({ where: { id }, data });
}

export async function assignPartnerTier(partnerTenantId: string, tierId: string | null) {
  const partner = await prisma.tenant.findFirst({ where: { id: partnerTenantId, type: "WHITE_LABEL" }, select: { id: true, partnerTierId: true } });
  if (!partner) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Partner not found.");
  if (tierId) {
    const tier = await prisma.partnerTier.findFirst({ where: { id: tierId, isActive: true }, select: { id: true } });
    if (!tier) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tier not found or inactive.");
  }
  return prisma.tenant.update({
    where: { id: partner.id },
    data: { partnerTierId: tierId, partnerTierSince: tierId && tierId !== partner.partnerTierId ? new Date() : undefined },
    select: { id: true, partnerTierId: true, partnerTierSince: true },
  });
}

// ---------------------------------------------------------------------------
// Counting
// ---------------------------------------------------------------------------

function childSubscriptions(partnerTenantId: string): Prisma.SubscriptionWhereInput {
  return { tenant: { parentTenantId: partnerTenantId, type: "BUSINESS" } };
}

async function counts(db: Tx | typeof prisma, partner: { id: string; partnerTierSince: Date | null }, termMonths: number, now: Date) {
  // Free accounts reset each tier term, counted from when the tier started.
  let termStart = partner.partnerTierSince ?? new Date(0);
  while (addMonths(termStart, termMonths) <= now) termStart = addMonths(termStart, termMonths);
  const [paidCustomers, activeTrials, freeUsed] = await Promise.all([
    db.subscription.count({ where: { ...childSubscriptions(partner.id), status: SubscriptionStatus.ACTIVE, isTrial: false, currentPeriodEnd: { gt: now } } }),
    db.subscription.count({ where: { ...childSubscriptions(partner.id), status: SubscriptionStatus.ACTIVE, isTrial: true, trialEndsAt: { gt: now } } }),
    db.partnerAccountCharge.count({ where: { partnerTenantId: partner.id, free: true, createdAt: { gte: termStart } } }),
  ]);
  return { paidCustomers, activeTrials, freeUsed, termStart };
}

async function partnerWithTier(db: Tx | typeof prisma, partnerTenantId: string) {
  return db.tenant.findFirst({
    where: { id: partnerTenantId, type: "WHITE_LABEL" },
    select: { id: true, partnerTierSince: true, partnerTier: true },
  });
}

export async function getPartnerProgramStatus(partnerTenantId: string, now = new Date()) {
  const partner = await partnerWithTier(prisma, partnerTenantId);
  if (!partner) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Partner not found.");
  const wallet = await prisma.wallet.findUnique({
    where: { tenantId_type: { tenantId: partner.id, type: WalletType.PARTNER_CREDIT } },
    select: { balanceCredits: true, creditLimit: true, billingMode: true },
  });
  if (!partner.partnerTier) return { tier: null, wallet };
  const c = await counts(prisma, partner, partner.partnerTier.termMonths, now);
  const renewalsDue = await prisma.subscription.count({
    where: {
      ...childSubscriptions(partner.id), status: SubscriptionStatus.ACTIVE, isTrial: false,
      currentPeriodEnd: { gt: now, lte: new Date(now.getTime() + RENEW_WINDOW_DAYS * 86_400_000) },
    },
  });
  const tier = partner.partnerTier;
  return {
    tier,
    wallet,
    paidCustomers: c.paidCustomers,
    activeTrials: c.activeTrials,
    trialsLeft: Math.max(0, tier.maxTrials - c.activeTrials),
    freeAccountsUsed: c.freeUsed,
    freeAccountsLeft: Math.max(0, tier.freeAccounts - c.freeUsed),
    termStartedAt: c.termStart,
    renewalsDueIn30Days: renewalsDue,
    prices: {
      BASIC: quoteYear(tier, "BASIC", { paidCustomers: c.paidCustomers, freeUsed: tier.freeAccounts }),
      FULL: quoteYear(tier, "FULL", { paidCustomers: c.paidCustomers, freeUsed: tier.freeAccounts }),
    },
  };
}

// ---------------------------------------------------------------------------
// Trials
// ---------------------------------------------------------------------------

/**
 * Called inside the customer-create transaction. Returns subscription fields
 * for a trial, or null when the partner has no tier (earlier behaviour).
 */
export async function trialSubscriptionFields(tx: Tx, partnerTenantId: string, now = new Date()) {
  const partner = await partnerWithTier(tx, partnerTenantId);
  const tier = partner?.partnerTier;
  if (!partner || !tier) return null;
  const c = await counts(tx, partner, tier.termMonths, now);
  if (c.activeTrials >= tier.maxTrials) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `Your tier allows ${tier.maxTrials} trials at a time. Activate or let a trial end first.`);
  }
  const trialEndsAt = new Date(now.getTime() + tier.trialDays * 86_400_000);
  return { isTrial: true, trialEndsAt, currentPeriodStart: now, currentPeriodEnd: trialEndsAt };
}

/** Trials past their end date become EXPIRED. Run by the background job. */
export async function expirePartnerTrials(now = new Date()): Promise<number> {
  const result = await prisma.subscription.updateMany({
    where: { status: SubscriptionStatus.ACTIVE, isTrial: true, trialEndsAt: { lte: now } },
    data: { status: SubscriptionStatus.EXPIRED },
  });
  return result.count;
}

// ---------------------------------------------------------------------------
// Charges
// ---------------------------------------------------------------------------

async function charge(tx: Tx, args: {
  partnerTenantId: string; customerTenantId: string; subscriptionId: string | null; kind: "ACTIVATION" | "RENEWAL" | "UPGRADE";
  quote: Quote; periodStart: Date; periodEnd: Date; actorUserId?: string;
}) {
  const record = await tx.partnerAccountCharge.create({
    data: {
      partnerTenantId: args.partnerTenantId, customerTenantId: args.customerTenantId, subscriptionId: args.subscriptionId,
      kind: args.kind, level: args.quote.level, periodStart: args.periodStart, periodEnd: args.periodEnd,
      listPricePaise: args.quote.listPricePaise, discountPercent: args.quote.discountPercent,
      chargedPaise: args.quote.chargedPaise, free: args.quote.free, actorUserId: args.actorUserId ?? null,
    },
  });
  if (args.quote.chargedPaise <= 0) return record;
  const { transaction } = await applyWalletEntryInTransaction(tx, {
    tenantId: args.partnerTenantId,
    walletType: WalletType.PARTNER_CREDIT,
    actorUserId: args.actorUserId ?? null,
    type: WalletTransactionType.PARTNER_ACCOUNT_FEE,
    direction: WalletTransactionDirection.DEBIT,
    amountCredits: args.quote.chargedPaise,
    reason: `${args.kind === "UPGRADE" ? "Upgrade" : args.kind === "RENEWAL" ? "Renewal" : "Activation"} of customer account (${args.quote.level.toLowerCase()})`,
    referenceType: "partner_account_charge",
    referenceId: record.id,
    metadata: { customerTenantId: args.customerTenantId, discountPercent: args.quote.discountPercent, listPricePaise: args.quote.listPricePaise },
  });
  return tx.partnerAccountCharge.update({ where: { id: record.id }, data: { walletTransactionId: transaction.id } });
}

function serializable<T>(fn: (tx: Tx) => Promise<T>) {
  return prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

async function loadCustomer(tx: Tx, partnerTenantId: string, customerTenantId: string) {
  const customer = await tx.tenant.findFirst({
    where: { id: customerTenantId, parentTenantId: partnerTenantId, type: "BUSINESS" },
    select: {
      id: true,
      subscriptions: { orderBy: { createdAt: "desc" }, take: 1, include: { plan: { select: { id: true, partnerLevel: true, name: true } } } },
    },
  });
  if (!customer) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer not found.");
  return { customer, subscription: customer.subscriptions[0] ?? null };
}

/** Turn a trial (or an expired account) into a paid year, charging the partner wallet. */
export async function activateCustomerAccount(partnerTenantId: string, customerTenantId: string, actorUserId?: string, now = new Date()) {
  return serializable(async (tx) => {
    const partner = await partnerWithTier(tx, partnerTenantId);
    const tier = partner?.partnerTier;
    if (!partner || !tier) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Your account has no partner tier yet. Ask NexaFlow to assign one.");
    const { subscription } = await loadCustomer(tx, partner.id, customerTenantId);
    if (!subscription) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a plan for this customer first.");
    if (subscription.status === SubscriptionStatus.ACTIVE && !subscription.isTrial) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This customer is already paid. Renew it instead.");
    }
    const c = await counts(tx, partner, tier.termMonths, now);
    const quote = quoteYear(tier, levelOf(subscription.plan), { paidCustomers: c.paidCustomers, freeUsed: c.freeUsed });
    const periodEnd = addMonths(now, YEAR_MONTHS);
    const active = subscription.status === SubscriptionStatus.ACTIVE
      ? await tx.subscription.update({
          where: { id: subscription.id },
          data: { isTrial: false, trialEndsAt: null, currentPeriodStart: now, currentPeriodEnd: periodEnd },
        })
      : await tx.subscription.create({
          data: { tenantId: customerTenantId, planId: subscription.planId, status: SubscriptionStatus.ACTIVE, currentPeriodStart: now, currentPeriodEnd: periodEnd },
        });
    const record = await charge(tx, {
      partnerTenantId: partner.id, customerTenantId, subscriptionId: active.id, kind: "ACTIVATION", quote, periodStart: now, periodEnd, actorUserId,
    });
    return { subscription: active, charge: record };
  });
}

/** Extend a paid account by a year from its current end (allowed in the last 30 days or after it ended). */
export async function renewCustomerAccount(partnerTenantId: string, customerTenantId: string, actorUserId?: string, now = new Date()) {
  return serializable(async (tx) => {
    const partner = await partnerWithTier(tx, partnerTenantId);
    const tier = partner?.partnerTier;
    if (!partner || !tier) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Your account has no partner tier yet.");
    const { subscription } = await loadCustomer(tx, partner.id, customerTenantId);
    if (!subscription || subscription.isTrial) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Only paid customers can be renewed; activate trials instead.");
    if (subscription.currentPeriodEnd.getTime() - now.getTime() > RENEW_WINDOW_DAYS * 86_400_000) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, `Renewal opens ${RENEW_WINDOW_DAYS} days before the current year ends.`);
    }
    const c = await counts(tx, partner, tier.termMonths, now);
    const quote = quoteYear(tier, levelOf(subscription.plan), { paidCustomers: c.paidCustomers, freeUsed: c.freeUsed });
    const periodStart = subscription.currentPeriodEnd > now ? subscription.currentPeriodEnd : now;
    const periodEnd = addMonths(periodStart, YEAR_MONTHS);
    const renewed = subscription.status === SubscriptionStatus.ACTIVE
      ? await tx.subscription.update({ where: { id: subscription.id }, data: { currentPeriodEnd: periodEnd } })
      : await tx.subscription.create({
          data: { tenantId: customerTenantId, planId: subscription.planId, status: SubscriptionStatus.ACTIVE, currentPeriodStart: periodStart, currentPeriodEnd: periodEnd },
        });
    const record = await charge(tx, {
      partnerTenantId: partner.id, customerTenantId, subscriptionId: renewed.id, kind: "RENEWAL", quote, periodStart, periodEnd, actorUserId,
    });
    return { subscription: renewed, charge: record };
  });
}

/**
 * Inside the plan-change transaction: for tier partners, keep the current
 * trial or paid period on the new plan (no free extension) and charge the
 * prorated difference when a paid account moves from basic to full.
 */
export async function planChangeForTierPartner(tx: Tx, args: {
  partnerTenantId: string; customerTenantId: string;
  current: { id: string; isTrial: boolean; trialEndsAt: Date | null; currentPeriodStart: Date; currentPeriodEnd: Date; plan: { partnerLevel: string | null } } | null;
  newPlan: { partnerLevel: string | null };
  actorUserId?: string;
  now?: Date;
}): Promise<{ isTrial: boolean; trialEndsAt: Date | null; currentPeriodStart: Date; currentPeriodEnd: Date } | null> {
  const now = args.now ?? new Date();
  const partner = await partnerWithTier(tx, args.partnerTenantId);
  const tier = partner?.partnerTier;
  if (!partner || !tier || !args.current) return null;
  const period = {
    isTrial: args.current.isTrial, trialEndsAt: args.current.trialEndsAt,
    currentPeriodStart: args.current.currentPeriodStart, currentPeriodEnd: args.current.currentPeriodEnd,
  };
  if (args.current.isTrial) return period;
  const from: PartnerLevel = levelOf(args.current.plan);
  const to: PartnerLevel = levelOf(args.newPlan);
  const c = await counts(tx, partner, tier.termMonths, now);
  const daysLeft = Math.ceil((args.current.currentPeriodEnd.getTime() - now.getTime()) / 86_400_000);
  const quote = quoteUpgrade(tier, from, to, { paidCustomers: c.paidCustomers, daysLeft });
  if (quote.chargedPaise > 0) {
    await charge(tx, {
      partnerTenantId: partner.id, customerTenantId: args.customerTenantId, subscriptionId: args.current.id, kind: "UPGRADE",
      quote, periodStart: now, periodEnd: args.current.currentPeriodEnd, actorUserId: args.actorUserId,
    });
  }
  return period;
}

export async function listPartnerCharges(partnerTenantId: string, limit = 100) {
  return prisma.partnerAccountCharge.findMany({
    where: { partnerTenantId }, orderBy: { createdAt: "desc" }, take: Math.min(500, limit),
  });
}
