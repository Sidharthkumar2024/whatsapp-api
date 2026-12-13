// Home page (landing v3): a light WhatsApp-first introduction, a channel
// strip, alternating feature sections, supporting tools, live plans,
// FAQ, a closing band and a dark footer. Copy lives in ./content.ts and
// ../v2/landingContent.ts; every claim there maps to a shipped feature.

import Link from "next/link";
import { ArrowRight, CheckCircle2, Clock, FileText, MessageCircle, Phone, ShoppingBag, Sparkles, Tag, type LucideIcon } from "lucide-react";
import { FEATURE_DISCOVERY, featureDiscoveryStatus, featureStatusLabel, type FeatureDiscoveryStatus } from "../../../lib/featureDiscovery";
import { FeatureStatusBadge } from "../../FeatureStatusBadge";
import { PRODUCT_NAME } from "../../../lib/brand";
import { customerPortalHref } from "../../../lib/portalLinks";
import { FAQS, MARQUEE, STORIES, type Story } from "../v2/landingContent";
import { Reveal } from "../v2/Reveal";
import { CHANNEL_STRIP, CHIP_GLYPHS, STORY_ART, STORY_PAGES, CLOSING, ECOMMERCE_JOURNEYS, FAQ_COPY, GRID, GRID_COPY, HERO, ORBIT_INNER, PRICING_COPY } from "./content";
import { FeatureMarquee } from "./FeatureMarquee";
import { Faq } from "./Faq";
import { Glyph } from "./Glyph";
import { HubOrbit } from "./HubOrbit";
import { LandingHeader } from "./LandingHeader";
import { SalesChatButton, SITE_LINKS, SiteFooter } from "./SiteChrome";
import { PixelArt } from "./PixelArt";
import { LandingMotion } from "./LandingMotion";
import { PricingCards } from "./PricingCards";
import { ProductWorkspacePreview } from "../ProductWorkspacePreview";
import styles from "./landing.module.css";

