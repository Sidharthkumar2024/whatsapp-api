// Copy for the landing page (v3). Original wording; every claim maps to a
// feature in the product today. Feature sections reuse the checked stories in
// ../v2/landingContent.ts, so edit those there.

import type { LucideIcon } from "lucide-react";
import {
  BarChart3, Bell, CalendarCheck, Code2, CreditCard, FileText, Gauge, Globe, KeyRound, Mail, Megaphone,
  QrCode, ShieldCheck, Smartphone, Target, Users, Webhook,
} from "lucide-react";
import type { DotScene } from "../v2/DotMatrix";
import type { GlyphSpec } from "./Glyph";

export const NAV_LINKS = [
  { label: "Features", href: "#features" },
  { label: "AI agents", href: "#ai" },
  { label: "Pricing", href: "#pricing" },
  { label: "FAQ", href: "#faq" },
] as const;

export const HERO = {
  lead: "Every chat, every sale,",
  rest: "one WhatsApp workspace.",
  text: "A shared inbox, AI agents, chatbots, campaigns, bookings and payments on the official WhatsApp Cloud API — with Instagram, Messenger and your website chat in the same place.",
  primary: "Start free",
  secondary: "See how it works",
  note: ["Free plan", "No card needed", "Official WhatsApp Cloud API"],
} as const;

/** Scenes the hero cycles through, with what each one shows. */
export const HERO_SCENES: ReadonlyArray<{ scene: DotScene; caption: string }> = [
  { scene: "hub", caption: "Every channel, one inbox" },
  { scene: "chat", caption: "AI agent answering a customer" },
  { scene: "flow", caption: "A chatbot taking the next step" },
  { scene: "calendar", caption: "A free slot, booked" },
  { scene: "bars", caption: "Campaign replies coming in" },
  { scene: "cart", caption: "An order placed in chat" },
];

/** Channels your team works from: brand marks where the channel has one. */
export const CHANNEL_STRIP: ReadonlyArray<{ label: string; glyph: GlyphSpec }> = [
  { label: "WhatsApp", glyph: { brand: "whatsapp" } },
  { label: "Instagram", glyph: { brand: "instagram" } },
  { label: "Messenger", glyph: { brand: "messenger" } },
  { label: "Facebook", glyph: { brand: "facebook" } },
  { label: "Website chat", glyph: { Icon: Globe, color: "#0f766e" } },
  { label: "Email", glyph: { Icon: Mail, color: "#b45309" } },
  { label: "SMS", glyph: { Icon: Smartphone, color: "#52525b" } },
  { label: "Click-to-WhatsApp ads", glyph: { Icon: Target, color: "#7c3aed" } },
];

/** Inner ring of the channel orbit. */
export const ORBIT_INNER: ReadonlyArray<{ label: string; glyph: GlyphSpec }> = [
  { label: "SMS", glyph: { Icon: Smartphone, color: "#52525b" } },
  { label: "Click-to-WhatsApp ads", glyph: { Icon: Target, color: "#7c3aed" } },
  { label: "Campaigns", glyph: { Icon: Megaphone, color: "#0f766e" } },
];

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
  { Icon: Code2, title: "Developer API", text: "Send messages and receive signed webhooks for every event." },
  { Icon: Gauge, title: "Number health", text: "Quality rating and messaging limits for every connected number." },
  { Icon: ShieldCheck, title: "Opt-out safety", text: "STOP works everywhere: chatbots, reminders and campaigns." },
  { Icon: KeyRound, title: "Secure sign-in", text: "Two-step sign-in, passkeys, trusted devices and an audit log." },
  { Icon: Users, title: "Team roles", text: "Limit people to their own chats, a team's chats or chosen numbers." },
  { Icon: FileText, title: "WhatsApp forms", text: "Multi-screen forms inside WhatsApp for leads, bookings and surveys." },
  { Icon: CreditCard, title: "Payment links", text: "UPI or card links in the chat; the chatbot continues once paid." },
  { Icon: Bell, title: "Auto reminders", text: "Appointments, EMIs, renewals and carts, with quiet hours." },
  { Icon: CalendarCheck, title: "Staff calendars", text: "Each person's hours, services and time off; customers pick who." },
  { Icon: BarChart3, title: "Reports", text: "Delivered, read and replied, response times and pipeline totals." },
  { Icon: Globe, title: "Partners & white label", text: "Resell under your own brand, domain and prices." },
  { Icon: Smartphone, title: "On your phone", text: "Add the inbox to your home screen for alerts on the go." },
];

export const PRICING_COPY = {
  lead: "Plans that grow",
  rest: "with your team.",
  text: "Start free and upgrade when you add numbers, people or AI. WhatsApp's own message charges are shown separately, so you always see both.",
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
  text: "Connect your number in minutes. The inbox, AI agents and chatbots take it from there.",
} as const;
