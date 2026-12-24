import { PublicAppLinks } from "../../src/components/marketing/PublicAppLinks";
// The previous home page, kept at /landing-classic after the new landing
// page (src/components/marketing/v3) took over "/". Not indexed.
import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  BarChart3,
  Bell,
  Bot,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  Code2,
  CreditCard,
  FileText,
  Gauge,
  Building2,
  KeyRound,
  Layers,
  MessageCircle,
  MessageSquare,
  Plug,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Users,
  Workflow,
} from "lucide-react";
import { MarketingPageShell, SectionHeader } from "../../src/components/marketing/MarketingShell";
import { LandingExperience } from "../../src/components/marketing/home/LandingExperience";
import styles from "../../src/components/marketing/home/LandingExperience.module.css";
import { HeroProductMockup } from "../../src/components/marketing/ProductMockup";
import { PricingPlans } from "../../src/components/marketing/PricingPlans";
import { PublicPricingCatalog } from "../../src/components/marketing/PublicPricingCatalog";
import { CustomerAddOns } from "../../src/components/marketing/CustomerAddOns";
import { JourneyTabs } from "../../src/components/marketing/home/JourneyTabs";
import { PRODUCT_NAME, PUBLIC_BRAND } from "../../src/lib/brand";
import { ANDROID_PREVIEW_APK_URL, customerPortalHref } from "../../src/lib/portalLinks";
import { TEMPLATE_STARTERS, STARTER_INDUSTRIES, STARTER_LANGUAGES } from "../templates/templateStarters";
import { INDUSTRIES } from "../../src/components/marketing/industries";

export const metadata = {
  title: "Classic home page",
  robots: { index: false, follow: true },
};

// Counts come from the product itself so the page never overstates them.
const templateCount = TEMPLATE_STARTERS.length;
const templateIndustries = Object.keys(STARTER_INDUSTRIES).length;
const languageNames = Object.values(STARTER_LANGUAGES).map((l) => l.replace(/ \(.*\)$/, ""));

const quickAnswers = [
  {
    q: "Is this the official WhatsApp API?",
    a: "Yes. Connect through Meta's signup window for the official WhatsApp Cloud API. Your number remains subject to Meta's messaging policies.",
  },
  {
    q: "Can I keep using the WhatsApp Business app?",
    a: "Yes. Choose the WhatsApp Business app option in WhatsApp Settings and confirm on your phone. Meta decides which numbers are eligible.",
  },
  {
    q: "What do I pay for?",
    a: `Your ${PRODUCT_NAME} plan covers the software. WhatsApp's own per-message charges are shown separately so you always see both.`,
  },
  {
    q: "Is it built for India?",
    a: `Prices in rupees, message templates in ${languageNames.join(", ")}, and payment links customers pay by UPI.`,
  },
];

const stats = [
  { value: `${templateCount}`, label: `ready message templates in ${languageNames.length} languages` },
  { value: "10", label: "reminder recipes, from appointments to birthdays" },
  { value: "50+", label: "chatbot steps: messages, questions, bookings, AI" },
  { value: "Your key", label: "for AI — OpenAI, Claude, Gemini and more" },
];

const aiProviders = ["OpenAI", "Anthropic Claude", "Google Gemini", "DeepSeek", "xAI Grok", "Any compatible API"];

const reminderKinds = ["Appointment", "Payment due", "EMI", "Renewal", "Birthday", "Anniversary", "Fee / class", "No reply", "After-visit feedback", "Documents pending"];

