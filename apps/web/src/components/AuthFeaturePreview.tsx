"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { CalendarDays, MessageCircle, Megaphone, Pause, Play, Sparkles, Users, Workflow } from "lucide-react";
import styles from "./AuthFeaturePreview.module.css";
import { PixelCanvas } from "./marketing/v3/pixel/PixelCanvas";
import { frac, pulse } from "./marketing/v3/pixel/engine";
import type { Painter } from "./marketing/v3/pixel/scenes";

const scenes = [
  { label: "Inbox", title: "One inbox. Clear ownership.", description: "Keep customer conversations, assignments and follow-ups together." },
  { label: "Automation", title: "Build the next step.", description: "Connect messages, conditions and a handoff to your team in one flow." },
  { label: "Ad preparation", title: "Prepare your WhatsApp campaign.", description: "Draft an audience and creative, then review your setup before launch." },
];
const chips = [
  { label: "Shared inbox", icon: MessageCircle }, { label: "Chatbots & flows", icon: Workflow },
  { label: "Social publishing", icon: CalendarDays }, { label: "AI reply suggestions", icon: Sparkles },
  { label: "Team assignments", icon: Users }, { label: "Ad preparation", icon: Megaphone },
];

type Pixel = readonly [number, number];
function block(x: number, y: number, width: number, height: number): Pixel[] {
  return Array.from({ length: width * height }, (_, index) => [x + index % width, y + Math.floor(index / width)] as const);
}
function outline(x: number, y: number, width: number, height: number): Pixel[] {
  return [...block(x, y, width, 1), ...block(x, y + height - 1, width, 1), ...block(x, y + 1, 1, height - 2), ...block(x + width - 1, y + 1, 1, height - 2)];
}
// Original, dependency-free tile illustrations; no competitor images or scripts.
const pixels: Pixel[][] = [
  [...block(3, 12, 1, 9), ...block(20, 12, 1, 9), ...block(3, 20, 18, 1),
    ...block(3, 12, 4, 1), ...block(17, 12, 4, 1), ...block(6, 13, 2, 1), ...block(16, 13, 2, 1),
    ...block(7, 14, 10, 1), ...block(10, 17, 4, 1), ...block(9, 18, 1, 1), ...block(14, 18, 1, 1),
    ...block(6, 3, 5, 3), ...block(7, 6, 2, 1), ...block(15, 7, 5, 3), ...block(16, 10, 2, 1)],
  [...outline(2, 8, 5, 6), ...outline(10, 8, 5, 6), ...outline(18, 2, 5, 6), ...outline(18, 15, 5, 6),
    ...block(7, 10, 3, 1), ...block(15, 10, 2, 1), ...block(16, 5, 1, 13),
    ...block(17, 5, 1, 1), ...block(17, 17, 1, 1), ...block(4, 10, 1, 2), ...block(12, 10, 1, 2)],
  [...outline(4, 3, 17, 18), ...block(5, 7, 15, 1), ...block(6, 5, 2, 1), ...block(9, 5, 1, 1),
    ...block(7, 15, 10, 1), ...block(8, 14, 2, 1), ...block(9, 12, 2, 2), ...block(11, 14, 2, 1),
    ...block(13, 13, 2, 2), ...block(15, 11, 2, 4), ...block(7, 18, 7, 1), ...block(16, 9, 2, 1)],
].map(points => [...new Map(points.map(point => [point.join(":"), point])).values()]);

const painters: Painter[] = pixels.map((points, index) => (grid, time) => {
  for (const [x, y] of points) {
    // Messages arrive independently; flow/post highlights keep each scene alive.
    const bubble = index === 0 && y < 11;
    const offset = bubble ? Math.sin(time * 1.5 + (y < 7 ? 0 : 2)) * 1.4 : 0;
    const tone = bubble ? .45 + .55 * pulse(time, 3.6, y < 7 ? 0 : 1.4) : .95;
    grid.set(x, y + offset, tone);
  }
  if (index === 1) grid.set(7 + frac(time / 3) * 10, 10, -1);
  if (index === 2) grid.line(5, 8 + frac(time / 4) * 11, 19, 8 + frac(time / 4) * 11, -.55);
});

