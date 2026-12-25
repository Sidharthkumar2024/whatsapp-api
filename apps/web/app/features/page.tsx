import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ClosingBand } from "../../src/components/marketing/v3/ClosingBand";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { featurePages } from "../../src/components/marketing/data";
import { CustomerHub } from "../../src/components/marketing/experience/CustomerHub";
import { FeatureExplorer } from "../../src/components/marketing/experience/FeatureExplorer";
import { ScreenPicture } from "../../src/components/marketing/pages/Screens";
import type { ScreenId } from "../../src/components/marketing/pages/screenCatalog";
import pages from "../../src/components/marketing/pages/pages.module.css";
import screens from "../../src/components/marketing/pages/screens.module.css";
import { StoryCards, StorySignup } from "../../src/components/marketing/experience/FeatureStory";
import { PlanFeatureList } from "../../src/components/marketing/PlanFeatureList";
import stage from "../../src/components/marketing/v3/stage.module.css";
import { customerPortalHref } from "../../src/lib/portalLinks";
import { publicPageMetadata } from "../../src/lib/publicSeo";

export const metadata: Metadata = publicPageMetadata("/features", "Platform features", "Explore Nexadly inbox, AI, automation, channels, campaigns, commerce, bookings and team tools.");

const WATCH = ["workflows", "ai-agents", "campaigns", "inbox", "lead-sources", "forms", "commerce", "appointments", "analytics"] as const;

const GROUPS: ReadonlyArray<{ key: string; label: string; text: string; screen?: ScreenId; slugs: readonly string[] }> = [
  { key: "talk", label: "Talk", text: "Answer every customer from one shared inbox.", screen: "inbox", slugs: ["inbox", "channels", "website-chat", "calling"] },
  { key: "sell", label: "Sell", text: "Reach people who agreed, and turn replies into orders.", screen: "campaigns", slugs: ["campaigns", "templates", "commerce", "lead-sources", "comment-to-dm", "social"] },
  { key: "automate", label: "Automate", text: "Let a chatbot or AI agent handle the repeat questions.", screen: "chatbot", slugs: ["workflows", "ai-agents", "forms", "appointments"] },
  { key: "manage", label: "Manage", text: "Keep contacts, results and message checks in order.", screen: "reports", slugs: ["contacts", "analytics", "compliance"] },
  { key: "connect", label: "Connect", text: "Link your store, your code and your AI apps.", screen: "orders", slugs: ["integrations", "developer-api", "claude-mcp"] },
];
const listed = (slug: string) => featurePages[slug] && featurePages[slug].status !== "coming-soon";
const grouped = GROUPS.map((group) => ({ ...group, slugs: group.slugs.filter(listed) }));
const later = Object.keys(featurePages).filter((slug) => !grouped.some(({ slugs }) => slugs.includes(slug)));
const SECTIONS = later.length ? [...grouped, { key: "later", label: "More tools", text: "Some are in beta and others are planned. Each page says which.", screen: undefined, slugs: later }] : grouped;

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
      <section aria-label="Platform feature directory" className="px-5 pb-10">
        <nav aria-label="Feature groups" className={`${pages.bar} -mx-5`}>{SECTIONS.map(({ key, label }) => <a key={key} href={`#${key}`}>{label}</a>)}</nav>
        {SECTIONS.map(({ key, label, text, screen, slugs }) => <div key={key} id={key} className={pages.group}>
          <div><h2>{label}</h2><p>{text}</p>{screen && <div className={screens.groupPicture}><ScreenPicture id={screen} sizes="280px" /></div>}</div>
          <StoryCards slugs={slugs} />
        </div>)}
      </section>
      <section aria-labelledby="full-list" className={stage.section}><div className={stage.inner}>
        <div className={stage.head}><h2 id="full-list">The full list, <em>in every paid plan</em></h2><p>Each line says what you need to connect first.</p></div>
        <PlanFeatureList />
      </div></section>
      <section className={`${stage.section} ${stage.tint}`}><StorySignup title="Start small, add tools later" lines={["Begin with your inbox and one number", "Build a chatbot when questions repeat", "Send campaigns to people who opted in"]} /></section>
    <ClosingBand /></MarketingPageShell>
  );
}
