// Shared blocks for the solution, integration and partner pages.
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CalendarClock, Check } from "lucide-react";
import { customerPortalHref } from "../../../lib/portalLinks";
import { integrationBySlug, integrationLogo, type IntegrationPage } from "../../../content/integrationPages";
import { industryBySlug } from "../industries";
import stage from "../v3/stage.module.css";
import styles from "./pages.module.css";

export function Hero({ crumbs, here, title, text, children }: { crumbs: ReadonlyArray<{ label: string; href: string }>; here?: string; title: React.ReactNode; text: string; children: React.ReactNode }) {
  return <section className={styles.hero}><div className={styles.heroRow}>
    <div>
      <nav aria-label="Breadcrumb">{crumbs.map(({ label, href }, index) => <span key={href}>{index > 0 && <span aria-hidden="true"> / </span>}<Link href={href}>{label}</Link></span>)}{here && <><span aria-hidden="true"> / </span><span aria-current="page">{here}</span></>}</nav>
      <h1>{title}</h1><p>{text}</p>
      <div className={`${stage.actions} ${styles.start}`}><a href={customerPortalHref("/signup")} className={stage.start}>Start free<ArrowRight size={18} aria-hidden="true" /></a><Link href="/contact-us" className={stage.second}><CalendarClock size={18} aria-hidden="true" />Book a demo</Link></div>
    </div>
    {children}
  </div></section>;
}

export function IntegrationMark({ item }: { item: IntegrationPage }) {
  const src = integrationLogo(item);
  return <span className={styles.mark} aria-hidden="true">{src ? <Image src={src} width={30} height={30} alt="" /> : item.name.slice(0, 1)}</span>;
}

export function IntegrationCards({ slugs }: { slugs: readonly string[] }) {
  return <ul className={styles.cards}>{slugs.map(integrationBySlug).filter((item) => item !== undefined).map((item) => <li key={item.slug}>
    <Link href={`/integration-library/${item.slug}`}><IntegrationMark item={item} /><b>{item.name}</b><span>{item.short}</span><em>See setup<ArrowRight size={15} aria-hidden="true" /></em></Link>
  </li>)}</ul>;
}

export function IndustryLinks({ slugs }: { slugs: readonly string[] }) {
  return <ul className={styles.pills}>{slugs.map(industryBySlug).filter((item) => item !== undefined).map(({ slug, name, icon: Icon }) => <li key={slug}><Link href={`/industries/${slug}`}><Icon size={17} aria-hidden="true" />{name}</Link></li>)}</ul>;
}

export function Points({ items }: { items: ReadonlyArray<{ title: string; text: string }> }) {
  return <ul className={styles.points}>{items.map(({ title, text }) => <li key={title}><i aria-hidden="true"><Check size={17} /></i><h3>{title}</h3><p>{text}</p></li>)}</ul>;
}

export function Questions({ items }: { items: ReadonlyArray<{ q: string; a: string }> }) {
  return <div className={stage.points}>{items.map(({ q, a }, index) => <details key={q} name="questions" open={index === 0}><summary>{q}</summary><p style={{ paddingInlineStart: 0 }}>{a}</p></details>)}</div>;
}
