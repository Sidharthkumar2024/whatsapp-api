import { CalendarCheck, ClipboardList, CreditCard, Megaphone, MessageCircle, Sparkles, User } from "lucide-react";
import styles from "./story.module.css";

const TOOLS = [
  { Icon: MessageCircle, label: "Shared inbox", x: 16, y: 16 }, { Icon: Megaphone, label: "Campaigns", x: 84, y: 16 },
  { Icon: Sparkles, label: "AI agent", x: 11, y: 50 }, { Icon: CreditCard, label: "Payments", x: 89, y: 50 },
  { Icon: ClipboardList, label: "Forms", x: 16, y: 84 }, { Icon: CalendarCheck, label: "Bookings", x: 84, y: 84 },
] as const;

export function CustomerHub() {
  return <div className={styles.hub}>
    <svg className={styles.lines} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{TOOLS.map(({ label, x, y }) => <path key={label} vectorEffect="non-scaling-stroke" d={`M50 50C${(50 + x) / 2} 50 ${(50 + x) / 2} ${y} ${x} ${y}`} />)}</svg>
    <p className={styles.core}><User size={26} aria-hidden="true" />One customer</p>
    <ul>{TOOLS.map(({ Icon, label, x, y }) => <li key={label} style={{ left: `${x}%`, top: `${y}%` }}><Icon size={19} aria-hidden="true" />{label}</li>)}</ul>
  </div>;
}
