// Landing page v2 — preview. Built beside the live home page so it can be
// reviewed before it replaces "/". Original copy and illustrations; motion
// comes from DotMatrix (canvas), ChannelOrbit, FeatureMarquee and Reveal.

import Link from "next/link";
import { ArrowRight, BadgeCheck, CheckCircle2, CreditCard, MessageCircle, ShieldCheck } from "lucide-react";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { PricingPlans } from "../../src/components/marketing/PricingPlans";
import { ChannelOrbit } from "../../src/components/marketing/v2/ChannelOrbit";
import { DotMatrix } from "../../src/components/marketing/v2/DotMatrix";
import { FeatureMarquee } from "../../src/components/marketing/v2/FeatureMarquee";
import { FeatureStory } from "../../src/components/marketing/v2/FeatureStory";
import { Reveal } from "../../src/components/marketing/v2/Reveal";
import { CHANNELS, EVERYTHING, FAQS, MARQUEE, STORIES } from "../../src/components/marketing/v2/landingContent";
import styles from "../../src/components/marketing/v2/landing.module.css";
import { PRODUCT_NAME, PUBLIC_BRAND } from "../../src/lib/brand";
import { customerPortalHref } from "../../src/lib/portalLinks";

export const metadata = {
  title: "New home page (preview)",
  description: "Preview of the new Nexa Flow home page.",
  robots: { index: false, follow: false },
};

const HERO_CARDS = [
  { Icon: MessageCircle, label: "New chat · Instagram", detail: "“Is the blue one in stock?”", pos: "left-[-6%] top-[12%]", delay: "0s" },
  { Icon: CheckCircle2, label: "Reminder sent", detail: "Appointment tomorrow, 11:30", pos: "right-[-4%] top-[44%]", delay: "1.5s" },
  { Icon: CreditCard, label: "Payment received", detail: "₹4,500 · UPI", pos: "left-[8%] bottom-[6%]", delay: "3s" },
];

