"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import {
  Bell, Bot, CalendarCheck, Check, FileText, Headphones, Megaphone, PackageCheck, Pause, Play, Send, Star, Users,
  type LucideIcon,
} from "lucide-react";
import { BrandIcon } from "../marketing/v3/brandIcons";
import styles from "./authStory.module.css";

export interface AuthStoryBrand { name: string; accent?: string | null }
type Slide = { title: string; text: string };

/** Places a piece on the drawing. Numbers are percent of its width and height. */
const at = (left: number, top: number, width: number, height: number, order = 0) =>
  ({ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%`, "--order": order }) as CSSProperties;

function Lines({ paths, box }: { paths: string[]; box: string }) {
  return <svg className={styles.lines} viewBox={box} preserveAspectRatio="none">
    {paths.map((d) => <path key={d} d={d} vectorEffect="non-scaling-stroke" />)}
  </svg>;
}

function Card({ label, place, children }: { label: string; place: CSSProperties; children: ReactNode }) {
  return <div className={styles.card} style={place}><b className={styles.label}>{label}</b>{children}</div>;
}

/** Sign in: every channel reaches one place, and the work goes out from there. */
function ChannelScene({ mark }: { mark: ReactNode }) {
  return <div className={`${styles.scene} ${styles.channels}`}>
    <Lines box="0 0 100 90" paths={[
      "M20 17 Q28 7 39 7 H61 Q72 7 80 17", "M50 7 V34", "M34 44 H41", "M66 44 H59", "M50 54 V77", "M45 77 H55",
    ]} />
    <span className={styles.tile} style={at(14, 12.2, 12, 13.3, 0)}><BrandIcon name="whatsapp" /></span>
    <span className={styles.tile} style={at(31, 1.1, 12, 13.3, 1)}><BrandIcon name="instagram" /></span>
    <span className={styles.tile} style={at(57, 1.1, 12, 13.3, 2)}><BrandIcon name="messenger" /></span>
    <span className={styles.tile} style={at(74, 12.2, 12, 13.3, 3)}><Send className={styles.telegram} /></span>
    <b className={styles.label} style={{ top: "22%" }}>All your channels</b>
    <span className={styles.hub} style={at(41, 38.9, 18, 20)}>{mark}</span>
    <Card label="New enquiry" place={at(0, 34, 34, 30, 0)}>
      <p className={styles.in}>Do you have this in blue?</p>
      <p className={styles.out}>Yes, here is the price list.</p>
      <p className={styles.file}><FileText />Price-list.pdf</p>
    </Card>
    <Card label="Campaign" place={at(66, 34, 34, 30, 1)}>
      <p className={styles.poster}><Megaphone /><span>Weekend sale<small>Members shop first</small></span></p>
      <p className={styles.action}>See the offer</p>
    </Card>
    <Card label="Support" place={at(9, 73, 36, 25, 2)}>
      <p className={styles.in}>Where is my parcel?</p>
      <p className={styles.out}>It is out for delivery today.</p>
    </Card>
    <Card label="Order update" place={at(55, 73, 36, 25, 3)}>
      <p className={styles.order}><PackageCheck /><span>Order packed<small>Arrives tomorrow</small></span></p>
      <p className={styles.action}>Track order</p>
    </Card>
  </div>;
}

const LEFT: [LucideIcon, string][] = [[Users, "New leads"], [Megaphone, "Campaigns"], [Bot, "Chatbot"], [Star, "Feedback"]];
const RIGHT: [LucideIcon, string][] = [[Headphones, "Support"], [CalendarCheck, "Bookings"], [PackageCheck, "Order updates"], [Bell, "Reminders"]];
const STEPS = ["Connect your number", "Invite your team", "Answer the first chat"];
const TILE_TOP = [0, 26, 52, 78];

/** Create an account: the first steps in the middle, what they open up around it. */
function SetupScene({ mark, active }: { mark: ReactNode; active: number }) {
  // Each slide below lights up the tools it talks about.
  const lit = [[0, 1, 2, 3, 4, 5, 6, 7], [2, 4, 5], [1, 3, 6, 7]][active] ?? [];
  const tiles = (items: [LucideIcon, string][], left: number, first: number) => items.map(([Icon, name], i) =>
    <span key={name} className={styles.tool} data-lit={lit.includes(first + i)} style={at(left, TILE_TOP[i], 19, 22, i)}><Icon />{name}</span>);
  return <div className={`${styles.scene} ${styles.setup}`}>
    <Lines box="0 0 100 100" paths={[
      "M19 11 H24 Q26 11 26 14 V86 Q26 89 24 89 H19", "M19 37 H26", "M19 63 H26", "M26 50 H32",
      "M81 11 H76 Q74 11 74 14 V86 Q74 89 76 89 H81", "M81 37 H74", "M81 63 H74", "M74 50 H68",
    ]} />
    {tiles(LEFT, 0, 0)}
    <div className={styles.plan} style={at(32, 5, 36, 90)}>
      <span className={styles.ring}><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" /><circle cx="20" cy="20" r="17" pathLength="100" /></svg>{mark}</span>
      <ol>{STEPS.map((step, i) => <li key={step} style={{ "--order": i } as CSSProperties}><i><Check /></i>{step}</li>)}</ol>
    </div>
    {tiles(RIGHT, 81, 4)}
  </div>;
}

const MORE_SLIDES: Slide[] = [
  { title: "Replies that start themselves", text: "A chatbot answers common questions and passes the chat to your team when a person is needed." },
  { title: "Follow-ups nobody forgets", text: "Send order updates, reminders and campaigns to people who agreed to hear from you." },
];

/**
 * The picture beside the sign-in and sign-up forms. It never touches the form.
 * It moves only on wide screens, can be paused, and is a still picture for
 * people who prefer less motion.
 */
export function AuthStory({ scene, brand, lead, note }: {
  scene: "signin" | "signup";
  /** null while the partner lookup is running, so no wrong logo flashes. */
  brand: AuthStoryBrand | null;
  lead: Slide;
  note: string;
}) {
  const [paused, setPaused] = useState(false);
  const [active, setActive] = useState(0);
  const slides = scene === "signup" ? [lead, ...MORE_SLIDES] : [lead];
  const current = slides[active] ?? lead;

  useEffect(() => {
    if (scene !== "signup" || paused) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !matchMedia("(min-width: 1024px)").matches) return;
    const timer = window.setInterval(() => { if (!document.hidden) setActive((n) => (n + 1) % 3); }, 6000);
    return () => window.clearInterval(timer);
  }, [scene, paused]);

  const accent = brand?.accent && /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(brand.accent) ? brand.accent : undefined;
  const mark = brand === null ? null
    : brand.accent === undefined ? <img src="/brand/nexadly-mark.png" alt="" />
    : <b className={styles.initial}>{brand.name.trim().charAt(0).toUpperCase()}</b>;

  return <div className={styles.story} data-paused={paused} style={accent ? { "--story-accent": accent } as CSSProperties : undefined}>
    <div className={styles.stage} aria-hidden="true">
      {scene === "signup" ? <SetupScene mark={mark} active={active} /> : <ChannelScene mark={mark} />}
    </div>
    <div className={styles.copy}>
      <p className={styles.title}>{current.title}</p>
      <p className={styles.text}>{current.text}</p>
    </div>
    <div className={styles.controls}>
      {slides.length > 1 && <div className={styles.dots} role="group" aria-label="What you can do">
        {slides.map((slide, i) => <button key={i} type="button" aria-label={`Show ${i + 1} of ${slides.length}: ${slide.title}`}
          aria-current={active === i ? "true" : undefined} onClick={() => { setActive(i); setPaused(true); }}><span /></button>)}
      </div>}
      <p className={styles.note}><Check aria-hidden="true" />{note}</p>
      <button type="button" className={styles.pause} onClick={() => setPaused((value) => !value)}
        aria-label={paused ? "Play the picture" : "Pause the picture"}>{paused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}</button>
    </div>
  </div>;
}
