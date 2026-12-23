"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { FeatureDemo } from "./FeatureDemo";
import styles from "./story.module.css";

/** Plays each feature in turn. Choosing one keeps it on screen. */
export function FeatureExplorer({ items }: { items: ReadonlyArray<{ slug: string; title: string; text: string }> }) {
  const [active, setActive] = useState(0);
  const [held, setHeld] = useState(false);
  const item = items[active];
  return <div className={styles.explorer}>
    <div>
      <FeatureDemo key={item.slug} slug={item.slug} onEnd={held ? undefined : () => setActive((active + 1) % items.length)} />
      <div className={styles.about}><p>{item.text}</p><Link href={`/features/${item.slug}`}>Learn more<ArrowRight size={16} aria-hidden="true" /></Link></div>
    </div>
    <div className={styles.list} role="group" aria-label="Choose a feature to watch">{items.map(({ slug, title }, index) => <button key={slug} type="button" aria-pressed={index === active} onClick={() => { setHeld(true); setActive(index); }}>{title}</button>)}</div>
  </div>;
}