const everything = [
  { title: "Quick replies", text: "Saved answers in every chat. Type / and pick one.", Icon: MessageSquare },
  { title: "Appointments", text: "Customers book a free slot on WhatsApp from your real hours, with no double bookings.", Icon: CalendarCheck },
  { title: "Template library", text: `${templateCount} starters across ${templateIndustries} industries, ready to send to Meta for approval.`, Icon: FileText },
  { title: "Chatbot triggers", text: "Keywords, first message, away hours, no reply, dates, tags, deal changes, payments and more.", Icon: Workflow },
  { title: "WhatsApp forms", text: "Lead forms, bookings and surveys customers fill without leaving the chat.", Icon: ClipboardList },
  { title: "Catalog and orders", text: "Share products from your Meta catalog and receive cart orders in the inbox.", Icon: ShoppingBag },
  { title: "Payment links in chat", text: "Send a link from your own gateway; the customer pays by UPI or card and the chatbot carries on.", Icon: CreditCard },
  { title: "Integrations", text: "Shopify, WooCommerce, Google Sheets and webhooks in and out.", Icon: Plug },
  { title: "Team analytics", text: "Sent, read and replied by number, campaign and agent, with response times and CSAT.", Icon: BarChart3 },
  { title: "Contacts and segments", text: "Import from CSV, tag, add your own fields and save segments for campaigns.", Icon: Users },
  { title: "Growth tools", text: "Website chat button, wa.me links and printable QR codes that start the chat.", Icon: QrCode },
  { title: "Developer API", text: "Send messages from your own software and subscribe to supported events with signed webhooks.", Icon: Code2 },
  { title: "Number health", text: "Quality rating and messaging limits per number, before Meta steps in.", Icon: Gauge },
  { title: "Opt-out safety", text: "STOP is honoured everywhere: chatbots, reminders and campaigns.", Icon: ShieldCheck },
  { title: "Secure sign-in", text: "Workspace roles, two-step sign-in and audit history for sensitive actions.", Icon: KeyRound },
  { title: "Many numbers", text: "Switch inboxes by WhatsApp number and see how many connections your plan includes.", Icon: Layers },
];

const onboarding = [
  { title: "Create your account", text: "Sign up with your work email. No card needed." },
  { title: "Connect your number", text: "Sign in with Facebook in Meta's own window and pick your business and number." },
  { title: "Load templates and a chatbot", text: "Pick message templates, import contacts and start from a ready chatbot." },
  { title: "Go live", text: "Reply from the inbox, send your first campaign and invite your team." },
];

const connectedTools = [
  { name: "Shopify", logo: "/integrations/shopify.svg" },
  { name: "WooCommerce", logo: "/integrations/woocommerce.png", wordmark: true },
  { name: "Shiprocket", logo: "/integrations/shiprocket.png" },
  { name: "Google Sheets", logo: "/integrations/google-sheets.svg" },
  { name: "Razorpay", logo: "/integrations/razorpay.svg" },
  { name: "Meta", logo: null },
];

const faqs = [
  { q: `What is ${PRODUCT_NAME}?`, a: `${PRODUCT_NAME} connects your WhatsApp number to Meta's official Cloud API and gives your team one panel for a shared inbox, chatbots, reminders, campaigns, a sales pipeline, appointments and AI answers.` },
  { q: "Do I need a card to start?", a: "No. Create an account and start on the free plan. Upgrade from Billing when you need more numbers, agents or messages." },
  { q: "Who bills WhatsApp's message charges?", a: "Meta charges per delivered message by category and country. Depending on how your number is connected, Meta bills it directly or it is drawn from your wallet — either way you see it separately from your plan." },
  { q: "Are replies to customers charged?", a: "Replies inside the 24-hour customer service window are free under Meta's current rules; templates you start yourself, such as marketing and utility messages, are charged." },
  { q: "Can I run several WhatsApp numbers?", a: "Yes. Your plan sets how many numbers you can connect. Select a number in Inbox to see its conversations." },
  { q: "Are there ready-made chatbots?", a: "Yes — start from an industry chatbot or a blank canvas, test it with 'hi', and publish. Every chatbot can hand over to a person and respects STOP." },
  { q: "Can it send reminders automatically?", a: "Yes. Pick a recipe — appointment, payment, renewal, birthday and more — choose an approved template, and it sends on time within your quiet hours and daily limit." },
  { q: "Can I use my own AI key?", a: "Yes. Add a key from OpenAI, Anthropic, Google Gemini or others. The AI answers from your own documents and hands over to a person when it isn't sure." },
  { q: "Is there an API for developers?", a: "Yes. A REST API for sending messages and signed webhooks for incoming messages, delivery statuses and opt-outs. See the docs." },
  { q: "Can I resell it under my own brand?", a: "Yes. Partners can refer businesses, resell accounts, or run the whole panel on their own domain with their own brand and prices." },
  { q: "Do you have a phone app?", a: "An Android preview is available as an APK. On iPhone, you can open the Inbox in Safari." },
  { q: "Do prices include GST?", a: "Prices on this page are before GST." },
];

