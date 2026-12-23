"use client";

// "One workspace": tools leave the inbox and settle into place as the section
// scrolls past. Plain links in a grid without scripts, on phones, or when the
// visitor prefers less motion.

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import styles from "./motion.module.css";

export interface FanItem { label: string; href: string; icon: ReactNode }

export function FanOut({ items }: { items: readonly FanItem[] }) {
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = scene.current;
    if (!root || !matchMedia("(min-width: 1024px) and (prefers-reduced-motion: no-preference)").matches) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const box = root.getBoundingClientRect();
      root.style.setProperty("--open", String(Math.min(1, Math.max(0, (innerHeight * 0.92 - box.top) / (innerHeight * 0.62)))));
    };
    const queue = () => { frame ||= requestAnimationFrame(measure); };
    measure();
    root.dataset.live = "true";
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    return () => { cancelAnimationFrame(frame); removeEventListener("scroll", queue); removeEventListener("resize", queue); };
  }, []);
  const rows = 3;
  const columns = Math.ceil(items.length / rows);
  return <div ref={scene} className={styles.fan} data-still>
    <div className={styles.hub} aria-hidden="true"><span /><span /><Image src="/brand/nexadly-mark.png" width={64} height={64} alt="" /></div>
    <ul>{items.map(({ label, href, icon }, index) => {
      const column = Math.floor(index / rows);
      const row = index % rows - 1;
      return <li key={label} style={{ "--col": column + 1, "--row": row, "--late": column / columns } as CSSProperties}>
        <Link href={href}><i aria-hidden="true">{icon}</i>{label}</Link>
      </li>;
    })}</ul>
  </div>;
}
