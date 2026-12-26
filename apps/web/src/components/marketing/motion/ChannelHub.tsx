"use client";

// Channels flow into one phone, and the work that followed shows beside it.
import type { CSSProperties } from "react";
import { BellRing, ClipboardList, Globe, MessageCircle, StickyNote, Tag, UserCheck, UserPlus, type LucideIcon } from "lucide-react";
import { isMetaPublicConnectPaused } from "@/lib/metaPublicAvailability";
import { Glyph, type GlyphSpec } from "../v3/Glyph";
import { PhoneFrame } from "./PhoneFrame";
import styles from "./channelHub.module.css";
import { useTurns } from "./useTurns";

type Line = readonly ["in" | "out" | "card" | "choices", string];
type Result = readonly [LucideIcon, string, string];
type Channel = { label: string; look: string; tint: string; glyph: GlyphSpec; lines: readonly Line[]; results: readonly [Result, Result, Result] };

const CHANNELS: readonly Channel[] = [
  { label: "WhatsApp", look: "whatsapp", tint: "#1fae57", glyph: { brand: "whatsapp" },
    lines: [["in", "Hi, is the linen kurta in size M?"], ["out", "Yes, it is in stock. What would you like to do?"], ["choices", "Order now|See colours|Talk to us"], ["in", "Order now"], ["out", "Lovely. Where should we send it?"]],
    results: [[MessageCircle, "Chatbot replied", "Answered with three choices"], [UserPlus, "Lead created", "Linen kurta, size M"], [UserCheck, "Given to Meera", "She takes the order from here"]] },
  { label: "Instagram", look: "instagram", tint: "#d62d6b", glyph: { brand: "instagram" },
    lines: [["card", "Commented PRICE on your post"], ["out", "Hi Riya, thanks for asking! The set is ₹1,499."], ["in", "Do you deliver to Pune?"], ["out", "Yes, in two to three days."]],
    results: [[MessageCircle, "Comment became a chat", "A private reply went out"], [Tag, "Tagged Instagram", "You know where they came from"], [UserPlus, "Contact saved", "Ready for your next follow-up"]] },
  { label: "Messenger", look: "messenger", tint: "#0a7cff", glyph: { brand: "messenger" },
    lines: [["in", "What time do you close today?"], ["out", "We are open until 8 pm. Coming in for a fitting?"], ["choices", "Yes, today|Another day"], ["in", "Yes, today"], ["out", "Great. The team knows you are on your way."]],
    results: [[MessageCircle, "Chatbot replied", "Your opening hours, right away"], [BellRing, "Team told", "Someone is visiting today"], [StickyNote, "Note added", "Coming in for a fitting"]] },
  { label: "Website chat", look: "website", tint: "#4f46e5", glyph: { Icon: Globe, color: "#4f46e5" },
    lines: [["card", "Visitor on your pricing page"], ["in", "Can someone help me choose a plan?"], ["out", "Of course. How many people will use it?"], ["in", "Six of us"], ["out", "Thanks. Meera is joining this chat."]],
    results: [[ClipboardList, "Question asked", "Team size: six"], [UserPlus, "Lead created", "Came from your website"], [UserCheck, "Given to Meera", "She can read the whole chat"]] },
];

// The drawing is 1160 by 600; the phone covers the middle.
const orbY = (index: number) => 90 + index * 140;
const orbX = (index: number) => [130, 60, 60, 130][index];
const inPath = (index: number) => `M${orbX(index)} ${orbY(index)} C 300 ${orbY(index)}, 300 300, 450 300`;
const outPath = (index: number) => `M710 300 C 810 300, 790 ${130 + index * 170}, 890 ${130 + index * 170}`;

export function ChannelHub() {
  const { box, active, playing, choose } = useTurns(CHANNELS.length, 7000);
  const current = CHANNELS[active];
  return <div ref={box} className={styles.hub} data-playing={playing} style={{ "--tint": current.tint } as CSSProperties}>
    <span className={styles.halo} aria-hidden="true" />
    <svg className={styles.wires} viewBox="0 0 1160 600" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {CHANNELS.map((channel, index) => <path key={channel.label} d={inPath(index)} data-active={index === active} />)}
      {current.results.map(([, title], index) => <path key={title} d={outPath(index)} data-active="true" data-out="true" />)}
      {playing && <g key={active}>
        {[0, 1, 2, 3].map((dot) => <g key={dot} opacity="0">
          <rect className={styles.bubble} x="-13" y="-9" width={dot % 2 ? 14 : 26} height={dot % 2 ? 10 : 18} rx={dot % 2 ? 5 : 9} />
          <animateMotion dur="1.9s" begin={`${dot * .45}s`} repeatCount="indefinite" path={inPath(active)} keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines=".4 0 .7 1" />
          <animate attributeName="opacity" dur="1.9s" begin={`${dot * .45}s`} repeatCount="indefinite" values="0;1;1;0" keyTimes="0;.18;.8;1" />
        </g>)}
        {current.results.map(([, title], index) => <circle key={title} r="5" className={styles.bubble} opacity="0">
          <animateMotion dur="1.6s" begin={`${1.2 + index * 1.5}s`} repeatCount="indefinite" path={outPath(index)} />
          <animate attributeName="opacity" dur="1.6s" begin={`${1.2 + index * 1.5}s`} repeatCount="indefinite" values="0;1;1;0" keyTimes="0;.2;.8;1" />
        </circle>)}
      </g>}
    </svg>
    <ul className={styles.orbs}>{CHANNELS.map(({ label, glyph, tint }, index) => <li key={label} data-active={index === active}
      style={{ "--x": `${orbX(index) / 11.6}%`, "--row": `${orbY(index)}px`, "--own": tint } as CSSProperties}>
      <button type="button" aria-pressed={index === active} onClick={() => choose(index)}><b><Glyph spec={glyph} className="h-7 w-7" /></b><span>{label}</span></button>
    </li>)}</ul>
    <div className={styles.phone}><PhoneFrame look={current.look} name="SIDHITA studio" status={`Sample chat · ${current.label}`}>
      <div key={active} className={styles.lines}>{current.lines.map(([side, text], index) => side === "choices"
        ? <span key={text} className={styles.choices} style={{ "--i": index } as CSSProperties}>{text.split("|").map((choice) => <b key={choice}>{choice}</b>)}</span>
        : <span key={text} data-side={side} style={{ "--i": index } as CSSProperties}>{text}</span>)}</div>
    </PhoneFrame></div>
    <ol key={active} className={styles.results} aria-label={`What happens next on ${current.label}`}>{current.results.map(([Icon, title, text], index) => <li key={title} style={{ "--i": index } as CSSProperties}>
      <i aria-hidden="true"><Icon size={20} /></i><span><b>{title}</b>{text}</span>
    </li>)}</ol>
    <p className={styles.note}>Sample chats. Build a chatbot once and use it on WhatsApp, Instagram, Messenger and your website.{isMetaPublicConnectPaused("social") ? " Instagram and Messenger open for each customer once Meta approves access." : ""}</p>
  </div>;
}
