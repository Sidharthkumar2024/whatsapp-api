"use client";

// A self-playing product story: the pointer types, clicks and confirms, and
// the result reaches a sample phone. The server renders the finished state, so
// it also reads well without JavaScript or with reduced motion.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, MousePointer2, Pause, Play } from "lucide-react";
import { PRODUCT_NAME } from "../../../lib/brand";
import { DEMO_SCENES } from "./demoScenes";
import styles from "./demo.module.css";

// 0 rest, 1 typing, 2 first click and loading, 3 result, 4 confirm click, 5 done.
const LAST = 5;
const STEP_START = [0, 3, 4] as const;
const useLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;
const stageTime = (stage: number, typed: string) => [700, typed.length * 45 + 900, 1300, 2300, 1100, 4200][stage];

export function FeatureDemo({ slug = "inbox", compact = false, still, onEnd }: { slug?: string; compact?: boolean; still?: number; onEnd?: () => void }) {
  const scene = DEMO_SCENES[slug] ?? DEMO_SCENES.inbox;
  const frame = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState(still ?? LAST);
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(false);
  const [letters, setLetters] = useState(scene.typed.length);
  const [pointer, setPointer] = useState({ x: 0, y: 0 });
  const end = useRef(onEnd);
  useEffect(() => { end.current = onEnd; });

  useEffect(() => {
    if (still !== undefined || matchMedia("(prefers-reduced-motion: reduce)").matches || !window.IntersectionObserver) return;
    setStage(0); setPlaying(true);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.3 });
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, [slug, still]);

  const running = playing && visible;
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(() => {
      if (stage < LAST) setStage(stage + 1);
      else if (end.current) end.current();
      else setStage(0);
    }, stageTime(stage, scene.typed));
    return () => window.clearTimeout(timer);
  }, [running, stage, scene.typed]);

  useEffect(() => {
    if (stage === 0) { setLetters(0); return; }
    if (stage !== 1 || !running) { setLetters(scene.typed.length); return; }
    setLetters(0);
    let count = 0;
    const timer = window.setInterval(() => { count += 1; setLetters(count); if (count >= scene.typed.length) window.clearInterval(timer); }, 45);
    return () => window.clearInterval(timer);
  }, [stage, running, scene.typed]);

  useLayout(() => {
    const box = frame.current;
    const target = box?.querySelector<HTMLElement>(`[data-point="${stage <= 1 ? "field" : stage === 2 ? "button" : "confirm"}"]`);
    if (!box || !target) return;
    const place = () => {
      const a = box.getBoundingClientRect(), b = target.getBoundingClientRect();
      setPointer({ x: b.left - a.left + Math.min(b.width * 0.6, 150), y: b.top - a.top + b.height * 0.55 });
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(box);
    return () => watch.disconnect();
  }, [stage, slug]);

  const show = (at: number) => { setPlaying(false); setStage(at); };
  const step = stage >= 4 ? 2 : stage >= 3 ? 1 : 0;
  const ready = stage >= 3;
  const done = stage === LAST;
  const wait = STEP_START.map((start, index) => Array.from({ length: (STEP_START[index + 1] ?? LAST + 1) - start }, (_, at) => stageTime(start + at, scene.typed)).reduce((a, b) => a + b, 0));

  return <div className={`${styles.demo} ${compact ? styles.compact : ""}`} role="group" aria-label={`${scene.title} sample workspace`}>
    <div ref={frame} className={styles.window} aria-hidden="true" data-stage={stage}>
      <div className={styles.bar}><i /><i /><i /><span>{PRODUCT_NAME} · sample data</span></div>
      <div className={styles.body}>
        <div className={styles.rail}>{Array.from({ length: 5 }, (_, index) => <i key={index} data-on={index === 1 || undefined} />)}</div>
        <div className={styles.work}>
          <b className={styles.title}>{scene.title}</b>
          <span className={styles.label}>{scene.field}</span>
          <div className={styles.entry}>
            <span data-point="field" className={styles.field} data-focus={stage === 1 || undefined}>{scene.typed.slice(0, letters)}{stage === 1 && <em />}</span>
            <span data-point="button" className={styles.button} data-press={stage === 2 || undefined}>{scene.button}</span>
          </div>
          <div className={`${styles.result} ${styles[scene.kind]}`} data-loading={!ready || undefined}>
            {scene.items.map(([name, value], index) => <div key={name} data-chosen={(scene.kind === "slots" && stage >= 4 && scene.confirm.includes(name)) || undefined} data-busy={value === "Booked" || undefined} style={{ "--i": index, "--v": `${Number.parseInt(value, 10) || 0}%` } as React.CSSProperties}>
              {scene.kind === "bars" ? <><span><i /></span><small>{name}</small><b>{value}%</b></> : <><small>{name}</small><b>{value}</b></>}
            </div>)}
          </div>
          <div className={styles.finish}>
            <span data-point="confirm" className={styles.confirm} data-press={stage === 4 || undefined} data-off={!ready || undefined}>{scene.confirm}</span>
            <span className={styles.toast} data-on={done || undefined}><Check size={15} />{scene.done}</span>
          </div>
        </div>
        <div className={styles.phone} data-idle={(still !== undefined && !done) || undefined}>
          <b>{done ? "WhatsApp" : "Customer’s phone"}</b>
          {!done && <><span /><span /></>}
          {done && scene.chat.map(([side, text], index) => <p key={text} data-side={side} style={{ "--i": index } as React.CSSProperties}>{text}</p>)}
        </div>
      </div>
      {still === undefined && <span className={styles.pointer} data-show={(playing && !done) || undefined} style={{ transform: `translate(${pointer.x}px, ${pointer.y}px)` }}>
        {(stage === 2 || stage === 4) && <i key={stage} />}<MousePointer2 size={24} />
      </span>}
    </div>
    {still === undefined && <div className={styles.controls}>
      <ol>{scene.steps.map(([title], index) => <li key={title}><button type="button" aria-current={index === step ? "step" : undefined} onClick={() => show(index === 0 ? 1 : index === 1 ? 3 : LAST)}>
        {title}<span className={styles.track} aria-hidden="true"><i key={`${step}-${running}`} data-run={(running && index === step) || undefined} style={{ animationDuration: `${wait[index]}ms` }} /></span>
      </button></li>)}</ol>
      <button type="button" className={styles.pause} onClick={() => setPlaying((on) => !on)} aria-label={playing ? `Pause the ${scene.title} demo` : `Play the ${scene.title} demo`}>{playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}</button>
    </div>}
    <p className="sr-only">{`Example: ${scene.steps.map(([title, text]) => `${title}. ${text}`).join(" ")}`}</p>
  </div>;
}

