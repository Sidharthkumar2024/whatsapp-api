"use client";

// Connections circling the inbox. Every badge opens its setup page. One clock
// moves all of them, so they stay evenly spaced at every screen size. They wait
// while someone points at or tabs into them, and while they are off screen.
import Image from "next/image";
import Link from "next/link";
import { Building2, FileInput, Pause, Play, Plug, Store, type LucideIcon } from "lucide-react";
import { useEffect, useRef, type CSSProperties } from "react";
import { INTEGRATION_PAGES, integrationLogo } from "../../../content/integrationPages";
import styles from "./showcase.module.css";
import { useTurns } from "./useTurns";

const ICONS: Record<string, LucideIcon> = { "property-portals": Building2, indiamart: Store, "website-forms": FileInput };
const RINGS = [
  { reach: .345, seconds: 80, items: INTEGRATION_PAGES.slice(0, 3) },
  { reach: .67, seconds: -110, items: INTEGRATION_PAGES.slice(3, 9) },
  { reach: 1, seconds: 140, items: INTEGRATION_PAGES.slice(9) },
];
const BADGES = RINGS.flatMap(({ reach, seconds, items }, ring) => items.map((item, index) => ({ item, reach, seconds, angle: Math.PI * 2 * index / items.length + ring * .44 })));
const place = (angle: number) => [Math.cos(angle).toFixed(4), Math.sin(angle).toFixed(4)];

export function IntegrationGalaxy() {
  const { box, playing, canPlay, wanted, toggle } = useTurns(1, 60_000);
  const list = useRef<HTMLUListElement>(null);
  const clock = useRef(0);
  useEffect(() => {
    const root = box.current;
    if (!playing || !root || !list.current) return;
    const cards = [...list.current.children] as HTMLElement[];
    let pointed = false, last = performance.now(), frame = 0;
    const enter = (event: PointerEvent) => { pointed = event.pointerType === "mouse"; };
    const leave = () => { pointed = false; };
    const step = (time: number) => {
      // A long gap means the tab was hidden; carry on from the same place.
      const gap = Math.min(50, time - last);
      last = time;
      if (!pointed && !root.querySelector("a:focus-visible")) {
        clock.current += gap / 1000;
        BADGES.forEach(({ angle, seconds }, index) => {
          const [x, y] = place(angle + Math.PI * 2 * clock.current / seconds);
          cards[index].style.setProperty("--across", x);
          cards[index].style.setProperty("--down", y);
        });
      }
      frame = requestAnimationFrame(step);
    };
    root.addEventListener("pointerenter", enter);
    root.addEventListener("pointerleave", leave);
    frame = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(frame); root.removeEventListener("pointerenter", enter); root.removeEventListener("pointerleave", leave); };
  }, [box, playing]);
  return <div className={styles.galaxyWrap}>
    <div ref={box} className={styles.galaxy}>
      {RINGS.map(({ reach }) => <div key={reach} className={styles.ring} aria-hidden="true" style={{ "--reach": reach } as CSSProperties} />)}
      <ul ref={list}>{BADGES.map(({ item, reach, angle }) => {
        const logo = integrationLogo(item);
        const Icon = ICONS[item.slug] ?? Plug;
        const [x, y] = place(angle);
        return <li key={item.slug} style={{ "--reach": reach, "--across": x, "--down": y } as CSSProperties}>
          <Link href={`/integration-library/${item.slug}`} aria-label={item.name}>{logo ? <Image src={logo} width={32} height={32} alt="" /> : <Icon aria-hidden="true" />}<span aria-hidden="true">{item.name}</span></Link>
        </li>;
      })}</ul>
      <div className={styles.core}><Image src="/brand/nexadly-mark.png" width={48} height={48} alt="" /><span>Nexadly</span></div>
    </div>
    {canPlay && <button type="button" className={styles.pause} onClick={toggle} aria-label={wanted ? "Pause the moving tools" : "Move the tools"}>{wanted ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}</button>}
  </div>;
}