const SIGN_IN = customerPortalHref("/login");
const START = customerPortalHref("/signup");
const featureStrip: ReadonlyArray<{ label: string; Icon: LucideIcon; status?: FeatureDiscoveryStatus }> = [
  ...MARQUEE,
  { label: "Shopify workflows", Icon: ShoppingBag },
  { label: "WooCommerce workflows", Icon: ShoppingBag },
  { label: "Tags & segments", Icon: Tag },
  { label: "PDF Q&A", Icon: FileText },
  ...FEATURE_DISCOVERY.map(item => ({ label: item.title, Icon: item.slug === "calling" ? Phone : Sparkles,
    status: featureDiscoveryStatus(item.slug) ?? item.status })),
];
const CALLING: Story = {
  id: "calling", eyebrow: "WhatsApp Calling · Beta", title: "Your customer calls.", highlight: "Your team answers.",
  text: "Incoming human voice calls on eligible Meta-connected WhatsApp numbers. Your team answers in the web or Android app while it is open. Meta eligibility and calling enablement apply.",
  points: [
    { Icon: Phone, title: "Customer-initiated calls", text: "A customer calls your WhatsApp number; a teammate handles the conversation." },
    { Icon: Clock, title: "Know the Beta limits", text: "Outgoing calling is coming soon. No AI voice or background-calling guarantee." },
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
            <div className={`${styles.pointCard} h-full rounded-2xl border p-4 ${onTint ? "border-[#e6e6ea] bg-white" : "border-[#ececf0] bg-[#fafafa]"}`}>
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

function Chips({ label, chips }: { label?: string; chips?: readonly string[] }) {
  if (!chips?.length) return null;
  return (
    <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2.5">
      {label && <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#5b6d61]">{label}</span>}
      {chips.map((chip) => (
        <span key={chip} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#3f3f46]">
          {CHIP_GLYPHS[chip] && <Glyph spec={CHIP_GLYPHS[chip]} className="h-4 w-4 shrink-0" />}
          {chip}
        </span>
      ))}
    </div>
  );
}

/** One feature: a black card with an animated scene beside the copy. */
function StorySection({ story, graphicFirst, tint }: { story: Story; graphicFirst: boolean; tint: boolean }) {
  const detail = story.id === "calling" ? { href: "/features/calling", label: "Explore WhatsApp Calling Beta" } : STORY_PAGES[story.id];
  return (
    <section id={story.id} aria-labelledby={`${story.id}-title`}
      className={`${styles.featureSection} ${tint ? styles.featureSectionTint : ""} scroll-mt-20 px-4 py-20 sm:px-6 lg:px-8 lg:py-28`}>
      <div className={`${styles.featureGrid} mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-2 lg:gap-20`}>
        <div>
          <Reveal>
            <p className={styles.sectionEyebrow}>{story.eyebrow}</p>
            <TwoTone id={`${story.id}-title`} lead={story.title} rest={story.highlight} tone="light" className="text-[clamp(2rem,3.6vw,3.25rem)]" />
            <p className="mt-5 max-w-xl text-base leading-7 text-[#55555f]">{story.text}</p>
          </Reveal>
          <PointCards points={story.points} onTint={tint} />
          <Chips label={story.chipsLabel} chips={story.chips} />
          {detail && (
            <Link href={detail.href} className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-bold text-[#166534] hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#166534]">
              {detail.label}<ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          )}
        </div>
        <Reveal className={graphicFirst ? "lg:order-first" : ""}>
          <div className={`${styles.blackCard} mx-auto w-full max-w-[520px] rounded-[28px] p-7 sm:p-9`}>
            {story.id === "calling" || story.id === "ads" || story.id === "commerce"
              ? <LandingMotion kind={story.id} />
              : <PixelArt scenes={STORY_ART[story.id] ?? []} interval={5000} className="max-w-[360px]" />}
          </div>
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
      <LandingHeader productName={PRODUCT_NAME} links={SITE_LINKS} signInHref={SIGN_IN} startHref={START} light />

      <main id="main-content" tabIndex={-1}>
        {/* Hero */}
        <section aria-labelledby="hero-title" className={styles.hero}>
          <div className={styles.heroGrid}>
            <div className={styles.heroCopy}>
              <p className={styles.heroEyebrow}><MessageCircle aria-hidden="true" size={15} />WhatsApp for Shopify &amp; WooCommerce teams</p>
              <h1 id="hero-title" className={`${styles.heading} text-[clamp(2.2rem,5.4vw,4.75rem)]`}>
                <span className="block [text-wrap:balance]">{HERO.lead}</span>
                <span className={`block [text-wrap:balance] ${styles.heroHighlight}`}>{HERO.rest}</span>
              </h1>
              <p className={styles.heroDescription}>{HERO.text}</p>
              <div className={styles.heroActions}>
                <a href={START} className={`${styles.primaryButton} ${styles.heroPrimary}`}>{HERO.primary}<ArrowRight aria-hidden="true" className="h-4 w-4" /></a>
                <a href="#features" className={`${styles.ghostButton} ${styles.heroSecondary}`}>{HERO.secondary}<ArrowRight aria-hidden="true" className="h-4 w-4" /></a>
              </div>
              <ul className={styles.heroNotes}>{HERO.note.map(note => <li key={note}><CheckCircle2 aria-hidden="true" size={14} />{note}</li>)}</ul>
            </div>
            <div className={styles.heroPreview}><ProductWorkspacePreview /></div>
          </div>
          <FeatureMarquee itemCount={featureStrip.length}>
            <ul className={styles.featureRailItems} aria-label="Features and availability">
              {featureStrip.map(({ label, Icon, status }) => <li key={label} data-feature-status={status}>
                <Icon aria-hidden="true" size={16} />{label}{status && <span className={styles.featureRailStatus}>{featureStatusLabel(status)}</span>}
              </li>)}
            </ul>
          </FeatureMarquee>
        </section>

        <section aria-labelledby="ecommerce-title" className="border-b border-[#e3ece5] bg-white px-4 py-16 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <p className={styles.sectionEyebrow}>For e-commerce teams</p>
            <h2 id="ecommerce-title" className="text-balance text-3xl font-semibold tracking-tight text-[#0a0a0b] sm:text-4xl">WhatsApp workflows for the customer journey.</h2>
            <p className="mt-4 max-w-3xl text-pretty text-base leading-7 text-[#55555f]">Bring Shopify and WooCommerce enquiries, order events and customer groups into a deliberate team workflow. Available actions depend on your connected accounts, plan, customer consent and Meta requirements.</p>
            <div className="mt-8 grid gap-5 lg:grid-cols-3">
              {ECOMMERCE_JOURNEYS.map(({ Icon, title, text, href, label }) => <article key={title} className="flex flex-col rounded-2xl border border-[#dfe9e2] bg-[#f5faf6] p-6">
                <Icon aria-hidden="true" className="h-6 w-6 text-[#18703c]" />
                <h3 className="mt-4 text-lg font-semibold text-[#162b1d]">{title}</h3>
                <p className="mt-3 flex-1 text-sm leading-6 text-[#506157]">{text}</p>
                <Link href={href} className="mt-5 inline-flex min-h-11 items-center gap-2 self-start rounded-lg text-sm font-semibold text-[#166534] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#166534]">{label}<ArrowRight aria-hidden="true" className="h-4 w-4" /></Link>
              </article>)}
            </div>
          </div>
        </section>

        {/* Channels */}
        <section aria-labelledby="channels-title" className={`${styles.channelSection} border-b border-[#ececf0] bg-white px-4 py-12 sm:px-6 lg:px-8`}>
          <h2 id="channels-title" className="text-center text-[11px] font-bold uppercase tracking-[0.16em] text-[#8b8b94]">Channels your team works from</h2>
          <ul className="mx-auto mt-8 grid max-w-5xl grid-cols-2 gap-x-6 gap-y-6 sm:grid-cols-4">
            {CHANNEL_STRIP.map(({ label, glyph }) => (
              <li key={label} className="flex items-center justify-center gap-2.5 text-center text-[15px] font-bold text-[#0a0a0b]">
                <Glyph spec={glyph} className="h-5 w-5 shrink-0" />{label}
              </li>
            ))}
          </ul>
        </section>

        {/* Shared inbox, with the channel orbit */}
        <section id="features" aria-labelledby="features-title" className={`${styles.featureSection} ${styles.featureSectionTint} scroll-mt-20 px-4 py-20 sm:px-6 lg:px-8 lg:py-28`}>
          <div className={`${styles.featureGrid} mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-2 lg:gap-20`}>
            <div>
              <Reveal>
                <p className={styles.sectionEyebrow}>{inbox.eyebrow}</p>
                <TwoTone id="features-title" lead={inbox.title} rest={inbox.highlight} tone="light" className="text-[clamp(2.1rem,4vw,3.5rem)]" />
                <p className="mt-5 max-w-xl text-base leading-7 text-[#55555f]">{inbox.text}</p>
              </Reveal>
              <PointCards points={inbox.points} onTint />
              <Chips label={inbox.chipsLabel} chips={inbox.chips} />
            </div>
            <Reveal>
              <HubOrbit
                outer={CHANNEL_STRIP.slice(0, 6)}
                inner={ORBIT_INNER}
                label={`${[...CHANNEL_STRIP, ...ORBIT_INNER].map(channel => channel.label).filter((label, index, labels) => labels.indexOf(label) === index).join(", ")} around one business account`}
              />
            </Reveal>
          </div>
        </section>

        {[CALLING, ...stories].map((story, i) => (
          <StorySection key={story.id} story={story} graphicFirst={i % 2 === 0} tint={i % 2 === 1} />
        ))}

        <section aria-labelledby="upcoming-title" className="border-y border-slate-200 bg-slate-50 px-4 py-16 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <h2 id="upcoming-title" className="text-balance text-3xl font-semibold text-slate-950">Explore what’s coming next</h2>
            <p className="mt-4 max-w-2xl text-pretty text-base leading-7 text-slate-600">See planned tools and their availability before you connect anything. Existing workspace access and provider requirements still apply.</p>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURE_DISCOVERY.filter(item => item.slug !== "calling").map(item => <article key={item.slug} className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-lg font-semibold text-slate-950">{item.title}</h3><FeatureStatusBadge status={featureDiscoveryStatus(item.slug) ?? item.status} /></div>
                <p className="mt-4 flex-1 text-pretty text-sm leading-6 text-slate-600">{item.summary}</p>
                <Link href={`/features/${item.slug}`} className="mt-5 inline-flex min-h-11 items-center gap-2 self-start rounded-lg text-sm font-semibold text-emerald-700">Preview planned scope<ArrowRight aria-hidden="true" className="size-4" /></Link>
              </article>)}
            </div>
          </div>
        </section>

        {/* Everything else */}
        <section aria-labelledby="grid-title" className={`${styles.toolsSection} border-t border-[#ececf0] bg-white px-4 py-20 sm:px-6 lg:px-8 lg:py-28`}>
          <div className="mx-auto max-w-7xl">
            <Reveal>
              <TwoTone id="grid-title" lead={GRID_COPY.lead} rest={GRID_COPY.rest} tone="light" className="max-w-3xl text-[clamp(2rem,3.8vw,3.25rem)]" />
              <p className="mt-5 max-w-2xl text-base leading-7 text-[#55555f]">{GRID_COPY.text}</p>
            </Reveal>
            <ul className={`${styles.toolsGrid} mt-12 grid sm:grid-cols-2 lg:grid-cols-4`}>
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
        <section id="pricing" aria-labelledby="pricing-title" className={`${styles.pricingSection} scroll-mt-20 px-4 py-20 sm:px-6 lg:px-8 lg:py-28`}>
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
        <section id="faq" aria-labelledby="faq-title" className={`${styles.faqSection} scroll-mt-20 bg-white px-4 py-20 sm:px-6 lg:px-8 lg:py-28`}>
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
          <LandingMotion kind="closing" />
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
