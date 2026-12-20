// Public landing: original light-green product experience, guided demos,
// complete feature and industry directories, journal, plans and support.

import Link from "next/link";
import { FeatureDemo } from "../experience/FeatureDemo";
import { ProductFilmButton } from "../experience/ProductFilmButton";
import { LandingCommerce, OwnedReels, LandingFilm, LandingFeatureDirectory, LandingIndustries, LandingJournal } from "../experience/LandingDiscovery";
import experience from "../experience/experience.module.css";
import { CalendarDays, Cake, ShoppingCart, Tag, Receipt, Clock3, CreditCard, Mail, Hash, Repeat2, CheckCircle2 } from "lucide-react";
import { ProductWalkthrough } from "../experience/ProductWalkthrough";
import { ArrowRight, Clock, Phone, Sparkles } from "lucide-react";
import { PRODUCT_NAME } from "../../../lib/brand";
import { customerPortalHref } from "../../../lib/portalLinks";
import { FAQS, MARQUEE, STORIES, type Story } from "../v2/landingContent";
import { Reveal } from "../v2/Reveal";
import { CHANNEL_STRIP, CHIP_GLYPHS, STORY_ART, STORY_PAGES, CLOSING, FAQ_COPY, GRID, GRID_COPY, HERO, HERO_SCENES, ORBIT_INNER, PRICING_COPY } from "./content";
import { Faq } from "./Faq";
import { Glyph } from "./Glyph";
import { HubOrbit } from "./HubOrbit";
import { LandingHeader } from "./LandingHeader";
import { SalesChatButton, SITE_LINKS, SiteFooter } from "./SiteChrome";
import { PixelArt } from "./PixelArt";
import { OrderInbox } from "../experience/OrderInbox";
import { PricingCards } from "./PricingCards";
import styles from "./landing.module.css";

const SIGN_IN = customerPortalHref("/login");
const START = customerPortalHref("/signup");
const CALLING: Story = {
  id: "calling", eyebrow: "Supported calling", title: "Calls with context,", highlight: "your team stays connected.",
  text: "Keep eligible incoming human WhatsApp calls alongside your customer conversation. Calling Beta depends on Meta and your connected number; outgoing calling is coming soon.",
  points: [
    { Icon: Phone, title: "Check availability first", text: "Answer eligible incoming human WhatsApp calls in the browser Beta. Native mobile calling requires device testing." },
    { Icon: Clock, title: "Keep the customer context", text: "Review recorded call outcomes and customer information together." },
  ],
};

function TwoTone({ id, lead, rest, tone, className = "" }: {
  id?: string; lead: string; rest: string; tone: "hero" | "light" | "closing"; className?: string;
}) {
  const leadClass = tone === "hero" ? styles.muted : tone === "closing" ? "text-[#d4d4d8]" : "text-[#0a0a0b]";
  const restClass = tone === "hero" ? "text-white" : styles.green;
  return (
    <h2 id={id} className={`${styles.heading} ${className}`}>
      <span className={`block [text-wrap:balance] ${leadClass}`}>{lead}</span>
      <span className={`block [text-wrap:balance] ${restClass}`}>{rest}</span>
    </h2>
  );
}

function PointCards({ points, onTint }: { points: Story["points"]; onTint: boolean }) {
  return (
    <ul className="mt-8 grid gap-3 sm:grid-cols-2">
      {points.map(({ Icon, title, text }, i) => (
        <li key={title}>
          <Reveal delay={i * 70} className="h-full">
            <div className={`h-full rounded-2xl border p-4 transition hover:-translate-y-0.5 hover:shadow-[0_14px_30px_rgba(10,10,11,.06)] ${onTint ? "border-[#e6e6ea] bg-white" : "border-[#ececf0] bg-[#fafafa]"}`}>
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#ecfdf3] text-[#16a34a]">
                <Icon aria-hidden="true" className="h-4 w-4" />
              </span>
              <h3 className="mt-3 text-sm font-bold text-[#0a0a0b]">{title}</h3>
              <p className="mt-1 text-[13px] leading-5 text-[#6b6b75]">{text}</p>
            </div>
          </Reveal>
        </li>
      ))}
    </ul>
  );
}

