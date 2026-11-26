"use client";

// Hero illustration (v3): one dot-matrix scene at a time, changing every few
// seconds with a short caption. Only the visible scene draws; visitors who
// prefer reduced motion get the first scene as a still frame.

import { useEffect, useState } from "react";
import { DotMatrix, type DotScene } from "../v2/DotMatrix";
import styles from "./landing.module.css";

export function HeroScenes({ scenes, intervalMs = 5600 }: {
  scenes: ReadonlyArray<{ scene: DotScene; caption: string }>;
  intervalMs?: number;
}) {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (scenes.length < 2) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => setIndex((i) => (i + 1) % scenes.length), intervalMs);
    return () => window.clearInterval(id);
  }, [scenes.length, intervalMs]);

  const current = scenes[index] ?? scenes[0];
  return (
    <figure className="mx-auto w-full max-w-[460px]">
      <div className="relative aspect-square w-full">
        {scenes.map((item, i) => (
          <div key={item.scene} className={styles.scene} data-active={i === index}>
            {i === index && <DotMatrix scene={item.scene} cols={28} rows={28} tone="duo" />}
          </div>
        ))}
      </div>
      <figcaption className="mt-5 text-center text-xs font-semibold tracking-wide text-white/45">{current?.caption}</figcaption>
    </figure>
  );
}