export default function LandingPreviewPage() {
  const signupHref = customerPortalHref("/signup");
  const [inbox, ...stories] = STORIES;

  return (
    <MarketingPageShell>
      {/* Hero */}
      <section className={`${styles.hero} relative isolate overflow-hidden text-white`}>
        <div className={`${styles.dotGrid} pointer-events-none absolute inset-0`} />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-10 pt-14 sm:px-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:px-8 lg:pb-14 lg:pt-20">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-[#cfe6bb]">
              <span className={`${styles.ping} h-2 w-2 rounded-full bg-[#a9d38b] text-[#a9d38b]`} aria-hidden="true" />
              Official WhatsApp Cloud API · {PUBLIC_BRAND}
            </p>
            <h1 className="nx-display mt-6 text-[clamp(2.2rem,4.1vw,3.8rem)] leading-[1.04]">
              <span className="block text-white/55">Your customers message you everywhere.</span>
              <span className={`${styles.glowText} block`}>Answer, sell and follow up from one AI workspace.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-[#c7d2c0] sm:text-lg sm:leading-8">
              A shared inbox for WhatsApp, Instagram, Messenger and your website — with chatbots that reply first, reminders and
              campaigns that send on time, and a pipeline that shows what&apos;s closing. Priced in rupees.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <a href={signupHref} className={`${styles.shineButton} inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#a9d38b] px-6 py-3 text-sm font-bold text-[#0f1a12] shadow-[0_12px_40px_rgba(169,211,139,.25)] transition hover:bg-[#bfe3a3] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#a9d38b]`}>
                Create free account <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </a>
              <a href="#inbox" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/5 px-6 py-3 text-sm font-bold text-white transition hover:bg-white/10">
                See what&apos;s inside
              </a>
            </div>
            <p className="mt-5 text-sm text-[#9fb096]">No card needed · Connect your number in minutes · Prices before GST</p>
          </div>

          <div className="relative mx-auto w-full max-w-[560px]">
            <figure className={`${styles.screen} rounded-[32px] p-6`}>
              <div className="aspect-square w-full">
                <DotMatrix scene="hub" cols={32} rows={32} />
              </div>
              <figcaption className="mt-2 text-center text-xs font-semibold tracking-wide text-[#a9d38b]/80">Every channel, flowing into one inbox</figcaption>
            </figure>
            {HERO_CARDS.map(({ Icon, label, detail, pos, delay }) => (
              <div key={label} aria-hidden="true" className={`${styles.float} absolute ${pos} hidden w-56 rounded-2xl border border-white/10 bg-[#141c17]/90 p-3 shadow-[0_18px_40px_rgba(0,0,0,.35)] backdrop-blur sm:block`} style={{ animationDelay: delay }}>
                <p className="flex items-center gap-2 text-xs font-bold text-[#cfe6bb]"><Icon className="h-4 w-4 text-[#a9d38b]" />{label}</p>
                <p className="mt-1 text-xs text-[#c7d2c0]">{detail}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="relative border-t border-white/10 py-5">
          <FeatureMarquee items={MARQUEE} dark />
        </div>
      </section>

      {/* Channels */}
      <section aria-labelledby="channels-title" className="border-b border-[#e4e4eb] bg-white px-4 py-10 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl text-center">
          <h2 id="channels-title" className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#6c6c78]">Channels you can run from {PRODUCT_NAME}</h2>
          <ul className="mt-6 flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
            {CHANNELS.map(({ label, Icon }) => (
              <li key={label} className="flex items-center gap-2 text-sm font-semibold text-[#3f3f49]">
                <Icon aria-hidden="true" className="h-5 w-5 text-[#34571b]" />{label}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Feature stories */}
      <FeatureStory story={inbox} tint graphic={<ChannelOrbit productName={PRODUCT_NAME} />} />
      {stories.map((story, i) => (
        <FeatureStory key={story.id} story={story} flip={i % 2 === 0} tint={i % 2 === 1} />
      ))}

      {/* Everything else */}
      <section aria-labelledby="more-title" className="bg-[#12121a] px-4 py-16 text-white sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-7xl">
          <Reveal>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#a9d38b]">And the rest</p>
            <h2 id="more-title" className="nx-display mt-3 max-w-2xl text-[clamp(1.9rem,3.4vw,3rem)] leading-[1.08]">Built for teams that run on WhatsApp.</h2>
          </Reveal>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {EVERYTHING.map(({ Icon, title, text }, i) => (
              <li key={title}>
                <Reveal delay={(i % 4) * 70} className="h-full">
                  <div className="h-full rounded-2xl border border-white/10 bg-white/[0.04] p-5 transition hover:border-[#a9d38b]/40 hover:bg-white/[0.07]">
                    <Icon aria-hidden="true" className="h-5 w-5 text-[#a9d38b]" />
                    <h3 className="mt-3 font-bold">{title}</h3>
                    <p className="mt-1.5 text-sm leading-6 text-[#b9b9c6]">{text}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-24 bg-white px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-7xl">
          <Reveal className="text-center">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#34571b]">Pricing</p>
            <h2 id="pricing-title" className="nx-display mt-3 text-[clamp(1.9rem,3.4vw,3rem)] leading-[1.08] text-[#17171f]">
              Simple plans. <span className={styles.highlight}>No surprises.</span>
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-base leading-7 text-[#565663]">
              Start free and upgrade from inside the panel. WhatsApp&apos;s own message charges are separate —{" "}
              <Link href="/whatsapp-cost-calculator" className="font-semibold text-[#34571b] underline underline-offset-4">estimate them here</Link>.
            </p>
          </Reveal>
          <div className="mt-10"><PricingPlans segment="primary" /></div>
        </div>
      </section>

      {/* FAQ */}
      <section aria-labelledby="faq-title" className="border-t border-[#e4e4eb] bg-[#f4f6f1] px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-4xl">
          <h2 id="faq-title" className="nx-display text-center text-[clamp(1.9rem,3.4vw,3rem)] leading-[1.08] text-[#17171f]">Questions, answered.</h2>
          <div className="mt-10 divide-y divide-[#e4e4eb] overflow-hidden rounded-[20px] border border-[#e4e4eb] bg-white">
            {FAQS.map(({ q, a }) => (
              <details key={q} className="group p-5 open:bg-[#fbfcf8] sm:p-6">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-5 font-bold text-[#17171f]">
                  {q}
                  <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#eef3e6] text-[#34571b] transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 max-w-3xl text-sm leading-6 text-[#565663]">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final call to action */}
      <section className={`${styles.hero} relative isolate overflow-hidden px-4 py-16 text-white sm:px-6 lg:px-8 lg:py-20`}>
        <div className={`${styles.dotGrid} pointer-events-none absolute inset-0`} />
        <div className="relative mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-[1.2fr_0.8fr]">
          <Reveal>
            <h2 className="nx-display text-[clamp(2rem,4vw,3.4rem)] leading-[1.06]">
              Try it on your own number <span className={styles.glowText}>today.</span>
            </h2>
            <p className="mt-4 max-w-xl text-base leading-7 text-[#c7d2c0]">Create a free account, load a ready chatbot for your trade, and connect your number when you&apos;re ready.</p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <a href={signupHref} className={`${styles.shineButton} inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#a9d38b] px-6 py-3 text-sm font-bold text-[#0f1a12] hover:bg-[#bfe3a3]`}>
                Create free account <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </a>
              <Link href="/contact-us" className="inline-flex min-h-12 items-center justify-center rounded-xl border border-white/20 px-6 py-3 text-sm font-bold text-white hover:bg-white/10">Book a demo</Link>
            </div>
            <p className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[#9fb096]">
              <span className="inline-flex items-center gap-1.5"><ShieldCheck aria-hidden="true" className="h-4 w-4 text-[#a9d38b]" />Official API</span>
              <span className="inline-flex items-center gap-1.5"><BadgeCheck aria-hidden="true" className="h-4 w-4 text-[#a9d38b]" />No card needed</span>
            </p>
          </Reveal>
          <div className={`${styles.screen} mx-auto w-full max-w-sm rounded-[28px] p-5`}>
            <div className="aspect-square"><DotMatrix scene="chat" cols={24} rows={24} /></div>
          </div>
        </div>
      </section>
    </MarketingPageShell>
  );
}
