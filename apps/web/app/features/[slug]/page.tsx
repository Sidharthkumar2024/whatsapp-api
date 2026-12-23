import { ClosingBand } from "../../../src/components/marketing/v3/ClosingBand";
import { FeatureChapters } from "../../../src/components/marketing/experience/Stories";
import Link from "next/link";
import {FEATURE_QUESTIONS} from "../../../src/content/featureQuestions";
import { notFound } from "next/navigation";
import { CheckCircle2 } from "lucide-react";
import { MarketingPageShell } from "../../../src/components/marketing/MarketingShell";
import { featurePages } from "../../../src/components/marketing/data";
import { StoryCards, StoryHero, StorySignup, StorySteps } from "../../../src/components/marketing/experience/FeatureStory";
import { Reveal } from "../../../src/components/marketing/v2/Reveal";
import stage from "../../../src/components/marketing/v3/stage.module.css";
import story from "../../../src/components/marketing/experience/story.module.css";
import { ProductFilmButton } from "../../../src/components/marketing/experience/ProductFilmButton";
import styles from "../../../src/components/marketing/experience/experience.module.css";
import { customerPortalHref } from "../../../src/lib/portalLinks";
import { publicPageMetadata } from "../../../src/lib/publicSeo";
import { PublicBreadcrumbs } from "../../../src/components/marketing/PublicStructuredData";
type FeatureSlug=keyof typeof featurePages;
export function generateStaticParams(){return Object.keys(featurePages).map(slug=>({slug}));}
export async function generateMetadata({params}:{params:Promise<{slug:string}>}){const{slug}=await params;const f=featurePages[slug as FeatureSlug];return f?publicPageMetadata(`/features/${slug}`,f.title,f.intro):{};}
export default async function FeaturePage({params}:{params:Promise<{slug:string}>}){
 const{slug}=await params;const feature=featurePages[slug as FeatureSlug];if(!feature)notFound();const planned=slug==="claude-mcp";if(feature.status==="coming-soon"&&!planned)return <MarketingPageShell light><section className={styles.section}><div className={styles.inner}><p>Coming soon</p><h1 className="text-4xl font-bold">{feature.title}</h1><p className="my-5">{feature.intro}</p>{feature.bullets.map(line=><p key={line} className="mb-3">{line}</p>)}<div className="my-6"><ProductFilmButton label="Watch concept" slug={slug} title={feature.title}/></div><Link href="/features">All features →</Link></div></section><ClosingBand /></MarketingPageShell>;const related=Object.entries(featurePages).filter(([key])=>key!==slug&&key!=="claude-mcp").slice(0,3).map(([key])=>key);
 // The lead sources film was made before the feature shipped.
 const film=slug!=="lead-sources";
 return <MarketingPageShell light><PublicBreadcrumbs items={[{label:"Home",path:"/"},{label:"Platform features",path:"/features"},{label:feature.title,path:`/features/${slug}`}]} />
  <StoryHero slug={slug} kicker={planned ? "Product roadmap" : "Platform feature"} title={feature.title} intro={feature.intro}
   actions={<><Link className={stage.start} href={planned ? "/docs" : customerPortalHref("/signup")}>{planned ? "Explore the existing API" : "Start free"}</Link>{film && <ProductFilmButton label={planned ? "Watch concept" : "Watch the tour"} slug={slug} title={feature.title} />}</>}
   notice={planned ? "Coming soon. This page explains the proposed direction; it does not offer a working MCP connector." : slug === "calling" ? "Incoming human WhatsApp Calling Beta. Meta eligibility and live audio acceptance are required. Outgoing calling is coming soon." : "Your plan, permissions and connected accounts decide which parts you can use."} />
  <nav className={story.nav} aria-label="On this feature page"><a href="#capabilities">What you can do</a><a href="#workflow">How it works</a><a href="#getting-started">Get started</a><a href="#questions">Questions</a></nav>
  <section className={`${stage.section} scroll-mt-32`} id="capabilities"><div className={stage.inner}><Reveal><div className={stage.head}><h2>{planned ? "Designed around clear permissions" : `What you can do with ${feature.title}`}</h2></div></Reveal>
   <ul className={story.points}>{feature.bullets.map((line, index) => <li key={line}><Reveal className="h-full" delay={(index % 2) * 80}><div><CheckCircle2 size={22} aria-hidden="true" />{line}</div></Reveal></li>)}</ul></div></section>
  <section className={`${stage.section} ${stage.tint} scroll-mt-32`} id="workflow"><StorySteps slug={slug} title={planned ? "How it could work" : "How it works"} />
   {film && <div className={`${stage.inner} mt-20`}><FeatureChapters key={slug} slug={slug} title={feature.title} steps={feature.workflow} /></div>}</section>
  <section className={`${stage.section} scroll-mt-32`} id="getting-started"><StorySignup title={planned ? "Build with what is ready today" : "Try it with one real task"} lines={planned ? ["Use the documented API", "Receive signed webhooks", "Keep a person in charge of every send"] : ["Use the right business account and roles", "Connect the number, store or channel you need", "Test with your own phone before customers see it"]} /></section>
  <section className={`${stage.section} ${stage.tint} scroll-mt-32`} id="questions"><div className={styles.inner}><div className={stage.head}><h2>Questions before you begin</h2></div><div className={styles.faq}>{(FEATURE_QUESTIONS[slug]??[]).map(q=><details key={q.q}><summary>{q.q}</summary><p>{q.a}</p></details>)}<details><summary>Does this preview change a real account?</summary><p>No. The sample data and controls illustrate the workflow. Real actions take place in your authenticated workspace with the required permissions.</p></details><details><summary>{planned?"Can I connect Claude through MCP now?":"What do I need to use this feature?"}</summary><p>{planned?"No hosted MCP connector is available yet. You can use the documented API and webhooks for supported integrations.":feature.bullets[0]+" Availability also depends on your workspace plan, connected services and provider requirements."}</p></details><details><summary>Where can my team learn the setup?</summary><p>Open Nexadly Learn and the developer documentation, or contact support with the exact workflow and connected account you need help with.</p></details></div>
   <div className={styles.linkRow}><Link href="/docs">Developer documentation →</Link><Link href="/learn">Setup guides →</Link><Link href="/contact-us">Ask our team →</Link></div></div></section>
  <section className={stage.section}><div className={stage.inner}><Reveal><div className={stage.head}><h2>Works well with</h2></div></Reveal><StoryCards slugs={related} />
   <div className={styles.linkRow}><Link href="/features">All platform features →</Link><Link href="/industries">Solutions by industry →</Link><Link href="/pricing">Compare plans →</Link></div></div></section>
 <ClosingBand /></MarketingPageShell>;
}
