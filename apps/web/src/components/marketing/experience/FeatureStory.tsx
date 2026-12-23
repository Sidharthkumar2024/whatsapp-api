// Shared sections of the public feature and product pages.

import Link from "next/link";
import { ArrowRight, CheckCircle2, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { customerPortalHref } from "../../../lib/portalLinks";
import { featurePages } from "../data";
import { Reveal } from "../v2/Reveal";
import stage from "../v3/stage.module.css";
import { DEMO_SCENES } from "./demoScenes";
import { FeatureDemo } from "./FeatureDemo";
import styles from "./story.module.css";

/** Centred page opening with the playing demo below it. */
export function StoryHero({ kicker, title, intro, slug, actions, notice }: { kicker: string; title: string; intro: string; slug: string; actions: ReactNode; notice?: string }) {
  const words = title.split(" ");
  const last = words.pop();
  return <section className={`${stage.hero} ${styles.hero}`}>
    <p className={styles.kicker}>{kicker}</p>
    <h1>{words.length > 0 && `${words.join(" ")} `}<span className={styles.lit}>{last}</span></h1>
    <p className={stage.lead}>{intro}</p>
    <div className={stage.actions}>{actions}</div>
    <div className={styles.demo}><FeatureDemo slug={slug} /></div>
    {notice && <p className={styles.notice}>{notice}</p>}
  </section>;
}

/** Numbered steps, each beside the demo frozen at that moment. */
export function StorySteps({ slug, title }: { slug: string; title: string }) {
  const scene = DEMO_SCENES[slug] ?? DEMO_SCENES.inbox;
  return <div className={stage.inner}>
    <Reveal><div className={stage.head}><h2>{title}</h2><p>Three steps, shown with sample data.</p></div></Reveal>
    <ol className={styles.steps}>{scene.steps.map(([name, text], index) => <li key={name}>
      <Reveal className={styles.words}><span className={styles.number} aria-hidden="true">{index + 1}</span><h3>{name}</h3><p>{text}</p></Reveal>
      <Reveal className={styles.still} delay={90}><FeatureDemo compact slug={slug} still={[1, 3, 5][index]} /></Reveal>
    </li>)}</ol>
  </div>;
}

export function StorySignup({ title, lines }: { title: string; lines: readonly string[] }) {
  return <Reveal className={`${stage.inner} ${stage.join}`}>
    <div className={stage.head} style={{ margin: 0, textAlign: "start" }}><h2>{title}</h2><ul>{lines.map((line) => <li key={line}><CheckCircle2 size={19} aria-hidden="true" />{line}</li>)}</ul></div>
    <div className={stage.joinCard}><ShieldCheck className="mx-auto text-[#15803d]" size={30} aria-hidden="true" /><h3>Create your free account</h3><p>No card needed. Look around first, then connect WhatsApp.</p>
      <a href={customerPortalHref("/signup")} className={stage.start}>Create account<ArrowRight size={18} aria-hidden="true" /></a><Link href="/contact-us" className={stage.second}>Book a demo</Link></div>
  </Reveal>;
}

/** Feature cards. Pass slugs to choose which ones. */
export function StoryCards({ slugs, heading = "h3" }: { slugs: readonly string[]; heading?: "h2" | "h3" }) {
  const Heading = heading;
  return <ul className={styles.cards}>{slugs.map((slug, index) => { const feature = featurePages[slug]; return <li key={slug}><Reveal delay={(index % 3) * 70}><article>
    <span className={styles.icon}><feature.icon size={22} aria-hidden="true" /></span>
    <Heading>{feature.title}{feature.status && <small>{feature.status === "coming-soon" ? "Coming soon" : "Beta"}</small>}</Heading>
    <p>{feature.intro}</p><Link href={`/features/${slug}`}>Explore {feature.title.toLowerCase()}<ArrowRight size={16} aria-hidden="true" /></Link>
  </article></Reveal></li>; })}</ul>;
}
