import { addPlanMonths as addMonths } from "../lib/planPeriod";
import { assertPartnerFirstTermPaid, firstTermPaymentRequired, firstTermPaymentSelect } from "./partnerFirstTerm.service";
import { prisma, Prisma, SubscriptionStatus } from "@nexaflow/db";
import { ApiError, ErrorCodes, WalletTransactionDirection, WalletTransactionType, WalletType } from "@nexaflow/shared";
import { applyWalletEntryInTransaction } from "./wallet.service";
import { getPartnerDomainSleepStatus, wakePartnerDomains } from "./partnerDomainSleep.service";
import { lockTenantPlans } from "./customerPlanCheckout.service";
import { consumePrepaidAccount, findBundlePurchaseReplay, findPrepaidAccount, getAccountBundleStatus, lockPartnerAccountEntitlements, purchaseAccountBundleInTransaction, type AccountBundlePurchaseInput } from "./partnerAccountBundles.service";
import { invalidatePartnerCustomerAuth, restorePaidPartnerCustomer } from "./partnerAccountLifecycle.service";
import { partnerCommerceTransaction as serializable } from "./partnerCommerceTransaction";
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

// ---------------------------------------------------------------------------
// Tiers (Super Admin)
// ---------------------------------------------------------------------------

export async function listPartnerTiers() {
  return prisma.partnerTier.findMany({
    orderBy: { sortOrder: "asc" },
    include: { _count: { select: { partners: true } }, accountBundles: { orderBy: { createdAt: "asc" } } },
  });
}

export async function listPublicPartnerTierTerms() {
  return prisma.partnerTier.findMany({
    where: { isActive: true, code: { in: ["REFERRAL", "RESELLER", "FREE_WHITE_LABEL", "PAID_WHITE_LABEL", "WHITE_LABEL_2_YEAR"] } },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
    select: { code: true, feePaise: true, termMonths: true, freeAccounts: true, includedFullAccounts: true, basicPricePaise: true, fullPricePaise: true, referralPercent: true, referralMonths: true },
  });
}

export interface TierInput {
  name?: string; description?: string | null; feePaise?: number; termMonths?: number; whiteLabel?: boolean;
  basicPricePaise?: number; fullPricePaise?: number; freeAccounts?: number; maxTrials?: number; trialDays?: number;
  includedFullAccounts?: number; accountBundlesEnabled?: boolean; unpaidActivationEnabled?: boolean; activationGraceDays?: number;
  referralPercent?: number; referralMonths?: number; volumeDiscounts?: unknown; conditions?: string | null; isActive?: boolean;
}

export async function updatePartnerTier(id: string, input: TierInput, db: Tx | typeof prisma = prisma) {
  const existing = await db.partnerTier.findUnique({ where: { id } });
  if (!existing) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Tier not found.");
  const { volumeDiscounts, ...rest } = input;
  const data: Prisma.PartnerTierUpdateInput = { ...rest };
  if (volumeDiscounts !== undefined) data.volumeDiscounts = normalizeDiscounts(volumeDiscounts) as Prisma.InputJsonValue;
  return db.partnerTier.update({ where: { id }, data });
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
  const [paidCustomers, activeTrials, freeUsed, freeFullUsed] = await Promise.all([
    db.subscription.count({ where: { ...childSubscriptions(partner.id), status: SubscriptionStatus.ACTIVE, isTrial: false, currentPeriodEnd: { gt: now } } }),
    db.tenant.count({ where: { parentTenantId: partner.id, type: "BUSINESS", OR: [
      { partnerActivationDueAt: { gt: now } },
      { subscriptions: { some: { status: SubscriptionStatus.ACTIVE, isTrial: true, trialEndsAt: { gt: now } } } },
    ] } }),
    db.partnerAccountCharge.count({ where: { partnerTenantId: partner.id, free: true, level: "BASIC", createdAt: { gte: termStart } } }),
    db.partnerAccountCharge.count({ where: { partnerTenantId: partner.id, free: true, level: "FULL", createdAt: { gte: termStart } } }),
  ]);
  return { paidCustomers, activeTrials, freeUsed, freeFullUsed, termStart };
}

