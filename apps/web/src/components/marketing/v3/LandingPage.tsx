// Public landing page: an assistant-led hero, the customer journey in one
// chat, tools by stage, industries, plans and support. Original wording; every
// claim maps to a feature in the product today, and demos use sample data.

import Link from "next/link";
import { ArrowRight, AtSign, CalendarClock, CheckCircle2, ClipboardList, CreditCard, Inbox, Magnet, Megaphone, MessageCircle, MousePointerClick, PackageCheck, Phone, PlugZap, Repeat2, Send, ShieldCheck, ShoppingBag, Sparkles, Users, Workflow } from "lucide-react";
import { PRODUCT_NAME } from "../../../lib/brand";
import { isMetaPublicConnectPaused } from "../../../lib/metaPublicAvailability";
import { customerPortalHref } from "../../../lib/portalLinks";
import { PublicPricingCatalog } from "../PublicPricingCatalog";
import { FeatureDemo } from "../experience/FeatureDemo";
import { CommentDemo } from "../motion/CommentDemo";
import { FanOut } from "../motion/FanOut";
import { ScrollEffects } from "../motion/ScrollEffects";
import { ScrollStory, type StoryStep } from "../motion/ScrollStory";
import { LandingFilm, LandingIndustries, LandingJournal, OwnedReels } from "../experience/LandingDiscovery";
import { ProductFilmButton } from "../experience/ProductFilmButton";
import { FAQS } from "../v2/landingContent";
import { Reveal } from "../v2/Reveal";
import { CHANNEL_STRIP, FAQ_COPY, PRICING_COPY } from "./content";
import { ClosingBand } from "./ClosingBand";
import { DirectMetaNotice } from "./DirectMetaNotice";
import { Faq } from "./Faq";
import { Glyph } from "./Glyph";
import { HeroStage } from "./HeroStage";
import { IconField } from "./IconField";
import { LandingHeader } from "./LandingHeader";
import { LandingTabs, type TabItem } from "./LandingTabs";
import { PricingCards } from "./PricingCards";
import { SalesChatButton, SITE_LINKS, SiteFooter } from "./SiteChrome";
import styles from "./landing.module.css";
import stage from "./stage.module.css";

const SIGN_IN = customerPortalHref("/login");
const START = customerPortalHref("/signup");

const TEAM = [
  { name: "Campaign writer", text: "Describe the offer. Get a draft message to edit, send for template approval and schedule for people who opted in.", href: "/features/campaigns", link: "See campaigns", scene: ["Tell tea lovers about the weekend offer", "Draft ready. Want it shorter?", "Yes, and add the end date"] },
  { name: "Support agent", text: "Answers from your own documents and FAQs, and hands the chat to a teammate when it is not sure.", href: "/features/ai-agents", link: "See AI agents", scene: ["Can I return an opened box?", "Yes, within 7 days. Shall I bring in a teammate?"] },
  { name: "Sales assistant", text: "Share products, collect the order and send a payment link while the customer is still chatting.", href: "/features/commerce", link: "See commerce", scene: ["Do you have this in green?", "Yes, two are left. ₹899 each.", "I’ll take one"] },
  { name: "Booking assistant", text: "Offer free times from your calendar, confirm the visit and remind the customer before it.", href: "/features/appointments", link: "See appointments", scene: ["Is Riya free on Friday?", "At 4:30 pm. Should I book it?"] },
] as const;

const BROADCAST = [
  { Icon: Sparkles, title: "Start from a short brief", text: "AI drafts the message. You edit it and approve every send." },
  { Icon: Users, title: "Reach people who agreed", text: "Build an audience from tags and segments. Opted-out contacts are skipped." },
  { Icon: MousePointerClick, title: "Add buttons customers can use", text: "Link to a page, call your team or collect a quick reply from an approved template." },
  { Icon: CalendarClock, title: "Send now or schedule it", text: "Choose the time, then follow delivered, read and replied messages in one report." },
] as const;

