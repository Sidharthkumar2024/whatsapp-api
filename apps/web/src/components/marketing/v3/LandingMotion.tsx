"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { PixelCanvas } from "./pixel/PixelCanvas";
import type { Painter } from "./pixel/scenes";
import styles from "./landing.module.css";

type Kind = "calling" | "ads" | "commerce" | "closing";
const LABELS: Record<Kind, string> = {
  calling: "Calling illustration", ads: "Meta ads illustration",
  commerce: "Illustrative catalog", closing: "Closing background",
};
const PRODUCTS = [
  { name: "Olive utility hoodie", image: "/demo/sidhita/olive-utility-hoodie.png" },
  { name: "Charcoal travel hoodie", image: "/demo/sidhita/charcoal-travel-hoodie.png" },
] as const;

// An original microphone and level meter, illustrating supported calling only.
const microphone: Painter = (pixels, time) => {
  pixels.round(20, 3, 8, 15, 0.95, -0.35);
  for (const y of [7, 10, 13]) pixels.line(22, y, 25, y, -0.8);
  pixels.line(17, 13, 17, 19, 0.7); pixels.line(30, 13, 30, 19, 0.7);
  pixels.line(17, 19, 21, 23, 0.7); pixels.line(30, 19, 26, 23, 0.7);
  pixels.line(21, 23, 26, 23, 0.7); pixels.line(24, 23, 24, 27, 0.7);
  pixels.line(20, 27, 28, 27, 0.7);
  for (let column = 0; column < 15; column++) {
    const height = 3 + Math.round((0.5 + Math.sin(time * 2.6 + column * 0.7) * 0.3
      + Math.cos(time * 1.8 - column * 0.35) * 0.2) * (12 - Math.abs(column - 7)));
    for (let row = 0; row < height; row++) pixels.set(3 + column * 3, 43 - row, column > 4 && column < 10 ? -0.95 : 0.7);
  }
  pixels.line(3, 46, 45, 46, 0.18);
};

export function LandingMotion({ kind }: { kind: Kind }) {
  const host = useRef<HTMLDivElement>(null);
  const elapsed = useRef(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [visible, setVisible] = useState(false);
  const [hidden, setHidden] = useState(true);
  const [reduced, setReduced] = useState(true);
  const [product, setProduct] = useState(0);
  const [automatic, setAutomatic] = useState(false);
  const running = visible && !hidden && !reduced && !paused && !hovered;

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const preference = () => setReduced(media.matches);
    const visibility = () => setHidden(document.hidden);
    preference(); visibility();
    media.addEventListener("change", preference);
    document.addEventListener("visibilitychange", visibility);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    if (host.current) observer.observe(host.current);
    return () => {
      observer.disconnect(); media.removeEventListener("change", preference);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  useEffect(() => {
    if (kind !== "commerce" || !running) return;
    let previous = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now(); elapsed.current += now - previous; previous = now;
      if (elapsed.current >= 5000) {
        elapsed.current %= 5000; setAutomatic(true); setProduct(current => (current + 1) % PRODUCTS.length);
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [kind, running]);

  function choose(index: number) {
    setPaused(true); setAutomatic(false);
    if (index !== product) { elapsed.current = 0; setProduct(index); }
  }

  return (
    <div ref={host} role="group" aria-label={LABELS[kind]} data-kind={kind} data-running={running}
      className={styles.motion} onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)}
      onFocusCapture={event => { if (event.target.matches(":focus-visible")) setPaused(true); }}>
      {kind === "calling" && <PixelCanvas painter={microphone} running={running} className={styles.voiceCanvas} testId="landing-microphone" />}
      {kind === "ads" && <div className={styles.metaArt}>
        <svg aria-hidden="true" viewBox="0 0 100 100" className={styles.metaFrame}>
          <rect x="3" y="3" width="94" height="94" stroke="#d4d4d8" strokeWidth="1.4" strokeDasharray="1.3 1.3" fill="none" />
          <rect x="8" y="8" width="84" height="84" stroke="#e4e4e7" strokeWidth="1.4" strokeDasharray="1.3 3.7" fill="none" />
          {["#22c55e", "#0866ff", "#86efac"].map((color, index) => <rect key={color} x="3" y="3" width="94" height="94"
            stroke={color} strokeWidth="1.4" strokeDasharray="9 367" fill="none" className={styles.metaTravel} style={{ animationDelay: `${index * -2.6}s` }} />)}
        </svg>
        <Image src="/integrations/meta.svg" alt="Meta" width={150} height={150} className={styles.metaLogo} />
      </div>}
      {kind === "commerce" && <>
        <div className={styles.productImage}>
          <Image key={product} src={PRODUCTS[product].image} alt={PRODUCTS[product].name} fill sizes="(max-width: 600px) 80vw, 400px" className={`object-contain ${automatic ? styles.productFade : ""}`} />
        </div>
        <div className={styles.productDetails}>
          <div><p className={styles.productTitle}>{PRODUCTS[product].name}</p><p className={styles.productNote}>Illustrative catalog · Sidhita</p></div>
          <div className={styles.productChoices} aria-label="Choose a sample product">
            {PRODUCTS.map((item, index) => <button key={item.name} type="button" aria-label={`Show ${item.name}`}
              aria-pressed={product === index} onClick={() => choose(index)} />)}
          </div>
        </div>
        <div key={product} className={styles.catalogProgress} aria-hidden="true" />
        <div className={styles.catalogPixels} aria-hidden="true" />
      </>}
      {kind === "closing" && <><div className={styles.ctaPixels} aria-hidden="true" /><div className={styles.ctaHalo} aria-hidden="true" /></>}
      {kind !== "closing" && <p className={styles.motionCaption}>{kind === "calling" ? "Supported calling · illustrative levels" : kind === "ads" ? "Ad click to conversation · Meta owns ad spend" : "Sample products, ready to browse"}</p>}
      <button type="button" className={styles.motionControl} aria-label={`${paused ? "Resume" : "Pause"} ${LABELS[kind].toLowerCase()}`}
        aria-pressed={paused} disabled={reduced} onClick={() => setPaused(value => !value)}>
        {paused ? <Play aria-hidden="true" size={12} /> : <Pause aria-hidden="true" size={12} />}
        {reduced ? "Reduced motion" : paused ? "Resume animation" : "Pause animation"}
      </button>
    </div>
  );
}