async function partnerWithTier(db: Tx | typeof prisma, partnerTenantId: string) {
  return db.tenant.findFirst({
    where: { id: partnerTenantId, type: "WHITE_LABEL" },
    select: { id: true, status: true, partnerTierSince: true, ...firstTermPaymentSelect, partnerTier: true },
  });
}

// ---------------------------------------------------------------------------
// Tier fee
// ---------------------------------------------------------------------------

const FEE_PAY_WINDOW_DAYS = 30;
/** A newly assigned paid tier can be used this long before the first fee is required. */
export const FEE_GRACE_DAYS = 7;

/** Pure: whether the partner's own tier fee is due, and whether it can be paid now. */
export function tierFeeStatus(
  tier: { feePaise: number; termMonths: number } | null,
  paidUntil: Date | null,
  now: Date,
  tierSince: Date | null = null,
  partnerFirstTermPaymentRequired = false,
) {
  const firstPaymentRequired = firstTermPaymentRequired({ partnerFirstTermPaymentRequired, partnerTierPaidUntil: paidUntil });
  const feePaise = tier?.feePaise ?? 0;
  if (!tier || feePaise <= 0) return { feePaise: 0, paidUntil, dueBy: null as Date | null, overdue: false, canPay: false, nextPaidUntil: null as Date | null, firstPaymentRequired };
  const dueBy = paidUntil ?? (firstPaymentRequired ? tierSince ?? now : new Date((tierSince ?? now).getTime() + FEE_GRACE_DAYS * 86_400_000));
  const overdue = firstPaymentRequired || dueBy <= now;
  const paidAhead = !!paidUntil && paidUntil > now;
  const canPay = !paidAhead || paidUntil!.getTime() - now.getTime() <= FEE_PAY_WINDOW_DAYS * 86_400_000;
  const start = paidAhead ? paidUntil! : now;
  return { feePaise, paidUntil, dueBy, overdue, canPay, nextPaidUntil: addMonths(start, tier.termMonths), firstPaymentRequired };
}

const FEE_DUE_MESSAGE = "Your partner tier fee is due. Pay it from Partner plan to activate or renew customers.";

function assertTierFeePaid(partner: NonNullable<Awaited<ReturnType<typeof partnerWithTier>>>, now: Date) {
  assertPartnerFirstTermPaid(partner);
  if (tierFeeStatus(partner.partnerTier, partner.partnerTierPaidUntil, now, partner.partnerTierSince).overdue) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, FEE_DUE_MESSAGE);
  }
}

/**
 * Charge a tier fee inside the caller's serializable transaction. A setup
 * reference can tie an initial charge to a specific hostname reservation.
 */
export async function payTierFeeInTransaction(
  tx: Tx,
  partner: {
    id: string;
    partnerTierSince: Date | null;
    partnerTierPaidUntil: Date | null;
    partnerTier: { id: string; name: string; feePaise: number; termMonths: number } | null;
  },
  actorUserId: string | undefined,
  now: Date,
  setupReference?: string,
) {
  const tier = partner.partnerTier;
  if (!tier) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Your account has no partner tier yet.");
  const status = tierFeeStatus(tier, partner.partnerTierPaidUntil, now, partner.partnerTierSince);
  const paidUntil = status.nextPaidUntil;
  if (!paidUntil || status.feePaise <= 0) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Your tier has no fee.");
  if (!status.canPay) throw new ApiError(ErrorCodes.CONFLICT, 409, "Your tier fee is already paid. You can renew in the last 30 days.");
  const paidFrom = partner.partnerTierPaidUntil && partner.partnerTierPaidUntil > now ? partner.partnerTierPaidUntil : now;
  const { transaction } = await applyWalletEntryInTransaction(tx, {
    tenantId: partner.id,
    walletType: WalletType.PARTNER_CREDIT,
    actorUserId: actorUserId ?? null,
    type: WalletTransactionType.PARTNER_TIER_FEE,
    direction: WalletTransactionDirection.DEBIT,
    amountCredits: status.feePaise,
    reason: `${tier.name} fee until ${paidUntil.toISOString().slice(0, 10)}`,
    referenceType: "partner_tier_fee",
    referenceId: setupReference ?? `${partner.id}:${paidUntil.toISOString()}`,
    metadata: {
      tierId: tier.id, paidFrom: paidFrom.toISOString(), paidUntil: paidUntil.toISOString(),
      ...(setupReference ? { termMonths: tier.termMonths } : {}),
    },
  });
  await tx.tenant.update({ where: { id: partner.id }, data: { partnerTierPaidUntil: paidUntil } });
  return { paidUntil, chargedPaise: status.feePaise, walletTransactionId: transaction.id };
}