const icon = (Icon: typeof Send) => <Icon size={17} aria-hidden="true" />;
const JOURNEY: readonly StoryStep[] = [
  { key: "enquire", label: "A lead arrives", icon: icon(Magnet), title: "Reply while they are still interested.", text: "Bring enquiries from supported portals, website forms and QR codes into WhatsApp. Save the contact and send your approved welcome message.", href: "/features/lead-sources", link: "See lead sources", lines: [["card", "New enquiry: 2 BHK in Baner"], ["out", "Hi Asha, thanks for asking about Baner. When can we call?"], ["in", "After 5 today"]] },
  { key: "answer", label: "AI answers", icon: icon(Sparkles), title: "Clear answers, from your own facts.", text: "Your AI agent uses the documents you give it. A teammate can take over the same chat at any point.", href: "/features/ai-agents", link: "See AI agents", lines: [["in", "Is parking included?"], ["out", "Yes, one covered space with each home."], ["card", "Rohan joined the chat"]] },
  { key: "choose", label: "They choose", icon: icon(ShoppingBag), title: "Show the product without leaving the chat.", text: "Share items from your catalogue and keep the choice, size and questions in one conversation.", href: "/features/commerce", link: "See commerce", lines: [["card", "Linen shirt · ₹1,499"], ["in", "Medium, in white"], ["out", "Added. Anything else?"]] },
  { key: "pay", label: "They pay", icon: icon(CreditCard), title: "Turn a yes into a paid order.", text: "Send a payment link from your connected account and see in the chat when it is paid.", href: "/features/commerce", link: "See payments", lines: [["out", "Here is your link for ₹1,499"], ["card", "Payment received"], ["in", "Done, thank you!"]] },
  { key: "return", label: "They come back", icon: icon(Repeat2), title: "Stay useful after the sale.", text: "Send order updates, reminders and offers to customers who agreed to hear from you.", href: "/features/campaigns", link: "See campaigns", lines: [["card", "Order delivered"], ["out", "How is the fit?"], ["in", "Great! I want the blue one too"]] },
];
const TOOLS: readonly TabItem[] = [
  { key: "leads", group: "Attract", label: "Lead sources", icon: icon(Magnet), title: "One private address for every lead source.", text: "See which source brings leads, how fast your team answers and what needs attention.", href: "/features/lead-sources", link: "Explore lead sources", lines: [["card", "Website form · 12 this week"], ["card", "Typical first reply · 4 min"]] },
  { key: "forms", group: "Capture", label: "WhatsApp forms", icon: icon(ClipboardList), title: "Ask for details in a short form.", text: "Collect a name, date or preference in a form that opens inside WhatsApp.", href: "/features/forms", link: "Explore forms", lines: [["out", "Tell us what you need"], ["card", "Form: service, date, time"], ["in", "Submitted"]] },
  { key: "flows", group: "Capture", label: "Chatbot builder", icon: icon(Workflow), title: "Build a chatbot by connecting steps.", text: "Drag in messages, questions, conditions and handovers, then test the path before you publish.", href: "/features/workflows", link: "Explore chatbots", lines: [["in", "Hi"], ["out", "Sales or support?"], ["card", "Next step: ask for order number"]] },
  { key: "campaigns", group: "Convert", label: "Campaigns", icon: icon(Megaphone), title: "Send the right message to the right group.", text: "Use approved templates, segments and schedules, with replies landing in the team inbox.", href: "/features/campaigns", link: "Explore campaigns", lines: [["card", "Audience: bought in the last 60 days"], ["out", "Your refill is ready to order"], ["in", "Send me one"]] },
  { key: "inbox", group: "Convert", label: "Team inbox", icon: icon(Inbox), title: "Give every chat a clear owner.", text: "Assign chats, add private notes and use saved replies without sharing one phone.", href: "/features/inbox", link: "Explore the inbox", lines: [["in", "Can someone call me?"], ["card", "Assigned to Meera"], ["out", "Hi, Meera here. Calling you now."]] },
  { key: "integrations", group: "Grow", label: "Integrations", icon: icon(PlugZap), title: "Connect the store and tools you already use.", text: "Start messages from Shopify, WooCommerce, Google Sheets or your own systems.", href: "/integration-library", link: "Browse integrations", lines: [["card", "New Shopify order #1042"], ["out", "Thanks! Your order is confirmed."]] },
];

const FAN = ([
  ["Team inbox", "inbox", Inbox], ["AI agents", "ai-agents", Sparkles], ["Chatbot builder", "workflows", Workflow],
  ["Campaigns", "campaigns", Megaphone], ["WhatsApp forms", "forms", ClipboardList], ["Lead sources", "lead-sources", Magnet],
  ["Appointments", "appointments", CalendarClock], ["Orders and payments", "commerce", CreditCard], ["Contacts", "contacts", Users],
  ["Website chat", "website-chat", MessageCircle], ["Comment to message", "comment-to-dm", AtSign], ["Calling", "calling", Phone],
] as const).map(([label, slug, Icon]) => ({ label, href: `/features/${slug}`, icon: <Icon size={19} aria-hidden="true" /> }));

function TwoTone({ id, lead, rest, tone, className = "" }: {
  id?: string; lead: string; rest: string; tone: "hero" | "light"; className?: string;
}) {
  const leadClass = tone === "hero" ? styles.muted : "text-[#0a0a0b]";
  const restClass = tone === "hero" ? "text-white" : styles.green;
  return (
    <h2 id={id} className={`${styles.heading} ${className}`}>
      <span className={`block [text-wrap:balance] ${leadClass}`}>{lead}</span>
      <span className={`block [text-wrap:balance] ${restClass}`}>{rest}</span>
    </h2>
  );
}

