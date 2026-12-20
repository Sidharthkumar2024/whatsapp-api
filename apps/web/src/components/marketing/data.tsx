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
  ShieldCheck,
  ShoppingCart,
  Workflow,
} from "lucide-react";
import { PRODUCT_NAME } from "../../lib/brand";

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

export const featurePages = {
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
    title: "Claude and MCP — Coming soon", intro: "A planned way to connect AI assistants to explicitly scoped workspace tools. This connector is not available yet.", icon: Code2,
    bullets: ["Planned tool scopes for workspace data and permitted actions.", "Planned review of the connected assistant and requested access.", "Human approval will remain necessary for consequential actions.", "Use the existing developer API and signed webhooks today; no hosted MCP endpoint is provisioned."],
    workflow: ["Proposed connection", "Review scopes", "Choose tools", "Review actions", "Track outcomes"],
  },
  inbox: {
    title: "Shared WhatsApp Inbox",
    intro:
      "Give every agent a clear, accountable inbox with routing, context, labels, AI reply help, and SLA visibility.",
    icon: Inbox,
    bullets: [
      "Team inbox with assignment, labels, notes, canned replies, and conversation status.",
      "SLA breach indicators and first-response tracking for faster customer care.",
      "AI reply suggestions and sentiment signals without removing human control.",
      "Customer context, contact tags, lead links, and recent activity beside the thread.",
    ],
    workflow: ["Inbound message", "Auto-route", "AI assist", "Agent reply", "SLA/reporting"],
  },
  campaigns: {
    title: "Campaigns and Broadcasts",
    intro:
      "Plan and send WhatsApp broadcasts with templates, segmentation, compliance gates, throttles, and performance reporting.",
    icon: Megaphone,
    bullets: [
      "Template-driven campaigns with audience filters that exclude opted-out contacts.",
      "Compliance checks before sends and smart throttling to protect quality rating.",
      "Status tracking from draft to scheduled, running, paused, completed, or failed.",
      "Analytics for delivery, read behavior, engagement, and follow-up opportunities.",
    ],
    workflow: ["Audience", "Template", "Compliance", "Send throttle", "Results"],
  },
  "ai-agents": {
    title: "AI Agent Builder",
    intro:
      "Create tenant-scoped AI agents that use knowledge, tools, fallback behavior, and workflow nodes to support customers.",
    icon: Bot,
    bullets: [
      "Draft, edit, publish, disable, archive, and choose a default agent.",
      "Provider/model presets, temperature and token controls, tools, and fallback behavior.",
      "Knowledge-base category and tag selection to keep answers grounded.",
      "Flow Builder AI_AGENT node lets operators route conversations through active agents.",
    ],
    workflow: ["Persona", "Knowledge", "Tools", "Test run", "Publish"],
  },
  workflows: {
    title: "Workflow Builder",
    intro:
      "Design WhatsApp automations with reusable nodes for messages, conditions, delays, tags, webhooks, and AI agents.",
    icon: GitBranch,
    bullets: [
      "Visual flow canvas with saved node positions and per-node configuration.",
      "Trigger flows from WhatsApp keywords, campaigns, or manual tests.",
      "Delay and resume support with audit trails for every executed node.",
      "AI Agent node can generate replies and pass output into message nodes.",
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
      `Connect ${PRODUCT_NAME} to your CRM, website, booking stack, and internal tools with signed webhooks and API surfaces.`,
    icon: Plug,
    bullets: [
      "Signed outbound webhooks for messages, leads, assignments, appointments, and more.",
      "Provider routing, WhatsApp settings, public booking links, and API key foundations.",
      "Retry logs and delivery status help teams debug integrations without guessing.",
      "Designed for agencies and white-label partners managing many client accounts.",
    ],
    workflow: ["Event", "Signed webhook", "Retry", "CRM update", "Reporting"],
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
    intro: "Help customers discover products, place orders and follow payment and shipping updates from WhatsApp.",
    icon: ShoppingCart,
    bullets: [
      "Connect a Meta catalog and share supported catalog content in conversations.",
      "Review cart orders with their customer and conversation context.",
      "Connect Shopify or WooCommerce order events to your automations.",
      "Explicitly import pages of Shopify variants into a selected catalog; publishing to Meta is a separate action.",
      "Use payment links and shipping updates with their recorded payment or delivery status.",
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
    title: "WhatsApp Calling Beta",
    intro: "Keep eligible incoming human WhatsApp calls close to your customer conversation. Availability depends on Meta and the connected number; this is not AI calling.",
    icon: Phone,
    bullets: [
      "Check whether calling is available for your connected number and account.",
      "Browser incoming-call controls are a beta; native mobile acceptance requires device testing.",
      "Review recorded call outcomes and related customer information.",
      "Outgoing WhatsApp Calling is coming soon; check the supported direction before activation.",
    ],
    workflow: ["Connect your number", "Check Meta eligibility", "Open the conversation", "Answer an eligible call", "Review the outcome"],
  },
} as const;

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