/**
 * Pays one term of the partner's tier fee from its PARTNER_CREDIT wallet.
 * Allowed when overdue or in the last 30 days; the new term starts where the
 * paid one ends, so paying early never loses days. Serializable, so two
 * clicks can't both pay.
 */
export async function payTierFee(
  partnerTenantId: string,
  actorUserId?: string,
  now = new Date(),
  expected?: { tierId: string; amountPaise: number; termMonths: number; paidUntil: Date | null },
) {
  const pay = () => serializable(async (tx) => {
    const partner = await partnerWithTier(tx, partnerTenantId);
    if (!partner?.partnerTier) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Your account has no partner tier yet.");
    const tier = partner.partnerTier;
    if (tier.isActive === false) throw new ApiError(ErrorCodes.CONFLICT, 409, "Your assigned partner tier is inactive. Contact Support before paying.");
    if (expected && (tier.id !== expected.tierId || tier.feePaise !== expected.amountPaise ||
        tier.termMonths !== expected.termMonths || partner.partnerTierPaidUntil?.getTime() !== expected.paidUntil?.getTime())) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "Your partner plan terms changed. Refresh your plan and review the price and term before paying.");
    }
    const receipt = await payTierFeeInTransaction(tx, partner, actorUserId, now);
    return { receipt, firstPaidTerm: partner.partnerTierPaidUntil === null };
  });
  let paid;
  try {
    paid = await pay();
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034") throw error;
    paid = await pay();
  }
  if (paid.firstPaidTerm) {
    await (await import("./whiteLabelSetupEmail.service")).requestSavedWhiteLabelSetupEmails(partnerTenantId).catch(() => undefined);
  }
  return paid.receipt;
}

