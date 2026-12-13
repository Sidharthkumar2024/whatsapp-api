// Channels circling the inbox (landing v3). Two thin rings turn slowly; the
// badges counter-turn so icons stay upright. Pure CSS motion.

import Image from "next/image";
import { Glyph, type GlyphSpec } from "./Glyph";
import styles from "./landing.module.css";

type Badge = { label: string; glyph: GlyphSpec };

function Ring({ items, size, reverse = false, offset = 0 }: { items: ReadonlyArray<Badge>; size: number; reverse?: boolean; offset?: number }) {
  const radius = size / 2;
  return (
    <>
      <div className={styles.orbitRing} style={{ inset: `${50 - radius}%` }} aria-hidden="true" />
      <div className={`${styles.orbitSpin} ${reverse ? styles.orbitSpinReverse : ""}`}>
        {items.map(({ label, glyph }, i) => {
          const angle = ((360 / items.length) * i + offset) * (Math.PI / 180);
          return (
            <span key={label} className={`${styles.orbitBadge} grid h-12 w-12 place-items-center rounded-full bg-white shadow-[0_10px_28px_rgba(10,10,11,.12)] ring-1 ring-black/5`}
              style={{ left: `${50 + radius * Math.cos(angle)}%`, top: `${50 + radius * Math.sin(angle)}%` }}>
              <Glyph spec={glyph} className="h-[22px] w-[22px]" />
              <span className="sr-only">{label}</span>
            </span>
          );
        })}
      </div>
    </>
  );
}

export function HubOrbit({ outer, inner, label }: { outer: ReadonlyArray<Badge>; inner: ReadonlyArray<Badge>; label: string }) {
  return (
    <figure className={styles.orbit}>
      <div className={styles.orbitRing} style={{ inset: "35%" }} aria-hidden="true" />
      <Ring items={outer} size={88} />
      <Ring items={inner} size={56} reverse offset={30} />
      <div aria-hidden="true" className="absolute inset-[30%]"><span className={styles.ripple} /><span className={styles.ripple} /></div>
      <div className="absolute inset-[39%] grid place-items-center rounded-full bg-white shadow-[0_16px_40px_rgba(10,10,11,.14)] ring-1 ring-black/5">
        <Image src="/brand/nexadly-mark.png" width={44} height={44} alt="" />
      </div>
      <figcaption className="sr-only">{label}</figcaption>
    </figure>
  );
}
