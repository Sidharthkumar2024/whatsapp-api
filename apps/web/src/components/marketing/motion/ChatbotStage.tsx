"use client";

// The chatbot builder at work: a flow runs step by step on the canvas while
// the customer's side of it appears on a phone. Sample data only.
import { Bell, CalendarCheck, CreditCard, KeyRound, List, MessageSquare, MousePointerClick, PackageSearch, Pause, Play, ShoppingBag, UserCheck, type LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { PhoneFrame } from "./PhoneFrame";
import styles from "./story.module.css";
import { useTurns } from "./useTurns";

type Line = readonly ["in" | "out" | "card" | "pick", string];
interface Step { type: string; Icon: LucideIcon; text: string; lines: readonly Line[] }
interface Bot { name: string; done: string; other: string; steps: readonly [Step, Step, Step, Step]; fallback: Omit<Step, "lines"> }

const BOTS: readonly Bot[] = [
  { name: "Track an order", done: "Found", other: "Not found", steps: [
    { type: "Keyword", Icon: KeyRound, text: "track, order, delivery", lines: [["in", "Where is my order?"]] },
    { type: "Reply buttons", Icon: MousePointerClick, text: "Offer order help", lines: [["out", "Happy to help. What would you like to do?"], ["pick", "Track my order"], ["pick", "Talk to the team"]] },
    { type: "Order lookup", Icon: PackageSearch, text: "Match the phone number", lines: [["in", "Track my order"], ["card", "Checking order #1042"]] },
    { type: "Text", Icon: MessageSquare, text: "Share the delivery day", lines: [["out", "Good news, it is out for delivery and should reach you today."]] },
  ], fallback: { type: "Assign teammate", Icon: UserCheck, text: "Support team" } },
  { name: "Book a visit", done: "Booked", other: "No free time", steps: [
    { type: "Keyword", Icon: KeyRound, text: "book, appointment", lines: [["in", "I want to book a haircut"]] },
    { type: "List", Icon: List, text: "Show the services", lines: [["out", "Which service would you like?"], ["pick", "Haircut · 45 min"], ["pick", "Hair spa · 60 min"]] },
    { type: "Book a time", Icon: CalendarCheck, text: "Offer free slots", lines: [["in", "Haircut"], ["out", "Friday has 11 am and 4:30 pm free."], ["in", "4:30 pm"]] },
    { type: "Reminder", Icon: Bell, text: "One day before", lines: [["card", "Booked · Friday, 4:30 pm"], ["out", "See you then! We will remind you on Thursday."]] },
  ], fallback: { type: "Assign teammate", Icon: UserCheck, text: "Front desk" } },
  { name: "Sell in chat", done: "Paid", other: "Not paid", steps: [
    { type: "Keyword", Icon: KeyRound, text: "price, buy, hoodie", lines: [["in", "What is the price of the hoodie?"]] },
    { type: "Product list", Icon: ShoppingBag, text: "Winter hoodies", lines: [["out", "Here are two in stock today."], ["pick", "Olive utility · ₹1,499"], ["pick", "Charcoal travel · ₹1,699"]] },
    { type: "Payment link", Icon: CreditCard, text: "Wait for the payment", lines: [["in", "Olive, in medium"], ["out", "Here is your link for ₹1,499."]] },
    { type: "Text", Icon: MessageSquare, text: "Confirm the order", lines: [["card", "Payment received"], ["out", "Thank you! We are packing it now."]] },
  ], fallback: { type: "Reminder", Icon: Bell, text: "Follow up later" } },
];
const TURNS = BOTS.flatMap((bot, at) => bot.steps.map((_, step) => ({ bot: at, step })));

export function ChatbotStage() {
  const { box, active, canPlay, wanted, choose, toggle } = useTurns(TURNS.length, 2800);
  const now = TURNS[active];
  const bot = BOTS[now.bot];
  const nodes = [...bot.steps, bot.fallback];
  const lines = bot.steps.slice(0, now.step + 1).flatMap((step, at) => step.lines.map((line) => ({ line, fresh: at === now.step })));
  return <div ref={box} className={styles.bot}>
    <div className={styles.botTabs} role="group" aria-label="Sample chatbots">{BOTS.map(({ name }, index) => <button key={name} type="button" aria-pressed={index === now.bot} onClick={() => choose(index * 4)}>{name}</button>)}
      {canPlay && <button type="button" className={styles.botPause} onClick={toggle} aria-label={wanted ? "Pause the chatbot example" : "Play the chatbot example"}>{wanted ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}</button>}</div>
    <div className={styles.botGrid}>
      <div className={styles.canvas}>
        <p className={styles.canvasBar}><b>{bot.name}</b><span>Test run</span></p>
        <div className={styles.board}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {["M28 21 L37 21", "M50 30 L50 57", "M63 66 C68 66 67 40 72 40", "M63 66 C68 66 67 84 72 84"].map((path, index) => <g key={path}><path d={path} /><path d={path} pathLength={1} data-on={index < 3 && now.step > index} /></g>)}
          </svg>
          <ol key={now.bot}>{nodes.map(({ type, Icon, text }, index) => <li key={index} data-at={index} data-state={index > 3 ? "other" : index === now.step ? "now" : index < now.step ? "done" : "next"} style={{ "--i": index } as CSSProperties}>
            <i aria-hidden="true"><Icon size={17} /></i><b>{type}</b><span>{text}</span>
          </li>)}</ol>
          <em data-way="done">{bot.done}</em><em data-way="other">{bot.other}</em>
        </div>
      </div>
      <PhoneFrame name="Rivaaz Studio" status="Sample chat"><div key={now.bot} className={styles.feed}>{lines.map(({ line: [side, text] }, index) => <span key={`${index}-${text}`} data-side={side}>{text}</span>)}</div></PhoneFrame>
    </div>
  </div>;
}
