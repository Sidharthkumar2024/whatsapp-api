type Priced = { name: string; priceInPaisa: number; billingCycle: string };
const months: Record<string, number> = { monthly: 1, quarterly: 3, annual: 12, yearly: 12 };

/** Whole percent every plan saves in this period against paying monthly; 0 when there is nothing to compare. */
export function periodSaving(plans: Priced[], period: "quarterly" | "annual"): number {
  const cycle = (plan: Priced) => months[plan.billingCycle.toLowerCase()];
  const savings = plans.filter(plan => plan.priceInPaisa > 0 && cycle(plan) === months[period]).flatMap(plan => {
    const monthly = plans.find(other => other.name === plan.name && other.priceInPaisa > 0 && cycle(other) === 1);
    return monthly ? [Math.round((1 - plan.priceInPaisa / (monthly.priceInPaisa * months[period])) * 100)] : [];
  });
  return savings.length ? Math.max(0, Math.min(...savings)) : 0;
}
