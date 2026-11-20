"use client";

// Landing → "one customer, start to repeat order": five steps, each with a
// short example of what the team sees. Keyboard: arrow keys move between tabs.

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Bot, CalendarClock, Inbox, KanbanSquare, Repeat } from "lucide-react";
import styles from "./LandingExperience.module.css";

const STEPS = [
  {
    key: "bot",
    title: "A chatbot says hello first",
    body: "Start from a ready chatbot for your industry or build one with drag and drop. It answers the everyday questions, collects details, and passes the chat to a person when it should.",
    Icon: Bot,
    chat: [
      { from: "customer", text: "Hi, do you have a slot on Saturday?" },
      { from: "bot", text: "Yes! Saturday has 11:00, 12:30 and 4:00. Which one suits you?" },
    ],
    note: "Chatbot · Book appointment step",
  },
  {
    key: "inbox",
    title: "Your team picks it up in one inbox",
    body: "Every chat has an owner. Agents see the customer's history, notes and labels, reply with saved answers, and hand over to a teammate without losing context.",
    Icon: Inbox,
    chat: [
      { from: "customer", text: "Can I also bring my sister?" },
      { from: "agent", text: "Of course — I've booked two seats for 12:30. See you Saturday!" },
    ],
    note: "Inbox · assigned to Priya",
  },
  {
    key: "deal",
    title: "The chat turns into a deal",
    body: "Move a conversation into your sales pipeline with its value and stage. Chatbots can move deals for you, and a stage change can start a follow-up on its own.",
    Icon: KanbanSquare,
    chat: [
      { from: "agent", text: "Here's the quote for the wedding package: ₹48,000." },
      { from: "customer", text: "Looks good, let me confirm by evening." },
    ],
    note: "Pipeline · Quote sent → ₹48,000",
  },
  {
    key: "remind",
    title: "Reminders go out on time",
    body: "Appointment, payment, renewal and birthday reminders send themselves from approved templates, respect quiet hours and a daily limit, and stop when the customer has acted.",
    Icon: CalendarClock,
    chat: [
      { from: "bot", text: "Hi Asha, a reminder: your appointment is tomorrow at 12:30." },
      { from: "customer", text: "Thanks, I'll be there." },
    ],
    note: "Auto reminder · 1 day before",
  },
  {
    key: "repeat",
    title: "Customers come back",
    body: "Send approved campaigns to the right segment, see who read and replied, and follow up with the people who didn't — all inside WhatsApp's rules and your customers' opt-outs.",
    Icon: Repeat,
    chat: [
      { from: "bot", text: "It's been a month! This week only: 15% off your next visit." },
      { from: "customer", text: "Book me for Friday please" },
    ],
    note: "Campaign · regulars, 30+ days since last visit",
  },
] as const;

export function JourneyTabs() {
  const [active, setActive] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const id = useId();
  const step = STEPS[active];

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    let next: number;
    switch (event.key) {
      case "ArrowDown":
        next = (active + 1) % STEPS.length;
        break;
      case "ArrowUp":
        next = (active + STEPS.length - 1) % STEPS.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = STEPS.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-start">
      <div role="tablist" aria-label="Customer journey" aria-orientation="vertical" onKeyDown={onKey} className="flex flex-col gap-2">
        {STEPS.map((s, i) => (
          <button
            key={s.key}
            ref={(el) => { tabs.current[i] = el; }}
            role="tab"
            id={`${id}-tab-${s.key}`}
            aria-selected={i === active}
            aria-controls={`${id}-panel`}
            tabIndex={i === active ? 0 : -1}
            type="button"
            onClick={() => setActive(i)}
            className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b] ${
              i === active ? "border-[#b9d39e] bg-[#f3f8ea] shadow-[0_8px_24px_rgba(52,87,27,.08)]" : "border-transparent hover:bg-[#f7f7fa]"
            }`}
          >
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${i === active ? "bg-[#34571b] text-white" : "bg-[#ececf1] text-[#4a4a55]"}`}>
              <s.Icon aria-hidden="true" className="h-4 w-4" />
            </span>
            <span className="self-center font-bold text-[#17171f]">{s.title}</span>
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${step.key}`} tabIndex={0}
        className="rounded-[24px] border border-[#e0e7d9] bg-[#eef3e6] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34571b] sm:p-6">
        <div key={step.key} className={styles.panelTransition}>
        <p className="mx-auto mb-4 max-w-md text-sm leading-6 text-[#37462c]">{step.body}</p>
        <div className="mx-auto max-w-md rounded-[20px] bg-[#e9e2d7] p-4 shadow-inner sm:p-5">
          <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-[#4d5a43]">
            <step.Icon aria-hidden="true" className="h-4 w-4" /> {step.note}
          </p>
          <ul className="space-y-2.5">
            {step.chat.map((m, i) => (
              <li key={i} className={`flex ${m.from === "customer" ? "justify-start" : "justify-end"}`}>
                <span className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-6 shadow-sm ${
                  m.from === "customer" ? "rounded-tl-sm bg-white text-[#1f2a1c]" : "rounded-tr-sm bg-[#d9f7c9] text-[#1f2a1c]"
                }`}>
                  {m.text}
                  {m.from !== "customer" && <span className="mt-0.5 block text-right text-[10px] text-[#5d6b55]">{m.from === "bot" ? "Automated" : "Team"}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="mt-3 text-center text-xs text-[#5d6b55]">Example chat. Names and numbers are made up.</p>
        </div>
      </div>
    </div>
  );
}