export function LandingPage() {
  return (
    <div className={`${styles.page} min-h-full`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:font-semibold">
        Skip to content
      </a>
      <LandingHeader light productName={PRODUCT_NAME} links={SITE_LINKS} signInHref={SIGN_IN} startHref={START} />

      <ScrollEffects />
      <main id="main-content" tabIndex={-1}>
        <section aria-labelledby="hero-title" className={stage.hero}>
          <Link href="/features/lead-sources" className={stage.badge}><b>New</b>Send portal leads straight to WhatsApp</Link>
          <h1 id="hero-title">Your <span className={stage.mark}>AI-ready</span> WhatsApp sales and support desk</h1>
          <p className={stage.lead}>Answer questions, run campaigns, take bookings and collect payments in one shared inbox. AI helps with the busy work. Your team stays in charge.</p>
          <div className={stage.actions}><a href={START} className={stage.start}>Start free<ArrowRight size={18} aria-hidden="true" /></a><Link href="/contact-us" className={stage.second}><CalendarClock size={18} aria-hidden="true" />Book a demo</Link></div>
          <ul className={stage.trust}>{["Free plan", "No card needed", "Official WhatsApp Cloud API"].map((text) => <li key={text}><CheckCircle2 size={16} aria-hidden="true" />{text}</li>)}</ul>
          <HeroStage />
        </section>

        <section aria-labelledby="channels-title" className="bg-white px-4 py-12 sm:px-6 lg:px-8">
          <h2 id="channels-title" className="text-center text-sm font-semibold text-[#4b5563]">Channels your team works from</h2>
          <ul className="mx-auto mt-7 grid max-w-5xl grid-cols-2 gap-6 sm:grid-cols-4">
            {CHANNEL_STRIP.map(({ label, glyph }) => <li key={label} className="flex items-center justify-center gap-2.5 text-center text-[15px] font-bold text-[#0a0a0b]"><Glyph spec={glyph} className="h-5 w-5 shrink-0" />{label}</li>)}
          </ul>
        </section>

        <section aria-labelledby="reach-title" className={`${stage.dark} ${stage.band}`}>
          <IconField />
          <h2 id="reach-title"><s><span>Another unread email.</span></s>A chat they <em>already use.</em></h2>
          <p>Your customers know how WhatsApp works. Give them one place to ask, choose, pay and come back.</p>
          <dl className={stage.facts}>{[["3,000+", "customers"], ["180+", "countries use WhatsApp"], ["1", "shared inbox for your team"]].map(([value, label]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
          <a className={stage.source} href="https://about.fb.com/news/2025/09/introducing-message-translations-whatsapp/" target="_blank" rel="noreferrer">WhatsApp country figure: Meta, September 2025</a>
        </section>

        <section aria-labelledby="broadcast-title" className={`${stage.section} ${stage.tint}`}>
          <div className={`${stage.inner} ${stage.split}`}>
            <div><h2 id="broadcast-title">Campaigns people <em>asked to receive</em></h2>
              <p>Go from an idea to an approved WhatsApp message, without losing sight of consent.</p>
              <div className={stage.points}>{BROADCAST.map(({ Icon, title, text }, index) => <details key={title} name="broadcast" open={index === 0}><summary><Icon size={20} aria-hidden="true" />{title}</summary><p>{text}</p></details>)}</div>
              <div className="flex flex-wrap gap-3"><a href={START} className={stage.start}>Start free<ArrowRight size={18} aria-hidden="true" /></a><ProductFilmButton slug="campaigns" title="Campaigns" label="Watch walkthrough" /></div></div>
            <Reveal><div className={stage.composer}><FeatureDemo compact slug="campaigns" /></div></Reveal>
          </div>
        </section>

        <section id="features" aria-labelledby="features-title" className={`${stage.dark} ${stage.section} scroll-mt-20`}>
          <div className={stage.inner}><Reveal><div className={stage.teamHead}><h2 id="features-title">Four helpers for <em>the work that repeats</em></h2><p>Set what each one may do. Review drafts, read every chat and step in whenever you like.</p></div></Reveal>
            <ul className={stage.team}>{TEAM.map((helper, index) => <li key={helper.name}><Reveal delay={(index % 2) * 90}><div className={stage.scene}>{helper.scene.map((line) => <span key={line}>{line}</span>)}</div><h3>{helper.name}</h3><p>{helper.text}</p><Link href={helper.href}>{helper.link}<ArrowRight size={16} aria-hidden="true" /></Link></Reveal></li>)}</ul></div>
        </section>

        <LandingFilm />

        <section aria-labelledby="journey-title" className={`${stage.section} ${stage.tint}`}>
          <div className={stage.inner}><div className={stage.head}><h2 id="journey-title">From first question to <em>next order</em></h2><p>Scroll to follow one customer through a single WhatsApp chat.</p></div><ScrollStory steps={JOURNEY} label="Customer journey" business="Rivaaz Studio" /></div>
        </section>

        {!isMetaPublicConnectPaused("social") && <section aria-labelledby="comment-title" className={stage.section}>
          <div className={stage.inner}><div className={stage.head}><h2 id="comment-title">A comment today. <em>A customer tomorrow.</em></h2><p>Try it: comment on the sample post and see what a keyword can start.</p></div><CommentDemo />
            <p className="mt-8 text-center"><Link href="/features/comment-to-dm" className={stage.second}>See comment to message<ArrowRight size={16} aria-hidden="true" /></Link></p></div>
        </section>}

        <section aria-labelledby="join-title" className={stage.section}>
          <div className={`${stage.inner} ${stage.join}`}>
            <div className={stage.head} style={{ margin: 0, textAlign: "start" }}><h2 id="join-title">Bring your number. <em>Start with one chat.</em></h2>
              <ul>{["Connect through Meta’s own sign-in", "Import contacts and invite your team", "Try chatbots and AI before going live", "Pay Meta directly for WhatsApp messages"].map((text) => <li key={text}><CheckCircle2 size={19} aria-hidden="true" />{text}</li>)}</ul></div>
            <div className={stage.joinCard}><ShieldCheck className="mx-auto text-[#15803d]" size={30} aria-hidden="true" /><h3>Create your free account</h3><p>No card needed. You can connect WhatsApp after you look around.</p><a href={START} className={stage.start}>Create account<ArrowRight size={18} aria-hidden="true" /></a><a href={SIGN_IN} className={stage.second}>Sign in</a></div>
          </div>
        </section>

        <section aria-labelledby="fan-title" className={`${stage.section} ${stage.tint}`}>
          <div className={stage.inner}><div className={stage.head}><h2 id="fan-title">One inbox. <em>Everything around it.</em></h2><p>The tools your team opens every day, working from the same customer record.</p></div><FanOut items={FAN} /></div>
        </section>

        <section id="all-features" aria-labelledby="tools-title" className={`${stage.section} ${stage.tint} scroll-mt-20`}>
          <div className={stage.inner}><div className={stage.head}><h2 id="tools-title">The right tool <em>at each step</em></h2><p>Begin with one. Add the others when your team needs them.</p></div><LandingTabs items={TOOLS} label="Tools by stage" />
            <p className="mt-8 text-center"><Link href="/features" className={stage.second}>See all features<ArrowRight size={16} aria-hidden="true" /></Link></p></div>
        </section>

        <LandingIndustries />
        <OwnedReels />
        {/* Pricing */}
        <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-20 overflow-hidden bg-[#f1fbf5] px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
          <div className="mx-auto max-w-7xl">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <Reveal>
                <TwoTone id="pricing-title" lead={PRICING_COPY.lead} rest={PRICING_COPY.rest} tone="light" className="max-w-2xl text-[clamp(2.1rem,4vw,3.5rem)]" />
                <p className="mt-5 max-w-2xl text-base leading-7 text-[#55555f]">{PRICING_COPY.text}</p>
              </Reveal>
              <p className="rounded-xl border border-[#e6e6ea] bg-white px-3.5 py-2 text-xs font-semibold text-[#55555f]">Prices in INR</p>
            </div>
            <div className="mt-12">
              <PublicPricingCatalog><PricingCards /></PublicPricingCatalog>
            </div>
            <div className="mt-10 flex flex-wrap justify-center gap-3">
              <Link href="/pricing" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#e6e6ea] bg-white px-4 text-sm font-semibold text-[#0a0a0b] hover:border-[#d4d4d8]">
                Compare all plans and limits<ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
              <Link href="/whatsapp-cost-calculator" className="inline-flex min-h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-[#55555f] hover:text-[#0a0a0b]">
                Estimate WhatsApp charges<ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" aria-labelledby="faq-title" className="scroll-mt-20 bg-white px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
          <div className="mx-auto grid max-w-7xl gap-12 lg:grid-cols-[0.85fr_1.15fr] lg:gap-20">
            <Reveal className="lg:sticky lg:top-28 lg:self-start">
              <TwoTone id="faq-title" lead={FAQ_COPY.lead} rest={FAQ_COPY.rest} tone="light" className="text-[clamp(2.1rem,4vw,3.5rem)]" />
              <p className="mt-5 max-w-md text-base leading-7 text-[#55555f]">{FAQ_COPY.text}</p>
            </Reveal>
            <Faq items={FAQS} />
          </div>
        </section>

        <LandingJournal />

        {/* Closing band */}
        <ClosingBand />
      </main>

      <DirectMetaNotice />
      <SiteFooter />
      <SalesChatButton />
    </div>
  );
}
