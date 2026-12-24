import {
  BarChart3,
  Bot,
  CalendarCheck,
  Camera,
  GitBranch,
  FileText,
  Users,
  Code2,
  Inbox,
  Megaphone,
  MessagesSquare,
  Phone,
  Plug,
  Webhook,
  ShieldCheck,
  ShoppingCart,
  Workflow,
} from "lucide-react";
import { PRODUCT_NAME } from "../../lib/brand";
import { FEATURE_DISCOVERY, featureDiscovery, featureDiscoveryStatus, type FeatureDiscoveryStatus } from "../../lib/featureDiscovery";
import { isMetaPublicConnectPaused } from "../../lib/metaPublicAvailability";

export const productPillars = [
  {
    title: "Manage",
    description:
      "Shared WhatsApp inbox, assignment, notes, labels, SLA timers, and AI reply suggestions in one place.",
    href: "/features/inbox",
    icon: Inbox,
  },
  {
    title: "Reach",
    description:
      "Broadcast campaigns, templates, audience filters, delivery controls, opt-out safety, and campaign analytics.",
    href: "/features/campaigns",
    icon: Megaphone,
  },
  {
    title: "Automate",
    description:
      "No-code workflows, chatbot flows, lead capture, appointment reminders, webhooks, and delayed follow-ups.",
    href: "/features/workflows",
    icon: Workflow,
  },
  {
    title: "Assist",
    description:
      "AI agents use your knowledge base, tools, and fallback rules to draft or answer customer conversations.",
    href: "/features/ai-agents",
    icon: Bot,
  },
  {
    title: "Govern",
    description:
      "Compliance firewall, opt-in tracking, smart throttles, wallet risk controls, audit logs, and feature flags.",
    href: "/features/compliance",
    icon: ShieldCheck,
  },
  {
    title: "Analyse",
    description:
      "Dashboards for contacts, conversations, campaigns, revenue signals, provider health, and platform monitoring.",
    href: "/features/analytics",
    icon: BarChart3,
  },
];

export const useCases = [
  "Salons and clinics",
  "Coaches and consultants",
  "Local service teams",
  "E-commerce support",
  "Agencies and resellers",
  "Multi-location brands",
];