/** Super Admin: record a fee paid outside the wallet (bank transfer, waiver). */
export async function setTierFeePaidUntil(partnerTenantId: string, paidUntil: Date | null) {
  const partner = await prisma.tenant.findFirst({ where: { id: partnerTenantId, type: "WHITE_LABEL" }, select: { id: true, partnerTierPaidUntil: true } });
  if (!partner) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Partner not found.");
  await prisma.tenant.update({ where: { id: partner.id }, data: { partnerTierPaidUntil: paidUntil } });
  return { before: partner.partnerTierPaidUntil, paidUntil };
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
  const bundles = await getAccountBundleStatus(partner.id, tier);
  const nextPrice = (level: PartnerLevel) => {
    const quote = quoteYear(tier, level, { paidCustomers: c.paidCustomers, freeUsed: c.freeUsed, freeFullUsed: c.freeFullUsed });
    return bundles.remaining[level] > 0 && !quote.free ? { ...quote, chargedPaise: 0 } : quote;
  };
  return {
    tier,
    wallet,
    tierFee: tierFeeStatus(tier, partner.partnerTierPaidUntil, now, partner.partnerTierSince, partner.partnerFirstTermPaymentRequired),
    domainSleep: await getPartnerDomainSleepStatus(partner.id, now),
    paidCustomers: c.paidCustomers,
    activeTrials: c.activeTrials,
    trialsLeft: Math.max(0, tier.maxTrials - c.activeTrials),
    freeAccountsUsed: c.freeUsed,
    freeAccountsLeft: Math.max(0, tier.freeAccounts - c.freeUsed),
    includedFullAccountsUsed: c.freeFullUsed,
    includedFullAccountsLeft: Math.max(0, tier.includedFullAccounts - c.freeFullUsed),
    accountBundles: bundles,
    activationPolicy: { enabled: tier.unpaidActivationEnabled, graceDays: tier.activationGraceDays },
    termStartedAt: c.termStart,
    renewalsDueIn30Days: renewalsDue,
    prices: {
      BASIC: nextPrice("BASIC"),
      FULL: nextPrice("FULL"),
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
  if (partner) assertPartnerFirstTermPaid(partner);
  const tier = partner?.partnerTier;
  if (!partner || !tier) return null;
  const c = await counts(tx, partner, tier.termMonths, now);
  if (c.activeTrials >= tier.maxTrials) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `Your tier allows ${tier.maxTrials} trials at a time. Activate or let a trial end first.`);
  }
  const days = tier.unpaidActivationEnabled ? tier.activationGraceDays : tier.trialDays;
  const trialEndsAt = new Date(now.getTime() + days * 86_400_000);
  return { isTrial: true, trialEndsAt, currentPeriodStart: now, currentPeriodEnd: trialEndsAt };
}

/** Explicit enrollment on creation only; changing a tier never backfills existing customers. */
export async function recordPartnerActivationDeadline(tx: Tx, partnerTenantId: string, customerTenantId: string, now: Date) {
  const partner = await partnerWithTier(tx, partnerTenantId);
  if (partner) assertPartnerFirstTermPaid(partner);
  const tier = partner?.partnerTier;
  if (!partner || !tier?.unpaidActivationEnabled) return null;
  await lockPartnerAccountEntitlements(tx, partnerTenantId);
  const c = await counts(tx, partner, tier.termMonths, now);
  const counted = await tx.subscription.findFirst({ where: { tenantId: customerTenantId, status: SubscriptionStatus.ACTIVE, isTrial: true, trialEndsAt: { gt: now } }, select: { id: true } });
  if (c.activeTrials > tier.maxTrials || (!counted && c.activeTrials >= tier.maxTrials)) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Your trial account capacity is full. Activate a customer before adding another.");
  }
  const dueAt = new Date(now.getTime() + tier.activationGraceDays * 86_400_000);
  const enrolled = await tx.tenant.updateMany({ where: { id: customerTenantId, parentTenantId: partnerTenantId, type: "BUSINESS", partnerActivationDueAt: null }, data: { partnerActivationDueAt: dueAt } });
  return enrolled.count ? dueAt : null;
}

export async function purchasePartnerAccountBundle(partnerTenantId: string, input: AccountBundlePurchaseInput, actorUserId: string, now = new Date()) {
  return serializable(async tx => {
    await lockPartnerAccountEntitlements(tx, partnerTenantId);
    const replay = await findBundlePurchaseReplay(tx, partnerTenantId, input);
    if (replay) return { purchase: replay, replayed: true };
    const partner = await partnerWithTier(tx, partnerTenantId);
    if (!partner?.partnerTier?.accountBundlesEnabled || partner.status !== "ACTIVE") {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Account bundles are not enabled for this partner tier.");
    }
    assertTierFeePaid(partner, now);
    const purchase = await purchaseAccountBundleInTransaction(tx, { partnerTenantId, tierId: partner.partnerTier.id, input, actorUserId });
    return { purchase, replayed: false };
  });
}

