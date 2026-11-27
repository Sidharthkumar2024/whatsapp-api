"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./LandingExperience.module.css";

export function LandingExperience({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = root.current;
    if (!element || !("IntersectionObserver" in window)) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let observer: IntersectionObserver | undefined;

    function observe() {
      observer?.disconnect();
      element!.removeAttribute("data-reveal-ready");
      if (preference.matches) return;
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute("data-in-view", "true");
          observer?.unobserve(entry.target);
        }
      }, { threshold: 0.08 });
      for (const section of element!.querySelectorAll("[data-reveal]")) {
        // Initial content remains visible, including without JavaScript.
        if (section.getBoundingClientRect().top < window.innerHeight) section.setAttribute("data-in-view", "true");
        else observer.observe(section);
      }
      element!.setAttribute("data-reveal-ready", "true");
    }

    observe();
    preference.addEventListener("change", observe);
    return () => { observer?.disconnect(); preference.removeEventListener("change", observe); };
  }, []);

  return <div ref={root} className={styles.page}>{children}</div>;
}
