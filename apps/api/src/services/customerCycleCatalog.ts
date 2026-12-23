/** Published public software prices only. Meta usage and GST are separate. */
export const CYCLE_REVISION = "customer-cycles-2026-12-20";
export const CYCLE_PRICES = {
  SOLO: { monthly: 75000, quarterly: 213750, annual: 810000 },
  GROWTH: { monthly: 160000, quarterly: 456000, annual: 1728000 },
  PRO: { monthly: 455000, quarterly: 1296750, annual: 4914000 },
  PRO_PLUS: { monthly: 2250000, quarterly: 6412500, annual: 24300000 },
} as const;
export const cyclePlanId = (name: string, cycle: string) => `nx261220_${name}_${cycle}`;
export function selectCycleCatalog<T extends { id: string; name: string; billingCycle: string }>(plans: T[]): T[] | null {
  const expected = Object.entries(CYCLE_PRICES).flatMap(([name, terms]) => Object.keys(terms).map(cycle => ({ name, cycle, id: cyclePlanId(name, cycle) })));
  if (!plans.some(p => expected.some(e => e.id === p.id))) return null;
  if (expected.some(e => !plans.some(p => p.id === e.id && p.name === e.name && p.billingCycle === e.cycle))) throw new Error("Incomplete customer billing periods. Contact support.");
  const ids = new Set(expected.map(e => e.id));
  return plans.filter(p => ids.has(p.id) || !Object.prototype.hasOwnProperty.call(CYCLE_PRICES, p.name));
}
