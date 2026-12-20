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
] as const;


export const STORIES: Story[] = [
  {
    id: "inbox",
    eyebrow: "Shared inbox",
    title: "Every conversation,",
    highlight: "one team inbox.",
    text: "WhatsApp numbers, Instagram, Messenger and your website chat arrive in one place. Assign chats, add notes and labels, and see who has waited longest.",
    points: [
      { Icon: Layers, title: "One view or one per number", text: "Each WhatsApp number keeps its own inbox, or look at all of them together." },
      { Icon: ShieldCheck, title: "Roles that fit your team", text: "Limit people to their own chats, their team's chats or chosen numbers." },
      { Icon: Zap, title: "Quick replies and templates", text: "Type / for a saved answer; send an approved template after the 24-hour window." },
      { Icon: Clock, title: "Nothing slips through", text: "Response timers, pending status and new-chat alerts on your phone." },
    ],
    chipsLabel: "Channels",
    chips: ["WhatsApp", "Instagram", "Messenger", "Website chat"],
  },
  {
    id: "ai",
    eyebrow: "AI agents",
    title: "AI that answers",
    highlight: "from your own facts.",
    text: "Give it your price list, FAQs and documents. It replies in the customer's language, books slots and hands the chat to a person when it isn't sure.",
    points: [
      { Icon: BrainCircuit, title: "Knowledge base", text: "Ground replies in your saved documents and configure fallback behaviour." },
      { Icon: Users, title: "Hand-over to people", text: "Unsure or upset customers go straight to your team with the full chat." },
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
      { Icon: FileText, title: "Forms inside WhatsApp", text: "Multi-screen WhatsApp Flows for leads, bookings and surveys." },
      { Icon: ShieldCheck, title: "Safe by design", text: "Loop limits, a check for broken steps, and STOP honoured everywhere." },
    ],
    chipsLabel: "Starts on",
    chips: ["Keyword", "First message", "Tag added", "Contact date", "New order", "Payment failed"],
  },
  {
    id: "campaigns",
    eyebrow: "Campaigns & reminders",
    title: "Messages that go out",
    highlight: "right on time.",
    text: "Schedule a broadcast, review your opted-in audience and configure reminders for supported customer events. Recurring campaigns are available when enabled for your workspace.",
    points: [
      { Icon: Repeat, title: "Scheduled or repeating", text: "One-time scheduling, with recurring options where enabled for your workspace." },
      { Icon: Target, title: "Audiences that stay current", text: "Tags and activity filters are checked again before each send." },
      { Icon: Bell, title: "Auto reminders", text: "Quiet hours, a daily limit per customer, and stop tags like “paid”." },
      { Icon: BarChart3, title: "Honest reports", text: "Delivered, read, replied within three days, and who was skipped and why." },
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
    text: "Customers pick a free slot — and who they see — with no double bookings. Confirmed visits get a reminder the day before and a review request after.",
    points: [
      { Icon: CalendarCheck, title: "A calendar per person", text: "Each person's own hours, services and time off; bookings go to someone free." },
      { Icon: Bell, title: "Day-before reminders", text: "Sent only for confirmed bookings, never for cancelled ones." },
      { Icon: Star, title: "Review requests", text: "Collect post-visit feedback and review the responses with your team." },
      { Icon: Bot, title: "Guided booking", text: "Connect service questions and available booking steps, with a human handoff when needed." },
    ],
  },
  {
    id: "commerce",
    eyebrow: "Commerce",
    title: "Sell and get paid",
    highlight: "inside the chat.",
    text: "Share your Meta catalog, take cart orders in the inbox, send Razorpay payment links and keep customers posted until delivery.",
    points: [
      { Icon: ShoppingBag, title: "Catalog and cart orders", text: "Carts customers send become orders you can pack and update." },
      { Icon: CreditCard, title: "Payment links", text: "UPI or card; the chatbot carries on once it's paid." },
      { Icon: ShoppingCart, title: "Store sync", text: "Shopify and WooCommerce orders, Shiprocket shipping updates." },
      { Icon: Repeat, title: "Cart reminders", text: "A nudge after an unfinished checkout that stops once they order." },
    ],
    chipsLabel: "Works with",
    chips: ["Shopify", "WooCommerce", "Razorpay", "Shiprocket"],
  },
];


export const FAQS = [
  { q: "Is this the official WhatsApp API?", a: "Numbers connect through Meta's signup flow to the WhatsApp Cloud API. Meta policies, account eligibility and messaging limits still apply." },
  { q: "Which channels can my team answer from?", a: "WhatsApp, Instagram, Messenger and your website chat share one inbox. Email and SMS campaigns and Facebook and Instagram posts run from the same business account." },
  { q: "Can I use my own AI provider?", a: "Yes. Add a key from OpenAI, Anthropic, Google Gemini and others. The AI answers from your own documents and hands over to a person when it isn't sure." },
  { q: "What do I pay for?", a: "Your plan covers the software. WhatsApp's own charges per message are shown separately — use the cost calculator to estimate them." },
  { q: "Do I need a card to start?", a: "No. Create an account, connect your number when you're ready, and upgrade from inside the panel." },
  { q: "Can I resell it under my own brand?", a: "Yes. Partners can refer businesses, resell accounts, or run the whole panel on their own domain with their own brand and prices." },
] as const;
