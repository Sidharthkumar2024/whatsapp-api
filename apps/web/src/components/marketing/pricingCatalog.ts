import { fallbackFreePlan } from "./data";

export interface PublicPlan {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  priceInPaisa: number;
  billingCycle: string;
  messageQuota: number;
  contactLimit: number;
  agentLimit: number;
  aiCreditsPerMonth: number;
  campaignLimit: number;
  connectedNumberLimit?: number | null;
  features: string[];
  chatbotEnabled: boolean;
  creativeStudioEnabled: boolean;
  adsIntegrationEnabled: boolean;
  apiAccessEnabled: boolean;
  /** Only on a sale plan: when it leaves the catalog. */
  offerEndsAt?: string;
}

export function fallbackPublicPlans(): PublicPlan[] {
  // Paid amounts, billing cycles and number capacity come from the live catalog.
  return [{
    id: "fallback-free",
    name: "STARTER",
    displayName: fallbackFreePlan.name,
    description: fallbackFreePlan.description,
    priceInPaisa: 0,
    billingCycle: "monthly",
    messageQuota: 1_000_000,
    contactLimit: 100,
    agentLimit: 1,
    aiCreditsPerMonth: 50,
    campaignLimit: 1,
    features: fallbackFreePlan.features,
    chatbotEnabled: false,
    creativeStudioEnabled: false,
    adsIntegrationEnabled: false,
    apiAccessEnabled: false,
  }];
}

export function formatCurrencyFromPaisa(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: value % 100 === 0 ? 0 : 2,
  }).format(value / 100);
}

export function isCustomPlan(plan: Pick<PublicPlan, "name">) {
  return plan.name.toUpperCase() === "CUSTOM";
}

/** The sale plan comes with its end date; the server drops both when the sale ends. */
export function lifetimeOffer(plans: PublicPlan[], now = Date.now()) {
  return plans.find(plan => plan.billingCycle === "lifetime" && plan.offerEndsAt && Date.parse(plan.offerEndsAt) > now) ?? null;
}

export function formatPlanNumber(value: number) {
  return new Intl.NumberFormat("en-IN").format(value);
}

export function formatConnectedNumberLimit(value: PublicPlan["connectedNumberLimit"]) {
  if (value === undefined) return "Not published";
  if (value === null) return "No configured limit";
  return formatPlanNumber(value);
}

export function billingLabel(value: string) {
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized === "monthly") return "month";
  if (normalized === "annual" || normalized === "yearly") return "year";
  if (normalized === "quarterly") return "quarter";
  return normalized;
}
