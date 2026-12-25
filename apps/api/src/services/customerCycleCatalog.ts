/** Published public software prices only. Meta usage and GST are separate. */
type Cycle = "monthly" | "quarterly" | "annual";
type PlanPrices = Record<"SOLO" | "GROWTH" | "PRO" | "PRO_PLUS", Record<Cycle, number>>;

export const CYCLE_REVISION = "customer-cycles-2026-12-25";
/** Quarterly is 10% and yearly about 33% below twelve monthly payments (ADR-154). */
export const CYCLE_PRICES = {
  SOLO: { monthly: 49_900, quarterly: 134_900, annual: 399_900 },
  GROWTH: { monthly: 99_900, quarterly: 269_900, annual: 799_900 },
  PRO: { monthly: 199_900, quarterly: 539_900, annual: 1_599_900 },
  PRO_PLUS: { monthly: 499_900, quarterly: 1_349_900, annual: 3_999_900 },
} as const satisfies PlanPrices;

/**
 * Every paid plan has every feature; plans differ by size only.
 * partnerYearlyPricePaise is what a partner pays us a year for a plan that is
 * larger than its tier's account price covers.
 */
export const CYCLE_TERMS = {
  SOLO: { displayName: "Solo", connectedNumberLimit: 1, agentLimit: 2, contactLimit: 5_000, campaignLimit: 50, partnerLevel: "BASIC", partnerYearlyPricePaise: null },
  GROWTH: { displayName: "Growth", connectedNumberLimit: 3, agentLimit: 5, contactLimit: 25_000, campaignLimit: 200, partnerLevel: "FULL", partnerYearlyPricePaise: null },
  PRO: { displayName: "Pro", connectedNumberLimit: 5, agentLimit: 10, contactLimit: 100_000, campaignLimit: 1_000, partnerLevel: "FULL", partnerYearlyPricePaise: 600_000 },
  PRO_PLUS: { displayName: "Pro Plus", connectedNumberLimit: 10, agentLimit: 25, contactLimit: 500_000, campaignLimit: 5_000, partnerLevel: "FULL", partnerYearlyPricePaise: 1_600_000 },
} as const;

export const cyclePlanId = (name: string, cycle: string) => `nx261225_${name}_${cycle}`;

/** Christmas offer: Growth, paid once. It leaves the catalog and checkout by itself when the sale ends (ADR-155). */
export const LIFETIME_OFFER = {
  id: "nx261225_GROWTH_lifetime",
  name: "GROWTH",
  displayName: "Growth Lifetime",
  billingCycle: "lifetime",
  priceInPaisa: 2_500_000,
  endsAt: "2026-12-31T23:59:59+05:30",
} as const;

const TIERS = Object.keys(CYCLE_PRICES);
const CYCLES: Cycle[] = ["monthly", "quarterly", "annual"];
// Newest first. An older publication stays selected until the newer one is complete.
const PUBLICATIONS = [cyclePlanId, (name: string, cycle: string) => `nx261220_${name}_${cycle}`];

export function selectCycleCatalog<T extends { id: string; name: string; billingCycle: string }>(plans: T[], now = new Date()): T[] | null {
  for (const planId of PUBLICATIONS) {
    const expected = TIERS.flatMap(name => CYCLES.map(cycle => ({ name, cycle, id: planId(name, cycle) })));
    if (!plans.some(p => expected.some(e => e.id === p.id))) continue;
    if (expected.some(e => !plans.some(p => p.id === e.id && p.name === e.name && p.billingCycle === e.cycle))) throw new Error("Incomplete customer billing periods. Contact support.");
    const ids = new Set(expected.map(e => e.id));
    if (now < new Date(LIFETIME_OFFER.endsAt)) ids.add(LIFETIME_OFFER.id);
    return plans.filter(p => ids.has(p.id) || !TIERS.includes(p.name));
  }
  return null;
}
