"use client";

// Product film cover: a sample workspace that tilts upright as it scrolls in.
import Image from "next/image";
import { Bot, CalendarCheck, Inbox, Megaphone, Sparkles, Users, Workflow } from "lucide-react";
import { useEffect, useRef } from "react";
import { ProductFilmButton } from "../experience/ProductFilmButton";
import styles from "./showcase.module.css";
import { TOUR_LENGTH } from "./tourChapters";

const CHATS = [["Asha", "Is the olive one in stock?", "2m"], ["Rohan", "Payment done", "6m"], ["Meera", "Can I come at 5?", "11m"], ["Dev", "Thank you!", "18m"]];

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
    <div className={styles.filmTitle}><h2 id="film-title"><em>Nexadly</em> at work</h2><p>The full tour: inbox, chatbot, AI, campaigns, orders and bookings.</p><ProductFilmButton label={`Watch the full tour · ${TOUR_LENGTH}`} /></div>
    <div className={styles.desk} aria-hidden="true">
      <div className={styles.board}>
        <div className={styles.rail}><Image src="/brand/nexadly-mark.png" width={26} height={26} alt="" />{[Inbox, Users, Megaphone, Workflow, Bot].map((Icon, index) => <i key={index}><Icon size={17} /></i>)}</div>
        <div className={styles.boardMain}><p><b>Today</b><small>Sample workspace</small></p>
          <div className={styles.tiles}>{[["Open chats", "24"], ["Bookings", "9"], ["Orders", "16"], ["Reply time", "4 min"]].map(([label, value]) => <div key={label}><small>{label}</small><b>{value}</b></div>)}</div>
          <div className={styles.boardSplit}><div>{CHATS.map(([name, text, time]) => <p key={name}><i>{name[0]}</i><span><b>{name}</b>{text}</span><small>{time}</small></p>)}</div>
            <div className={styles.bars}><small>Messages this week</small><div>{[38, 62, 48, 76, 58, 92, 70].map((height, index) => <i key={index} style={{ height: `${height}%` }} />)}</div></div></div></div>
      </div>
      <div className={styles.floatA}><Sparkles size={18} />AI draft ready to review</div>
      <div className={styles.floatB}><CalendarCheck size={18} />Friday, 4:30 pm booked</div>
      <div className={styles.floatC}><b>Winter offer</b><p>The olive hoodie is back in your size.</p><span>See details</span></div>
    </div>
  </div>;
}