function Eyebrow({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return <p className={`text-xs font-bold uppercase tracking-[0.14em] ${dark ? "text-[#a9d38b]" : "text-[#34571b]"}`}>{children}</p>;
}

export default function LandingClassicPage() {
  const signupHref = customerPortalHref("/signup");
  const loginHref = customerPortalHref("/login");

  return (
    <MarketingPageShell>
      <LandingExperience>
      {/* Hero */}
      <section className={`${styles.hero} relative isolate overflow-hidden border-b border-[#e4e4eb] bg-[radial-gradient(ellipse_at_top_right,#e3efcc,transparent_58%),linear-gradient(145deg,#f9fbf4_40%,#f3faf6)]`}>
        <div className="nx-grid-bg pointer-events-none absolute inset-0" />
        <div className="relative mx-auto max-w-7xl px-4 pb-12 pt-12 sm:px-6 sm:pt-16 lg:px-8 lg:pb-16 lg:pt-20">
          <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-12">
            <div className={styles.heroCopy}>
              <p className="inline-flex items-center gap-2 rounded-full border border-[#d7e6ca] bg-white/90 px-3 py-1.5 text-xs font-bold text-[#34571b]">
                <ShieldCheck aria-hidden="true" className="h-4 w-4" />
                Official WhatsApp Cloud API · {PUBLIC_BRAND}
              </p>
              <h1 className={`${styles.heroTitle} nx-display mt-5 max-w-xl text-pretty text-[clamp(2.4rem,4.6vw,4.125rem)] leading-[1.05] text-[#17171f]`}>
                Turn WhatsApp chats into <span className="text-[#34571b]">bookings, sales and repeat customers</span>
              </h1>
              <p className="mt-5 max-w-lg text-base leading-7 text-[#565663] sm:text-lg sm:leading-8">
                A shared inbox for your team, chatbots that answer first, reminders that send themselves, campaigns and a sales pipeline — on the official API, priced in rupees.
              </p>
              <div className={styles.heroProof}><span><CheckCircle2 aria-hidden="true" size={14} /> Shared team inbox</span><span><Workflow aria-hidden="true" size={14} /> No-code automation</span><span><ShieldCheck aria-hidden="true" size={14} /> Your number, your business</span></div>
              <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                <a href={signupHref} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#34571b] px-5 py-3 text-sm font-bold text-white shadow-[0_12px_28px_rgba(52,87,27,.21)] transition hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]">
                  Create free account <ArrowRight aria-hidden="true" className="h-4 w-4" />
                </a>
                <Link href="#how-it-works" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-[#d9d9e2] bg-white/90 px-5 py-3 text-sm font-bold text-[#3f3f49] transition hover:border-[#b4cb9e] hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#34571b]">
                  See how it works
                </Link>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#565663]">
                <span>No card needed</span>
                <a href={loginHref} className="inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-[#34571b] hover:bg-[#eaf2e3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">Log in</a>
                <a href={ANDROID_PREVIEW_APK_URL} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#bdcead] bg-white px-3 font-semibold text-[#34571b] hover:bg-[#eaf2e3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
                  <Smartphone aria-hidden="true" className="size-4" /> Download Android APK
                </a>
              <PublicAppLinks />
              </div>
            </div>
            <HeroProductMockup />
          </div>

          <dl className={`${styles.statGrid} mt-10 grid grid-cols-2 gap-x-4 gap-y-6 px-3 py-7 sm:grid-cols-4 lg:mt-14`}>
            {stats.map((s) => (
              <div key={s.label} className="text-center">
                <dd className="nx-display text-2xl text-[#17171f]">{s.value}</dd>
                <dt className="mt-1 text-xs leading-5 text-[#666672]">{s.label}</dt>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section data-reveal aria-labelledby="connected-tools-heading" className={styles.integrationsRibbon}>
        <div className="mx-auto max-w-7xl">
          <div className={styles.ribbonHeading}><div><p className={styles.ribbonEyebrow}>Fits into your everyday tools</p><h2 id="connected-tools-heading">Works with your stack</h2></div><Link href="/features/integrations">Explore integrations <ArrowRight aria-hidden="true" size={15} /></Link></div>
          <ul aria-label="Available integrations" className={styles.integrationLogos}>
            {connectedTools.map((tool) => <li key={tool.name}><Link href="/features/integrations" aria-label={`Learn about ${tool.name} integrations`}>
              {tool.logo ? <Image src={tool.logo} alt="" width={tool.wordmark ? 108 : 27} height={28} className={tool.wordmark ? styles.wordmark : styles.integrationIcon} unoptimized /> : <MessageCircle aria-hidden="true" size={26} className={styles.metaIcon} />}
              <span className={tool.wordmark ? "sr-only" : ""}>{tool.name}</span>
            </Link></li>)}
          </ul>
        </div>
      </section>

      {/* Quick answers */}
      <section data-reveal aria-labelledby="quick-answers" className="border-b border-[#e4e4eb] bg-white px-4 py-12 sm:px-6 lg:px-8">
        <h2 id="quick-answers" className="sr-only">Quick answers</h2>
        <div className="mx-auto grid max-w-7xl gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {quickAnswers.map((x) => (
            <div key={x.q} className={styles.answerCard}>
              <p className="flex items-start gap-2 font-bold text-[#17171f]"><CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#34571b]" />{x.q}</p>
              <p className="mt-2 text-sm leading-6 text-[#565663]">{x.a}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Journey */}
      <section data-reveal id="how-it-works" aria-labelledby="journey-heading" className="scroll-mt-24 bg-[#fbfcf8] px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-7xl">
          <Eyebrow>How it works</Eyebrow>
          <h2 id="journey-heading" className="nx-display mt-3 max-w-2xl text-3xl text-[#17171f] md:text-4xl">From a first “hi” to a repeat order</h2>
          <p className="mt-3 max-w-2xl text-base leading-7 text-[#565663]">One customer, one panel. Click through what happens at each step.</p>
          <div className="mt-10"><JourneyTabs /></div>
        </div>
      </section>

      {/* Chatbots */}
      <section data-reveal aria-labelledby="chatbots-heading" className="border-y border-[#e4e4eb] bg-white px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-2 lg:items-center">
          <div>
            <Eyebrow>Chatbots</Eyebrow>
            <h2 id="chatbots-heading" className="nx-display mt-3 text-3xl text-[#17171f] md:text-4xl">A chatbot for your trade, live in minutes</h2>
            <p className="mt-3 text-base leading-7 text-[#565663]">
              Start from a chatbot written for businesses like yours, or drag steps onto a blank canvas. Ask questions, check answers, book appointments, send payment links and hand over to a person — then test it with “hi” before you publish.
            </p>
            <ul className="mt-6 space-y-2 text-sm text-[#3f3f49]">
              {["Undo, redo and a check for broken steps before you publish", "Every chatbot can hand over to a person and respects STOP", "See how many people reached each step"].map((t) => (
                <li key={t} className="flex gap-2"><CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#34571b]" />{t}</li>
              ))}
            </ul>
          </div>
          <div id="solutions" className="scroll-mt-24">
            <ul aria-label="Industries with ready chatbots and templates" className="flex flex-wrap gap-2">
              {INDUSTRIES.map((i) => (
                <li key={i.slug}>
                  <Link href={`/industries/${i.slug}`} className="inline-flex rounded-full border border-[#dfe8d5] bg-[#f5f9ef] px-3.5 py-2 text-sm font-semibold text-[#2e4a1b] transition hover:border-[#b4cb9e] hover:bg-white">{i.name}</Link>
                </li>
              ))}
            </ul>
            <Link href="/industries" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-[#34571b] hover:underline">See how each industry uses it <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
          </div>
        </div>
      </section>

      {/* AI */}
      <section data-reveal aria-labelledby="ai-heading" className="relative overflow-hidden bg-[#12121a] px-4 py-16 text-white sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div>
            <Eyebrow dark>AI on your own key</Eyebrow>
            <h2 id="ai-heading" className="nx-display mt-3 text-3xl text-white md:text-4xl">An assistant that answers from your facts — and knows when to stop</h2>
            <p className="mt-3 text-base leading-7 text-[#c4c4cf]">
              Give it your documents, price lists and FAQs. It replies in your customer's language using only what you gave it, and passes the chat to your team when it isn't sure.
            </p>
            <ul className="mt-6 space-y-2 text-sm text-[#dedee6]">
              {["Knowledge base from your documents and FAQs", "Suggested replies, summaries and translation for agents", "Usage and estimated cost per day", "Keys are encrypted and never shown again"].map((t) => (
                <li key={t} className="flex gap-2"><Bot aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[#a9d38b]" />{t}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-[24px] border border-white/10 bg-white/5 p-6">
            <p className="text-sm font-semibold text-[#dedee6]">Works with your key from</p>
            <ul className="mt-4 grid grid-cols-2 gap-2">
              {aiProviders.map((p) => <li key={p} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white">{p}</li>)}
            </ul>
            <p className="mt-4 text-xs leading-5 text-[#a8a8b4]">You pay the AI provider directly for what you use.</p>
          </div>
        </div>
      </section>

      {/* Reminders */}
      <section data-reveal aria-labelledby="reminders-heading" className="bg-white px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-2 lg:items-center">
          <div>
            <Eyebrow>Auto reminders</Eyebrow>
            <h2 id="reminders-heading" className="nx-display mt-3 text-3xl text-[#17171f] md:text-4xl">Fewer no-shows, payments on time</h2>
            <p className="mt-3 text-base leading-7 text-[#565663]">
              Pick a recipe, choose an approved template and you're done. Reminders send at the right moment, stay inside quiet hours and a daily limit per customer, and stop when a stop-tag is added — like “paid”.
            </p>
            <ul aria-label="Reminder recipes" className="mt-6 flex flex-wrap gap-2">
              {reminderKinds.map((k) => <li key={k} className="rounded-full bg-[#f2f2f6] px-3 py-1.5 text-sm font-medium text-[#3f3f49]">{k}</li>)}
            </ul>
            <p className="mt-4 text-sm text-[#565663]">Test mode sends every reminder to your own number first.</p>
          </div>
          <ol aria-label="Example: a payment reminder" className="relative space-y-4 border-l-2 border-[#dfe8d5] pl-6">
            {[
              ["3 days before", "“Hi Rahul, ₹4,500 is due on 10 Nov. Pay here: …”"],
              ["On the due date", "Same template, only if Rahul still isn't tagged paid."],
              ["After payment", "The team tags him paid — every later reminder is skipped."],
            ].map(([when, what]) => (
              <li key={when} className="relative">
                <span aria-hidden="true" className="absolute -left-[31px] top-1 h-3 w-3 rounded-full border-2 border-white bg-[#34571b]" />
                <p className="text-xs font-bold uppercase tracking-wide text-[#34571b]">{when}</p>
                <p className="mt-1 text-sm leading-6 text-[#3f3f49]">{what}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Everything */}
      <section data-reveal id="product" aria-labelledby="everything-heading" className="scroll-mt-24 border-y border-[#e4e4eb] bg-[#f7f7fa] px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-7xl">
          <SectionHeader align="center" title="Everything else your WhatsApp needs" description="One panel for the inbox, numbers, commerce, data and developers." />
          <ul className={`${styles.featureGrid} mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4`}>
            {everything.map(({ title, text, Icon }) => (
              <li key={title} className="rounded-2xl border border-[#e4e4eb] bg-white p-5">
                <Icon aria-hidden="true" className="h-5 w-5 text-[#34571b]" />
                <h3 className="mt-3 font-bold text-[#17171f]">{title}</h3>
                <p className="mt-1.5 text-sm leading-6 text-[#565663]">{text}</p>
              </li>
            ))}
          </ul>
          <div className="mt-8 text-center">
            <Link href="/pricing" className="inline-flex items-center gap-2 text-sm font-semibold text-[#34571b] hover:underline">Compare plans and features <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
            <span aria-hidden="true" className="mx-3 text-[#c4c4cf]">·</span>
            <Link href="/compare" className="inline-flex items-center gap-2 text-sm font-semibold text-[#34571b] hover:underline">How it compares with the WhatsApp Business app <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
          </div>
        </div>
      </section>

      {/* Mobile + partners */}
      <section data-reveal id="mobile" className="scroll-mt-24 bg-white px-4 py-16 sm:px-6 lg:px-8">
        <div className="mx-auto grid max-w-7xl gap-6 md:grid-cols-2">
          <div className="rounded-[24px] border border-[#e4e4eb] p-7">
            <Smartphone aria-hidden="true" className="h-6 w-6 text-[#34571b]" />
            <h2 className="nx-display mt-4 text-2xl text-[#17171f]">Your inbox in your pocket</h2>
            <p className="mt-2 text-sm leading-6 text-[#565663]">Download the Android preview or open {PRODUCT_NAME} in Safari on iPhone. Reply, assign chats and add notes from your phone.</p>
            <ul className="mt-4 flex flex-wrap gap-2 text-xs font-semibold text-[#3f3f49]">
              <li className="flex items-center gap-1 rounded-full bg-[#f2f2f6] px-3 py-1.5"><Bell aria-hidden="true" className="h-3.5 w-3.5" /> Alerts for new chats</li>
              <li className="flex items-center gap-1 rounded-full bg-[#f2f2f6] px-3 py-1.5"><MessageCircle aria-hidden="true" className="h-3.5 w-3.5" /> Every chat and quick reply</li>
            </ul>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <a href={ANDROID_PREVIEW_APK_URL} className="inline-flex min-h-11 items-center rounded-xl bg-[#34571b] px-4 text-sm font-semibold text-white hover:bg-[#274313] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
                Download Android preview
              </a>
              <PublicAppLinks />
              <Link href="/mobile" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#34571b] hover:underline">Mobile setup <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
            </div>
          </div>
          <div className="rounded-[24px] bg-[#222043] p-7 text-white">
            <Building2 aria-hidden="true" className="h-6 w-6 text-[#ded9ff]" />
            <h2 className="nx-display mt-4 text-2xl">Sell WhatsApp under your own brand</h2>
            <p className="mt-2 text-sm leading-6 text-[#d3d1e6]">For agencies, software companies and consultants: refer businesses and earn a share, resell accounts, or run the whole panel on your own domain with your logo, prices and email.</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link href="/partners" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[#222043] hover:bg-[#ecebff]">See partner plans</Link>
              <Link href="/partners#apply" className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/10">Apply to partner <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
            </div>
          </div>
        </div>
      </section>

      {/* Onboarding */}
      <section data-reveal aria-labelledby="onboarding-heading" className="border-y border-[#e4e4eb] bg-[#fbfcf8] px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-7xl">
          <Eyebrow>Getting started</Eyebrow>
          <h2 id="onboarding-heading" className="nx-display mt-3 text-3xl text-[#17171f] md:text-4xl">Live on the official API in four steps</h2>
          <ol className="mt-10 grid gap-6 md:grid-cols-4">
            {onboarding.map((s, i) => (
              <li key={s.title} className="border-t-2 border-[#b9d39e] pt-4">
                <span aria-hidden="true" className="text-sm font-bold text-[#34571b]">0{i + 1}</span>
                <h3 className="mt-2 font-bold text-[#17171f]">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-6 text-[#565663]">{s.text}</p>
              </li>
            ))}
          </ol>
          <Link href="/docs" className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-[#34571b] hover:underline">Read the connection guide <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
        </div>
      </section>

      {/* Pricing */}
      <section data-reveal id="pricing" aria-labelledby="pricing-heading" className="scroll-mt-24 bg-white px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-7xl">
          <div className="text-center">
            <Eyebrow>Pricing</Eyebrow>
            <h2 id="pricing-heading" className="nx-display mt-3 text-3xl text-[#17171f] md:text-4xl">Simple plans, no surprises</h2>
            <p className="mx-auto mt-3 max-w-2xl text-base leading-7 text-[#565663]">Plans differ by numbers, agents and volume. Start free, upgrade from inside the panel.</p>
          </div>
          <div className="mt-10"><PublicPricingCatalog><PricingPlans /></PublicPricingCatalog></div>
          <div className="mt-6 text-center">
            <Link href="/pricing" className="inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-[#34571b] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b]">
              Compare plan limits <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </div>

          <div className="mt-12 grid gap-4 md:grid-cols-2">
            <div className="rounded-2xl border border-[#e4e4eb] p-6">
              <p className="text-xs font-bold uppercase tracking-wide text-[#34571b]">Paid to {PRODUCT_NAME}</p>
              <h3 className="mt-2 text-lg font-bold text-[#17171f]">Your plan</h3>
              <p className="mt-1 text-sm leading-6 text-[#565663]">A fixed price for the software. It does not go up with how many messages you send.</p>
            </div>
            <div className="rounded-2xl border border-[#e4e4eb] p-6">
              <p className="text-xs font-bold uppercase tracking-wide text-[#5147c3]">Charged by Meta</p>
              <h3 className="mt-2 text-lg font-bold text-[#17171f]">WhatsApp message charges</h3>
              <p className="mt-1 text-sm leading-6 text-[#565663]">Per delivered message, by category and country. Replies inside the 24-hour window are free under Meta's current rules.</p>
              <Link href="/whatsapp-cost-calculator" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[#5147c3] hover:underline">Estimate your monthly charges <ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
            </div>
          </div>

          {/* Renders only when Super Admin has published add-ons. */}
          <CustomerAddOns />
        </div>
      </section>

      {/* FAQ */}
      <section data-reveal id="faq" aria-labelledby="faq-heading" className="scroll-mt-24 border-t border-[#e4e4eb] bg-[#f7f7fa] px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-4xl">
          <h2 id="faq-heading" className="nx-display text-center text-3xl text-[#17171f] md:text-4xl">Questions, answered</h2>
          <div className="mt-10 divide-y divide-[#e8e8ee] overflow-hidden rounded-[18px] border border-[#e4e4eb] bg-white">
            {faqs.map((f) => (
              <details key={f.q} className="group open:bg-[#f3f8ea]">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-5 p-5 font-bold text-[#17171f] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#34571b] sm:p-6">
                  {f.q}
                  <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#eef3e6] text-[#34571b] transition group-open:rotate-45">+</span>
                </summary>
                <p className="max-w-3xl px-5 pb-5 text-sm leading-6 text-[#565663] sm:px-6 sm:pb-6">{f.a}</p>
              </details>
            ))}
          </div>
          <p className="mt-6 text-center text-sm text-[#565663]">
            Still unsure? <Link href="/contact-us" className="font-semibold text-[#34571b] underline underline-offset-4">Talk to us</Link>
          </p>
        </div>
      </section>

      {/* Final CTA */}
      <section className="border-t border-[#dce9cf] bg-[#f2f7e8] px-4 py-14 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-5 md:flex-row md:items-center">
          <div>
            <h2 className="nx-display text-2xl text-[#17171f] sm:text-3xl">Try it on your own number</h2>
            <p className="mt-2 text-sm leading-6 text-[#565663]">Create a free account and connect your number when you're ready.</p>
          </div>
          <a href={signupHref} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#34571b] px-5 py-3 text-sm font-bold text-white hover:bg-[#274313]">
            Create free account <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </a>
        </div>
      </section>
      </LandingExperience>
    </MarketingPageShell>
  );
}
