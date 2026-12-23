"use client";

import { useEffect, useRef, useState } from "react";
import { Globe2, Users, ArrowUpRight } from "lucide-react";
import styles from "./worldwide.module.css";

function Counter({ value, suffix = "", label, start }: {
  value: string; suffix?: string; label: string; start: boolean;
}) {
  return <div className={styles.stat}>
    <strong>
      <span className="sr-only">{value}{suffix}+</span>
      <span className={styles.number} aria-hidden="true">
        {value.split("").map((digit, i) =>
          <span className={styles.window} key={i}>
            <span className={start ? styles.roll : undefined} style={{ animationDelay: i * 100 + "ms" }}>
              {Array.from({ length: 11 }, (_, j) => <span key={j}>{(Number(digit) + j) % 10}</span>)}
            </span>
          </span>)}
        {suffix}<span className={styles.plus}>+</span>
      </span>
    </strong>
    <span className={styles.label}>{suffix ? <Users size={17}/> : <Globe2 size={17}/>}{label}</span>
  </div>;
}

export function WorldwideReach() {
  const section = useRef<HTMLElement>(null);
  const [start, setStart] = useState(false);
  useEffect(() => {
    if (!section.current || !window.IntersectionObserver || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setStart(true);
      observer.disconnect();
    }, { threshold: 0.35 });
    observer.observe(section.current);
    return () => observer.disconnect();
  }, []);
  return <section ref={section} className={styles.band} aria-label="WhatsApp worldwide reach">
    <div className={styles.inner}>
      <div className={styles.intro}>
        <svg viewBox="0 0 96 96" width="90" height="90" fill="none" stroke="currentColor" aria-hidden="true">
          <g transform="rotate(-22 48 48)">
            <circle cx="48" cy="48" r="36"/>
            <ellipse cx="48" cy="48" rx="18" ry="36"/>
            <ellipse cx="48" cy="48" rx="36" ry="15"/>
            <path d="M12 48H84M48 12V84"/>
            <ellipse cx="48" cy="48" rx="47" ry="10" strokeDasharray="3 3"/>
            <circle cx="91" cy="44" r="4" fill="currentColor"/>
            <circle cx="30" cy="61" r="3" fill="currentColor"/>
          </g>
        </svg>
        <div><h2>WhatsApp worldwide</h2>
          <a href="https://about.fb.com/news/2025/09/introducing-message-translations-whatsapp/" target="_blank" rel="noreferrer">
            Meta · September 2025 <ArrowUpRight size={14} aria-hidden="true"/>
          </a>
        </div>
      </div>
      <Counter value="3" suffix=" billion" label="people use WhatsApp" start={start}/>
      <Counter value="180" label="countries" start={start}/>
    </div>
  </section>;
}