const providers: Record<string,string> = {OpenAI:"openai",Anthropic:"claude",Gemini:"gemini",DeepSeek:"deepseek",Groq:"groq",Mistral:"mistral",OpenRouter:"openrouter",xAI:"grok","Azure OpenAI":"azure"};
const integrations: Record<string,string> = {"Google Sheets":"google-sheets.svg","Meta ads":"meta.svg","Google ads":"google-ads.png",Shopify:"shopify.svg",WooCommerce:"woocommerce.png",Razorpay:"razorpay.svg",Shiprocket:"shiprocket.png"};
const events:Record<string,typeof Hash> = {Keyword:Hash,"First message":Mail,"Tag added":Tag,"Contact date":CalendarDays,"New order":ShoppingCart,"Payment failed":CreditCard,Appointment:CalendarDays,"Payment due":Receipt,EMI:Clock3,Renewal:Repeat2,Birthday:Cake,"Abandoned cart":ShoppingCart};
function Chips({ label, chips }: { label?: string; chips?: readonly string[] }) {
  if (!chips?.length) return null;
  return <div className={styles.logoList}>
    {label && <p>{label}</p>}
    <ul>{chips.map(chip=>{
      const asset=providers[chip]?"/ai-providers/"+providers[chip]+".svg":integrations[chip]?"/integrations/"+integrations[chip]:null;
      const Icon=events[chip]??CheckCircle2;
      return <li key={chip}>{asset?<img width={21} height={21} alt="" src={asset}/>:CHIP_GLYPHS[chip]?<Glyph spec={CHIP_GLYPHS[chip]} className="size-5 shrink-0"/>:<Icon size={18} aria-hidden/>}{chip}</li>;
    })}</ul>
  </div>;
}

function Examples() {
  return <section className={styles.examples}>
    <p>EXAMPLE CONVERSATIONS</p><h2>What do your customers ask?</h2>
    <div>{[["Ananya Rao","Bengaluru","Can I book a haircut for Saturday morning?","appointments","Booking"],["Kabir Shah","Ahmedabad","Is the blue kurta still available in medium?","inbox","Team inbox"],["Meera Nair","Kochi","Can I check when my parcel will arrive?","workflows","Chatbot"]].map(([name,city,quote,slug,label])=><article key={name}>
      <small>Fictional example · {city}</small><strong>{name}</strong><p>“{quote}”</p><ProductFilmButton slug={slug} title={label} label={"Watch "+label.toLowerCase()}/>
    </article>)}</div>
    <p>MORE FROM NEXADLY</p>
    <nav aria-label="Product family">{[["nexa-flow.png","Nexadly WhatsApp"],["callvani.svg","CallVani"],["chair-manage.svg","ChairManage"],["adgrowly.png","Adgrowly"],["swiftupi.svg","SwiftUPI"],["lipi-now.png","Lipi Now"]].map(([image,name])=><a key={name} href={`https://nexadly.com/products/${image.split(".")[0]}/#tour`}><img width={32} height={32} alt="" src={"/brand/products/"+image}/>{name}</a>)}</nav>
  </section>;
}

