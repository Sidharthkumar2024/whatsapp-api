import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ClosingBand } from "../../src/components/marketing/v3/ClosingBand";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { featurePages } from "../../src/components/marketing/data";
import { CustomerHub } from "../../src/components/marketing/experience/CustomerHub";
import { FeatureExplorer } from "../../src/components/marketing/experience/FeatureExplorer";
import { StoryCards, StorySignup } from "../../src/components/marketing/experience/FeatureStory";
import stage from "../../src/components/marketing/v3/stage.module.css";
import { customerPortalHref } from "../../src/lib/portalLinks";
import { publicPageMetadata } from "../../src/lib/publicSeo";

export const metadata: Metadata = publicPageMetadata("/features", "Platform features", "Explore Nexadly inbox, AI, automation, channels, campaigns, commerce, bookings and team tools.");

const WATCH = ["workflows", "ai-agents", "campaigns", "inbox", "lead-sources", "forms", "commerce", "appointments", "analytics"] as const;

export default function FeaturesPage() {
  return (
    <MarketingPageShell light>
      <section className={stage.hero} style={{ paddingTop: 64 }}>
        <h1>Every WhatsApp tool, <span className={stage.mark}>working together</span></h1>
        <p className={stage.lead}>Watch how your team can answer chats, automate follow-ups, take orders and keep work moving.</p>
        <div className={stage.actions}><Link href={customerPortalHref("/signup")} className={stage.start}>Start free<ArrowRight aria-hidden="true" size={18} /></Link><Link href="/contact-us" className={stage.second}>Book a demo</Link></div>
        <FeatureExplorer items={WATCH.map((slug) => ({ slug, title: featurePages[slug].title, text: featurePages[slug].intro }))} />
      </section>
      <section className={`${stage.section} ${stage.dark}`} aria-labelledby="hub-title">
        <div className={stage.inner}><div className={stage.teamHead}><h2 id="hub-title">Every tool sees <em>the same customer</em></h2><p>Orders, answers, bookings and past chats stay with one contact.</p></div><CustomerHub /></div>
      </section>
      <section aria-label="Platform feature directory" className={`${stage.section} ${stage.tint}`}><div className={stage.inner}><StoryCards slugs={Object.keys(featurePages)} heading="h2" /></div></section>
      <section className={stage.section}><StorySignup title="Start small, add tools later" lines={["Begin with your inbox and one number", "Build a chatbot when questions repeat", "Send campaigns to people who opted in"]} /></section>
    <ClosingBand /></MarketingPageShell>
  );
}
