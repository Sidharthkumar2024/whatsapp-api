/** A one-time plan runs for 100 years, so it never comes up for renewal. */
export const LIFETIME_MONTHS = 1_200;

export const isLifetimeCycle = (cycle: string) => cycle.trim().toLowerCase() === "lifetime";

/** Months a plan's billing cycle covers, or null when the cycle is unknown. */
export function customerPlanPeriodMonths(cycle: string) {
  switch (cycle.trim().toLowerCase()) {
    case "annual":
    case "annually":
    case "year":
    case "yearly":
      return 12;
    case "quarterly":
      return 3;
    case "monthly":
      return 1;
    case "lifetime":
      return LIFETIME_MONTHS;
    default:
      return null;
  }
}

/** Add calendar months; 31 January plus one month is the end of February. */
export function addPlanMonths(start: Date, months: number) {
  const end = new Date(start);
  const day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + months);
  const lastDay = new Date(end);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  end.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return end;
}

/** When a period that starts now ends. An unknown cycle counts as monthly. */
export function planPeriodEnd(start: Date, billingCycle: string): Date {
  return addPlanMonths(start, customerPlanPeriodMonths(billingCycle) ?? 1);
}
