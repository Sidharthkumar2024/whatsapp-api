"use client";

// Faint icon wallpaper for dark bands. A soft light drifts across it and
// follows the pointer. Decorative only: hidden from assistive technology.

import { Bell, CalendarCheck, Camera, CheckCheck, Heart, MessageCircle, Mic, Package, Phone, Send, Tag, Zap } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import styles from "./iconField.module.css";

const ICONS = [MessageCircle, Zap, Bell, Heart, Phone, Send, CheckCheck, Camera, Package, Mic, Tag, CalendarCheck];
const COLOURS = ["#4ade80", "#d9f99d", "#5eead4", "#86efac"];
const COLUMNS = 8;
const ROWS = 6;
const CELL = 40;

function Wallpaper({ id, lit }: { id: string; lit?: boolean }) {
  return <svg className={lit ? styles.lit : styles.base} width="100%" height="100%">
    <defs><pattern id={id} width={COLUMNS * CELL} height={ROWS * CELL} patternUnits="userSpaceOnUse">
      {Array.from({ length: COLUMNS * ROWS }, (_, index) => {
        const row = Math.floor(index / COLUMNS);
        const Icon = ICONS[(index * 5 + row * 3) % ICONS.length];
        return <Icon key={index} x={(index % COLUMNS) * CELL + 12} y={row * CELL + 12} width={16} height={16} strokeWidth={1.7} color={lit ? COLOURS[(index + row) % COLOURS.length] : "#4ade80"} />;
      })}
    </pattern></defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} />
  </svg>;
}

export function IconField() {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const field = ref.current;
    const band = field?.parentElement;
    if (!field || !band || !window.matchMedia("(hover: hover) and (prefers-reduced-motion: no-preference)").matches) return;
    const move = (event: PointerEvent) => {
      const box = field.getBoundingClientRect();
      field.style.setProperty("--x", `${event.clientX - box.left}px`);
      field.style.setProperty("--y", `${event.clientY - box.top}px`);
      field.dataset.follow = "true";
    };
    const leave = () => { delete field.dataset.follow; field.style.removeProperty("--x"); field.style.removeProperty("--y"); };
    // Run the drift only while the band is on screen.
    const watch = new IntersectionObserver(([entry]) => { field.dataset.offscreen = String(!entry.isIntersecting); });
    watch.observe(field);
    band.addEventListener("pointermove", move, { passive: true });
    band.addEventListener("pointerleave", leave);
    return () => { watch.disconnect(); band.removeEventListener("pointermove", move); band.removeEventListener("pointerleave", leave); };
  }, []);
  return <div ref={ref} className={styles.field} aria-hidden="true"><Wallpaper id={`${id}a`} /><Wallpaper id={`${id}b`} lit /></div>;
}
