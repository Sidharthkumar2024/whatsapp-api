import Link from "next/link";
import { ChatStory } from "../../src/components/marketing/experience/Stories";
import { INDUSTRIES } from "../../src/components/marketing/industries";
import { MarketingPageShell } from "../../src/components/marketing/MarketingShell";
import { Hero, IndustryLinks } from "../../src/components/marketing/pages/parts";
import styles from "../../src/components/marketing/pages/pages.module.css";
import { ClosingBand } from "../../src/components/marketing/v3/ClosingBand";
import stage from "../../src/components/marketing/v3/stage.module.css";
import { SOLUTIONS } from "../../src/content/solutions";
import { publicPageMetadata } from "../../src/lib/publicSeo";

export const metadata = publicPageMetadata("/solutions", "WhatsApp solutions for sales, support and marketing", "Choose a goal: marketing, sales, customer support, bookings or payments. See the WhatsApp workflow, the tools it uses and what to measure.");

export default function SolutionsPage() {
  return <MarketingPageShell light>
    <Hero crumbs={[{ label: "Home", href: "/" }]} title={<>Start with <span>what you want done</span></>} text="Pick a goal and see the whole workflow, from the customer’s first message to the report your team reads.">
      <ChatStory name={SOLUTIONS[1].business} chat={SOLUTIONS[1].chat} />
    </Hero>
    <section aria-label="Solutions by goal" className={stage.section}><div className={stage.inner}>
      <ul className={styles.goals}>{SOLUTIONS.map(({ slug, name, short, chat }) => <li key={slug}><Link href={`/solutions/${slug}`}>
        <h2>{name}</h2><p>{short}</p><div data-chat aria-hidden="true">{chat.slice(0, 2).map(({ from, text }) => <span key={text} data-side={from}>{text}</span>)}</div>
      </Link></li>)}</ul>
    </div></section>
    <section aria-labelledby="industry-title" className={`${stage.section} ${stage.tint}`}><div className={stage.inner}>
      <div className={stage.head}><h2 id="industry-title">Or start with <em>your industry</em></h2><p>Each page has sample chats, reminders and message templates.</p></div>
      <IndustryLinks slugs={INDUSTRIES.map(({ slug }) => slug)} />
    </div></section>
    <ClosingBand />
  </MarketingPageShell>;
}
