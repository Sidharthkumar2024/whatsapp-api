// Copy for the landing page (v3). Original wording; every claim maps to a
// feature in the product today. Feature sections reuse the checked stories in
// ../v2/landingContent.ts, so edit those there.

import type { LucideIcon } from "lucide-react";
import {
  BarChart3, Bell, CalendarCheck, Code2, CreditCard, FileText, Gauge, Globe, KeyRound, Mail, Megaphone,
  QrCode, ShieldCheck, Smartphone, Target, Users, Webhook,
} from "lucide-react";
import type { SceneName } from "./pixel/scenes";
import type { GlyphSpec } from "./Glyph";
import { isMetaPublicConnectPaused } from "../../../lib/metaPublicAvailability";

const socialPending = isMetaPublicConnectPaused("social");
const adsPending = isMetaPublicConnectPaused("ads");

export const HERO = {
  lead: "Every store question,",
  rest: "a clearer next step.",
  text: socialPending
    ? "For Shopify, WooCommerce and e-commerce teams: answer product questions, follow order updates and run consent-based campaigns from one shared WhatsApp inbox. Connect your store and configure the workflows your team needs."
    : "For Shopify, WooCommerce and e-commerce teams: bring connected WhatsApp, social and website conversations together with order context, AI assistance and consent-based follow-ups.",
  primary: "Start free",
  secondary: "See how it works",
  note: ["Free plan", "No card needed", "Meta usage billed separately"],
} as const;

export const ECOMMERCE_JOURNEYS = [
  { Icon: Globe, title: "Product questions → useful answers", text: "Keep conversations, saved replies and customer context together. Configure AI assistance with your store FAQs or policy documents, then hand a conversation to a teammate when needed.", href: "/features/inbox", label: "Explore your team inbox" },
  { Icon: Webhook, title: "Order events → relevant follow-ups", text: "Connect signed Shopify or WooCommerce order events to configured workflows. Shopify cart reminders recheck that the checkout is still open and the customer has WhatsApp consent before sending.", href: "/features/commerce", label: "Explore store workflows" },
  { Icon: Users, title: "Customer groups → considered campaigns", text: "Organize contacts with tags, saved groups and segments. Review an opted-in audience and the approved template before starting a scheduled campaign.", href: "/features/campaigns", label: "Explore campaigns" },
] as const;

export type ArtScene = { scene: SceneName; caption: string };

/** Pictures the hero cycles through, with what each one shows. */
export const HERO_SCENES: ReadonlyArray<ArtScene> = [
  { scene: "hub", caption: "Every channel, one inbox" },
  { scene: "phone", caption: "AI agent answering a customer" },
  { scene: "flow", caption: "A chatbot taking the next step" },
  { scene: "calendar", caption: "A free slot, booked" },
  { scene: "bars", caption: "Campaign replies coming in" },
  { scene: "cart", caption: "An order placed in chat" },
];

/** Pictures for each feature section (by story id), clickable in turn. */
export const STORY_ART: Readonly<Record<string, ReadonlyArray<ArtScene>>> = {
  ai: [{ scene: "phone", caption: "Answers first, hands over when unsure" }, { scene: "docs", caption: "Answers from your own documents" }],
  chatbots: [{ scene: "flow", caption: "A message moving through a chatbot" }, { scene: "branch", caption: "One question, two paths" }],
  campaigns: [{ scene: "bars", caption: "Delivered, read, replied" }, { scene: "broadcast", caption: "One message, many customers" }],
  ads: [{ scene: "ad", caption: "Ad tapped, chat opened" }, { scene: "qr", caption: "Scan to start a chat" }],
  social: [{ scene: "posts", caption: "A month of posts, scheduled" }, { scene: "clock", caption: "Published on time" }],
  pipeline: [{ scene: "kanban", caption: "A deal moving to the next stage" }, { scene: "funnel", caption: "Leads in, qualified leads out" }],
  bookings: [{ scene: "calendar", caption: "A free slot, picked and confirmed" }, { scene: "clock", caption: "A reminder the day before" }],
  commerce: [{ scene: "cart", caption: "A cart filling up in WhatsApp" }, { scene: "payment", caption: "Paid by link, confirmed" }],
};

export const STORY_PAGES: Readonly<Record<string, { label: string; href: string }>> = {
  ai: { label: "Explore AI assistance", href: "/features/ai-agents" },
  chatbots: { label: "Explore workflow automation", href: "/features/workflows" },
  campaigns: { label: "Explore campaigns", href: "/features/campaigns" },
  ads: { label: "Explore connected tools", href: "/features/integrations" },
  social: { label: "Explore social publishing", href: "/features/social" },
  pipeline: { label: "Explore your business inbox", href: "/features/inbox" },
  bookings: { label: "Explore appointment workflows", href: "/features/appointments" },
  commerce: { label: "Explore commerce integrations", href: "/features/commerce" },
};

