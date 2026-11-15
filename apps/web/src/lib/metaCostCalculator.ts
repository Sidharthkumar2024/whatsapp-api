// WhatsApp cost estimate for the public calculator (ADR-089). Uses the rate
// card from GET /api/v1/public/whatsapp-rates and the same steps as the
// billing engine (rateEngine.service): the country's own rate for each
// category, else the DEFAULT rate; tax and gateway fee on the subtotal,
// rounded up. Amounts are worked out in micros so nothing drifts.

export type RateCategory = "MARKETING" | "UTILITY" | "AUTHENTICATION" | "SERVICE";
export const RATE_CATEGORIES: readonly RateCategory[] = ["MARKETING", "UTILITY", "AUTHENTICATION", "SERVICE"];

export interface PublicRate {
  currency: string;
  perMessageMicros: string;
  taxBps: number;
  gatewayFeeBps: number;
}

export interface PublicRateCountry {
  countryCode: string;
  rates: Partial<Record<RateCategory, PublicRate>>;
}

export const DEFAULT_COUNTRY = "DEFAULT";
export const MAX_MONTHLY_MESSAGES = 100_000_000;

/** The billing engine's lookup: the country's own row, else the DEFAULT row. */
export function rateFor(card: readonly PublicRateCountry[], countryCode: string, category: RateCategory): PublicRate | null {
  const own = card.find((c) => c.countryCode === countryCode)?.rates[category];
  if (own) return own;
  return card.find((c) => c.countryCode === DEFAULT_COUNTRY)?.rates[category] ?? null;
}

export interface CostLine {
  category: RateCategory;
  messages: number;
  currency: string;
  perMessage: number;
  charges: number;
  tax: number;
  fee: number;
  total: number;
  taxBps: number;
  gatewayFeeBps: number;
}

export interface CostTotal { currency: string; charges: number; tax: number; fee: number; total: number }

export interface CostEstimate {
  lines: CostLine[];
  /** One entry per currency (normally just one). */
  totals: CostTotal[];
  /** Categories with messages but no published rate. */
  missing: RateCategory[];
}

const toUnits = (micros: bigint) => Number(micros) / 1_000_000;
const ceilBps = (amount: bigint, bps: number) => (amount <= 0n || bps <= 0 ? 0n : (amount * BigInt(bps) + 9_999n) / 10_000n);

/** Pure: whole, non-negative message counts, capped. */
export function cleanCount(value: unknown): number {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_MONTHLY_MESSAGES) : 0;
}

export function estimateMonthlyCost(
  card: readonly PublicRateCountry[],
  countryCode: string,
  volumes: Partial<Record<RateCategory, number>>,
): CostEstimate {
  const lines: CostLine[] = [];
  const missing: RateCategory[] = [];
  const sums = new Map<string, { charges: bigint; tax: bigint; fee: bigint }>();
  for (const category of RATE_CATEGORIES) {
    const messages = cleanCount(volumes[category]);
    if (!messages) continue;
    const rate = rateFor(card, countryCode, category);
    if (!rate) {
      missing.push(category);
      continue;
    }
    const per = BigInt(rate.perMessageMicros);
    const charges = per * BigInt(messages);
    const tax = ceilBps(charges, rate.taxBps);
    const fee = ceilBps(charges, rate.gatewayFeeBps);
    lines.push({
      category, messages, currency: rate.currency, perMessage: toUnits(per),
      charges: toUnits(charges), tax: toUnits(tax), fee: toUnits(fee), total: toUnits(charges + tax + fee),
      taxBps: rate.taxBps, gatewayFeeBps: rate.gatewayFeeBps,
    });
    const sum = sums.get(rate.currency) ?? { charges: 0n, tax: 0n, fee: 0n };
    sums.set(rate.currency, { charges: sum.charges + charges, tax: sum.tax + tax, fee: sum.fee + fee });
  }
  const totals = [...sums.entries()].map(([currency, s]) => ({
    currency, charges: toUnits(s.charges), tax: toUnits(s.tax), fee: toUnits(s.fee), total: toUnits(s.charges + s.tax + s.fee),
  }));
  return { lines, totals, missing };
}

/** Countries to offer: those with their own rates, sorted by name; "Other countries" when a DEFAULT rate exists. */
export function calculatorCountries(card: readonly PublicRateCountry[], displayName: (code: string) => string) {
  const own = card
    .filter((c) => c.countryCode !== DEFAULT_COUNTRY)
    .map((c) => ({ code: c.countryCode, name: displayName(c.countryCode) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return card.some((c) => c.countryCode === DEFAULT_COUNTRY) ? [...own, { code: DEFAULT_COUNTRY, name: "Other countries" }] : own;
}
