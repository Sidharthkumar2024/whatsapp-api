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
      return "For businesses ready to scale customer engagement with campaigns, flows, and a shared team inbox.";
    case "PRO":
      return "For high-volume teams that need drip campaigns, advanced automation, developer APIs, and priority support.";
    case "ENTERPRISE":
      return "Campaign planning, template operations, broadcast management, creative support, and reporting by our specialists.";
    case "CUSTOM":
      return "Enterprise and large partner plan with custom users, WhatsApp numbers, rates, onboarding, SLA, and white-label options.";
    default:
      return "Managed from the SuperAdmin plan catalog.";
  }
}

export function planFeatures(plan: PlanCatalogRecord): string[] {
  const capacity = plan.connectedNumberLimit == null ? [] : [
    `${plan.connectedNumberLimit.toLocaleString("en-IN")} connected WhatsApp ${plan.connectedNumberLimit === 1 ? "number" : "numbers"}`,
  ];
  switch (plan.name) {
    case "STARTER":
      return [
        "Guided onboarding checklist",
        `${plan.agentLimit.toLocaleString("en-IN")} team inbox seat`,
        "WhatsApp shared inbox",
        ...capacity,
        `${plan.contactLimit.toLocaleString("en-IN")} contacts`,
        "No payment card required at signup",
        "Nexa Flow branding",
      ];
    case "GROWTH":
      return [
        `${plan.agentLimit.toLocaleString("en-IN")} users`,
        "WhatsApp shared team inbox",
        ...capacity,
        `${plan.contactLimit.toLocaleString("en-IN")} contacts`,
        "CRM pipeline, inbox, campaigns, templates",
        "Opt-in management and basic analytics",
        "3 landing pages and 1 AI single-page website",
        "10 chatbot workspaces and WhatsApp Flows",
        "Broadcast scheduling and retargeting",
        "Click-to-WhatsApp Ads workspace",
        "25 AI replies, 10 captions, 5 images / month",
        "Customer self-recharge wallet",
      ];
    case "PRO":
      return [
        `${plan.agentLimit.toLocaleString("en-IN")} users`,
        "Multiple WhatsApp workspaces",
        ...capacity,
        `${plan.contactLimit.toLocaleString("en-IN")} contacts`,
        "Advanced CRM and team assignment inbox",
        "Campaign scheduling and template manager",
        "Unlimited chatbot sessions, drip campaigns, and advanced workflows",
        "10 landing pages with custom domain",
        "200 AI replies, 30 content generations, 20 images / month",
        "Developer APIs plus Shopify, Shiprocket, Zapier, and webhooks",
      ];
    case "ENTERPRISE":
      return [
        "Campaign planning and execution",
        "Meta template operations",
        "Broadcast management",
        "Creative and content support",
        "Reporting and optimisation",
        "Dedicated operating team",
        ...capacity,
      ];
    case "CUSTOM":
      return [
        "Large or custom user limits",
        "Custom provider rates",
        ...capacity,
        "Partner/customer credit line options",
        "Advanced AI automation and custom workflows",
        "Full API access and white-label options",
        "Custom domains, SMTP/email sender, and security controls",
        "Onboarding, SLA, and optional dedicated account manager",
      ];
    default:
      return [
        "Pay-as-you-go WhatsApp usage via wallet",
        ...capacity,
        `${plan.contactLimit.toLocaleString("en-IN")} contacts`,
        `${plan.agentLimit.toLocaleString("en-IN")} team ${
          plan.agentLimit === 1 ? "seat" : "seats"
        }`,
        `${plan.campaignLimit.toLocaleString("en-IN")} campaigns / month`,
        `${plan.aiCreditsPerMonth.toLocaleString("en-IN")} AI credits / month`,
      ];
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
