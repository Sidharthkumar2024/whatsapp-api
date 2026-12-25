/**
 * Wholesale pricing for partner-sold customer accounts. Pure, so every rule
 * is unit-tested. Amounts are in paise.
 */

export type PartnerLevel = "BASIC" | "FULL";

export interface TierPricing {
  basicPricePaise: number;
  fullPricePaise: number;
  freeAccounts: number;
  includedFullAccounts?: number;
  volumeDiscounts: unknown;
}

export interface Quote {
  level: PartnerLevel;
  listPricePaise: number;
  discountPercent: number;
  chargedPaise: number;
  free: boolean;
}

/** The tier's account price, or the plan's own partner price when that is higher. */
function yearlyPrice(tier: TierPricing, level: PartnerLevel, planPricePaise?: number | null): number {
  return Math.max(listPrice(tier, level), planPricePaise ?? 0);
}

/** Plans without a level count as FULL so a missing setting never undercharges. */
export function levelOf(plan: { partnerLevel?: string | null }): PartnerLevel {
  return plan.partnerLevel === "BASIC" ? "BASIC" : "FULL";
}

export function normalizeDiscounts(raw: unknown): Array<{ minPaidCustomers: number; percent: number }> {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((d) => {
    const min = Number((d as { minPaidCustomers?: unknown })?.minPaidCustomers);
    const percent = Number((d as { percent?: unknown })?.percent);
    return Number.isInteger(min) && min > 0 && Number.isInteger(percent) && percent > 0 && percent < 100
      ? [{ minPaidCustomers: min, percent }] : [];
  }).sort((a, b) => a.minPaidCustomers - b.minPaidCustomers);
}

/** Highest discount whose threshold the partner's live paid customers meet. */
export function volumeDiscount(raw: unknown, paidCustomers: number): number {
  return normalizeDiscounts(raw).filter((d) => paidCustomers >= d.minPaidCustomers).reduce((best, d) => Math.max(best, d.percent), 0);
}

function listPrice(tier: TierPricing, level: PartnerLevel): number {
  return level === "BASIC" ? tier.basicPricePaise : tier.fullPricePaise;
}

/**
 * Yearly charge to activate or renew one customer. Free accounts cover basic
 * accounts first; the volume discount applies to everything else. A plan with
 * its own partner price is always paid: included accounts never cover it.
 */
export function quoteYear(tier: TierPricing, level: PartnerLevel, ctx: { paidCustomers: number; freeUsed: number; freeFullUsed?: number; planPricePaise?: number | null }): Quote {
  const list = yearlyPrice(tier, level, ctx.planPricePaise);
  const included = level === "BASIC" ? tier.freeAccounts : tier.includedFullAccounts ?? 0;
  const used = level === "BASIC" ? ctx.freeUsed : ctx.freeFullUsed ?? 0;
  if (used < included && ctx.planPricePaise == null) {
    return { level, listPricePaise: list, discountPercent: 100, chargedPaise: 0, free: true };
  }
  const discountPercent = volumeDiscount(tier.volumeDiscounts, ctx.paidCustomers);
  return { level, listPricePaise: list, discountPercent, chargedPaise: Math.round((list * (100 - discountPercent)) / 100), free: false };
}

/** Upgrading a paid account mid-term: the price difference for the days left. Downgrades are not refunded. */
export function quoteUpgrade(tier: TierPricing, from: PartnerLevel, to: PartnerLevel, ctx: { paidCustomers: number; daysLeft: number; fromPlanPricePaise?: number | null; toPlanPricePaise?: number | null }): Quote {
  const difference = Math.max(0, yearlyPrice(tier, to, ctx.toPlanPricePaise) - yearlyPrice(tier, from, ctx.fromPlanPricePaise));
  if (difference === 0 || to === "BASIC") {
    return { level: to, listPricePaise: 0, discountPercent: 0, chargedPaise: 0, free: false };
  }
  const discountPercent = volumeDiscount(tier.volumeDiscounts, ctx.paidCustomers);
  const share = Math.min(365, Math.max(0, ctx.daysLeft)) / 365;
  return {
    level: to, listPricePaise: difference, discountPercent,
    chargedPaise: Math.round((difference * share * (100 - discountPercent)) / 100), free: false,
  };
}
