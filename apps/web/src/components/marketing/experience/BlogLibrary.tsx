"use client";

import Link from "next/link";
import { ArrowRight, BookOpen, CalendarCheck, FileText, MessagesSquare, Search, ShieldCheck, ShoppingBag, Sparkles, Workflow, type LucideIcon } from "lucide-react";
import { useState } from "react";
import type { Article } from "../../../content/articles";
import styles from "../pages/library.module.css";

const ICONS: ReadonlyArray<readonly [RegExp, LucideIcon]> = [[/template|campaign|developer|copy|writing/i, FileText], [/shop|commerce|store|order/i, ShoppingBag], [/consent|complian|quality|trust|meta/i, ShieldCheck], [/book|appointment|form|salon|restaurant/i, CalendarCheck], [/\bai\b|agent/i, Sparkles], [/automat|chatbot|flow/i, Workflow], [/support|inbox|team|service/i, MessagesSquare]];
const iconFor = ({ category, title }: Article) => ICONS.find(([test]) => test.test(category))?.[1] ?? ICONS.find(([test]) => test.test(title))?.[1] ?? BookOpen;
const minutes = (article: Article) => Math.max(2, Math.ceil(article.sections.flatMap(({ paragraphs }) => paragraphs).join(" ").split(/\s+/).length / 200));

export function BlogLibrary({ articles }: { articles: Article[] }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const topics = [...new Set(articles.map((article) => article.category))];
  const words = query.trim().toLowerCase();
  const found = articles.filter((article) => (!category || article.category === category) && `${article.title} ${article.summary} ${article.category}`.toLowerCase().includes(words));
  return <>
    <div className={styles.find}><label><Search size={18} aria-hidden="true" /><span className="sr-only">Search the journal</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Templates, Shopify, bookings…" /></label>
      <p role="status">{found.length} original {found.length === 1 ? "guide" : "guides"}</p></div>
    <div role="group" aria-label="Topic" className={styles.topics}>{["", ...topics].map((topic) => <button key={topic} type="button" aria-pressed={category === topic} onClick={() => setCategory(topic)}>{topic || "All topics"}</button>)}</div>
    <div className={styles.stories} data-lead={!words && !category ? true : undefined}>{found.map((article) => {
      const Icon = iconFor(article);
      return <article key={article.slug} data-tint={topics.indexOf(article.category) % 4}>
        <div className={styles.cover} aria-hidden="true"><i><Icon size={30} /></i><b /><b /><b /></div>
        <div><p><span>{article.category}</span>{minutes(article)} min read</p><h3><Link href={`/blog/${article.slug}`}>{article.title}</Link></h3><p>{article.summary}</p><em>Read the guide<ArrowRight size={16} aria-hidden="true" /></em></div>
      </article>;
    })}</div>
    {!found.length && <p className={styles.empty}>No guides match that search. Try another topic or clear the filters.</p>}
  </>;
}
