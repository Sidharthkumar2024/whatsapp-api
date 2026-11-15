// =====================================================================
// Public WhatsApp rate card for the cost calculator (ADR-089).
//
// Reads the same WhatsAppRateTable the billing engine charges from (META
// rows only), so the public estimate can't drift from real charges. Only the
// newest active row per country and category is shown. "DEFAULT" is the
// row the engine uses for countries without their own rate.
// Partner markups are never included: partner customers see their own
// prices in the panel.
// =====================================================================
import { prisma, WhatsAppProviderKey, type WhatsAppUsageCategory } from "@nexaflow/db";

export interface PublicRate {
  currency: string;
  /** Meta's charge plus any provider fee per message, in micros of `currency`. */
  perMessageMicros: string;
  taxBps: number;
  gatewayFeeBps: number;
}

export interface PublicRateCountry {
  countryCode: string;
  rates: Partial<Record<WhatsAppUsageCategory, PublicRate>>;
}

interface RateRow {
  countryCode: string;
  category: WhatsAppUsageCategory;
  currency: string;
  baseCostMicros: bigint;
  providerCostMicros: bigint;
  taxBps: number;
  gatewayFeeBps: number;
  effectiveFrom: Date;
}

/** Pure: newest row per country and category, countries sorted, DEFAULT last. */
export function buildPublicRateCard(rows: RateRow[]): PublicRateCountry[] {
  const newest = new Map<string, RateRow>();
  for (const row of rows) {
    const key = `${row.countryCode}:${row.category}`;
    const seen = newest.get(key);
    if (!seen || row.effectiveFrom > seen.effectiveFrom) newest.set(key, row);
  }
  const byCountry = new Map<string, PublicRateCountry>();
  for (const row of newest.values()) {
    const country = byCountry.get(row.countryCode) ?? { countryCode: row.countryCode, rates: {} };
    country.rates[row.category] = {
      currency: row.currency,
      perMessageMicros: String(row.baseCostMicros + row.providerCostMicros),
      taxBps: row.taxBps,
      gatewayFeeBps: row.gatewayFeeBps,
    };
    byCountry.set(row.countryCode, country);
  }
  return [...byCountry.values()].sort((a, b) =>
    a.countryCode === "DEFAULT" ? 1 : b.countryCode === "DEFAULT" ? -1 : a.countryCode.localeCompare(b.countryCode));
}

export async function getPublicRateCard(now = new Date()) {
  const rows = await prisma.whatsAppRateTable.findMany({
    where: {
      providerKey: WhatsAppProviderKey.META,
      isActive: true,
      effectiveFrom: { lte: now },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
    },
    select: {
      countryCode: true, category: true, currency: true, baseCostMicros: true, providerCostMicros: true,
      taxBps: true, gatewayFeeBps: true, effectiveFrom: true,
    },
    take: 2000,
  });
  return { countries: buildPublicRateCard(rows), checkedAt: now.toISOString() };
}
