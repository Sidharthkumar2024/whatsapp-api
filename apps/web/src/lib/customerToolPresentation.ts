/** Customer discovery only. This never grants provider or workspace access. */
export const CUSTOMER_TOOL_POLICY_SLUG = "customer-tool-availability";
export const CUSTOMER_TOOL_KEYS = ["adsPlanner", "googleAds", "reviewRequests", "socialPublishing"] as const;
export type CustomerToolKey = typeof CUSTOMER_TOOL_KEYS[number];
export type CustomerToolPolicy = Readonly<Record<CustomerToolKey, boolean>>;
export const DEFAULT_CUSTOMER_TOOL_POLICY: CustomerToolPolicy = Object.freeze({
  adsPlanner: false, googleAds: false, reviewRequests: false, socialPublishing: false,
});

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Reject unknown/missing keys and non-booleans rather than adopting generic CMS JSON. */
export function parseCustomerToolPolicy(value: unknown): CustomerToolPolicy | null {
  if (!object(value) || Object.keys(value).length !== 2 || !Object.hasOwn(value, "schemaVersion") ||
    !Object.hasOwn(value, "tools") || value.schemaVersion !== 1 || !object(value.tools)) return null;
  const tools = value.tools;
  if (Object.keys(tools).length !== CUSTOMER_TOOL_KEYS.length ||
    !CUSTOMER_TOOL_KEYS.every(key => Object.hasOwn(tools, key) && typeof tools[key] === "boolean")) return null;
  return Object.freeze({ adsPlanner: tools.adsPlanner as boolean, googleAds: tools.googleAds as boolean,
    reviewRequests: tools.reviewRequests as boolean, socialPublishing: tools.socialPublishing as boolean });
}

export function isCustomerToolPolicySlug(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 120) === CUSTOMER_TOOL_POLICY_SLUG;
}

export function customerToolPolicyData(policy: CustomerToolPolicy) {
  return { schemaVersion: 1, tools: Object.fromEntries(CUSTOMER_TOOL_KEYS.map(key => [key, policy[key]])) };
}

export function policyFromPublishedCustomerToolRecord(value: unknown): CustomerToolPolicy | null {
  if (!object(value) || value.type !== "PAGE" || value.slug !== CUSTOMER_TOOL_POLICY_SLUG || value.locale !== "en") return null;
  return parseCustomerToolPolicy(value.data);
}

/** Match discovery destinations, leaving direct routes, record links and independent composers usable. */
export function customerToolRouteVisible(href: string, policy: CustomerToolPolicy): boolean {
  const pathname = href.split(/[?#]/, 1)[0].replace(/\/+$/, "");
  if (pathname === "/ads-planner") return policy.adsPlanner;
  if (pathname === "/google-ads") return policy.googleAds;
  if (pathname === "/review-requests" || pathname === "/partner/review-requests") return policy.reviewRequests;
  if (pathname === "/social") {
    const query = new URLSearchParams(href.split("?", 2)[1]?.split("#", 1)[0]);
    if (["YOUTUBE", "LINKEDIN"].includes(query.get("platform") ?? "")) return true;
    return policy.socialPublishing;
  }
  return true;
}
