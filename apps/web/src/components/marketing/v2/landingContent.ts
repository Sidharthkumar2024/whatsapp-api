// Copy for the landing page's marquee, feature sections and FAQ (used by
// v3). Original wording; every claim maps to a feature in the product today.
// Edit here, not in the page.

import {
  BarChart3, Bell, Bot, BrainCircuit, CalendarCheck, Camera, Clock, Code2, CreditCard, FileText, Gauge, Globe,
  ImagePlus, Inbox, Kanban, KeyRound, Layers, Link2, Mail, Megaphone, MessageCircle, MessagesSquare, PenSquare,
  QrCode, Repeat, ShieldCheck, ShoppingBag, ShoppingCart, Smartphone, Sparkles, Star, Tag, Target, Users,
  Wand2, Workflow, Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { isMetaPublicConnectPaused } from "../../../lib/metaPublicAvailability";

const socialPending = isMetaPublicConnectPaused("social");
const adsPending = isMetaPublicConnectPaused("ads");

/** One feature section: heading in two tones, text, four points and chips. */
export interface Story {
  id: string;
  eyebrow: string;
  title: string;
  highlight: string;
  text: string;
  points: ReadonlyArray<{ title: string; text: string; Icon: LucideIcon }>;
  chipsLabel?: string;
  chips?: readonly string[];
}

export const MARQUEE = [
  { label: "Shared inbox", Icon: Inbox },
  { label: "AI agents", Icon: Bot },
  { label: "Chatbot builder", Icon: Workflow },
  { label: "Auto reminders", Icon: Bell },
  { label: "Campaigns", Icon: Megaphone },
  { label: "WhatsApp forms", Icon: FileText },
  { label: "Catalog & orders", Icon: ShoppingBag },
  { label: "Payment links", Icon: CreditCard },
  { label: "Appointments", Icon: CalendarCheck },
  { label: "Sales pipeline", Icon: Kanban },
  { label: "Instagram replies", Icon: Camera },
  { label: "Post scheduling", Icon: PenSquare },
  { label: "Ads report", Icon: Target },
  { label: "Developer API", Icon: Code2 },
  { label: "Team roles", Icon: Users },
  { label: "Reports", Icon: BarChart3 },
].filter(item => !(socialPending && ["Instagram replies", "Post scheduling"].includes(item.label)) && !(adsPending && item.label === "Ads report"));


export const STORIES: Story[] = [
  {
    id: "inbox",
    eyebrow: "Shared inbox",
    title: "Every conversation,",
    highlight: "one team inbox.",
    text: socialPending
      ? "WhatsApp numbers and your website chat arrive in one place. Assign chats, add notes and labels, and see who has waited longest."
      : "WhatsApp numbers, Instagram, Messenger and your website chat arrive in one place. Assign chats, add notes and labels, and see who has waited longest.",
    points: [
      { Icon: Layers, title: "One view or one per number", text: "Each WhatsApp number keeps its own inbox, or look at all of them together." },
      { Icon: ShieldCheck, title: "Roles that fit your team", text: "Limit people to their own chats, their team's chats or chosen numbers." },
      { Icon: Zap, title: "Quick replies and templates", text: "Type / for a saved answer; send an approved template after the 24-hour window." },
      { Icon: Clock, title: "Nothing slips through", text: "Response timers, pending status and new-chat alerts on your phone." },
    ],
    chipsLabel: "Channels",
    chips: socialPending ? ["WhatsApp", "Website chat"] : ["WhatsApp", "Instagram", "Messenger", "Website chat"],
  },
  {
    id: "ai",
    eyebrow: "AI agents",
    title: "AI that answers",
    highlight: "from your own facts.",
    text: "Add product documents, FAQs and policies to a configured AI agent. Test its answers, set its tools and provide a handover path for questions that need your team.",
    points: [
      { Icon: BrainCircuit, title: "Knowledge base", text: "Select your documents and pages, then check the answers against those sources before publishing." },
      { Icon: Users, title: "Hand-over to people", text: "Configure fallback and handover steps so a teammate can continue with the conversation context." },
      { Icon: KeyRound, title: "Your own AI key", text: "Pay your AI provider directly; keys are encrypted and never shown again." },
      { Icon: Gauge, title: "Spend you control", text: "Daily and monthly limits per business account, plus a log of every key change." },
    ],
    chipsLabel: "Use a key from",
    chips: ["OpenAI", "Anthropic", "Gemini", "DeepSeek", "Groq", "Mistral", "OpenRouter", "xAI", "Azure OpenAI"],
  },
  {
    id: "chatbots",
    eyebrow: "Chatbots",
    title: "Build chatbots",
    highlight: "by dragging steps.",
    text: "Questions, buttons, bookings, payments, AI replies and hand-over in one visual builder. Test with a “hi” before anything goes live.",
    points: [
      { Icon: Wand2, title: "Ready for your trade", text: "Start from a chatbot written for clinics, salons, stores, schools and more." },
      { Icon: Zap, title: "Starts on its own", text: "Keywords, first messages, tags, dates, new orders and failed payments." },
      { Icon: FileText, title: "Forms inside WhatsApp", text: "Build multi-screen form drafts for leads and surveys. Sending requires a Meta-published form." },
      { Icon: ShieldCheck, title: "Safe by design", text: "Check broken steps and loop limits before publishing; live sends retain consent and WhatsApp eligibility checks." },
    ],
    chipsLabel: "Starts on",
    chips: ["Keyword", "First message", "Tag added", "Contact date", "New order", "Payment failed"],
  },
  {
    id: "campaigns",
    eyebrow: "Campaigns & reminders",
    title: "Messages that go out",
    highlight: "right on time.",
    text: "Review an opted-in audience and approved template, then send once or schedule a campaign. Configure separate reminder rules for appointments, payments or eligible Shopify carts.",
    points: [
      { Icon: Repeat, title: "Scheduled or repeating", text: "Schedule once in your time zone. Repeating schedules require the recurring-send feature to be enabled." },
      { Icon: Target, title: "Audiences that stay current", text: "Tags and activity filters are checked again before each send." },
      { Icon: Bell, title: "Auto reminders", text: "Quiet hours, a daily limit per customer, and stop tags like “paid”." },
      { Icon: BarChart3, title: "Honest reports", text: "Inspect Sent, Delivered, Read and Failed totals with recipient attempts and recorded failure reasons." },
    ],
    chipsLabel: "Reminders",
    chips: ["Appointment", "Payment due", "EMI", "Renewal", "Birthday", "Abandoned cart"],
  },
  {
    id: "ads",
    eyebrow: "Ads & Instagram",
    title: "Turn ads and comments",
    highlight: "into conversations.",
    text: "Click-to-WhatsApp ads open a chat with your bot, Instagram comments and DMs get keyword replies, and the ads report shows which campaigns start real chats.",
    points: [
      { Icon: Target, title: "Click-to-WhatsApp report", text: "See which Meta ads start conversations." },
      { Icon: Camera, title: "Instagram keyword replies", text: "Answer a comment publicly or by DM when it contains your keyword." },
      { Icon: QrCode, title: "QR codes and chat links", text: "Printable codes and links that open WhatsApp with a starting message." },
      { Icon: Globe, title: "Website chat button", text: "Turn website visitors into conversations in the same inbox." },
    ],
    chipsLabel: "Works with",
    chips: ["Meta ads", "Google ads", "Instagram", "QR codes"],
  },
  {
    id: "social",
    eyebrow: "Social posts",
    title: "Plan posts and",
    highlight: "publish on time.",
    text: "Write once, choose your Facebook Page and Instagram account, then schedule it or publish right away — all from one queue.",
    points: [
      { Icon: PenSquare, title: "One composer", text: "Write a post once for every account you choose." },
      { Icon: CalendarCheck, title: "Schedule or publish now", text: "Pick the time, or send it out straight away." },
      { Icon: Link2, title: "Accounts in one place", text: "Connect your pages and profiles once and reuse them." },
      { Icon: Sparkles, title: "One queue", text: "See what's scheduled and what has gone out." },
    ],
    chipsLabel: "Publish to",
    chips: ["Facebook", "Instagram"],
  },
  {
    id: "pipeline",
    eyebrow: "Sales pipeline",
    title: "A pipeline that",
    highlight: "keeps itself current.",
    text: "Chats, forms and orders land on the contact. Deals move across your own stages, and the team can see what's closing this month.",
    points: [
      { Icon: Kanban, title: "Several pipelines", text: "Your own stages and deal fields for sales, renewals or admissions." },
      { Icon: Tag, title: "Everything on the contact", text: "Tags, custom fields, notes, orders and forms in one profile." },
      { Icon: Workflow, title: "Stages that act", text: "Moving a deal can start a chatbot or a follow-up." },
      { Icon: BarChart3, title: "Pipeline reports", text: "Won, lost and open deals by stage, at a glance." },
    ],
    chipsLabel: "Connects with",
    chips: ["Google Sheets", "Shopify", "WooCommerce", "Webhooks"],
  },
  {
    id: "bookings",
    eyebrow: "Appointments",
    title: "Bookings straight",
    highlight: "from the chat.",
    text: "Configure services, staff availability and the workspace time zone, then share a booking link. Available slots are rechecked before submission; reminder rules need their own setup.",
    points: [
      { Icon: CalendarCheck, title: "A calendar per person", text: "Each person's own hours, services and time off; bookings go to someone free." },
      { Icon: Bell, title: "Day-before reminders", text: "Sent only for confirmed bookings, never for cancelled ones." },
      { Icon: Star, title: "Review requests", text: "Ask happy customers for a review once the visit is done." },
      { Icon: Bot, title: "Guided booking", text: "Configure answers and booking steps, test them and keep a handover path to your team." },
    ],
  },
  {
    id: "commerce",
    eyebrow: "Commerce",
    title: "Sell and get paid",
    highlight: "inside the chat.",
    text: "Bring configured Shopify or WooCommerce order events into your WhatsApp workflows. Share catalog content and send eligible order, payment or shipping updates with customer consent.",
    points: [
      { Icon: ShoppingBag, title: "Catalog and cart orders", text: "Carts customers send become orders you can pack and update." },
      { Icon: CreditCard, title: "Payment links", text: "UPI or card; the chatbot carries on once it's paid." },
      { Icon: ShoppingCart, title: "Store sync", text: "Connect Shopify or WooCommerce, verify store events and choose which published flows should run." },
      { Icon: Repeat, title: "Cart reminders", text: "Eligible Shopify reminders recheck the same open checkout and WhatsApp opt-in before sending." },
    ],
    chipsLabel: "Works with",
    chips: ["Shopify", "WooCommerce", "Razorpay", "Shiprocket"],
  },
].filter(story => !(socialPending && story.id === "social") && !((adsPending || socialPending) && story.id === "ads"));


export const FAQS = [
  { q: "Is this the official WhatsApp API?", a: "Numbers connect through Meta’s Embedded Signup to the WhatsApp Cloud API. Messaging remains subject to Meta’s approval, policies, eligibility and account limits." },
  { q: "Which channels can my team answer from?", a: socialPending
    ? "WhatsApp and your website chat share one inbox. Email and SMS campaigns are separate tools in the business account."
    : "WhatsApp, Instagram, Messenger and your website chat share one inbox. Email and SMS campaigns and Facebook and Instagram posts run from the same business account." },
  { q: "Can I use my own AI provider?", a: "Yes. Configure a supported provider key, select your documents and test the answers. Handover, usage limits and live automation need to be configured for your account." },
  { q: "What do I pay for?", a: "Your plan covers the software. Meta messaging and any configured AI or payment-provider charges are separate. Review the current Billing total, GST and provider terms before payment." },
  { q: "Do I need a card to start?", a: "No. Create an account, connect your number when you're ready, and upgrade from inside the panel." },
  { q: "Can I resell it under my own brand?", a: "Yes. Partners can refer businesses, resell accounts, or run the whole panel on their own domain with their own brand and prices." },
] as const;
