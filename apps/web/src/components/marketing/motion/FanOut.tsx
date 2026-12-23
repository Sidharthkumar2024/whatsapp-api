"use client";

// "One inbox": tools spread out of a speaking chat bubble as the section scrolls
// in, and the bubble turns towards the mouse. Without scripts, or for visitors
// who prefer less motion, the same links are simply in place.

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import styles from "./fan.module.css";

export interface FanItem { label: string; href: string; icon: ReactNode }

/** Cards in each column, and the gap between them as a share of the height. */
const COLUMNS = [[2, 40], [3, 29], [4, 23], [5, 19.5]] as const;
const PLACES = COLUMNS.flatMap(([count, gap], column) => Array.from({ length: count }, (_, row) => ({ column, top: 50 + (row - (count - 1) / 2) * gap })));
const BUBBLE = "M22 128 Q22 106 42 98 L322 12 Q346 5 355 30 Q380 118 374 246 Q371 280 338 278 L176 262 L170 344 L98 256 L46 252 Q22 250 22 226 Z";

export function FanOut({ items }: { items: readonly FanItem[] }) {
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = scene.current;
    if (!root || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const top = root.getBoundingClientRect().top;
      root.style.setProperty("--open", String(Math.min(1, Math.max(0, (innerHeight * 0.92 - top) / (innerHeight * 0.55)))));
    };
    const queue = () => { frame ||= requestAnimationFrame(measure); };
    const aim = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const box = root.getBoundingClientRect();
      root.style.setProperty("--aim-x", ((event.clientX - box.left) / box.width * 2 - 1).toFixed(3));
      root.style.setProperty("--aim-y", ((event.clientY - box.top) / box.height * 2 - 1).toFixed(3));
    };
    const rest = () => { root.style.setProperty("--aim-x", "0"); root.style.setProperty("--aim-y", "0"); };
    // On phones the cards are a plain grid, and each one rises as it is reached.
    const seen = new IntersectionObserver((entries) => entries.forEach(({ target, isIntersecting }) => {
      if (!isIntersecting) return;
      (target as HTMLElement).dataset.seen = "true";
      seen.unobserve(target);
    }), { rootMargin: "0px 0px -6% 0px" });
    root.querySelectorAll("li").forEach((card) => seen.observe(card));
    measure();
    root.dataset.live = "true";
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    root.addEventListener("pointermove", aim);
    root.addEventListener("pointerleave", rest);
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
      removeEventListener("scroll", queue);
      removeEventListener("resize", queue);
      root.removeEventListener("pointermove", aim);
      root.removeEventListener("pointerleave", rest);
    };
  }, []);
  return <div ref={scene} className={styles.fan} data-still>
    <div className={styles.speaker} aria-hidden="true">
      <div className={styles.bubble}>
        <svg viewBox="0 0 396 372"><path d={BUBBLE} transform="translate(0 20)" fill="#0b3d2a" /><path d={BUBBLE} fill="url(#fan-face)" /><defs><linearGradient id="fan-face" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#34c26f" /><stop offset="1" stopColor="#15803d" /></linearGradient></defs></svg>
        <span><Image src="/brand/nexadly-mark.png" width={84} height={84} alt="" /></span>
      </div>
      <svg className={styles.rays} viewBox="0 0 110 300"><path d="M14 70 78 12q12-8 17 6l5 20q2 12-10 15L22 84q-14 2-8-14Z" /><path d="M20 142l70-12q12-1 13 11v18q-1 12-13 11l-70-12q-10-8 0-16Z" /><path d="M22 216l68 31q12 4 10 15l-5 20q-5 14-17 6L14 230q-6-16 8-14Z" /></svg>
    </div>
    <div className={styles.field}><ul>{items.map(({ label, href, icon }, index) => {
      const { column, top } = PLACES[index % PLACES.length];
      return <li key={label} style={{ "--column": column, "--top": `${top}%`, "--turn": index % 2 } as CSSProperties}><Link href={href}><i aria-hidden="true">{icon}</i>{label}</Link></li>;
    })}</ul></div>
  </div>;
}