const completeFeaturePages = {
  templates: {
    title: "WhatsApp Templates", intro: "Start with an editable message, preview your variables and submit the finished template to the connected Meta account.", icon: FileText,
    bullets: ["Search industry starters and create a blank draft.", "Preview body variables, media headers and supported buttons before submission.", "Review the approval status received from Meta.", "Use the exact approved template in eligible campaigns and conversations."],
    workflow: ["Choose a starter", "Write your message", "Add samples", "Submit to Meta", "Review status"],
  },
  forms: {
    title: "WhatsApp Forms", intro: "Collect an enquiry inside WhatsApp with editable fields, sequential screens and answers your team can use.", icon: FileText,
    bullets: ["Choose a form starter or begin with a blank draft.", "Arrange fields and screens while checking the phone preview.", "Map compatible answers to the original recipient's contact fields.", "Publish through the connected Meta account and send within the eligible conversation window."],
    workflow: ["Choose a starter", "Arrange fields", "Review screens", "Publish with Meta", "Review responses"],
  },
  contacts: {
    title: "Contacts and Segments", intro: "Bring customer details, labels and recorded WhatsApp consent into an organised audience for your team.", icon: Users,
    bullets: ["Preview CSV, pasted data or connected Google Sheets before import.", "Map columns and record consent before campaign use.", "Use contact fields, labels and saved groups to organise the audience.", "Review duplicates and merge only after an explicit confirmation."],
    workflow: ["Preview import", "Map columns", "Record consent", "Organise contacts", "Build your audience"],
  },
  "website-chat": {
    title: "Website Live Chat", intro: "Give visitors a clear welcome, collect the details they choose to share and bring website conversations into your team inbox.", icon: MessagesSquare,
    bullets: ["Install your workspace widget on the website you control.", "Collect name and phone before beginning a conversation.", "Use Home and Messages to move between the welcome and chat.", "Reply through the shared inbox; the public site requires a configured support workspace."],
    workflow: ["Configure workspace", "Install widget", "Welcome visitor", "Open conversation", "Team replies"],
  },
  "developer-api": {
    title: "Developer API", intro: "Connect your applications to tenant-scoped endpoints and signed events, with clear ownership of each customer workflow.", icon: Code2,
    bullets: ["Keep tenant API keys in your server environment.", "Use a stable event ID when triggering an existing active flow.", "Connect an existing contact and an authorised workflow target.", "Inspect responses and recorded results before retrying unconfirmed operations."],
    workflow: ["Read the docs", "Create a key", "Connect a contact", "Send an event", "Inspect the result"],
  },
  "claude-mcp": {
    title: "Claude and ChatGPT connector", intro: "Connect an AI app to your WhatsApp account and ask about campaigns, contacts and chatbots in plain words. You decide whether it may send messages.", icon: Code2,
    bullets: ["Connect with one address and your own sign-in; no key to copy.", "Ask for campaign results, chatbot runs, templates and contacts.", "Chats, email addresses and full phone numbers are never shared.", "Sending is optional: the exact text is prepared first, with a limit of 25 messages a day."],
    workflow: ["Copy the address", "Add it to your AI app", "Sign in and approve", "Ask a question", "Review what it did"],
  },
  inbox: {
    title: "Shared WhatsApp Inbox",
    intro:
      "Keep product questions, order follow-ups and customer care in a shared WhatsApp inbox, with a clear owner for each conversation.",
    icon: Inbox,
    bullets: [
      "Assign a conversation, add internal notes and use saved quick replies without losing the customer’s earlier messages.",
      "See the saved WhatsApp reply-window countdown and first-response indicators; use an approved template when the service window is closed.",
      "Prepare AI-assisted reply suggestions from configured knowledge, then review them before sending.",
      "Keep contact tags, lead links and permitted customer activity beside the thread. Role and number permissions follow the operator.",
    ],
    workflow: ["Inbound message", "Auto-route", "AI assist", "Agent reply", "SLA/reporting"],
  },
  campaigns: {
    title: "Campaigns and Broadcasts",
    intro:
      "Reach opted-in shoppers with an approved WhatsApp template, a reviewed audience and delivery results your team can inspect.",
    icon: Megaphone,
    bullets: [
      "Choose opted-in contacts, saved groups, filters, a CSV or an eligible earlier campaign audience; review personalization before starting.",
      "Check template availability, consent and sending eligibility before dispatch. Meta determines messaging limits and account quality.",
      "Save a draft, send once or schedule it. Recurring broadcasts are available only where the account’s recurring-send feature is enabled.",
      "Inspect Sent, Delivered, Read and Failed totals, attempt history and recorded failure reasons instead of assuming delivery.",
    ],
    workflow: ["Audience", "Template", "Compliance", "Send throttle", "Results"],
  },
  "ai-agents": {
    title: "AI Agent Builder",
    intro:
      "Configure an AI assistant around your product documents, FAQs and policies, with testing and a handover path for questions that need your team.",
    icon: Bot,
    bullets: [
      "Draft, edit, publish, disable, archive, and choose a default agent.",
      "Provider/model presets, temperature and token controls, tools, and fallback behavior.",
      "Select knowledge-base documents, categories and tags for product or policy questions. Review answers against your source material before publishing.",
      "Flow Builder AI_AGENT node lets operators route conversations through active agents.",
    ],
    workflow: ["Persona", "Knowledge", "Tools", "Test run", "Publish"],
  },
  workflows: {
    title: "Workflow Builder",
    intro:
      "Build no-code WhatsApp journeys for store enquiries and configured order events, then test the branches before publishing.",
    icon: GitBranch,
    bullets: [
      "Arrange messages, buttons, conditions, delays, contact updates and signed webhooks on a visual canvas.",
      "Start from keywords, first messages, configured order events or an authenticated incoming webhook. Store triggers require a connected integration.",
      "Keep drafts separate from published versions. Use the simulator to follow reply buttons and typed answers without sending a WhatsApp message.",
      "Choose a configured AI agent or hand a customer to a teammate. Live sends still require the relevant consent, number and WhatsApp reply window.",
    ],
    workflow: ["Trigger", "Decision", "AI/tool node", "Delay", "Outcome"],
  },
  compliance: {
    title: "Compliance Firewall",
    intro:
      "Check outbound WhatsApp messages before they send, with assistive review, strict block rules, and override governance.",
    icon: ShieldCheck,
    bullets: [
      "Heuristic and optional AI-assisted checks for risky wording and restricted claims.",
      "Manual, assisted, and autopilot modes for different tenant risk levels.",
      "Review overrides require permission and a reason; hard blocks stay protected.",
      "Recent checks, verdicts, reasoning, rewrites, and audit logging stay visible.",
    ],
    workflow: ["Draft content", "Check", "Pass/review/block", "Override if allowed", "Audit"],
  },
  integrations: {
    title: "Integrations and Webhooks",
    intro:
      `Connect ${PRODUCT_NAME} to Shopify, WooCommerce, your website and internal tools through configured connectors, authenticated APIs and signed webhooks.`,
    icon: Plug,
    bullets: [
      "Connect Shopify through its setup flow or WooCommerce using the store’s configured credentials and webhook settings.",
      "Use signed order events to start supported automations. Store, customer and WhatsApp consent checks stay in the send path.",
      "Trigger an active flow from Zapier or Make with a tenant API key, an existing contact and a stable event ID.",
      "Inspect recorded webhook and automation outcomes. Connecting a store does not automatically publish a catalog or start a campaign.",
    ],
    workflow: ["Event", "Signed webhook", "Retry", "CRM update", "Reporting"],
  },
  "lead-sources": {
    title: "Lead sources",
    intro: "Bring enquiries from property portals, directories and forms into WhatsApp follow-up, without copying them by hand.",
    icon: Webhook,
    bullets: [
      "Create a private URL for each portal, directory or form that can send leads for your account.",
      "Save the contact, add the enquiry details to the chat, and send an approved WhatsApp template.",
      "Assign an available agent, add a deal, start a chatbot and set a reminder for unanswered leads.",
      "Review duplicates, unusable leads and reply times. Opted-out contacts are never messaged.",
    ],
    workflow: ["Lead arrives", "Contact saved", "Template sent", "Agent assigned", "Follow-up"],
  },
  analytics: {
    title: "Analytics and Monitoring",
    intro:
      "Track performance across campaigns, conversations, providers, wallets, tenants, and customer health signals.",
    icon: BarChart3,
    bullets: [
      "Campaign, contact, conversation, and revenue indicators for business users.",
      "Platform monitor and provider health views for operators.",
      "Wallet risk and customer health signals highlight accounts needing action.",
      "Export-ready data surfaces are prepared for reporting and partner operations.",
    ],
    workflow: ["Collect", "Score", "Segment", "Alert", "Act"],
  },
  channels: {
    title: "Connected Channels",
    intro: "Bring WhatsApp, Instagram, Messenger and website conversations into the same team inbox.",
    icon: MessagesSquare,
    bullets: [
      "Connect an official WhatsApp number and review its messaging health.",
      "Check the saved connection status of Instagram and Facebook accounts.",
      "Manage website chat, social publishing, email campaigns and SMS from your business account.",
      "Give teammates access to the conversations and numbers their role permits.",
    ],
    workflow: ["Choose a channel", "Connect account", "Check status", "Assign your team", "Open inbox"],
  },
  "comment-to-dm": {
    title: "Comment to DM",
    intro: "Turn Instagram and Facebook Page comments into useful replies and new customer conversations.",
    icon: Camera,
    bullets: [
      "Choose Instagram, Facebook or both for each comment rule.",
      "Match keywords or configured AI intent and scope a rule to selected posts. Keyword rules take precedence.",
      "Send a private reply, a public comment, or a private reply with a public acknowledgement.",
      "Review rule hits and recent reply results to understand what happened.",
      "Optionally include a customer-chosen WhatsApp continuation link to an active number in the same business account.",
    ],
    workflow: ["Connect your account", "Choose posts", "Set a trigger", "Write the reply", "Review results"],
  },
  social: {
    title: "Social Publishing",
    intro: "Prepare and schedule Facebook and Instagram posts alongside your customer conversations.",
    icon: Camera,
    bullets: [
      "Connect the Facebook Pages and Instagram accounts your business uses.",
      "Write a post, attach supported media and choose its destination accounts.",
      "Save a draft, publish immediately or choose a scheduled time.",
      "Review the publishing queue and recorded failures from one screen.",
    ],
    workflow: ["Connect accounts", "Prepare content", "Choose destinations", "Set a time", "Review publishing"],
  },
  commerce: {
    title: "Catalog, Orders and Payments",
    intro: "Connect your Shopify or WooCommerce order workflow with customer conversations, catalog sharing and configured payment or shipping updates.",
    icon: ShoppingCart,
    bullets: [
      "Save a Meta catalog connection and share supported catalog content; catalog configuration and product publication are separate actions.",
      "Review WhatsApp cart orders with their customer and conversation context, alongside orders received from a configured store.",
      "Use signed Shopify or WooCommerce order events in a published automation. Each store connection must be configured and verified.",
      "Explicitly import pages of Shopify variants into a selected catalog; publishing to Meta is a separate action.",
      "Shopify cart reminders recheck that the same checkout is still open and the customer has opted in. Payment and shipping updates follow recorded provider status.",
    ],
    workflow: ["Connect your store", "Share products", "Receive an order", "Confirm payment", "Send updates"],
  },
  appointments: {
    title: "Team Booking Calendars",
    intro: "Let customers choose a service, a staff member and an available time, then keep your team ready for the visit.",
    icon: CalendarCheck,
    bullets: [
      "Configure each staff member's services, working hours and time off.",
      "Review appointments in day, week or month view.",
      "Share the booking link for your business, a service or a staff member.",
      "Use confirmed booking events for reminders and eligible follow-up workflows.",
    ],
    workflow: ["Add services", "Set availability", "Share a booking link", "Confirm a visit", "Send reminders"],
  },
  calling: {
    title: "WhatsApp Calling",
    intro: "Voice calls between your team and customers on eligible Meta-connected WhatsApp numbers. Call from the web app; answer in the web or Android app while it is open.",
    icon: Phone,
    bullets: [
      "Check Meta eligibility and calling enablement for your connected WhatsApp number.",
      "When a customer calls, a teammate answers in the open web or Android app.",
      "Review recorded call outcomes and related customer information.",
      "Call a customer from their chat in the web app after they allow calls. This Beta does not include AI voice or background calling.",
    ],
    workflow: ["Connect an eligible number", "Enable calling", "Customer calls", "A teammate answers", "Review the outcome"],
  },
} as const;


