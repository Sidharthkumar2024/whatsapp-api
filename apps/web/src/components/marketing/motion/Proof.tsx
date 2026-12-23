"use client";

import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Ban, Download, FlaskConical, KeyRound, ScrollText, ShieldCheck, Star } from "lucide-react";
import { api } from "../../../lib/api";
import stage from "../v3/stage.module.css";
import { readProof, type Proof } from "./proofContent";
import styles from "./showcase.module.css";

const ProofContext = createContext<Proof[]>([]);

export function ProofProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Proof[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    api.get<unknown>("/api/v1/public/cms?type=testimonial&locale=en", { auth: false, signal: controller.signal })
      .then((rows) => { if (!controller.signal.aborted) setItems(readProof(rows)); })
      .catch(() => { /* The page reads well without these sections. */ });
    return () => controller.abort();
  }, []);
  return <ProofContext.Provider value={items}>{children}</ProofContext.Provider>;
}
const useProof = (kind: Proof["kind"]) => useContext(ProofContext).filter((item) => item.kind === kind);

// Pictures are plain <img>: they come from addresses the admin enters.
const Mark = ({ item }: { item: Proof }) => item.image ? <img src={item.image} alt={item.title} loading="lazy" referrerPolicy="no-referrer" /> : <b>{item.title}</b>;

/** Rows of cards that drift in opposite directions; a plain grid when motion is off. */
export function DriftRows({ items, rows }: { items: readonly { key: string; node: ReactNode; copy: ReactNode }[]; rows: number }) {
  const size = Math.ceil(items.length / rows);
  return <div className={styles.drift}>{Array.from({ length: rows }, (_, row) => items.slice(row * size, (row + 1) * size)).filter((row) => row.length).map((row, index) => <div key={row[0].key} style={{ "--time": `${row.length * 7}s`, "--way": index % 2 ? "reverse" : "normal" } as CSSProperties}>
    <ul>{row.map((item) => <li key={item.key}>{item.node}</li>)}</ul>
    <ul aria-hidden="true" className={styles.again}>{row.map((item) => <li key={item.key}>{item.copy}</li>)}</ul>
  </div>)}</div>;
}

export function CustomerWall() {
  const customers = useProof("customer");
  const certificates = useProof("certificate");
  if (!customers.length && !certificates.length) return null;
  return <section aria-labelledby="customers-title" className={stage.section}><div className={stage.inner}>
    <div className={stage.head}><h2 id="customers-title">Teams that <em>work with us</em></h2></div>
    {customers.length >= 6 ? <DriftRows rows={customers.length >= 12 ? 2 : 1} items={customers.map((item) => ({ key: item.slug, node: <span><Mark item={item} /></span>, copy: <span><Mark item={item} /></span> }))} />
      : customers.length > 0 && <ul className={styles.logos}>{customers.map((item) => <li key={item.slug}><Mark item={item} /></li>)}</ul>}
    {certificates.length > 0 && <ul className={styles.logos}>{certificates.map((item) => <li key={item.slug}><Mark item={item} />{item.text && <p>{item.text}</p>}{item.link && <a href={item.link} target="_blank" rel="noreferrer">Check certificate</a>}</li>)}</ul>}
  </div></section>;
}

export function PressWall() {
  const press = useProof("press");
  if (!press.length) return null;
  return <section aria-labelledby="press-title" className={stage.section}><div className={stage.inner}>
    <div className={stage.head}><h2 id="press-title">In <em>the news</em></h2></div>
    <ul className={styles.press}>{press.map((item) => <li key={item.slug}>{item.image && <Mark item={{ ...item, title: item.source || item.title }} />}<h3>{item.title}</h3>{item.link && <a href={item.link} target="_blank" rel="noreferrer">Read on {item.source || "the publisher’s site"}</a>}</li>)}</ul>
  </div></section>;
}

const CHECKS = [
  { Icon: FlaskConical, title: "Test before customers see it", text: "Run a chatbot or AI agent in the playground and read its answers before you publish.", href: "/features/ai-agents", link: "See AI agents" },
  { Icon: Ban, title: "STOP means stop", text: "When someone opts out, campaigns skip that contact from then on.", href: "/features/compliance", link: "See consent tools" },
  { Icon: KeyRound, title: "The right access for each person", text: "Give admins, team leads and agents their own sign-in and permissions.", href: "/features/inbox", link: "See team access" },
  { Icon: ScrollText, title: "A record of changes", text: "Look back at who changed settings, wallets and permissions.", href: "/features/compliance", link: "See the audit log" },
  { Icon: Download, title: "Your contacts stay yours", text: "Export your contact list whenever you need it.", href: "/features/contacts", link: "See contacts" },
];

export function ProofBand() {
  const reviews = useProof("review");
  const has = reviews.length > 0;
  return <section aria-labelledby="proof-title" className={`${stage.dark} ${styles.aurora}`}>
    <div className={styles.glow} aria-hidden="true" />
    <div className={stage.inner}>
      <h2 id="proof-title">{has ? <>What customers say. <em>In their own words.</em></> : <>Don’t take our word for it. <em>Try it yourself.</em></>}</h2>
      <div className={styles.proof}>
        <div className={styles.lead}><ShieldCheck size={34} aria-hidden="true" /><h3>Start on the free plan</h3><p>Look around, invite a teammate and test a chatbot. No card needed.</p><Link href="/pricing">Compare plans<ArrowRight size={16} aria-hidden="true" /></Link></div>
        <ul tabIndex={0} aria-label={has ? "Customer reviews" : "Things you can check"}>{has ? reviews.map((item) => <li key={item.slug}>
          {item.rating && <p className={styles.stars} role="img" aria-label={`${item.rating} out of 5 stars`}>{Array.from({ length: item.rating }, (_, index) => <Star key={index} size={17} fill="currentColor" aria-hidden="true" />)}</p>}
          <blockquote>{item.text}</blockquote><h3>{item.title}</h3>{item.source && <small>{item.source}</small>}{item.link && <a href={item.link} target="_blank" rel="noreferrer">See the original</a>}
        </li>) : CHECKS.map(({ Icon, title, text, href, link }) => <li key={title}><Icon size={24} aria-hidden="true" /><h3>{title}</h3><p>{text}</p><Link href={href}>{link}<ArrowRight size={15} aria-hidden="true" /></Link></li>)}</ul>
      </div>
    </div>
  </section>;
}
