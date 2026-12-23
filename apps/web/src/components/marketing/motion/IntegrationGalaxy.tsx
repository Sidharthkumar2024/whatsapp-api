// Connections circling the inbox. Every badge opens its setup page, and the
// rings stop while someone points at or tabs into them.
import Image from "next/image";
import Link from "next/link";
import { Building2, FileInput, Plug, Store, type LucideIcon } from "lucide-react";
import type { CSSProperties } from "react";
import { INTEGRATION_PAGES, integrationLogo } from "../../../content/integrationPages";
import styles from "./showcase.module.css";

const ICONS: Record<string, LucideIcon> = { "property-portals": Building2, indiamart: Store, "website-forms": FileInput };
const RINGS = [
  { size: 34, items: INTEGRATION_PAGES.slice(0, 3) },
  { size: 65, items: INTEGRATION_PAGES.slice(3, 9) },
  { size: 95, items: INTEGRATION_PAGES.slice(9) },
];

export function IntegrationGalaxy() {
  return <div className={styles.galaxy}>
    <div className={styles.plane}>{RINGS.map(({ size, items }, ring) => <div key={size} className={styles.ring} style={{ "--size": `${size}%`, "--time": `${70 + ring * 25}s`, "--way": ring % 2 ? "reverse" : "normal", "--back": ring % 2 ? "normal" : "reverse" } as CSSProperties}>
      <ul>{items.map((item, index) => {
        const angle = (360 / items.length * index + ring * 25) * Math.PI / 180;
        const logo = integrationLogo(item);
        const Icon = ICONS[item.slug] ?? Plug;
        return <li key={item.slug} style={{ left: `${(50 + 50 * Math.cos(angle)).toFixed(3)}%`, top: `${(50 + 50 * Math.sin(angle)).toFixed(3)}%` }}>
          <Link href={`/integration-library/${item.slug}`} aria-label={item.name}>{logo ? <Image src={logo} width={32} height={32} alt="" /> : <Icon size={25} aria-hidden="true" />}<span aria-hidden="true">{item.name}</span></Link>
        </li>;
      })}</ul>
    </div>)}</div>
    <div className={styles.core}><Image src="/brand/nexadly-mark.png" width={48} height={48} alt="" /><span>Nexadly</span></div>
  </div>;
}
