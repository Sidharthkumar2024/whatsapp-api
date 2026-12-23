"use client";

// Hero demo: one request is typed, a wire lights up to the assistant that takes
// it, the workspace shows it working, then the finished screen. All names and
// figures are sample data.

import { ArrowUp, CalendarCheck, Check, Headphones, Home, Inbox, Loader2, Megaphone, MousePointer2, Pause, Play, ShoppingBag, Sparkles, Users, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { PRODUCT_NAME } from "../../../lib/brand";
import styles from "./stage.module.css";

type Line = readonly ["in" | "out", string];
type Task = {
  Icon: LucideIcon; name: string; tag: string; ask: string;
  area: string; menu: readonly string[]; title: string; status: string;
  steps: readonly string[]; facts: ReadonlyArray<readonly [string, string]>;
  customer: string; chat: readonly Line[]; card?: { title: string; detail: string; action: string };
  body: ReactNode;
};

const RAIL: ReadonlyArray<readonly [string, LucideIcon]> = [["Home", Home], ["Inbox", Inbox], ["Contacts", Users], ["Campaigns", Megaphone], ["Orders", ShoppingBag], ["Calendar", CalendarCheck]];

function Rows({ title, rows }: { title: string; rows: ReadonlyArray<readonly [string, string, string]> }) {
  return <div className={styles.sheet}><p>{title}</p><ul className={styles.rows}>{rows.map(([name, detail, state]) => <li key={name}><i aria-hidden="true">{name[0]}</i><span><strong>{name}</strong><small>{detail}</small></span><b>{state}</b></li>)}</ul></div>;
}

const TASKS: readonly Task[] = [
  { Icon: Megaphone, name: "Campaign writer", tag: "Broadcast", ask: "Write a weekend offer for customers who bought tea",
    area: "Campaigns", menu: ["All campaigns", "Templates", "Audiences", "Reports"], title: "Weekend offer", status: "Needs your approval",
    steps: ["Reading past tea orders", "Writing the message", "Checking who opted in"], facts: [["Audience", "412"], ["Opted in", "412"], ["Send time", "Sat 10 am"]],
    customer: "Asha Nair", chat: [["out", "Hi Asha, your favourite Assam blend is 15% off until Sunday."], ["in", "Add two packs please"]],
    body: <div className={styles.sheet}><p>Message draft</p><blockquote>Hi {"{{name}}"}, your favourite Assam blend is 15% off until Sunday. Reply STOP to opt out.</blockquote><div className={styles.chips}><span>Shop tea</span><span>Ask a question</span></div></div> },
  { Icon: Headphones, name: "Support agent", tag: "Inbox", ask: "Answer delivery questions from our help guide",
    area: "Inbox", menu: ["Open chats", "Mine", "Unassigned", "Closed"], title: "Delivery questions", status: "Replies on",
    steps: ["Opening your help guide", "Finding the delivery answer", "Replying in the chat"], facts: [["Answered", "18"], ["Handed over", "3"], ["Source", "Guide"]],
    customer: "Joel Thomas", chat: [["in", "Do you deliver to Kochi?"], ["out", "Yes. Orders to Kochi usually arrive in 3 to 5 days."]],
    body: <Rows title="Recent chats" rows={[["Joel Thomas", "Delivery to Kochi", "Answered"], ["Fatima Khan", "Change my address", "With Meera"]]} /> },
  { Icon: ShoppingBag, name: "Sales assistant", tag: "Commerce", ask: "Help Kabir choose a kurta and send a payment link",
    area: "Orders", menu: ["All orders", "Catalogue", "Payments", "Returns"], title: "Orders from chat", status: "Catalogue connected",
    steps: ["Searching your catalogue", "Confirming the size", "Creating the payment link"], facts: [["Orders", "6"], ["Paid", "5"], ["Total", "₹8,940"]],
    customer: "Kabir Sethi", chat: [["in", "Is the blue one there in medium?"]], card: { title: "Blue cotton kurta", detail: "Medium · ₹1,299", action: "Pay ₹1,299" },
    body: <Rows title="Latest orders" rows={[["Kabir Sethi", "Blue kurta · ₹1,299", "Link sent"], ["Divya Rao", "Linen shirt · ₹1,499", "Paid"]]} /> },
  { Icon: CalendarCheck, name: "Booking assistant", tag: "Calendar", ask: "Find Meera a haircut slot on Saturday morning",
    area: "Calendar", menu: ["This week", "Staff", "Services", "Reminders"], title: "Saturday bookings", status: "Calendar synced",
    steps: ["Checking Riya’s calendar", "Holding 11:00 am", "Setting the reminder"], facts: [["Booked", "7"], ["Free", "4"], ["Reminder", "On"]],
    customer: "Meera Pillai", chat: [["in", "Anything before noon on Saturday?"], ["out", "11:00 am is free with Riya. Booked for you."]],
    body: <div className={styles.sheet}><p>Riya · Saturday</p><div className={styles.slots}>{["9:00", "9:30", "10:00", "10:30", "11:00", "11:30"].map((slot) => <span key={slot} data-state={slot === "11:00" ? "new" : ["9:30", "11:30"].includes(slot) ? "free" : "busy"}>{slot}</span>)}</div></div> },
];

const TURN = 8000;
// Milliseconds from the start of a turn: each step ticks off, then the result.
const BEATS = [1300, 2000, 2700, 3400] as const;
const DONE = BEATS.length;

export function HeroStage() {
  const [active, setActive] = useState(0);
  const [turn, setTurn] = useState(0);
  const [playing, setPlaying] = useState(false);
  // The server and reduced-motion visitors get the finished screen.
  const [beat, setBeat] = useState<number>(DONE);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setPlaying(true);
    setTurn(1);
  }, []);
  useEffect(() => {
    if (!turn) return;
    setBeat(0);
    const timers = BEATS.map((at, index) => window.setTimeout(() => setBeat(index + 1), at));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [turn]);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => { setActive((index) => (index + 1) % TASKS.length); setTurn((value) => value + 1); }, TURN);
    return () => window.clearTimeout(timer);
  }, [playing, turn]);

  const choose = (index: number) => {
    setPlaying(false);
    setActive(index);
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) setTurn((value) => value + 1);
  };
  const task = TASKS[active];
  const done = beat >= DONE;

  return <div className={styles.stage} role="group" aria-label="Example tasks in the workspace">
    <p className={styles.ready}><i aria-hidden="true" />Your helpers are ready</p>
    <div className={styles.promptRow}>
      <p className={styles.prompt}><Sparkles size={19} aria-hidden="true" /><span key={`${active}-${turn}`} className={styles.typed}>{task.ask}</span><span className={styles.send} data-sent={beat > 0 || undefined} aria-hidden="true"><ArrowUp size={18} /></span></p>
      <button type="button" className={styles.pause} onClick={() => setPlaying((on) => !on)} aria-label={playing ? "Pause examples" : "Play examples"}>{playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}</button>
    </div>
    <svg className={styles.wires} viewBox="0 0 1000 60" preserveAspectRatio="none" aria-hidden="true">{[125, 375, 625, 875].map((x, index) => <path key={x} data-active={index === active || undefined} d={`M500 0C500 40 ${x} 18 ${x} 60`} />)}</svg>
    <div className={styles.agents}>{TASKS.map(({ Icon, name, tag }, index) => <button key={name} type="button" aria-pressed={index === active} onClick={() => choose(index)}>
      <span className={styles.agentIcon}><Icon size={19} aria-hidden="true" /></span><span><strong>{name}</strong><small>{tag}</small></span>
      {playing && index === active && <i key={turn} className={styles.fill} style={{ animationDuration: `${TURN}ms` }} aria-hidden="true" />}
    </button>)}</div>
    <div className={styles.window} data-phase={done ? "done" : "working"}>
      <div className={styles.bar} aria-hidden="true"><i /><i /><i /><span>{PRODUCT_NAME} workspace · sample data</span></div>
      <div className={styles.workspace}>
        <div className={styles.rail} aria-hidden="true">{RAIL.map(([label, Icon]) => <span key={label} data-active={label === task.area || undefined}><i><Icon size={17} /></i>{label}</span>)}</div>
        <div className={styles.menu} aria-hidden="true"><p>{task.area}</p>{task.menu.map((label, index) => <span key={label} data-active={index === 0 || undefined}>{label}</span>)}</div>
        <div className={styles.canvas}>
          <div className={styles.top}><h2>{task.title}</h2><span data-on={done || undefined}>{done ? task.status : "Working"}</span></div>
          {done ? <div key={`done-${active}`} className={styles.result}>
            <div className={styles.main}><dl>{task.facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{task.body}</div>
            <div className={styles.chat}><p className={styles.who}><i aria-hidden="true">{task.customer[0]}</i>{task.customer}<small>WhatsApp</small></p>
              {task.chat.map(([side, text]) => <p key={text} data-side={side}>{text}</p>)}
              {task.card && <div className={styles.product}><i aria-hidden="true"><ShoppingBag size={20} /></i><span><strong>{task.card.title}</strong><small>{task.card.detail}</small></span><b>{task.card.action}</b></div>}</div>
          </div> : <div className={styles.working}>
            <ul>{task.steps.map((step, index) => <li key={step} data-state={beat > index + 1 ? "done" : beat === index + 1 ? "now" : "next"}>{beat > index + 1 ? <Check size={15} aria-hidden="true" /> : <Loader2 size={15} aria-hidden="true" />}{step}</li>)}</ul>
            <div className={styles.blanks} aria-hidden="true"><i /><i /><i /></div>
          </div>}
          <span className={styles.pointer} data-done={done || undefined} aria-hidden="true"><MousePointer2 size={18} fill="#0a0a0b" color="#fff" /><b>{task.name}</b></span>
        </div>
      </div>
    </div>
  </div>;
}
