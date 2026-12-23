import { notFound } from "next/navigation";
import { BarChart3 } from "lucide-react";
import { ChatStory } from "../../../src/components/marketing/experience/Stories";
import { MarketingPageShell } from "../../../src/components/marketing/MarketingShell";
import { ScrollStory } from "../../../src/components/marketing/motion/ScrollStory";
import { Hero, IndustryLinks, IntegrationCards, Points, Questions } from "../../../src/components/marketing/pages/parts";
import styles from "../../../src/components/marketing/pages/pages.module.css";
import { PublicBreadcrumbs } from "../../../src/components/marketing/PublicStructuredData";
import { ClosingBand } from "../../../src/components/marketing/v3/ClosingBand";
import stage from "../../../src/components/marketing/v3/stage.module.css";
import { SOLUTIONS, solutionBySlug } from "../../../src/content/solutions";
import { publicPageMetadata } from "../../../src/lib/publicSeo";

type Props = { params: Promise<{ slug: string }> };
export const generateStaticParams = () => SOLUTIONS.map(({ slug }) => ({ slug }));
export async function generateMetadata({ params }: Props) {
  const item = solutionBySlug((await params).slug);
  return item ? publicPageMetadata(`/solutions/${item.slug}`, `WhatsApp for ${item.name.toLowerCase()}`, item.intro) : {};
}

export default async function SolutionPage({ params }: Props) {
  const item = solutionBySlug((await params).slug);
  if (!item) notFound();
  return <MarketingPageShell light>
    <PublicBreadcrumbs items={[{ label: "Home", path: "/" }, { label: "Solutions", path: "/solutions" }, { label: item.name, path: `/solutions/${item.slug}` }]} />
    <Hero crumbs={[{ label: "Solutions", href: "/solutions" }]} title={item.headline} text={item.intro}><ChatStory name={item.business} chat={item.chat} /></Hero>
    <section aria-labelledby="gaps-title" className={stage.section}><div className={stage.inner}>
      <div className={stage.head}><h2 id="gaps-title">What gets <em>easier</em></h2></div><Points items={item.gaps} />
    </div></section>
    <section aria-labelledby="flow-title" className={`${stage.section} ${stage.tint}`}><div className={stage.inner}>
      <div className={stage.head}><h2 id="flow-title">How it works, <em>step by step</em></h2><p>Scroll to follow one customer.</p></div>
      <ScrollStory steps={item.steps} label={`${item.name} steps`} business={item.business} />
    </div></section>
    <section aria-labelledby="measure-title" className={stage.section}><div className={`${stage.inner} ${stage.split}`}>
      <div><h2 id="measure-title">Numbers <em>worth watching</em></h2><p>Your reports show these from your own chats. Start with one and check it each week.</p></div>
      <ul className={styles.measure}>{item.measure.map((text) => <li key={text}><BarChart3 size={19} aria-hidden="true" />{text}</li>)}</ul>
    </div></section>
    <section aria-labelledby="works-title" className={`${stage.section} ${stage.tint}`}><div className={stage.inner}>
      <div className={stage.head}><h2 id="works-title">Works with <em>your tools</em></h2></div><IntegrationCards slugs={item.integrations} />
    </div></section>
    <section aria-labelledby="ask-title" className={stage.section}><div className={`${stage.inner} ${stage.split}`} style={{ alignItems: "start" }}>
      <div><h2 id="ask-title">Common <em>questions</em></h2><p>See it for your industry:</p><div className="mt-5"><IndustryLinks slugs={item.industries} /></div></div>
      <Questions items={item.questions} />
    </div></section>
    <ClosingBand />
  </MarketingPageShell>;
}
