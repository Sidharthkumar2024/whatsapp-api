// Picture blocks shared by the feature, product, solution, industry and
// integration pages.
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CalendarClock, Check } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { customerPortalHref } from "../../../lib/portalLinks";
import { Reveal } from "../v2/Reveal";
import { SCREENS, type ScreenId } from "./screenCatalog";
import styles from "./screens.module.css";

export function ScreenPicture({ id, sizes = "(max-width: 900px) 100vw, 580px", priority = false }: { id: ScreenId; sizes?: string; priority?: boolean }) {
  const { width, height, alt } = SCREENS[id];
  return <Image src={`/product/${id}.jpg`} width={width} height={height} sizes={sizes} alt={alt} priority={priority} />;
}

export interface PictureCard { title: string; text: string; screen: ScreenId; href?: string; link?: string }
/** Tinted cards with a real screen in each. */
export function PictureCards({ items, heading = "h3" }: { items: readonly PictureCard[]; heading?: "h2" | "h3" }) {
  const Heading = heading;
  return <ul className={styles.wall} data-count={items.length}>{items.map(({ title, text, screen, href, link = "See how it works" }, index) => <li key={title}><Reveal className="h-full" delay={(index % 3) * 80}><article className={styles.card} data-tint={index % 4}>
    <div><Heading>{title}</Heading><p>{text}</p>{href && <Link href={href}>{link}<ArrowRight size={16} aria-hidden="true" /></Link>}</div>
    <figure><ScreenPicture id={screen} /></figure>
  </article></Reveal></li>)}</ul>;
}

/** Screens with their own words. `current` leaves out a link to the page you are on. */
export function ScreenWall({ ids, current }: { ids: readonly ScreenId[]; current?: string }) {
  return <PictureCards items={ids.map((screen) => { const { title, text, href } = SCREENS[screen]; return { title, text, screen, href: href === current ? undefined : href }; })} />;
}

export interface ScreenRow { title: string; text: string; screen: ScreenId; href?: string; link?: string }
/** Numbered rows, words on one side and the screen on the other. */
export function ScreenRows({ items }: { items: readonly ScreenRow[] }) {
  return <ol className={styles.rows}>{items.map(({ title, text, screen, href, link }, index) => <li key={title}>
    <Reveal className={styles.words}><span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span><h3>{title}</h3><p>{text}</p>{href && <Link href={href}>{link}<ArrowRight size={16} aria-hidden="true" /></Link>}</Reveal>
    <Reveal className={styles.frame} delay={90}><div data-tint={index % 4}><ScreenPicture id={screen} /></div></Reveal>
  </li>)}</ol>;
}

/** Short facts that sit around a hero picture. */
export function Chips({ items, children }: { items: readonly string[]; children: ReactNode }) {
  return <div className={styles.around}>{children}<ul>{items.slice(0, 3).map((text, index) => <li key={text} style={{ "--i": index } as CSSProperties}><Check size={16} aria-hidden="true" />{text}</li>)}</ul></div>;
}

export function DemoBand({ title, text }: { title: string; text: string }) {
  return <aside className={styles.band} aria-label={title}><div><h2>{title}</h2><p>{text}</p></div>
    <p><a href={customerPortalHref("/signup")}>Start free<ArrowRight size={17} aria-hidden="true" /></a><Link href="/contact-us"><CalendarClock size={17} aria-hidden="true" />Book a demo</Link></p></aside>;
}

export function MessageSamples({ items }: { items: ReadonlyArray<{ title: string; body: string; action?: string }> }) {
  return <ul className={styles.samples}>{items.map(({ title, body, action }, index) => <li key={title}><Reveal className="h-full" delay={index * 80}><article><h3>{title}</h3><div><p>{body}</p>{action && <b>{action}</b>}</div></article></Reveal></li>)}</ul>;
}
