// Public landing page: an assistant-led hero, the customer journey in one
// chat, tools by stage, industries, plans and support. Original wording; every
// claim maps to a feature in the product today, and demos use sample data.

import { PlanFeatureNames } from "../PlanFeatureList";
import Link from "next/link";
import { ArrowRight, AtSign, CalendarClock, BarChart3, CheckCircle2, ClipboardList, CreditCard, FileText, Inbox, Magnet, Mail, Megaphone, MessageCircle, MousePointerClick, Phone, Repeat2, Send, ShieldCheck, ShoppingBag, Sparkles, Users, Workflow } from "lucide-react";
import { PRODUCT_NAME } from "../../../lib/brand";
import { isMetaPublicConnectPaused } from "../../../lib/metaPublicAvailability";
import { customerPortalHref } from "../../../lib/portalLinks";
import { PublicPricingCatalog } from "../PublicPricingCatalog";
import { FeatureDemo } from "../experience/FeatureDemo";
import { CommentDemo } from "../motion/CommentDemo";
import { ChannelHub } from "../motion/ChannelHub";
import { CrmStage } from "../motion/CrmStage";
import { FanOut } from "../motion/FanOut";
import fan from "../motion/fan.module.css";
import { FilmStage } from "../motion/FilmStage";
import { IndustryWall } from "../motion/IndustryWall";
import { IntegrationGalaxy } from "../motion/IntegrationGalaxy";
import { MessageShowcase } from "../motion/MessageShowcase";
import { ReelSlider } from "../motion/ReelSlider";
import { ChatbotStage } from "../motion/ChatbotStage";
import { CHATBOT_AT } from "../motion/tourChapters";
import { CustomerWall, PressWall, ProofBand, ProofProvider } from "../motion/Proof";
import { ScrollEffects } from "../motion/ScrollEffects";
import { ScrollStory, type StoryStep } from "../motion/ScrollStory";
import { LandingJournal } from "../experience/LandingDiscovery";
import { ProductFilmButton } from "../experience/ProductFilmButton";
import { FAQS } from "../v2/landingContent";
import { Reveal } from "../v2/Reveal";
import { FAQ_COPY, PRICING_COPY } from "./content";
import { ClosingBand } from "./ClosingBand";
import { DirectMetaNotice } from "./DirectMetaNotice";
import { Faq } from "./Faq";
import { HeroStage } from "./HeroStage";
import { IconField } from "./IconField";
import { RollingFact } from "./RollingFact";
import { LandingHeader } from "./LandingHeader";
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
  { key: "enquire", label: "A lead arrives", icon: icon(Magnet), title: "Reply while they are still interested.", text: "Bring enquiries from supported portals, website forms and QR codes into WhatsApp. Save the contact and send your approved welcome message.", href: "/features/lead-sources", link: "See lead sources", lines: [["card", "New lead · website form"], ["out", "Hi Asha, thanks for asking about our winter hoodies. What do you need it for?"], ["in", "A trip to the hills"]] },
  { key: "answer", label: "AI answers", icon: icon(Sparkles), title: "Clear answers, from your own facts.", text: "Your AI agent uses the documents you give it. A teammate can take over the same chat at any point.", href: "/features/ai-agents", link: "See AI agents", lines: [["in", "Is it warm enough for 5 degrees?"], ["out", "Yes, it is fleece lined and fits over a light layer."], ["card", "Answered from: Fabric guide.pdf"]] },
  { key: "choose", label: "They choose", icon: icon(ShoppingBag), title: "Show the product without leaving the chat.", text: "Share items from your catalogue and keep the choice, size and questions in one conversation.", href: "/features/commerce", link: "See commerce", lines: [["photo", "Olive utility hoodie · ₹1,499"], ["in", "Medium, please"]] },
  { key: "pay", label: "They pay", icon: icon(CreditCard), title: "Turn a yes into a paid order.", text: "Send a payment link from your connected account and see in the chat when it is paid.", href: "/features/commerce", link: "See payments", lines: [["out", "Here is your link for ₹1,499"], ["card", "Payment received"], ["in", "Done, thank you!"]] },
  { key: "return", label: "They come back", icon: icon(Repeat2), title: "Stay useful after the sale.", text: "Send order updates, reminders and offers to customers who agreed to hear from you.", href: "/features/campaigns", link: "See campaigns", lines: [["card", "Order delivered"], ["out", "How is the fit?"], ["in", "Great! I want the charcoal one too"]] },
];