/** How many more trials the partner can open right now (0 when it has no tier). */
export async function trialSlotsLeft(partnerTenantId: string, now = new Date()): Promise<number> {
  const partner = await partnerWithTier(prisma, partnerTenantId);
  const tier = partner?.partnerTier;
  if (!partner || !tier || firstTermPaymentRequired(partner)) return 0;
  const c = await counts(prisma, partner, tier.termMonths, now);
  return Math.max(0, tier.maxTrials - c.activeTrials);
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

interface YearlyAccountTerms {
  subscriptionId: string;
  planId: string;
  currentPeriodEnd: string;
  level: PartnerLevel;
  chargedPaise: number;
  funding: "INCLUDED" | "PREPAID" | "WALLET" | "NO_CHARGE";
}

export interface PartnerActivationOptions {
  allowWalletCharge?: boolean;
  expectedQuote?: YearlyAccountTerms;
}

async function charge(tx: Tx, args: {
  partnerTenantId: string; customerTenantId: string; subscriptionId: string | null; kind: "ACTIVATION" | "RENEWAL" | "UPGRADE";
  quote: Quote; periodStart: Date; periodEnd: Date; actorUserId?: string;
  bundlePurchaseId?: string | null;
}) {
  const record = await tx.partnerAccountCharge.create({
    data: {
      partnerTenantId: args.partnerTenantId, customerTenantId: args.customerTenantId, subscriptionId: args.subscriptionId,
      kind: args.kind, level: args.quote.level, periodStart: args.periodStart, periodEnd: args.periodEnd,
      listPricePaise: args.quote.listPricePaise, discountPercent: args.quote.discountPercent,
      chargedPaise: args.quote.chargedPaise, free: args.quote.free, actorUserId: args.actorUserId ?? null,
      bundlePurchaseId: args.bundlePurchaseId ?? null,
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

async function loadCustomer(tx: Tx, partnerTenantId: string, customerTenantId: string) {
  const customer = await tx.tenant.findFirst({
    where: { id: customerTenantId, parentTenantId: partnerTenantId, type: "BUSINESS" },
    select: {
      id: true,
      subscriptions: { orderBy: { createdAt: "desc" }, take: 1, include: { plan: { select: { id: true, partnerLevel: true, partnerYearlyPricePaise: true, name: true, displayName: true } } } },
    },
  });
  if (!customer) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Customer not found.");
  return { customer, subscription: customer.subscriptions[0] ?? null };
}

async function yearlyCustomerAccount(tx: Tx, partnerTenantId: string, customerTenantId: string, action: "activate" | "renew", now: Date) {
  const partner = await partnerWithTier(tx, partnerTenantId);
  const tier = partner?.partnerTier;
  if (!partner || !tier) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Your account has no partner tier yet. Ask Nexadly to assign one.");
  if (partner.status !== "ACTIVE") throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This partner account is not active.");
  assertTierFeePaid(partner, now);
  const { subscription } = await loadCustomer(tx, partner.id, customerTenantId);
  if (action === "activate") {
    if (!subscription) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a plan for this customer first.");
    if (subscription.status === SubscriptionStatus.ACTIVE && !subscription.isTrial && subscription.currentPeriodEnd > now) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This customer is already paid. Renew it instead.");
    }
  } else {
    if (!subscription || subscription.isTrial) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Only paid customers can be renewed. Activate trials first.");
    if (subscription.currentPeriodEnd.getTime() - now.getTime() > RENEW_WINDOW_DAYS * 86_400_000) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, `Renewal opens ${RENEW_WINDOW_DAYS} days before the current year ends.`);
    }
  }

  const level = levelOf(subscription.plan);
  const usage = await counts(tx, partner, tier.termMonths, now);
  const planPricePaise = subscription.plan.partnerYearlyPricePaise;
  const listed = quoteYear(tier, level, { ...usage, planPricePaise });
  // Prepaid accounts were bought at the tier's account price, so they don't cover larger plans.
  const prepaid = listed.free || planPricePaise != null ? null : await findPrepaidAccount(tx, partner.id, level);
  const quote = prepaid ? { ...listed, chargedPaise: 0 } : listed;
  let funding: YearlyAccountTerms["funding"] = quote.chargedPaise > 0 ? "WALLET" : "NO_CHARGE";
  if (listed.free) funding = "INCLUDED";
  if (prepaid) funding = "PREPAID";
  const terms: YearlyAccountTerms = {
    subscriptionId: subscription.id,
    planId: subscription.planId,
    currentPeriodEnd: subscription.currentPeriodEnd.toISOString(),
    level,
    chargedPaise: quote.chargedPaise,
    funding,
  };
  return { subscription, quote, terms, prepaid };
}

export async function reviewYearlyCustomerAccount(partnerTenantId: string, customerTenantId: string, action: "activate" | "renew", now = new Date()) {
  return serializable(async tx => {
    const { subscription, terms } = await yearlyCustomerAccount(tx, partnerTenantId, customerTenantId, action, now);
    return { terms, planName: subscription.plan.displayName || subscription.plan.name };
  });
}

async function confirmYearlyAccountTerms(tx: Tx, partnerTenantId: string, account: Awaited<ReturnType<typeof yearlyCustomerAccount>>, options: PartnerActivationOptions) {
  const { prepaid, terms } = account;
  const expected = options.expectedQuote;
  if (expected && (expected.subscriptionId !== terms.subscriptionId || expected.planId !== terms.planId ||
      expected.currentPeriodEnd !== terms.currentPeriodEnd || expected.level !== terms.level ||
      expected.chargedPaise !== terms.chargedPaise || expected.funding !== terms.funding)) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The customer plan, price or funding changed. Review the new terms before continuing.");
  }
  if (options.allowWalletCharge === false && terms.chargedPaise > 0) {
    throw new ApiError(ErrorCodes.QUOTA_EXCEEDED, 402, "Prepaid wholesale account capacity is required before activating this retail payment.");
  }
  if (prepaid) await consumePrepaidAccount(tx, partnerTenantId, prepaid);
}

/** Turn a trial (or an expired account) into a paid year, charging the partner wallet. */
export async function activateCustomerAccount(partnerTenantId: string, customerTenantId: string, actorUserId?: string, now = new Date(), options: PartnerActivationOptions = {}) {
  const result = await serializable(tx => activateCustomerAccountInTransaction(tx, partnerTenantId, customerTenantId, actorUserId, now, options));
  if (result.reactivated) await invalidatePartnerCustomerAuth(customerTenantId);
  return result;
}

export async function activateCustomerAccountInTransaction(tx: Tx, partnerTenantId: string, customerTenantId: string, actorUserId?: string, now = new Date(), options: PartnerActivationOptions = {}) {
  await lockTenantPlans(tx, customerTenantId);
  await lockPartnerAccountEntitlements(tx, partnerTenantId);
  const account = await yearlyCustomerAccount(tx, partnerTenantId, customerTenantId, "activate", now);
  await confirmYearlyAccountTerms(tx, partnerTenantId, account, options);
  const { subscription, quote, prepaid } = account;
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
    partnerTenantId, customerTenantId, subscriptionId: active.id, kind: "ACTIVATION", quote, periodStart: now, periodEnd, actorUserId, bundlePurchaseId: prepaid?.id,
  });
  await wakePartnerDomains(tx, partnerTenantId);
  const reactivated = await restorePaidPartnerCustomer(tx, partnerTenantId, customerTenantId, actorUserId, now);
  return { subscription: active, charge: record, reactivated };
}

