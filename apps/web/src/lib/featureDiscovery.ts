import { isMetaPublicConnectPaused } from "./metaPublicAvailability";

/** Informational discovery only. These records never enable a module or OAuth. */
export type FeatureDiscoveryStatus = "beta" | "coming-soon";
export type FeatureDiscoveryItem = {
  slug: string;
  title: string;
  status: FeatureDiscoveryStatus;
  summary: string;
  details: readonly string[];
};

export const FEATURE_DISCOVERY: readonly FeatureDiscoveryItem[] = [
  {
    slug: "calling", title: "WhatsApp Calling", status: "beta",
    summary: "Incoming human voice calls on eligible Meta-connected WhatsApp numbers.",
    details: [
      "Customers initiate the call. A teammate answers in the web or Android app while the app is open.",
      "Meta eligibility, number configuration and calling enablement determine availability.",
      "Business-initiated outgoing calling is coming soon. AI voice, recording and background calling are not included in this Beta.",
    ],
  },
  {
    slug: "ads-planner", title: "Ads planner", status: "coming-soon",
    summary: "A planned workspace for organizing advertising ideas and campaign preparation.",
    details: ["Preview the planned scope while customer access is being prepared.", "This preview does not create, publish or spend money on advertisements."],
  },
  {
    slug: "meta-ads", title: "Meta Ads", status: "coming-soon",
    summary: "Planned customer access to connected Meta advertising workflows.",
    details: ["Click-to-WhatsApp ads are created in Meta Ads Manager. Planned platform tools do not replace Meta’s advertising controls.", "Meta permissions, eligible accounts and workspace access will be required. The preview does not open Facebook login, connect an ad account or publish ads."],
  },
  {
    slug: "google-ads", title: "Google Ads", status: "coming-soon",
    summary: "Planned customer access to Google Ads campaign tools.",
    details: ["Provider configuration and customer access are still being prepared.", "No Google connection, campaign change or advertising spend starts from this preview."],
  },
  {
    slug: "review-requests", title: "Review requests", status: "coming-soon",
    summary: "A planned workflow for organizing customer review requests.",
    details: ["Customer access is being prepared separately from existing WhatsApp campaigns.", "This preview sends no review request, message or notification."],
  },
  {
    slug: "social", title: "Social publishing", status: "coming-soon",
    summary: "Planned connected social publishing access, with provider-specific availability.",
    details: ["Meta social connections remain unavailable while their permissions and customer access are pending.", "Independent channels and saved history keep their existing access rules. This preview does not connect or publish anything."],
  },
  {
    slug: "lead-sources", title: "Lead source connectors", status: "coming-soon",
    summary: "Planned guided connections for leads from property portals, directories and website forms.",
    details: ["A dedicated connector catalog and source-specific setup are being planned.", "Existing incoming webhooks keep their current rules. This preview creates no private URL, connects no portal and sends no automatic message."],
  },
  {
    slug: "ai-apps", title: "AI apps & MCP", status: "coming-soon",
    summary: "A planned way to connect compatible AI apps to selected workspace tools.",
    details: ["OAuth connections, scoped tools, action previews and usage controls require a separate implementation and review.", "This preview does not connect ChatGPT or Claude, share customer data or authorize an AI app to send messages."],
  },
];

export function featureDiscovery(slug: string): FeatureDiscoveryItem | undefined {
  return FEATURE_DISCOVERY.find((item) => item.slug === slug);
}

export function featureDiscoveryStatus(slug: string): FeatureDiscoveryStatus | undefined {
  if (slug === "comment-to-dm") return isMetaPublicConnectPaused("social") ? "coming-soon" : "beta";
  if (slug === "social") return isMetaPublicConnectPaused("social") ? "coming-soon" : "beta";
  if (slug === "meta-ads") return isMetaPublicConnectPaused("ads") ? "coming-soon" : "beta";
  return featureDiscovery(slug)?.status;
}

export function featureStatusLabel(status: FeatureDiscoveryStatus): string {
  return status === "beta" ? "Beta" : "Coming soon";
}

export const FEATURE_PREVIEW_PREFIX = "/feature-preview";

export function featurePreviewHref(slug?: string): string {
  return slug ? `${FEATURE_PREVIEW_PREFIX}/${slug}` : FEATURE_PREVIEW_PREFIX;
}
