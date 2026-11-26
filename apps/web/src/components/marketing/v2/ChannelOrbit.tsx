// Channel orbit (landing v2): the channels a team answers from circle the
// shared inbox. Pure CSS motion; labels stay readable for screen readers.

import type { LucideIcon } from "lucide-react";
import { Camera, Globe, Mail, MessageCircle, MessagesSquare, Phone, Send, Smartphone } from "lucide-react";
import styles from "./landing.module.css";

const OUTER: Array<{ label: string; Icon: LucideIcon; tone: string }> = [
  { label: "WhatsApp", Icon: MessageCircle, tone: "bg-[#e7f6ec] text-[#128c4a]" },
  { label: "Instagram", Icon: Camera, tone: "bg-[#fdeaf3] text-[#c13584]" },
  { label: "Messenger", Icon: MessagesSquare, tone: "bg-[#e8f0ff] text-[#2563eb]" },
  { label: "Website chat", Icon: Globe, tone: "bg-[#eef3e6] text-[#34571b]" },
  { label: "SMS", Icon: Smartphone, tone: "bg-[#f2f2f6] text-[#3f3f49]" },
];
const INNER: Array<{ label: string; Icon: LucideIcon; tone: string }> = [
  { label: "Email", Icon: Mail, tone: "bg-[#fff4e5] text-[#b45309]" },
  { label: "Calls", Icon: Phone, tone: "bg-[#ecebff] text-[#5147c3]" },
  { label: "Campaigns", Icon: Send, tone: "bg-[#e6f7f3] text-[#0f766e]" },
];

function Ring({ items, inner }: { items: typeof OUTER; inner?: boolean }) {
  const radius = inner ? "32cqw" : "50cqw";
  return (
    <div className={`${styles.ring} ${inner ? styles.ringInner : ""}`}>
      {items.map(({ label, Icon, tone }, i) => {
        const angle = (360 / items.length) * i + (inner ? 30 : 0);
        return (
          <div key={label} className={styles.satellite} style={{ transform: `rotate(${angle}deg) translateX(${radius}) rotate(${-angle}deg)` }}>
            <span className={`${styles.satelliteIcon} grid h-12 w-12 place-items-center rounded-2xl border border-white shadow-[0_10px_30px_rgba(23,23,31,.12)] ${tone}`}>
              <Icon aria-hidden="true" className="h-5 w-5" />
              <span className="sr-only">{label}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function ChannelOrbit({ productName }: { productName: string }) {
  return (
    <figure className={styles.orbit}>
      <Ring items={OUTER} />
      <Ring items={INNER} inner />
      <div className="absolute inset-[34%] grid place-items-center rounded-[28px] bg-[#12121a] text-center shadow-[0_24px_60px_rgba(18,18,26,.35)]">
        <span className="px-2 text-sm font-bold leading-tight text-white">{productName}<span className="block text-[11px] font-medium text-[#a9d38b]">one inbox</span></span>
      </div>
      <figcaption className="sr-only">WhatsApp, Instagram, Messenger, website chat, SMS, email and calls around one shared inbox</figcaption>
    </figure>
  );
}
