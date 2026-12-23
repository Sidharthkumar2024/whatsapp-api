import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { ChatStory } from "../../../src/components/marketing/experience/Stories";
import { MarketingPageShell } from "../../../src/components/marketing/MarketingShell";
import { Hero, IntegrationCards, IntegrationMark, Points } from "../../../src/components/marketing/pages/parts";
import styles from "../../../src/components/marketing/pages/pages.module.css";
import { PublicBreadcrumbs } from "../../../src/components/marketing/PublicStructuredData";
import { ClosingBand } from "../../../src/components/marketing/v3/ClosingBand";
import { IconField } from "../../../src/components/marketing/v3/IconField";
import stage from "../../../src/components/marketing/v3/stage.module.css";
import { INTEGRATION_GROUPS, INTEGRATION_PAGES, integrationBySlug } from "../../../src/content/integrationPages";
import { publicPageMetadata } from "../../../src/lib/publicSeo";

type Props = { params: Promise<{ slug: string }> };
export const generateStaticParams = () => INTEGRATION_PAGES.map(({ slug }) => ({ slug }));
export async function generateMetadata({ params }: Props) {
  const item = integrationBySlug((await params).slug);
  return item ? publicPageMetadata(`/integration-library/${item.slug}`, `${item.name} and WhatsApp`, item.intro) : {};
}

export default async function IntegrationDetailPage({ params }: Props) {
  const item = integrationBySlug((await params).slug);
  if (!item) notFound();
  const group = INTEGRATION_GROUPS.find(({ key }) => key === item.group)!;
  const others = [...INTEGRATION_PAGES.filter((other) => other.group === item.group && other !== item), ...INTEGRATION_PAGES.filter((other) => other.group !== item.group)].slice(0, 4);
  return <MarketingPageShell light>
    <PublicBreadcrumbs items={[{ label: "Home", path: "/" }, { label: "Integrations", path: "/integration-library" }, { label: item.name, path: `/integration-library/${item.slug}` }]} />
    <Hero crumbs={[{ label: "Integrations", href: "/integration-library" }, { label: group.label, href: `/integration-library#${group.key}` }]} title={<>{item.name} <span>and WhatsApp</span></>} text={item.intro}>
      <div>
        <div className={`${styles.pair} mb-6`} aria-hidden="true"><IntegrationMark item={item} /><i /><span className={styles.mark}><Image src="/brand/nexadly-mark.png" width={30} height={30} alt="" /></span></div>
        <ChatStory name="Your business" chat={item.lines.map(([side, text]) => ({ from: side === "in" ? "customer" : "business", text }))} />
      </div>
    </Hero>
    <section aria-labelledby="uses-title" className={stage.section}><div className={stage.inner}>
      <div className={stage.head}><h2 id="uses-title">What you <em>can do</em></h2></div><Points items={item.uses} />
    </div></section>
    <section aria-labelledby="setup-title" className={`${stage.dark} ${stage.section}`}><IconField /><div className={stage.inner}>
      <div className={stage.teamHead}><h2 id="setup-title">Set it up in <em>{item.setup.length} steps</em></h2></div>
      <ol className={styles.steps}>{item.setup.map((text) => <li key={text}>{text}</li>)}</ol>
      <p className={styles.need}>You need: {item.needs}</p>
    </div></section>
    <section aria-labelledby="more-title" className={stage.section}><div className={stage.inner}>
      <div className={stage.head}><h2 id="more-title">More <em>integrations</em></h2></div><IntegrationCards slugs={others.map(({ slug }) => slug)} />
      <p className="mt-8 text-center"><Link href="/integration-library" className={stage.second}>See all integrations<ArrowRight size={16} aria-hidden="true" /></Link></p>
    </div></section>
    <ClosingBand />
  </MarketingPageShell>;
}
