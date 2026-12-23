"use client";

// Every channel feeds the same inbox: pick one, or watch them take turns.
import { Pause, Play } from "lucide-react";
import type { CSSProperties } from "react";
import { CHANNEL_STRIP } from "../v3/content";
import { Glyph } from "../v3/Glyph";
import { PhoneFrame } from "./PhoneFrame";
import styles from "./showcase.module.css";
import { useTurns } from "./useTurns";

type Line = readonly ["in" | "out" | "card", string];
const CHATS: Record<string, { tint: string; lines: readonly Line[] }> = {
  WhatsApp: { tint: "#25d366", lines: [["in", "Hi, do you have the olive hoodie in L?"], ["out", "Yes, two are left. Shall I keep one for you?"], ["in", "Please do"]] },
  Instagram: { tint: "#e1306c", lines: [["card", "Replied to your story"], ["in", "Is this one still available?"], ["out", "It is! Which size do you wear?"]] },
  Messenger: { tint: "#0084ff", lines: [["in", "What time do you close today?"], ["out", "We are open until 8 pm. See you soon!"]] },
  Facebook: { tint: "#1877f2", lines: [["card", "New message from your Page"], ["in", "Can you deliver to Pune?"], ["out", "Yes, in two to three days."]] },
  "Website chat": { tint: "#0f766e", lines: [["card", "Visitor on your pricing page"], ["in", "Can I speak to someone about setup?"], ["out", "Of course. Meera is joining this chat."]] },
  Email: { tint: "#b45309", lines: [["card", "Subject: Change my address"], ["in", "Order 1042 should go to my office instead."], ["out", "Updated. Here is the new delivery slip."]] },
  SMS: { tint: "#52525b", lines: [["in", "Running 10 min late for my visit"], ["out", "No problem, Asha. We will hold your slot."]] },
  "Click-to-WhatsApp ads": { tint: "#7c3aed", lines: [["card", "Came from your ad: Winter offer"], ["in", "I saw the winter offer. Is it still on?"], ["out", "Yes, until Sunday. Here is what is included."]] },
};

export function ChannelHub() {
  const { box, active, playing, canPlay, wanted, choose, toggle } = useTurns(CHANNEL_STRIP.length, 4200);
  const current = CHANNEL_STRIP[active];
  const half = Math.ceil(CHANNEL_STRIP.length / 2);
  return <div ref={box} className={styles.channels} data-playing={playing}>
    <ul>{CHANNEL_STRIP.map(({ label, glyph }, index) => {
      const left = index < half;
      const row = left ? index : index - half;
      const rows = left ? half : CHANNEL_STRIP.length - half;
      return <li key={label} data-side={left ? "left" : "right"} data-active={index === active}
        style={{ "--y": `${(row + .5) / rows * 100}%`, "--in": row % 2 ? "90px" : "0px", "--tint": CHATS[label]?.tint ?? "#15803d", "--wait": `${index * -.7}s` } as CSSProperties}>
        <span className={styles.trail} aria-hidden="true"><i /></span>
        <button type="button" aria-pressed={index === active} onClick={() => choose(index)}><b><Glyph spec={glyph} className="h-7 w-7" /></b>{label === "Click-to-WhatsApp ads" ? "WhatsApp ads" : label}</button>
      </li>;
    })}</ul>
    <div className={styles.channelPhone}><PhoneFrame name="Rivaaz Studio" status={`Sample chat · ${current.label}`}>
      <div key={active} className={styles.lines}>{(CHATS[current.label]?.lines ?? []).map(([side, text], index) => <span key={text} data-side={side} style={{ "--i": index } as CSSProperties}>{text}</span>)}</div>
    </PhoneFrame></div>
    {canPlay && <button type="button" className={styles.pause} onClick={toggle} aria-label={wanted ? "Pause channel examples" : "Play channel examples"}>{wanted ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}</button>}
  </div>;
}
