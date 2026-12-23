"use client";

// Product film cover: a picture of the real inbox that tilts upright as it scrolls in.
import Image from "next/image";
import { CalendarCheck, Sparkles } from "lucide-react";
import { useEffect, useRef } from "react";
import { ProductFilmButton } from "../experience/ProductFilmButton";
import styles from "./showcase.module.css";
import { TOUR_LENGTH } from "./tourChapters";

export function FilmStage() {
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = scene.current;
    if (!root || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const measure = () => { frame = 0; const box = root.getBoundingClientRect(); root.style.setProperty("--rise", String(Math.min(1, Math.max(0, (innerHeight - box.top) / innerHeight)))); };
    const queue = () => { frame ||= requestAnimationFrame(measure); };
    measure();
    addEventListener("scroll", queue, { passive: true }); addEventListener("resize", queue);
    return () => { cancelAnimationFrame(frame); removeEventListener("scroll", queue); removeEventListener("resize", queue); };
  }, []);
  return <div ref={scene} className={styles.film}>
    <div className={styles.filmTitle}><h2 id="film-title"><em>Nexadly</em> at work</h2><p>The real product, signed in: inbox, chatbot, AI, campaigns, orders and bookings.</p><ProductFilmButton label={`Watch the full tour · ${TOUR_LENGTH}`} /></div>
    <div className={styles.desk} aria-hidden="true">
      <div className={styles.board}><Image src="/demos/nexadly-workspace.jpg" width={1920} height={1080} sizes="(max-width: 1100px) 100vw, 1100px" alt="" /></div>
      <div className={styles.floatA}><Sparkles size={18} />AI draft ready to review</div>
      <div className={styles.floatB}><CalendarCheck size={18} />Friday, 4:30 pm booked</div>
      <div className={styles.floatC}><b>Winter offer</b><p>The olive hoodie is back in your size.</p><span>See details</span></div>
    </div>
  </div>;
}
