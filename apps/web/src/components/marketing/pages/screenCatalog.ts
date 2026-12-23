// Pictures of the real workspace, taken from the recorded product tour. The shop
// and its customers are samples. Page text only claims what a picture shows.

export type ScreenId = "home" | "inbox" | "contacts" | "chatbot" | "chatbot-templates" | "chatbot-test" | "agent" | "knowledge" | "campaign-new" | "campaigns" | "orders" | "bookings" | "sales" | "reports";
export interface Screen { width: number; height: number; alt: string; title: string; text: string; href: string }

const page = { width: 1500, height: 929 };
export const SCREENS: Record<ScreenId, Screen> = {
  home: { ...page, alt: "Workspace home with an AI writing box, the saved WhatsApp number and the wallet", title: "Start from one home page", text: "Ask for a draft, check your number and see your balance.", href: "/product-tour" },
  inbox: { ...page, alt: "Team inbox with a chat about an olive hoodie", title: "Answer together", text: "WhatsApp, website, Instagram and Facebook chats in one list, each with an owner.", href: "/features/inbox" },
  contacts: { ...page, alt: "Contact list with stages, tags and consent", title: "Know who you are talking to", text: "Stage, source, tags and recorded consent for every contact.", href: "/features/contacts" },
  chatbot: { width: 1500, height: 844, alt: "Chatbot builder with connected steps and the settings of one step", title: "Draw the conversation", text: "Connect messages, buttons, questions and hand-overs on one canvas.", href: "/features/workflows" },
  "chatbot-templates": { width: 1500, height: 1316, alt: "Preview of a ready-made catalogue and quote chatbot", title: "Begin with a ready chatbot", text: "Read the sample chat first, then make it yours.", href: "/features/workflows" },
  "chatbot-test": { width: 1500, height: 1293, alt: "Test window where a chatbot asks what to include in a quote", title: "Test without sending", text: "Talk to the chatbot yourself before a customer does.", href: "/features/workflows" },
  agent: { width: 1500, height: 875, alt: "Settings of an AI agent named Shop helper, with its instructions", title: "Tell the AI how to help", text: "Give it a role, a tone and clear limits in your own words.", href: "/features/ai-agents" },
  knowledge: { ...page, alt: "A test question answered from the saved exchange policy", title: "Answers from your documents", text: "Ask a test question and see which source it would use.", href: "/features/ai-agents" },
  "campaign-new": { ...page, alt: "New campaign with audience choices and a note that opted-out contacts are skipped", title: "Choose who should hear from you", text: "Use a saved group, a filter or a file. Opted-out contacts are skipped.", href: "/features/campaigns" },
  campaigns: { ...page, alt: "Campaign list with sent, delivered, read and failed counts", title: "See what arrived", text: "Sent, delivered, read and failed counts for every campaign.", href: "/features/campaigns" },
  orders: { ...page, alt: "Order list with customers, totals and status", title: "Keep orders beside chats", text: "See the customer, total and status, and message them when it changes.", href: "/features/commerce" },
  bookings: { ...page, alt: "Week calendar with bookings for two team members", title: "See the week at a glance", text: "Services, staff and times from your booking page in one calendar.", href: "/features/appointments" },
  sales: { ...page, alt: "Sales board with deals from new lead to negotiation", title: "Follow every deal", text: "Move enquiries from new lead to won, with an owner and a value.", href: "/solutions/sales" },
  reports: { ...page, alt: "Reports page with message delivery and conversation numbers", title: "Check the numbers", text: "Messages, conversations and reply times by date, ready to export.", href: "/features/analytics" },
};

