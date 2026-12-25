"use client";

// A plain margin calculator: the partner's own numbers, no promised income.

import { useId, useState } from "react";
import styles from "./partner.module.css";

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export function monthlyMargin({ clients, price, cost, fixed }: { clients: number; price: number; cost: number; fixed: number }) {
  return clients * (price - cost) - fixed;
}

const FIELDS = [
  { key: "clients", label: "Client accounts", max: 1_000 },
  { key: "price", label: "What you charge each client a month (₹)", max: 1_000_000 },
  { key: "cost", label: "Your account cost for each client a year (₹)", max: 1_000_000 },
  { key: "fixed", label: "Your other monthly costs (₹)", max: 10_000_000 },
] as const;

export function EarningsPlanner() {
  const [values, setValues] = useState({ clients: "10", price: "999", cost: "2800", fixed: "0" });
  const id = useId();
  const number = Object.fromEntries(FIELDS.map(({ key, max }) => [key, Math.min(max, Math.max(0, Number(values[key]) || 0))])) as Record<(typeof FIELDS)[number]["key"], number>;
  const cost = number.cost / 12;
  const margin = monthlyMargin({ ...number, cost });
  const income = number.clients * number.price;
  const share = income > 0 ? Math.min(100, Math.max(0, margin / income * 100)) : 0;
  return <div className={styles.planner} data-still>
    <form onSubmit={(event) => event.preventDefault()}>{FIELDS.map(({ key, label, max }) => <p key={key}><label htmlFor={`${id}-${key}`}>{label}</label>
      <input id={`${id}-${key}`} type="number" inputMode="numeric" min={0} max={max} value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} /></p>)}</form>
    <div className={styles.answer} aria-live="polite">
      <p>{margin < 0 ? "You would be short by" : "Left for you each month"}</p><strong>{rupees.format(Math.abs(margin))}</strong>
      <span className={styles.meter} aria-hidden="true"><i style={{ transform: `scaleX(${share / 100})` }} /></span>
      <dl><div><dt>Clients pay you</dt><dd>{rupees.format(income)}</dd></div><div><dt>Account costs</dt><dd>{rupees.format(number.clients * cost)}</dd></div><div><dt>In a year</dt><dd>{rupees.format(margin * 12)}</dd></div></dl>
      <small>Example: ten clients at ₹999 a month on a reseller Full account. Before tax and payment fees. Your account rates are shown in Partner Portal. Clients pay Meta for messages separately.</small>
    </div>
  </div>;
}
