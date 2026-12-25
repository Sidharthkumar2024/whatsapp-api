export interface PlanCatalogRecord {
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
  chatbotEnabled: boolean;
  adsIntegrationEnabled: boolean;
  creativeStudioEnabled: boolean;
  apiAccessEnabled: boolean;
  entitlements?: unknown;
}

export interface PublicPlan extends Omit<PlanCatalogRecord, "entitlements"> {
  description: string;
  features: string[];
}

// Existing accounts may still have the original built-in copy stored on their plans.
// Match those exact descriptions so custom catalog text remains editable.
const legacyPlanDescriptions: Partial<Record<string, string>> = {
  STARTER: "Start with a free workspace for your contacts and team inbox. No card is required at signup.",
  GROWTH: "Run WhatsApp conversations, customer follow-ups, and scheduled broadcasts from a shared team workspace.",
  PRO: "Organize WhatsApp conversations, campaigns, and workflows for your team in one workspace.",
  CUSTOM: "Discuss workspace capacity, onboarding, and white-label options for your business or agency.",
};

export function defaultPlanDescription(name: string): string {
  switch (name) {
    case "STARTER":
      return "Start with a free account for your contacts and team inbox. No card is required at signup.";
    case "SOLO":
      return "For an owner and one teammate on a single WhatsApp number.";
    case "GROWTH":
      return "For a growing team that answers and sells from a few numbers.";
    case "PRO":
      return "For busy teams with large contact lists and several numbers.";
    case "PRO_PLUS":
      return "For big teams that run many numbers and campaigns every day.";
    case "ENTERPRISE":
      return "Managed support for campaign planning, templates, broadcasts, content, and reporting.";
    case "CUSTOM":
      return "Discuss account capacity, onboarding, and white-label options for your business or agency.";
    default:
      return "Managed from the SuperAdmin plan catalog.";
  }
}

/** The chat channels a plan includes, by the same rules that gate them. */
function planChannels(entitlements: unknown): string {
  const channels = (entitlements as { channels?: Record<string, { enabled?: boolean } | undefined> } | null | undefined)?.channels;
  const names = [["INSTAGRAM", "Instagram"], ["FACEBOOK", "Messenger"], ["WEBCHAT", "website chat"]]
    .filter(([key]) => channels?.[key]?.enabled !== false).map(([, name]) => name);
  if (channels?.TELEGRAM?.enabled === true) names.push("Telegram");
  const last = names.pop();
  if (!last) return "";
  const text = names.length ? `${names.join(", ")} and ${last}` : last;
  return `${text[0].toUpperCase()}${text.slice(1)} in the same inbox`;
}

export function planFeatures(plan: PlanCatalogRecord): string[] {
  const capacity = plan.connectedNumberLimit == null ? [] : [
    `${plan.connectedNumberLimit.toLocaleString("en-IN")} connected WhatsApp ${plan.connectedNumberLimit === 1 ? "number" : "numbers"}`,
  ];
  const limits = [
    ...capacity,
    plan.agentLimit > 0
      ? `${plan.agentLimit.toLocaleString("en-IN")} agent ${plan.agentLimit === 1 ? "seat" : "seats"}`
      : "No configured agent seat limit",
    plan.contactLimit > 0
      ? `${plan.contactLimit.toLocaleString("en-IN")} ${plan.contactLimit === 1 ? "contact" : "contacts"}`
      : "No configured contact limit",
  ];
  const apiFeatures = plan.apiAccessEnabled ? ["Scoped API keys and webhook tools"] : [];
  const channels = planChannels(plan.entitlements);
  const included = [...(channels ? [channels] : []), "Vani, your AI assistant: ask by voice or text"];
  switch (plan.name) {
    case "STARTER":
      return [
        "Guided onboarding checklist",
        "WhatsApp shared inbox",
        ...limits,
        ...included,
        "No payment card required at signup",
        "Nexadly branding",
      ];
    case "SOLO":
    case "GROWTH":
    case "PRO_PLUS":
    case "PRO":
      return [
        ...limits,
        "WhatsApp shared team inbox",
        ...included,
        "AI replies, chat summaries and message writing",
        "Conversation assignment and CRM",
        "WhatsApp templates and scheduled broadcasts",
        ...(plan.chatbotEnabled ? ["Visual workflow builder and automations"] : []),
        ...apiFeatures,
      ];
    case "ENTERPRISE":
      return [
        "Campaign planning and broadcast support",
        "Meta template operations",
        "Content and reporting support",
        ...capacity,
      ];
    case "CUSTOM":
      return [
        "Discuss custom agent and number capacity",
        ...capacity,
        "White-label portal and branding options",
        "Custom domain and email sender options",
        "Onboarding and operating requirements by agreement",
        ...apiFeatures,
      ];
    default:
      return limits;
  }
}

export function publicPlan(plan: PlanCatalogRecord | null): PublicPlan | null {
  if (!plan) return null;
  return {
    id: plan.id,
    name: plan.name,
    displayName: plan.displayName,
    description: plan.description === null || plan.description === legacyPlanDescriptions[plan.name]
      ? defaultPlanDescription(plan.name)
      : plan.description,
    priceInPaisa: plan.priceInPaisa,
    billingCycle: plan.billingCycle,
    messageQuota: plan.messageQuota,
    contactLimit: plan.contactLimit,
    agentLimit: plan.agentLimit,
    aiCreditsPerMonth: plan.aiCreditsPerMonth,
    campaignLimit: plan.campaignLimit,
    connectedNumberLimit: plan.connectedNumberLimit ?? null,
    chatbotEnabled: plan.chatbotEnabled,
    adsIntegrationEnabled: plan.adsIntegrationEnabled,
    creativeStudioEnabled: plan.creativeStudioEnabled,
    apiAccessEnabled: plan.apiAccessEnabled,
    features: planFeatures(plan),
  };
}

/** A partner's customer on a BASIC plan gets the inbox and broadcasts only (see BASIC_PLAN_DISABLED). */
export function publicPartnerPlan(plan: PlanCatalogRecord & { partnerLevel?: string | null }): PublicPlan {
  const full = publicPlan(plan)!;
  if (plan.partnerLevel !== "BASIC") return full;
  const basic = { ...plan, chatbotEnabled: false, adsIntegrationEnabled: false, creativeStudioEnabled: false, apiAccessEnabled: false };
  return {
    ...publicPlan(basic)!,
    description: "Team inbox and broadcasts. Chatbots, AI and API need a larger plan.",
    features: [...planFeatures(basic).filter(line => !/\bAI\b|CRM/.test(line)), "Contacts and chat assignment"],
  };
}