// Public directory, detail pages, metadata and sitemap share this catalog.
// Provider pauses retain informational previews; they never grant connection access.
type PublicFeaturePage = {
  title: string;
  intro: string;
  icon: typeof Inbox;
  bullets: readonly string[];
  workflow: readonly string[];
  status?: FeatureDiscoveryStatus;
};
const socialPending = isMetaPublicConnectPaused("social");
const plannedFeaturePages = Object.fromEntries(
  FEATURE_DISCOVERY.filter(item => !["calling", "social"].includes(item.slug)).map(item => [item.slug, {
    title: item.title, intro: item.summary, icon: Megaphone, bullets: item.details,
    workflow: ["Preview planned scope", "Wait for availability", "Check account eligibility"],
  }]),
);
export const featurePages: Record<string, PublicFeaturePage> = Object.fromEntries(
  Object.entries({ ...completeFeaturePages, ...plannedFeaturePages }).map(([slug, page]) => {
    const status = featureDiscoveryStatus(slug);
    const planned = status === "coming-soon" ? featureDiscovery(slug) : undefined;
    if (planned) return [slug, { ...page, intro: planned.summary, bullets: planned.details, status }];
    if (socialPending && slug === "comment-to-dm") return [slug, {
      ...page, status, intro: "Planned keyword-triggered Instagram comment and direct-message workflows.",
    }];
    if (socialPending && slug === "channels") return [slug, {
      ...page, intro: "Bring WhatsApp and website conversations into the same team inbox.",
      bullets: [
        "Connect an official WhatsApp number and review its messaging health.",
        "Manage website chat, YouTube publishing, email campaigns and SMS from your business account.",
        "Give teammates access to the conversations and numbers their role permits.",
      ],
    }];
    return [slug, { ...page, status }];
  }),
);

export const fallbackFreePlan = {
  name: "Free Forever",
  description: "Start with a free account for your contacts and team inbox. No card is required at signup.",
  features: [
    "1 user",
    "100 contacts",
    "Basic CRM and inbox",
    "No payment card required at signup",
    `${PRODUCT_NAME} branding`,
  ],
};

export const proofPoints = [
  { value: "Cloud API", label: "WhatsApp onboarding" },
  { value: "Real-time", label: "Inbox and delivery events" },
  { value: "Role-based", label: "Admin, business, partner, agent" },
  { value: "Audited", label: "Tenant-scoped operations" },
];
