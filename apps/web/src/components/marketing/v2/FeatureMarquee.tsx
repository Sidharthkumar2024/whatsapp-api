// Endless strip of feature names (landing v2). The second copy is hidden
// from screen readers; motion stops for reduced-motion visitors.

import type { LucideIcon } from "lucide-react";
import styles from "./landing.module.css";

export function FeatureMarquee({ items, dark = false }: { items: ReadonlyArray<{ label: string; Icon: LucideIcon }>; dark?: boolean }) {
  const row = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined} className="flex shrink-0 items-center gap-8 pe-8">
      {items.map(({ label, Icon }) => (
        <li key={label} className={`flex items-center gap-2 whitespace-nowrap text-sm font-semibold ${dark ? "text-[#dfe9d6]" : "text-[#3f3f49]"}`}>
          <Icon aria-hidden="true" className={`h-4 w-4 ${dark ? "text-[#a9d38b]" : "text-[#34571b]"}`} />
          {label}
        </li>
      ))}
    </ul>
  );
  return (
    <div className={`${styles.marquee} overflow-hidden`}>
      <div className={styles.marqueeTrack}>
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}