/** Channels your team works from: brand marks where the channel has one. */
export const CHANNEL_STRIP: ReadonlyArray<{ label: string; glyph: GlyphSpec }> = ([
  { label: "WhatsApp", glyph: { brand: "whatsapp" } },
  { label: "Instagram", glyph: { brand: "instagram" } },
  { label: "Messenger", glyph: { brand: "messenger" } },
  { label: "Facebook", glyph: { brand: "facebook" } },
  { label: "Website chat", glyph: { Icon: Globe, color: "#0f766e" } },
  { label: "Email", glyph: { Icon: Mail, color: "#b45309" } },
  { label: "SMS", glyph: { Icon: Smartphone, color: "#52525b" } },
  { label: "Click-to-WhatsApp ads", glyph: { Icon: Target, color: "#7c3aed" } },
] satisfies Array<{ label: string; glyph: GlyphSpec }>).filter(channel => !(socialPending && ["Instagram", "Messenger", "Facebook"].includes(channel.label)) && !(adsPending && channel.label === "Click-to-WhatsApp ads"));

/** Inner ring of the channel orbit. */
export const ORBIT_INNER: ReadonlyArray<{ label: string; glyph: GlyphSpec }> = [
  { label: "SMS", glyph: { Icon: Smartphone, color: "#52525b" } },
  { label: "Click-to-WhatsApp ads", glyph: { Icon: Target, color: "#7c3aed" } },
  { label: "Campaigns", glyph: { Icon: Megaphone, color: "#0f766e" } },
].filter(channel => !(adsPending && channel.label === "Click-to-WhatsApp ads"));

/**
 * Marks shown beside "works with" names; names without one show as text.
 * Partner logos are left out until their files are part of the app's committed
 * assets (public/ai-providers and public/integrations are not yet).
 */
export const CHIP_GLYPHS: Readonly<Record<string, GlyphSpec>> = {
  WhatsApp: { brand: "whatsapp" },
  Instagram: { brand: "instagram" },
  Messenger: { brand: "messenger" },
  Facebook: { brand: "facebook" },
  "Website chat": { Icon: Globe, color: "#0f766e" },
  "QR codes": { Icon: QrCode, color: "#3f3f46" },
  Webhooks: { Icon: Webhook, color: "#3f3f46" },
};

/** "Everything else" grid under the feature sections. */
export const GRID: ReadonlyArray<{ Icon: LucideIcon; title: string; text: string }> = [
  { Icon: Code2, title: "Developer API", text: "Send messages through scoped API keys and subscribe to signed event webhooks." },
  { Icon: Gauge, title: "Number health", text: "Quality rating and messaging limits for every connected number." },
  { Icon: ShieldCheck, title: "Opt-out safety", text: "Keep customer consent and opt-outs in your messaging workflows." },
  { Icon: KeyRound, title: "Secure sign-in", text: "Two-step sign-in, passkeys, trusted devices and an audit log." },
  { Icon: Users, title: "Team roles", text: "Limit people to their own chats, a team's chats or chosen numbers." },
  { Icon: FileText, title: "WhatsApp forms", text: "Build multi-screen drafts for enquiries and surveys. Sending requires a Meta-published form." },
  { Icon: CreditCard, title: "Payment links", text: "UPI or card links in the chat; the chatbot continues once paid." },
  { Icon: Bell, title: "Auto reminders", text: "Appointments, EMIs, renewals and carts, with quiet hours." },
  { Icon: CalendarCheck, title: "Staff calendars", text: "Each person's hours, services and time off; customers pick who." },
  { Icon: BarChart3, title: "Reports", text: "Delivered, read and replied, response times and pipeline totals." },
  { Icon: Globe, title: "Partners & white label", text: "Resell under your own brand, domain and prices." },
  { Icon: Smartphone, title: "On your phone", text: "Open your inbox on mobile or download the Android preview." },
];

export const PRICING_COPY = {
  lead: "Plans that grow",
  rest: "with your team.",
  text: "Choose connected numbers and team capacity. Meta messaging charges and optional AI-provider costs are separate; review tax and the final payment total in Billing.",
} as const;

export const FAQ_COPY = {
  lead: "Questions,",
  rest: "answered.",
  text: "What teams usually ask before they move their WhatsApp to us.",
} as const;

export const GRID_COPY = {
  lead: "Everything else",
  rest: "you'll use every day.",
  text: "The quieter tools that keep a busy WhatsApp team safe, fast and in control.",
} as const;

export const CLOSING = {
  lead: "Ready to put every chat",
  rest: "to work?",
  text: "Create your account, connect your store and WhatsApp number, then choose the support and follow-up workflows your team needs.",
} as const;