/** One feature: a black card with an animated scene beside the copy. */
function StorySection({ story, graphicFirst, tint }: { story: Story; graphicFirst: boolean; tint: boolean }) {
  const detail = story.id === "calling" ? { href: "/features/calling", label: "Explore supported calling" } : STORY_PAGES[story.id];
  return (
    <section id={story.id} aria-labelledby={`${story.id}-title`}
      className={`scroll-mt-20 px-4 py-20 sm:px-6 lg:px-8 lg:py-28 ${tint ? "bg-[#f1fbf5]" : "bg-white"}`}>
      <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-2 lg:gap-20">
        <div>
          <Reveal>
            <TwoTone id={`${story.id}-title`} lead={story.title} rest={story.highlight} tone="light" className="text-[clamp(2rem,3.6vw,3.25rem)]" />
            <p className="mt-5 max-w-xl text-base leading-7 text-[#55555f]">{story.text}</p>
          </Reveal>
          <PointCards points={story.points} onTint={tint} />
          <Chips label={story.chipsLabel} chips={story.chips} />
          {detail && <div className="mt-5"><ProductFilmButton slug={detail.href.split("/").pop()} title={story.title} label="Watch walkthrough"/></div>}
          {detail && (
            <Link href={detail.href} className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-bold text-[#166534] hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#166534]">
              {detail.label}<ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          )}
        </div>
        <Reveal className={graphicFirst ? "lg:order-first" : ""}>
          <FeatureDemo compact slug={story.id === "calling" ? "calling" : ({ai:"ai-agents",chatbots:"workflows",campaigns:"campaigns",ads:"integrations",social:"social",pipeline:"contacts",bookings:"appointments",commerce:"commerce"} as Record<string,string>)[story.id] ?? "inbox"} />
        </Reveal>
      </div>
    </section>
  );
}


export function LandingPage() {
  const [inbox, ...stories] = STORIES;
  return (
    <div className={`${styles.page} min-h-full`}>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:font-semibold">
        Skip to content
      </a>
      <LandingHeader light productName={PRODUCT_NAME} links={SITE_LINKS} signInHref={SIGN_IN} startHref={START} />

      <main id="main-content" tabIndex={-1}>
        <section aria-labelledby="hero-title" className={`${experience.featureHero} ${styles.greenHero}`}>
          <div className={experience.heroInner}>
            <div className={experience.heroCopy}>
              <p>WHATSAPP MARKETING & SUPPORT</p>
              <h1 id="hero-title">Sell and support<br/><span>on WhatsApp.</span></h1>
              <p>Answer order questions, route chats and follow up with opted-in shoppers. Connect Shopify or WooCommerce to your team’s shared inbox.</p>
              <div className={experience.heroActions}><a href={START}>Start free <ArrowRight size={17}/></a><ProductFilmButton label="Watch product tour"/></div>
              <div className={experience.trust}><span><CheckCircle2 size={16}/>Free plan</span><span><CheckCircle2 size={16}/>No card needed</span><span><CheckCircle2 size={16}/>WhatsApp Cloud API</span></div>
            </div>
            <div className={experience.heroVisual}><OrderInbox/></div>
          </div>
          <div className={experience.linkRow} style={{maxWidth:1200,margin:"45px auto 0"}}><a href="#all-features">Explore features</a><a href="#industries">Find your industry</a><a href="#journal">Read practical guides</a><a href="/product-tour#guided-tour">Try the guided tour ↗</a></div>
        </section>

        <section className={styles.reach} aria-label="WhatsApp worldwide reach">
          <div><strong>3 billion+</strong><span>people use WhatsApp</span></div>
          <div><strong>180+</strong><span>countries on WhatsApp</span></div>
          <a href="https://about.fb.com/news/2025/09/introducing-message-translations-whatsapp/" target="_blank" rel="noreferrer">Global figures from Meta <br/>September 2025 ↗</a>
        </section>
        {/* Channels */}
        <section aria-labelledby="channels-title" className="border-b border-[#ececf0] bg-white px-4 py-12 sm:px-6 lg:px-8">
          <h2 id="channels-title" className="text-center text-[11px] font-bold uppercase tracking-[0.16em] text-[#8b8b94]">Channels your team works from</h2>
          <ul className="mx-auto mt-8 grid max-w-5xl grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-4">
            {CHANNEL_STRIP.map(({ label, glyph }) => (
              <li key={label} className="flex items-center justify-center gap-2.5 text-center text-[15px] font-bold text-[#0a0a0b]">
                <Glyph spec={glyph} className="h-5 w-5 shrink-0" />{label}
              </li>
            ))}
          </ul>
        </section>

        <LandingFilm />
        <LandingCommerce />
        <ProductWalkthrough />

        {/* Shared inbox, with the channel orbit */}
        <section id="features" aria-labelledby="features-title" className="scroll-mt-20 overflow-hidden bg-[#f1fbf5] px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
          <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-2 lg:gap-20">
            <div>
              <Reveal>
                <TwoTone id="features-title" lead={inbox.title} rest={inbox.highlight} tone="light" className="text-[clamp(2.1rem,4vw,3.5rem)]" />
                <p className="mt-5 max-w-xl text-base leading-7 text-[#55555f]">{inbox.text}</p>
              </Reveal>
              <PointCards points={inbox.points} onTint />
              <Chips label={inbox.chipsLabel} chips={inbox.chips} /><ProductFilmButton slug="inbox" title={inbox.title} label="Watch inbox tour"/>
            </div>
            <Reveal>
              <HubOrbit
                outer={CHANNEL_STRIP.slice(0, 6)}
                inner={ORBIT_INNER}
                label="WhatsApp, Instagram, Messenger, Facebook, website chat, email, SMS, ads and campaigns around one business account"
              />
            </Reveal>
          </div>
        </section>

        {[CALLING, ...stories].map((story, i) => (
          <StorySection key={story.id} story={story} graphicFirst={i % 2 === 0} tint={i % 2 === 1} />
        ))}

        <LandingFeatureDirectory />
        <LandingIndustries />
        <Examples/>
        <OwnedReels />
        <LandingJournal />

        {/* Everything else */}
        <section aria-labelledby="grid-title" className="border-t border-[#ececf0] bg-white px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
          <div className="mx-auto max-w-7xl">
            <Reveal>
              <TwoTone id="grid-title" lead={GRID_COPY.lead} rest={GRID_COPY.rest} tone="light" className="max-w-3xl text-[clamp(2rem,3.8vw,3.25rem)]" />
              <p className="mt-5 max-w-2xl text-base leading-7 text-[#55555f]">{GRID_COPY.text}</p>
            </Reveal>
            <ul className="mt-12 grid gap-px overflow-hidden rounded-[26px] border border-[#ececf0] bg-[#ececf0] sm:grid-cols-2 lg:grid-cols-4">
              {GRID.map(({ Icon, title, text }) => (
                <li key={title} className="bg-white p-6 transition-colors hover:bg-[#fafafa]">
                  <Icon aria-hidden="true" className="h-5 w-5 text-[#16a34a]" />
                  <h3 className="mt-4 text-sm font-bold text-[#0a0a0b]">{title}</h3>
                  <p className="mt-1.5 text-[13px] leading-5 text-[#6b6b75]">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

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
              <PricingCards />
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

        {/* Closing band */}
        <section aria-labelledby="closing-title" className={`${styles.closing} relative isolate overflow-hidden px-4 py-24 text-center text-white sm:px-6 lg:px-8 lg:py-32`}>
          <div className={styles.ctaHalo} aria-hidden="true" />
          <Reveal>
            <TwoTone id="closing-title" lead={CLOSING.lead} rest={CLOSING.rest} tone="closing" className="mx-auto max-w-3xl text-[clamp(2.2rem,4.6vw,4rem)]" />
            <p className="mx-auto mt-6 max-w-xl text-base leading-7 text-white/60">{CLOSING.text}</p>
            <div className="mt-9 flex flex-wrap justify-center gap-3">
              <a href={START} className={styles.primaryButton}>{HERO.primary}<ArrowRight aria-hidden="true" className="h-4 w-4" /></a>
              <a href={SIGN_IN} className={styles.ghostButton}>Sign in<ArrowRight aria-hidden="true" className="h-4 w-4" /></a>
            </div>
            <p className="mt-6 text-xs font-medium text-white/40">{HERO.note.join(" · ")}</p>
          </Reveal>
        </section>
      </main>

      <SiteFooter />
      <SalesChatButton />

    </div>
  );
}
