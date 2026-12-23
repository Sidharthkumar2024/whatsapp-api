"use client";

import { useEffect } from "react";

/**
 * Opens a link such as /#pricing at its section. Large pages arrive in hidden
 * pieces, so the browser can look for the section before it is on screen and
 * stay at the top. Stops as soon as the visitor scrolls or the page has moved.
 */
export function HashTarget() {
  useEffect(() => {
    let id = "";
    try { id = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
    if (!id) return;
    const until = Date.now() + 4000;
    const events = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    const stop = () => {
      window.clearInterval(timer);
      events.forEach((name) => window.removeEventListener(name, stop));
    };
    const timer = window.setInterval(() => {
      if (window.scrollY > 0 || Date.now() > until) return stop();
      const target = document.getElementById(id);
      if (!target || target.getClientRects().length === 0) return;
      target.scrollIntoView();
      stop();
    }, 60);
    events.forEach((name) => window.addEventListener(name, stop, { passive: true }));
    return stop;
  }, []);
  return null;
}
