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
}

export interface PublicPlan extends PlanCatalogRecord {
  description: string;
  features: string[];
}

export function defaultPlanDescription(name: string): string {
  switch (name) {
    case "STARTER":
      return "Start with a free workspace for your contacts and team inbox. No card is required at signup.";
    case "GROWTH":
      return "Run WhatsApp conversations, customer follow-ups, and scheduled broadcasts from a shared team workspace.";
    case "PRO":
      return "Organize WhatsApp conversations, campaigns, and workflows for your team in one workspace.";
    case "ENTERPRISE":
      return "Managed support for campaign planning, templates, broadcasts, content, and reporting.";
    case "CUSTOM":
      return "Discuss workspace capacity, onboarding, and white-label options for your business or agency.";
    default:
      return "Managed from the SuperAdmin plan catalog.";
  }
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
  switch (plan.name) {
    case "STARTER":
      return [
        "Guided onboarding checklist",
        "WhatsApp shared inbox",
        ...limits,
        "No payment card required at signup",
        "Nexa Flow branding",
      ];
    case "GROWTH":
    case "PRO":
      return [
        ...limits,
        "WhatsApp shared team inbox",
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
        "White-label workspace and branding options",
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
    description: plan.description ?? defaultPlanDescription(plan.name),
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
