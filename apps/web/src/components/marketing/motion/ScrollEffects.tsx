"use client";

// Scroll effects for every public page: a reading-progress line, and headings,
// cards and pictures that rise in as they first enter the screen. Content is
// never hidden ahead of time, so nothing is lost if scripts fail, on print or
// when a link jumps down the page.

import { useEffect } from "react";
import styles from "./motion.module.css";

const TARGETS = "main section h2, main section h2 + p, main section li, main section article, main section figure, main section details, main section dl > div, main [data-rise]";
const SKIP = "[data-still], [role=tabpanel], [role=group], nav, form, header";

export function ScrollEffects() {
  useEffect(() => {
    if (!window.IntersectionObserver || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new WeakSet<Element>();
    const watch = new IntersectionObserver((entries) => {
      let order = 0;
      for (const { isIntersecting, target, boundingClientRect: box } of entries) {
        if (!isIntersecting) continue;
        watch.unobserve(target);
        // Only what arrives from below; not what a jump or scroll up reveals.
        if (box.top < innerHeight * 0.55 || !(target instanceof HTMLElement)) continue;
        target.animate(
          [{ opacity: 0, translate: "0 26px" }, { opacity: 1, translate: "0 0" }],
          { duration: 620, delay: Math.min(order++, 5) * 70, easing: "cubic-bezier(.2,.7,.2,1)", fill: "backwards" },
        );
      }
    }, { rootMargin: "0px 0px -4% 0px" });
    const collect = () => {
      for (const element of document.querySelectorAll(TARGETS)) {
        if (seen.has(element)) continue;
        seen.add(element);
        // One movement per block: a card moves, not each line inside it.
        if (element.closest(SKIP) || element.parentElement?.closest("li, article, figure, details, [data-rise]")) continue;
        if (element.getBoundingClientRect().top > innerHeight) watch.observe(element);
      }
    };
    collect();
    // Long pages arrive in pieces.
    let queued = 0;
    const added = new MutationObserver(() => { cancelAnimationFrame(queued); queued = requestAnimationFrame(collect); });
    added.observe(document.body, { childList: true, subtree: true });
    const stop = window.setTimeout(() => added.disconnect(), 8000);
    return () => { watch.disconnect(); added.disconnect(); cancelAnimationFrame(queued); clearTimeout(stop); };
  }, []);
  return <div className={styles.progress} aria-hidden="true" />;
}
