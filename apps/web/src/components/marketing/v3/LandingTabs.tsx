"use client";

// Two tabbed sections: the customer's journey in one chat, and the tools by
// stage. Every panel is rendered, so the copy is there without JavaScript.

import Link from "next/link";
import { ArrowRight, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import styles from "./stage.module.css";

const TURN = 6000;

export type TabItem = { key: string; group?: string; label: string; title: string; text: string; href: string; link: string; icon: ReactNode; lines: ReadonlyArray<readonly ["in" | "out" | "card", string]> };
export type { LucideIcon };

export function LandingTabs({ items, label, tall = false }: { items: readonly TabItem[]; label: string; tall?: boolean }) {
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  // Moves on by itself while on screen, until someone points at it or uses it.
  const touched = useRef(false);
  const stop = () => { touched.current = true; setPlaying(false); };
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !box.current) return;
    const observer = new IntersectionObserver(([entry]) => setPlaying(entry.isIntersecting && !touched.current), { threshold: 0.5 });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setActive((active + 1) % items.length), TURN);
    return () => window.clearTimeout(timer);
  }, [playing, active, items.length]);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = items.length - 1;
    const next = { ArrowRight: active === last ? 0 : active + 1, ArrowDown: active === last ? 0 : active + 1, ArrowLeft: active ? active - 1 : last, ArrowUp: active ? active - 1 : last, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault(); stop(); setActive(next); document.getElementById(`${id}-tab-${next}`)?.focus();
  };
  return <div ref={box} onPointerEnter={stop} onFocus={stop} className={tall ? styles.journey : styles.stages}>
    <div role="tablist" aria-label={label} aria-orientation={tall ? "vertical" : "horizontal"} onKeyDown={move} className={styles.tabs}>
      {items.map((item, index) => <button key={item.key} type="button" role="tab" id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`} aria-selected={index === active} tabIndex={index === active ? 0 : -1} onClick={() => { stop(); setActive(index); }}>
        {item.group && <small>{item.group}</small>}<span>{item.icon}{item.label}</span>
        {playing && index === active && <i className={styles.fill} style={{ animationDuration: `${TURN}ms` }} aria-hidden="true" />}
      </button>)}
    </div>
    {items.map((item, index) => <div key={item.key} role="tabpanel" id={`${id}-panel-${index}`} aria-labelledby={`${id}-tab-${index}`} hidden={index !== active} className={styles.panel}>
      <div><h3>{item.title}</h3><p>{item.text}</p><Link href={item.href}>{item.link}<ArrowRight size={16} aria-hidden="true" /></Link></div>
      <div className={styles.phone}><p>Sample conversation</p>{item.lines.map(([side, text], at) => <span key={text} data-side={side} style={{ "--i": at } as CSSProperties}>{text}</span>)}</div>
    </div>)}
  </div>;
}
