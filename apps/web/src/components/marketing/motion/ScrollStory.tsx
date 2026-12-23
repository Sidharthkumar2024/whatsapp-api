"use client";

// A story told by scrolling: the chat stays in place while the steps move past
// it, and the line beside them fills. On phones each step shows its own chat.
// Every step is in the page, so it also reads without JavaScript.

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import styles from "./motion.module.css";

export type StoryLine = readonly ["in" | "out" | "card", string];
export interface StoryStep { key: string; label: string; title: string; text: string; href?: string; link?: string; icon?: ReactNode; lines: readonly StoryLine[] }

function Chat({ step, name }: { step: StoryStep; name: string }) {
  return <div className={styles.chat}>
    <p className={styles.chatHead}><i aria-hidden="true">{name.slice(0, 1)}</i><span>{name}<small>Sample conversation</small></span></p>
    {step.lines.map(([side, text], index) => <span key={text} data-side={side} style={{ "--i": index } as CSSProperties}>{text}</span>)}
  </div>;
}

export function ScrollStory({ steps, label, business = "Your business" }: { steps: readonly StoryStep[]; label: string; business?: string }) {
  const [active, setActive] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const box = root.getBoundingClientRect();
      const middle = innerHeight * 0.52;
      root.style.setProperty("--done", String(Math.min(1, Math.max(0, (middle - box.top) / box.height))));
      let current = 0;
      Array.from(root.children).forEach((step, index) => { if (step.getBoundingClientRect().top <= middle) current = index; });
      setActive(current);
    };
    const queue = () => { frame ||= requestAnimationFrame(measure); };
    const near = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { measure(); addEventListener("scroll", queue, { passive: true }); addEventListener("resize", queue); }
      else { removeEventListener("scroll", queue); removeEventListener("resize", queue); }
    }, { rootMargin: "20% 0px" });
    near.observe(root);
    return () => { near.disconnect(); cancelAnimationFrame(frame); removeEventListener("scroll", queue); removeEventListener("resize", queue); };
  }, []);
  const go = (index: number) => list.current?.children[index]?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

  return <div className={styles.story} data-still>
    <ol ref={list} aria-label={label} className={styles.steps}>
      {steps.map((step, index) => <li key={step.key} data-active={index === active} data-past={index < active}>
        <p className={styles.stepLabel}><i aria-hidden="true">{step.icon ?? index + 1}</i>{step.label}</p>
        <h3>{step.title}</h3>
        <p>{step.text}</p>
        {step.href && <Link href={step.href}>{step.link}<ArrowRight size={16} aria-hidden="true" /></Link>}
        <div className={styles.inline}><Chat step={step} name={business} /></div>
      </li>)}
    </ol>
    <div className={styles.pinned}>
      <div className={styles.device} aria-hidden="true"><Chat key={active} step={steps[active]} name={business} /></div>
      <div className={styles.dots} role="group" aria-label={`${label}: go to a step`}>
        {steps.map((step, index) => <button key={step.key} type="button" aria-label={step.label} aria-current={index === active ? "step" : undefined} onClick={() => go(index)}><i /></button>)}
      </div>
    </div>
  </div>;
}
