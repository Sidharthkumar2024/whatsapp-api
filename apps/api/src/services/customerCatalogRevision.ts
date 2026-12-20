import { selectCycleCatalog, CYCLE_REVISION } from "./customerCycleCatalog";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

/** A publication adds new Plan rows; existing commercial references keep their Plan IDs. */
export const CUSTOMER_ANNUAL_CATALOG_REVISION = CYCLE_REVISION;
export const CUSTOMER_ANNUAL_PRICE_REVISION = {
  SOLO: { id: "ca12eeeae2b5d9208ed86ef74", previousPriceInPaisa: 399_900, priceInPaisa: 499_900 },
  GROWTH: { id: "cd3dca687cf33ef565f10c6b1", previousPriceInPaisa: 599_900, priceInPaisa: 699_900 },
  PRO: { id: "ccd6b37da99f5696a7993e678", previousPriceInPaisa: 749_900, priceInPaisa: 849_900 },
} as const;

export type AnnualCustomerPlanName = keyof typeof CUSTOMER_ANNUAL_PRICE_REVISION;
export const SEAT_REVISION = {
  PRO: "cmwx7d8qp0000dd1lmie6x2vh",
  PRO_PLUS: "cmwx7d8qp0001dd1l3wxr7v1i",
} as const;
const names = new Set<string>(Object.keys(CUSTOMER_ANNUAL_PRICE_REVISION));
const revisions = Object.entries(CUSTOMER_ANNUAL_PRICE_REVISION);

export function isAnnualCustomerPlanName(name: string): name is AnnualCustomerPlanName {
  return names.has(name);
}

/**
 * No publication: preserve the existing configurable catalog. An atomic complete
 * revision: expose its paid rows for new offers, while retaining every other SKU.
 * A partial/colliding revision must not silently expose cheaper historical rows.
 * Partner-owned retail offers and saved subscriptions do not use this filter.
 */
export function selectCurrentCustomerCatalogPlans<T extends { id: string; name: string; billingCycle: string }>(plans: T[]): T[] {
  const cycles = selectCycleCatalog(plans);
  if (cycles) return cycles;
  const pro = plans.filter(p => p.id === SEAT_REVISION.PRO);
  const plus = plans.filter(p => p.id === SEAT_REVISION.PRO_PLUS);
  const hasSeats = pro.length + plus.length > 0;
  if (hasSeats && (pro.length !== 1 || plus.length !== 1 || pro[0].name !== "PRO" ||
      plus[0].name !== "PRO_PLUS" || [pro[0], plus[0]].some(p => p.billingCycle !== "annual"))) {
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 503, "Incomplete seat catalog. Contact support.");
  }
  const published = revisions.flatMap(([name, revision]) => {
    const matches = plans.filter(plan => plan.id === revision.id);
    if (matches.some(plan => plan.name !== name || plan.billingCycle !== "annual")) {
      throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 503, "The customer plan catalog needs an administrator review.");
    }
    return matches;
  });
  if (!published.length && !hasSeats) return plans;
  if (published.length !== revisions.length) {
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 503, "The customer plan catalog publication is incomplete. Try again later.");
  }
  const currentIds = new Set(published.map(plan => plan.id));
  if (hasSeats) {
    currentIds.delete(CUSTOMER_ANNUAL_PRICE_REVISION.PRO.id);
    currentIds.add(SEAT_REVISION.PRO);
    return plans.filter(p => p.billingCycle !== "annual" || (p.name === "PRO_PLUS" ? p.id === SEAT_REVISION.PRO_PLUS :
      !isAnnualCustomerPlanName(p.name) || currentIds.has(p.id)));
  }
  return plans.filter(plan => !isAnnualCustomerPlanName(plan.name) || plan.billingCycle !== "annual" || currentIds.has(plan.id));
}
