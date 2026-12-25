"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import styles from "./rollingFact.module.css";

const TURNS = 2;
const STRIP = Array.from({ length: (TURNS + 1) * 10 }, (_, index) => index % 10);
const ROLL_MS = 2400;

/**
 * A figure whose digits roll into place like a counter each time it scrolls into
 * view, and again when pointed at. Without JavaScript or with reduced motion the
 * final figure is simply shown.
 */
export function RollingFact({ value, label }: { value: string; label: string }) {
  const card = useRef<HTMLDivElement>(null);
  const startedAt = useRef(0);
  const [state, setState] = useState<{ phase: "still" | "ready" | "rolling"; run: number }>({ phase: "still", run: 0 });

  function roll() {
    startedAt.current = Date.now();
    setState((current) => ({ phase: "rolling", run: current.run + 1 }));
  }

  useEffect(() => {
    const element = card.current;
    if (!element || !("IntersectionObserver" in window)) return;
    let waiting = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      if (!entry.isIntersecting) {
        waiting = true;
        setState((current) => ({ ...current, phase: "ready" }));
      } else if (waiting && entry.intersectionRatio >= 0.5) {
        waiting = false;
        roll();
      }
    }, { threshold: [0, 0.5] });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  let digits = 0;
  return (
    <div ref={card} onPointerEnter={() => { if (state.phase !== "ready" && Date.now() - startedAt.current > ROLL_MS) roll(); }}>
      <dt>{label}</dt>
      <dd>
        <span className="sr-only">{value}</span>
        <span key={state.run} className={styles.number} data-phase={state.phase} aria-hidden="true">
          {[...value].map((character, index) => /\d/.test(character)
            ? <span key={index} className={styles.digit}>
                <span className={styles.strip} style={{ "--stop": TURNS * 10 + Number(character), "--order": digits++ } as CSSProperties}>
                  {STRIP.map((digit, position) => <span key={position}>{digit}</span>)}
                </span>
              </span>
            : <span key={index}>{character}</span>)}
        </span>
      </dd>
    </div>
  );
}