// Two, three, four, then five cards: the columns widen as they leave the bubble.
const FAN = ([
  ["Team inbox", "inbox", Inbox], ["AI agents", "ai-agents", Sparkles],
  ["Campaigns", "campaigns", Megaphone], ["Chatbot builder", "workflows", Workflow], ["Contacts", "contacts", Users],
  ["Lead sources", "lead-sources", Magnet], ["Bookings", "appointments", CalendarClock], ["Orders and payments", "commerce", CreditCard], ["WhatsApp forms", "forms", ClipboardList],
  ["Comment to message", "comment-to-dm", AtSign], ["Website chat", "website-chat", MessageCircle], ["Calling", "calling", Phone], ["Templates", "templates", FileText], ["Reports", "analytics", BarChart3],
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
    <ProofProvider><div className={`${styles.page} min-h-full`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:font-semibold">
        Skip to content
      </a>
      <LandingHeader light productName={PRODUCT_NAME} links={SITE_LINKS} signInHref={SIGN_IN} startHref={START} />

      <ScrollEffects />
      <main id="main-content" tabIndex={-1}>
        <section aria-labelledby="hero-title" className={stage.hero}>
          <Link href="/features/lead-sources" className={stage.badge}><b>New</b>Send portal leads straight to WhatsApp</Link>
          <h1 id="hero-title">Sell and support on WhatsApp with <span className={stage.mark}>AI on your team</span></h1>
          <p className={stage.lead}>Answer questions, run campaigns, take bookings and collect payments in one shared inbox. AI helps with the busy work. Your team stays in charge.</p>
          <div className={stage.actions}><a href={START} className={stage.start}>Start free<ArrowRight size={18} aria-hidden="true" /></a><Link href="/contact-us" className={stage.second}><CalendarClock size={18} aria-hidden="true" />Book a demo</Link></div>
          <ul className={stage.trust}>{["Free plan", "No card needed", "Official WhatsApp Cloud API"].map((text) => <li key={text}><CheckCircle2 size={16} aria-hidden="true" />{text}</li>)}</ul>
          <HeroStage />
        </section>

        <section aria-labelledby="channels-title" className={stage.section}>
          <div className={stage.inner}><div className={stage.head}><h2 id="channels-title">They choose the channel. <em>You answer in one place.</em></h2><p>Pick a channel to see how its chats arrive.</p></div><ChannelHub /></div>
        </section>
        <CustomerWall />

        {/* One dark surface for both sections, so the icons and glow run on without a seam. */}
        <div className={`${stage.dark} ${stage.joined}`}>
        <IconField />
        <section aria-labelledby="reach-title" className={stage.band}>
          <h2 id="reach-title">Skip the unread email. <em>Start a chat they know.</em></h2>
          <p>Same news, two very different places. In WhatsApp your customer can ask, choose and pay in the reply.</p>
          <div className={stage.versus}>
            <figure className={stage.mail}>
              <figcaption><Mail size={16} aria-hidden="true" />Sent by email</figcaption>
              <ul>{["Your order is on its way", "Weekend offer inside", "Reminder: visit on Friday"].map((subject) => <li key={subject}><i aria-hidden="true" /><span>{subject}</span><small>Unread</small></li>)}</ul>
            </figure>
            <span className={stage.swap} aria-hidden="true"><ArrowRight size={20} /></span>
            <figure className={stage.talk}>
              <figcaption><MessageCircle size={16} aria-hidden="true" />Sent on WhatsApp</figcaption>
              <div><p>Your order is on its way. Need a different time?</p><p data-from="customer">After 6 pm please</p><p>Done. See you after 6 pm.</p></div>
            </figure>
          </div>
          <p className={stage.sample}>Sample messages</p>
          <dl className={stage.facts}>{[["3,000+", "customers"], ["180+", "countries use WhatsApp"], ["1", "shared inbox for your team"]].map(([value, label]) => <RollingFact key={label} value={value} label={label} />)}</dl>
          <a className={stage.source} href="https://about.fb.com/news/2025/09/introducing-message-translations-whatsapp/" target="_blank" rel="noreferrer">WhatsApp country figure: Meta, September 2025</a>
        </section>

        <section id="chatbot" aria-labelledby="chatbot-title" className={`${stage.section} scroll-mt-20`}>
          <div className={stage.inner}><div className={stage.head}><h2 id="chatbot-title" style={{ color: "#fff" }}>Build a chatbot <em style={{ color: "#86efac" }}>without writing code</em></h2><p style={{ color: "#d3e3d9" }}>Connect the steps, test the chat, then publish it on WhatsApp, Instagram, Messenger or your website. A teammate can take over at any time.</p></div>
            <ChatbotStage />
            <div className="mt-12 flex flex-wrap justify-center gap-3"><a href={START} className={stage.start}>Build a chatbot free<ArrowRight size={18} aria-hidden="true" /></a><ProductFilmButton at={CHATBOT_AT} label="Watch it in the tour" /><Link href="/features/workflows" className={stage.second}>See every chatbot step</Link></div></div>
        </section>
        </div>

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

        <section id="product-film" aria-labelledby="film-title" className={`${stage.section} scroll-mt-20`}><FilmStage /></section>

        <section aria-labelledby="journey-title" className={`${stage.section} ${stage.tint}`}>
          <div className={stage.inner}><div className={stage.head}><h2 id="journey-title">From first question to <em>next order</em></h2><p>Scroll to follow one customer through a single WhatsApp chat.</p></div><ScrollStory steps={JOURNEY} label="Customer journey" business="SIDHITA studio" /></div>
        </section>

        <section id="crm" aria-labelledby="crm-title" className={`${stage.section} scroll-mt-20`}>
          <div className={stage.inner}><div className={stage.head}><h2 id="crm-title">The chat ends. <em className="inline-block">The work carries on.</em></h2><p>A CRM built into your inbox: follow the deal, send the price and give each job to the right person.</p></div><CrmStage />
            <p className="mt-10 text-center"><Link href="/solutions/sales" className={stage.second}>See how sales teams use it<ArrowRight size={16} aria-hidden="true" /></Link></p></div>
        </section>

        {!isMetaPublicConnectPaused("social") && <section aria-labelledby="comment-title" className={stage.section}>
          <div className={stage.inner}><div className={stage.head}><h2 id="comment-title">A comment today. <em className="inline-block">A customer tomorrow.</em></h2><p>Someone comments a keyword. They get a private reply, and you get a new contact.</p></div><CommentDemo />
            <p className="mt-8 text-center"><Link href="/features/comment-to-dm" className={stage.second}>See comment to message<ArrowRight size={16} aria-hidden="true" /></Link></p></div>
        </section>}

        <section id="all-features" aria-labelledby="tools-title" className={`${stage.section} scroll-mt-20`}>
          <div className={stage.inner}><div className={stage.head}><h2 id="tools-title">See the message <em>before you send it</em></h2><p>Six useful ways to start a chat or move it forward, shown with sample data.</p></div><MessageShowcase />
            <p className="mt-8 text-center"><Link href="/features" className={stage.second}>See all features<ArrowRight size={16} aria-hidden="true" /></Link></p></div>
        </section>

        <section aria-labelledby="connect-title" className={`${stage.section} overflow-x-clip`}>
          <div className={stage.inner}><div className={stage.head}><h2 id="connect-title">Keep your tools. <em>Connect the conversation.</em></h2><p>Choose a tool to see what it can do and how to set it up.</p></div><IntegrationGalaxy />
            <p className="mt-8 text-center"><Link href="/integration-library" className={stage.second}>Browse all integrations<ArrowRight size={16} aria-hidden="true" /></Link></p></div>
        </section>

        <section aria-labelledby="fan-title" className={`${stage.section} ${stage.tint} overflow-x-clip`}>
          <div className={fan.head}><h2 id="fan-title">One inbox. <em>Everything around it.</em></h2><div><p>The tools your team opens every day, working from the same customer record. Scroll to bring them out.</p><small>Move your mouse to turn the bubble.</small></div></div><FanOut items={FAN} />
        </section>

        <section aria-labelledby="all-tools" className={`${stage.section} ${stage.tint}`}><div className={stage.inner}>
          <div className={stage.head}><h2 id="all-tools">Every tool, <em>in every paid plan</em></h2><p>Bigger plans add numbers, people and contacts. They don&apos;t unlock features.</p></div>
          <PlanFeatureNames />
          <div className="mt-10 flex flex-wrap justify-center gap-3"><Link href="/pricing#every-feature" className={stage.start}>See what each one needs<ArrowRight size={18} aria-hidden="true" /></Link><Link href="/compare" className={stage.second}>Compare platforms</Link></div>
        </div></section>

        <section aria-labelledby="join-title" className={stage.section}>
          <div className={`${stage.inner} ${stage.join}`}>
            <div className={stage.head} style={{ margin: 0, textAlign: "start" }}><h2 id="join-title">Bring your number. <em>Start with one chat.</em></h2>
              <ul>{["Connect through Meta’s own sign-in", "Import contacts and invite your team", "Try chatbots and AI before going live", "Pay Meta directly for WhatsApp messages"].map((text) => <li key={text}><CheckCircle2 size={19} aria-hidden="true" />{text}</li>)}</ul></div>
            <div className={stage.joinCard}><ShieldCheck className="mx-auto text-[#15803d]" size={30} aria-hidden="true" /><h3>Create your free account</h3><p>No card needed. You can connect WhatsApp after you look around.</p><a href={START} className={stage.start}>Create account<ArrowRight size={18} aria-hidden="true" /></a><a href={SIGN_IN} className={stage.second}>Sign in</a></div>
          </div>
        </section>

        <IndustryWall />
        <section id="reels" aria-labelledby="reels-title" className={`${stage.section} ${stage.tint} scroll-mt-20 overflow-x-clip`}>
          <div className={stage.inner}><div className={stage.head}><h2 id="reels-title">Learn it <em>in a minute</em></h2><p>Short films of the real product, one task each. <Link href="/learn" className="font-semibold text-[#166534] underline underline-offset-4">See all lessons</Link></p></div><ReelSlider /></div>
        </section>
        <ProofBand />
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

        <PressWall />
        <LandingJournal />

        {/* Closing band */}
        <ClosingBand />
      </main>

      <DirectMetaNotice />
      <SiteFooter />
      <SalesChatButton />
    </div></ProofProvider>
  );
}
