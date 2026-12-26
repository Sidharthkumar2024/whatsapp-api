"use client";

// The built-in CRM in three moving pictures: a deal, a quotation and a task.
import { useEffect, useRef, useState } from "react";
import { Bug, Check, FileText, Kanban, ListChecks, ShieldCheck, Truck, Wallet } from "lucide-react";
import styles from "./crmStage.module.css";

const TASKS = [
  { Icon: Bug, title: "Payment link will not open", team: "Developers", person: "Kabir", tint: "#7c3aed" },
  { Icon: Truck, title: "Change delivery address", team: "Dispatch", person: "Asha", tint: "#b45309" },
  { Icon: Wallet, title: "Refund for order 1042", team: "Accounts", person: "Meera", tint: "#0f766e" },
] as const;

export function CrmStage() {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const observer = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { threshold: .2 });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  return <div ref={box} className={styles.stage} data-playing={seen}>
    <article data-tone="blue">
      <div className={styles.scene} aria-hidden="true">
        <div className={styles.board}>{["New", "Quoted", "Won"].map((name) => <div key={name}><small>{name}</small><i /></div>)}</div>
        <div className={styles.deal}><b>Riya Interiors</b><span>₹82,600</span></div>
      </div>
      <h3><Kanban size={20} aria-hidden="true" />Deals that keep moving</h3>
      <p>See the value, stage, company and next step of every deal, next to the chat it came from.</p>
    </article>
    <article data-tone="amber">
      <div className={styles.scene} aria-hidden="true">
        <div className={styles.quote}>
          <b>Quotation Q-0042</b>
          <span>Wall panels × 12<em>₹60,000</em></span><span>Fitting<em>₹10,000</em></span><span>GST 18%<em>₹12,600</em></span>
          <strong>Total<em>₹82,600</em></strong>
          <u>Accept quotation</u>
          <mark><Check size={15} />Accepted</mark>
        </div>
      </div>
      <h3><FileText size={20} aria-hidden="true" />Quotations they can accept</h3>
      <p>Add your items and tax, then send the link in the chat. You see when the customer accepts.</p>
    </article>
    <article data-tone="violet">
      <div className={styles.scene} aria-hidden="true">
        <ul className={styles.tasks}>{TASKS.map(({ Icon, title, team, person, tint }) => <li key={title} style={{ color: tint }}><Icon size={18} /><span>{title}<small>{team} · {person}</small></span></li>)}</ul>
      </div>
      <h3><ListChecks size={20} aria-hidden="true" />Work finds the right person</h3>
      <p>Choose which team handles each kind of work. New tasks go to someone there automatically.</p>
    </article>
    <p className={styles.note}><ShieldCheck size={18} aria-hidden="true" />You choose what each role can see and change. Names and prices here are samples.</p>
  </div>;
}