export const FEATURE_SCREENS: Record<string, readonly ScreenId[]> = {
  inbox: ["inbox", "contacts"], contacts: ["contacts", "campaign-new"], templates: ["campaign-new", "campaigns"],
  campaigns: ["campaign-new", "campaigns"], "ai-agents": ["agent", "knowledge"], workflows: ["chatbot-templates", "chatbot", "chatbot-test"],
  commerce: ["orders", "inbox"], appointments: ["bookings", "contacts"], analytics: ["reports", "campaigns"],
  channels: ["inbox", "home"], "website-chat": ["inbox", "contacts"], "lead-sources": ["contacts", "sales"],
  integrations: ["orders", "contacts"], compliance: ["campaign-new", "contacts"], "comment-to-dm": ["inbox", "contacts"],
  forms: ["chatbot", "contacts"], "developer-api": ["chatbot", "contacts"], "claude-mcp": ["campaigns", "contacts"], calling: ["inbox", "contacts"],
};
/** The features most often used next, so each page points somewhere useful. */
export const RELATED_FEATURES: Record<string, readonly string[]> = {
  inbox: ["contacts", "workflows", "ai-agents"], contacts: ["campaigns", "lead-sources", "inbox"], templates: ["campaigns", "contacts", "analytics"],
  campaigns: ["templates", "contacts", "analytics"], "ai-agents": ["workflows", "inbox", "website-chat"], workflows: ["ai-agents", "forms", "commerce"],
  commerce: ["integrations", "workflows", "campaigns"], appointments: ["workflows", "templates", "contacts"], analytics: ["campaigns", "inbox", "contacts"],
  channels: ["inbox", "website-chat", "comment-to-dm"], "website-chat": ["inbox", "ai-agents", "channels"], "lead-sources": ["contacts", "workflows", "inbox"],
  integrations: ["commerce", "developer-api", "lead-sources"], compliance: ["templates", "campaigns", "contacts"], "comment-to-dm": ["channels", "inbox", "workflows"],
  forms: ["workflows", "contacts", "appointments"], "developer-api": ["integrations", "claude-mcp", "workflows"], "claude-mcp": ["developer-api", "ai-agents", "analytics"], calling: ["inbox", "contacts", "channels"],
};
export const FEATURE_TOOLS: Record<string, readonly string[]> = {
  commerce: ["shopify", "woocommerce", "razorpay", "shiprocket"], appointments: ["google-calendar", "razorpay", "google-sheets", "zapier"],
  "ai-agents": ["openai", "claude", "gemini", "website-forms"], workflows: ["shopify", "razorpay", "openai", "webhooks"], "lead-sources": ["property-portals", "indiamart", "website-forms", "hubspot"],
  "developer-api": ["webhooks", "zapier", "make", "n8n"], "claude-mcp": ["claude", "openai", "webhooks", "n8n"],
};
export const DEFAULT_TOOLS = ["shopify", "google-sheets", "hubspot", "zapier"] as const;
export const SOLUTION_SCREENS: Record<string, readonly ScreenId[]> = {
  marketing: ["campaign-new", "campaigns"], sales: ["sales", "contacts"], "customer-support": ["inbox", "knowledge"],
  bookings: ["bookings", "chatbot-test"], "orders-and-payments": ["orders", "inbox"],
};
export const PRODUCT_SCREENS: Record<string, readonly ScreenId[]> = {
  "whatsapp-marketing": ["campaign-new", "campaigns", "contacts"], "whatsapp-business-api": ["inbox", "home", "contacts"],
  "ai-customer-automation": ["chatbot", "agent", "chatbot-test"], "verification-assistance": ["home", "inbox"],
};
export const SOLUTION_FACTS: Record<string, readonly string[]> = {
  marketing: ["Opted-out contacts skipped", "Replies in one inbox", "Results per campaign"],
  sales: ["Every lead has an owner", "Notes beside the chat", "A value on each deal"],
  "customer-support": ["One list for every channel", "Quick replies saved", "Answers from your documents"],
  bookings: ["Only free times offered", "Reminder before the visit", "A calendar for each person"],
  "orders-and-payments": ["Order beside the chat", "Payment link in the chat", "Status your team can see"],
};

const LINK_SCREENS: ReadonlyArray<readonly [string, readonly ScreenId[]]> = [
  ["campaign", ["campaigns", "campaign-new"]], ["analytics", ["reports", "campaigns"]], ["appointment", ["bookings", "contacts"]], ["booking", ["bookings", "contacts"]], ["remind", ["bookings", "contacts"]],
  ["lead", ["sales", "contacts"]], ["pipeline", ["sales", "contacts"]], ["integrations", ["orders", "inbox"]], ["commerce", ["orders", "inbox"]], ["shopify", ["orders", "inbox"]],
  ["ai-agents", ["agent", "knowledge"]], ["knowledge", ["knowledge", "agent"]], ["contacts", ["contacts", "inbox"]], ["form", ["chatbot", "chatbot-test"]], ["workflow", ["chatbot", "chatbot-test", "chatbot-templates"]], ["chatbot", ["chatbot", "chatbot-test", "chatbot-templates"]],
];
/** One fitting picture per link, without showing the same picture twice where there is another. */
export function screensForLinks(hrefs: readonly string[]): ScreenId[] {
  const used = new Set<ScreenId>();
  return hrefs.map((href) => {
    const choices = LINK_SCREENS.find(([part]) => href.includes(part))?.[1] ?? (["inbox", "contacts"] as const);
    const pick = choices.find((id) => !used.has(id)) ?? choices[0];
    used.add(pick);
    return pick;
  });
}
