// Integration logos circling the inbox. Decorative; the full list is below it.
import Image from "next/image";
import { INTEGRATION_PAGES, integrationLogo } from "../../../content/integrationPages";
import landing from "../v3/landing.module.css";

const LOGOS = INTEGRATION_PAGES.map(integrationLogo).filter((src) => src !== undefined && src !== "");

function Ring({ items, size, reverse, offset = 0 }: { items: readonly (string | undefined)[]; size: number; reverse?: boolean; offset?: number }) {
  return <><div className={landing.orbitRing} style={{ inset: `${50 - size / 2}%` }} />
    <div className={`${landing.orbitSpin} ${reverse ? landing.orbitSpinReverse : ""}`}>{items.map((src, index) => {
      const angle = (360 / items.length * index + offset) * Math.PI / 180;
      return <span key={src} className={`${landing.orbitBadge} grid h-14 w-14 place-items-center rounded-full bg-white shadow-[0_10px_28px_rgba(10,10,11,.12)] ring-1 ring-black/5`}
        style={{ left: `${(50 + size / 2 * Math.cos(angle)).toFixed(3)}%`, top: `${(50 + size / 2 * Math.sin(angle)).toFixed(3)}%` }}><Image src={src!} width={30} height={30} alt="" className="h-[30px] w-[30px] object-contain" /></span>;
    })}</div></>;
}

export function LogoOrbit() {
  return <div className={landing.orbit} aria-hidden="true">
    <Ring items={LOGOS.slice(0, 8)} size={88} /><Ring items={LOGOS.slice(8)} size={54} reverse offset={24} />
    <div className="absolute inset-[30%]"><span className={landing.ripple} /><span className={landing.ripple} /></div>
    <div className="absolute inset-[39%] grid place-items-center rounded-full bg-white shadow-[0_16px_40px_rgba(10,10,11,.14)] ring-1 ring-black/5"><Image src="/brand/nexadly-mark.png" width={44} height={44} alt="" /></div>
  </div>;
}
