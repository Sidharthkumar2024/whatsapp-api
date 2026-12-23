"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Search } from "lucide-react";
import styles from "../pages/library.module.css";

interface Item { slug: string; name: string; short: string; templates: number; icon: ReactNode; chat: ReadonlyArray<{ from: "customer" | "business"; text: string }> }

export function IndustryDirectory({ items }: { items: Item[] }) {
  const [query, setQuery] = useState("");
  const found = items.filter((item) => `${item.name} ${item.short}`.toLowerCase().includes(query.toLowerCase().trim()));
  return <div className="mx-auto max-w-[1160px]">
    <div className={styles.find}><label><Search size={18} aria-hidden="true" /><span className="sr-only">Search industries</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find your industry or workflow" type="search" /></label>
      <p role="status">{found.length} {found.length === 1 ? "industry" : "industries"} to explore</p></div>
    <ul className={styles.trades}>
      {found.map(({ slug, name, short, templates, icon, chat }) => <li key={slug}><Link href={`/industries/${slug}`}>
        <span className={styles.tradeTop}><i>{icon}</i><ArrowRight size={18} aria-hidden="true" /></span><h2>{name}</h2><p>{short}</p>
        <span className={styles.lines} aria-hidden="true">{chat.map(({ from, text }) => <span key={text} data-side={from}>{text}</span>)}</span>
        <small>{templates} editable template starters</small>
      </Link></li>)}
      <li className={styles.other}><div><h2>{found.length ? "Another kind of business?" : "No matching industry yet."}</h2><p>The same inbox, chatbot and reminders work for any trade.</p>
        {found.length ? <Link href="/contact-us">Tell us what you need<ArrowRight size={17} aria-hidden="true" /></Link> : <button type="button" onClick={() => setQuery("")}>Show all industries</button>}</div></li>
    </ul>
  </div>;
}
