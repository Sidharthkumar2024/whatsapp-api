"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Pause, Play } from "lucide-react";
import styles from "./landing.module.css";

/** Compositor-only movement; the server renders the feature labels and availability. */
export function FeatureMarquee({ children, itemCount }: { children: ReactNode; itemCount: number }) {
  const root = useRef<HTMLElement>(null);
  const trackId = useId();
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(false);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const visibility = () => setHidden(document.hidden);
    visibility(); document.addEventListener("visibilitychange", visibility);
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting), { threshold: 0 },
    );
    if (observer && root.current) observer.observe(root.current);
    else setVisible(true);
    return () => { observer?.disconnect(); document.removeEventListener("visibilitychange", visibility); };
  }, []);

  return <section ref={root} className={styles.heroRail} aria-label="Product feature highlights" data-feature-marquee>
    <div className={styles.featureRailViewport}>
      <div id={trackId} className={styles.featureRailTrack} data-running={!paused && visible && !hidden}
        style={{ "--feature-rail-duration": `${Math.max(36, itemCount * 3.5)}s` } as CSSProperties}>
        <div className={styles.featureRailGroup}>{children}</div>
        <div className={styles.featureRailGroup} aria-hidden="true" inert data-marquee-copy="duplicate">{children}</div>
      </div>
    </div>
    <button type="button" className={styles.featureRailPause} aria-controls={trackId} aria-pressed={paused}
      aria-label={`${paused ? "Resume" : "Pause"} moving feature list`} onClick={() => setPaused(value => !value)}>
      {paused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}
      <span>{paused ? "Resume" : "Pause"}</span>
    </button>
  </section>;
}