/** Extend a paid account by a year from its current end (allowed in the last 30 days or after it ended). */
export async function renewCustomerAccount(partnerTenantId: string, customerTenantId: string, actorUserId?: string, now = new Date(), options: PartnerActivationOptions = {}) {
  const result = await serializable(tx => renewCustomerAccountInTransaction(tx, partnerTenantId, customerTenantId, actorUserId, now, options));
  if (result.reactivated) await invalidatePartnerCustomerAuth(customerTenantId);
  return result;
}

export async function renewCustomerAccountInTransaction(tx: Tx, partnerTenantId: string, customerTenantId: string, actorUserId?: string, now = new Date(), options: PartnerActivationOptions = {}) {
  await lockTenantPlans(tx, customerTenantId);
  await lockPartnerAccountEntitlements(tx, partnerTenantId);
  const account = await yearlyCustomerAccount(tx, partnerTenantId, customerTenantId, "renew", now);
  await confirmYearlyAccountTerms(tx, partnerTenantId, account, options);
  const { subscription, quote, prepaid } = account;
  const periodStart = subscription.currentPeriodEnd > now ? subscription.currentPeriodEnd : now;
  const periodEnd = addMonths(periodStart, YEAR_MONTHS);
  const renewed = subscription.status === SubscriptionStatus.ACTIVE
    ? await tx.subscription.update({ where: { id: subscription.id }, data: { currentPeriodEnd: periodEnd } })
    : await tx.subscription.create({
        data: { tenantId: customerTenantId, planId: subscription.planId, status: SubscriptionStatus.ACTIVE, currentPeriodStart: periodStart, currentPeriodEnd: periodEnd },
      });
  const record = await charge(tx, {
    partnerTenantId, customerTenantId, subscriptionId: renewed.id, kind: "RENEWAL", quote, periodStart, periodEnd, actorUserId, bundlePurchaseId: prepaid?.id,
  });
  await wakePartnerDomains(tx, partnerTenantId);
  const reactivated = await restorePaidPartnerCustomer(tx, partnerTenantId, customerTenantId, actorUserId, now);
  return { subscription: renewed, charge: record, reactivated };
}