/** Decorative product scenes stay independent of the credential form subtree. */
export function AuthFeaturePreview({ accent }: { accent?: string | null }) {
  const [frame, setFrame] = useState({ current: 0, previous: 0 });
  const scene = frame.current;
  const previousScene = frame.previous;
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(true);
  const [available, setAvailable] = useState(false);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const id = useId();
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const desktop = window.matchMedia("(min-width: 1024px)");
    const update = () => { setReduced(motion.matches); setAvailable(!motion.matches && desktop.matches && document.visibilityState === "visible"); };
    update();
    motion.addEventListener("change", update); desktop.addEventListener("change", update); document.addEventListener("visibilitychange", update);
    return () => { motion.removeEventListener("change", update); desktop.removeEventListener("change", update); document.removeEventListener("visibilitychange", update); };
  }, []);
  const running = available && !paused;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setFrame(current => ({ previous: current.current, current: (current.current + 1) % scenes.length })), 6000);
    return () => window.clearInterval(timer);
  }, [running]);
  function choose(index: number) { setFrame({ current: index, previous: index }); setPaused(true); }
  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "ArrowRight" ? (index + 1) % scenes.length : event.key === "ArrowLeft" ? (index + scenes.length - 1) % scenes.length
      : event.key === "Home" ? 0 : event.key === "End" ? scenes.length - 1 : null;
    if (next === null) return;
    event.preventDefault(); choose(next); tabs.current[next]?.focus();
  }
  const current = scenes[scene];
  const accentColor = accent && /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(accent) ? accent : "#c7ea9f";
  const style = { "--auth-preview-accent": accentColor } as CSSProperties;
  return <section className={styles.preview} style={style} aria-label="Product feature preview" data-running={running}
    onFocusCapture={event => { if (event.target.closest('[role="tabpanel"], [role="tab"]')) {
      setPaused(true); setFrame(current => ({ ...current, previous: current.current }));
    } }}>
    <div className={styles.glows} aria-hidden="true"><span /><span /></div>
    <div className={styles.card}>
      <div className={styles.scene} role="tabpanel" tabIndex={0} id={`${id}-scene`} aria-labelledby={`${id}-tab-${scene}`} aria-live="off">
        <PixelCanvas morph className={styles.pixelArt} testId="auth-pixel-art" scene={current.label} gridSize={24} painter={painters[scene]} running={running} accent={accentColor} />
        <div className={styles.copyStack}>
          {scene !== previousScene && <div key={`out-${scene}`} aria-hidden="true" className={`${styles.copy} ${styles.copyOut}`}><h3>{scenes[previousScene].title}</h3><p>{scenes[previousScene].description}</p></div>}
          <div key={`in-${scene}`} className={`${styles.copy} ${scene !== previousScene ? styles.copyIn : ""}`}><h3>{current.title}</h3><p>{current.description}</p></div>
        </div>
      </div>
      <div className={styles.controls}>
        <div role="tablist" aria-label="Preview scenes">{scenes.map((item, index) => <button key={item.label} ref={element => { tabs.current[index] = element; }} type="button" role="tab"
          id={`${id}-tab-${index}`} aria-controls={`${id}-scene`} aria-selected={scene === index} tabIndex={scene === index ? 0 : -1}
          onKeyDown={event => move(event, index)} onClick={() => choose(index)}>{item.label}</button>)}</div>
        <button type="button" disabled={!available} aria-label={reduced ? "Reduced motion enabled" : paused ? "Resume preview" : "Pause preview"}
          onClick={() => setPaused(value => !value)}>{paused || reduced ? <Play aria-hidden="true" size={13} /> : <Pause aria-hidden="true" size={13} />}{reduced ? "Motion reduced" : paused ? "Resume" : "Pause"}</button>
      </div>
    </div>
    <div className={styles.chipWindow} aria-hidden="true"><div className={styles.chips}>{[...chips, ...chips].map(({ label, icon: Icon }, index) => <span key={`${label}-${index}`}><Icon size={15} />{label}</span>)}</div></div>
  </section>;
}
