"use client";

// Hero demo: one request, the assistant that takes it, and the result inside
// the workspace. All names and figures are sample data.

import { ArrowUp, CalendarCheck, Check, Headphones, Megaphone, Pause, Play, ShoppingBag, Sparkles, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { PRODUCT_NAME } from "../../../lib/brand";
import styles from "./stage.module.css";

type Task = { Icon: LucideIcon; name: string; tag: string; ask: string; title: string; steps: readonly string[]; chat: ReadonlyArray<readonly ["in" | "out", string]>; facts: ReadonlyArray<readonly [string, string]> };

const TASKS: readonly Task[] = [
  { Icon: Megaphone, name: "Campaign writer", tag: "Broadcast", ask: "Write a weekend offer for customers who bought tea", title: "Weekend offer", steps: ["Draft written", "Audience checked for consent", "Waiting for your approval"], chat: [["out", "Hi Asha, your favourite Assam blend is 15% off until Sunday."], ["in", "Add two packs please"]], facts: [["Audience", "412"], ["Opted in", "412"], ["Status", "Review"]] },
  { Icon: Headphones, name: "Support agent", tag: "Inbox", ask: "Answer delivery questions from our help guide", title: "Delivery questions", steps: ["Answer found in your guide", "Reply sent", "Ready to hand over to Meera"], chat: [["in", "Do you deliver to Kochi?"], ["out", "Yes. Orders to Kochi usually arrive in 3 to 5 days."]], facts: [["Source", "Guide"], ["Reply", "Sent"], ["Backup", "Meera"]] },
  { Icon: ShoppingBag, name: "Sales assistant", tag: "Commerce", ask: "Help Kabir choose a kurta and send a payment link", title: "Blue kurta order", steps: ["Product shared", "Size confirmed", "Payment link sent"], chat: [["in", "Is the blue one there in medium?"], ["out", "It is. Here is your payment link for ₹1,299."]], facts: [["Items", "1"], ["Total", "₹1,299"], ["Payment", "Waiting"]] },
  { Icon: CalendarCheck, name: "Booking assistant", tag: "Calendar", ask: "Find Meera a haircut slot on Saturday morning", title: "Saturday bookings", steps: ["Free slots checked", "11:00 am confirmed", "Reminder scheduled"], chat: [["in", "Anything before noon on Saturday?"], ["out", "11:00 am is free. Shall I book it for you?"]], facts: [["Slot", "11:00"], ["Staff", "Riya"], ["Reminder", "On"]] },
];

export function HeroStage() {
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => { setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches); }, []);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setActive((index) => (index + 1) % TASKS.length), 5000);
    return () => window.clearInterval(timer);
  }, [playing]);
  const task = TASKS[active];

  return <div className={styles.stage} role="group" aria-label="Example tasks in the workspace">
    <div className={styles.promptRow}>
      <p className={styles.prompt}><Sparkles size={19} aria-hidden="true" /><span key={active} className={styles.typed}>{task.ask}</span><span className={styles.send} aria-hidden="true"><ArrowUp size={18} /></span></p>
      <button type="button" className={styles.pause} onClick={() => setPlaying((on) => !on)} aria-label={playing ? "Pause examples" : "Play examples"}>{playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}</button>
    </div>
    <svg className={styles.wires} viewBox="0 0 1000 60" preserveAspectRatio="none" aria-hidden="true">{[125, 375, 625, 875].map((x, index) => <path key={x} data-active={index === active || undefined} d={`M500 0C500 40 ${x} 18 ${x} 60`} />)}</svg>
    <div className={styles.agents}>{TASKS.map(({ Icon, name, tag }, index) => <button key={name} type="button" aria-pressed={index === active} onClick={() => { setPlaying(false); setActive(index); }}>
      <span className={styles.agentIcon}><Icon size={19} aria-hidden="true" /></span><span><strong>{name}</strong><small>{tag}</small></span>
      {playing && index === active && <i className={styles.fill} style={{ animationDuration: "5000ms" }} aria-hidden="true" />}
    </button>)}</div>
    <div className={styles.window}>
      <div className={styles.bar} aria-hidden="true"><i /><i /><i /><span>{PRODUCT_NAME} workspace · sample data</span></div>
      <div className={styles.workspace}>
        <div className={styles.rail} aria-hidden="true">{TASKS.map(({ Icon, name }, index) => <span key={name} data-active={index === active || undefined}><Icon size={17} /></span>)}</div>
        <div key={active} className={styles.canvas}>
          <div className={styles.result}><p>{task.name}</p><h2>{task.title}</h2>
            <dl>{task.facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
            <ul>{task.steps.map((step) => <li key={step}><Check size={15} aria-hidden="true" />{step}</li>)}</ul></div>
          <div className={styles.chat}>{task.chat.map(([side, text]) => <p key={text} data-side={side}>{text}</p>)}</div>
        </div>
      </div>
    </div>
  </div>;
}