/**
 * Inside the plan-change transaction: for tier partners, keep the current
 * trial or paid period on the new plan (no free extension) and charge the
 * prorated difference when a paid account moves from basic to full.
 */
export async function planChangeForTierPartner(tx: Tx, args: {
  partnerTenantId: string; customerTenantId: string;
  current: { id: string; isTrial: boolean; trialEndsAt: Date | null; currentPeriodStart: Date; currentPeriodEnd: Date; plan: { partnerLevel: string | null; partnerYearlyPricePaise: number | null } } | null;
  newPlan: { partnerLevel: string | null; partnerYearlyPricePaise: number | null };
  actorUserId?: string;
  canCharge?: boolean;
  now?: Date;
}): Promise<{ isTrial: boolean; trialEndsAt: Date | null; currentPeriodStart: Date; currentPeriodEnd: Date } | null> {
  const now = args.now ?? new Date();
  const partner = await partnerWithTier(tx, args.partnerTenantId);
  if (partner) assertPartnerFirstTermPaid(partner);
  const tier = partner?.partnerTier;
  if (!partner || !tier) return null;
  if (!args.current || args.current.currentPeriodEnd <= now || (args.current.isTrial && args.current.trialEndsAt && args.current.trialEndsAt <= now)) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Activate or renew this customer before changing their plan.");
  }
  const period = {
    isTrial: args.current.isTrial, trialEndsAt: args.current.trialEndsAt,
    currentPeriodStart: args.current.currentPeriodStart, currentPeriodEnd: args.current.currentPeriodEnd,
  };
  if (args.current.isTrial) return period;
  const from: PartnerLevel = levelOf(args.current.plan);
  const to: PartnerLevel = levelOf(args.newPlan);
  const c = await counts(tx, partner, tier.termMonths, now);
  const daysLeft = Math.ceil((args.current.currentPeriodEnd.getTime() - now.getTime()) / 86_400_000);
  const quote = quoteUpgrade(tier, from, to, {
    paidCustomers: c.paidCustomers, daysLeft,
    fromPlanPricePaise: args.current.plan.partnerYearlyPricePaise, toPlanPricePaise: args.newPlan.partnerYearlyPricePaise,
  });
  if (quote.chargedPaise > 0) {
    if (!args.canCharge) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Finance access is required to charge the partner wallet.");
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
