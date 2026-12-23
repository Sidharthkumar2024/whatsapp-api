"use client";

// Message types a business can send, each built up step by step on a phone.
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Bot, Check, ClipboardList, CreditCard, ExternalLink, GalleryHorizontal, ImageIcon, PackageCheck, Pause, Play, type LucideIcon } from "lucide-react";
import { useId, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { PhoneFrame } from "./PhoneFrame";
import styles from "./showcase.module.css";
import { useTurns } from "./useTurns";

const PHOTO = { olive: "/demo/sidhita/olive-utility-hoodie.png", charcoal: "/demo/sidhita/charcoal-travel-hoodie.png" };
const photo = (src: string) => <span className={styles.art}><Image src={src} width={240} height={240} alt="" /></span>;
const offer = <div className={styles.message}>{photo(PHOTO.olive)}<b>Winter layers are here</b><p>Hi Asha, the olive utility hoodie is back. Members save 15% until Sunday.</p></div>;
const action = (text: string) => <div className={styles.action}><ExternalLink size={14} aria-hidden="true" />{text}</div>;
const said = (text: string) => <span data-side="in">{text}</span>;
const sent = (text: string) => <span data-side="out">{text}</span>;
const note = (text: string) => <span data-side="card">{text}</span>;

interface Shot { chips: readonly string[]; title: string; view: ReactNode }
interface Story { key: string; label: string; Icon: LucideIcon; href: string; link: string; shots: readonly Shot[] }

const STORIES: readonly Story[] = [
  { key: "picture", label: "Picture offer", Icon: ImageIcon, href: "/features/templates", link: "See templates", shots: [
    { chips: ["Picture", "Message"], title: "Open with the product.", view: offer },
    { chips: ["Picture", "Message", "Button"], title: "Give them one clear next step.", view: <>{offer}{action("See the hoodie")}</> },
    { chips: ["Reply", "Team inbox"], title: "Pick up the reply in your inbox.", view: <>{offer}{action("See the hoodie")}{said("Do you have L?")}</> },
  ] },
  { key: "carousel", label: "Carousel", Icon: GalleryHorizontal, href: "/features/templates", link: "See carousel templates", shots: [
    { chips: ["Intro", "Card 1"], title: "Start with your best seller.", view: <><div className={styles.message}><p>Two new hoodies, picked for you.</p></div><div className={styles.carousel}><div>{photo(PHOTO.olive)}<b>Olive utility</b><em>View</em></div><div>{photo(PHOTO.charcoal)}<b>Charcoal travel</b><em>View</em></div></div></> },
    { chips: ["Swipe", "Card 2"], title: "Let customers swipe to compare.", view: <><div className={styles.message}><p>Two new hoodies, picked for you.</p></div><div className={styles.carousel} data-next><div>{photo(PHOTO.olive)}<b>Olive utility</b><em>View</em></div><div>{photo(PHOTO.charcoal)}<b>Charcoal travel</b><em>View</em></div></div></> },
  ] },
  { key: "order", label: "Order updates", Icon: PackageCheck, href: "/integration-library", link: "Connect your store", shots: [
    { chips: ["Store event", "Order number"], title: "Confirm the order straight away.", view: <>{note("Shopify order #1042")}{sent("Thanks, Asha! We have your order #1042.")}</> },
    { chips: ["Shipped", "Tracking"], title: "Share tracking before they ask.", view: <>{note("Shopify order #1042")}{sent("Thanks, Asha! We have your order #1042.")}{sent("It is on the way and should reach you on Friday.")}{action("Track order")}</> },
  ] },
  { key: "form", label: "WhatsApp form", Icon: ClipboardList, href: "/features/forms", link: "See forms", shots: [
    { chips: ["Question", "Open form"], title: "Ask without a long chat.", view: <>{sent("Tell us what you need and pick a time.")}{action("Book a visit")}</> },
    { chips: ["Service", "Date", "Time"], title: "Collect the details in one screen.", view: <div className={styles.form}><b>Book a visit</b>{[["Service", "Haircut"], ["Date", "Friday"], ["Time", "4:30 pm"]].map(([label, value]) => <p key={label}><small>{label}</small>{value}</p>)}<em>Send</em></div> },
    { chips: ["Answers", "Contact saved"], title: "See every answer with the contact.", view: <>{note("Form received: haircut, Friday 4:30 pm")}{sent("You are booked, Asha. See you on Friday.")}</> },
  ] },
  { key: "payment", label: "Payments", Icon: CreditCard, href: "/features/commerce", link: "See payments", shots: [
    { chips: ["Amount", "Payment link"], title: "Send the link while they are ready.", view: <>{said("I’ll take the olive one")}{sent("Great choice. Your total is ₹1,499.")}{action("Pay ₹1,499")}</> },
    { chips: ["Paid", "Order started"], title: "Know the moment it is paid.", view: <>{said("I’ll take the olive one")}{sent("Great choice. Your total is ₹1,499.")}{note("Payment received · ₹1,499")}{sent("Thank you! We are packing it now.")}</> },
  ] },
  { key: "ai", label: "AI reply", Icon: Bot, href: "/features/ai-agents", link: "See AI agents", shots: [
    { chips: ["Question", "Your documents"], title: "Answer from your own facts.", view: <>{said("Can I return it if it is too big?")}{sent("Yes, within 7 days if it is unworn. Would you like to swap the size?")}</> },
    { chips: ["Not sure", "Teammate"], title: "Bring in a person when it matters.", view: <>{said("It arrived damaged")}{note("AI passed this chat to Meera")}{sent("I’m sorry about that, Asha. I can send a new one today.")}</> },
  ] },
];
const TURNS = STORIES.flatMap((story, tab) => story.shots.map((_, shot) => ({ tab, shot })));
const TURN = 3600;

export function MessageShowcase() {
  const { box, active, playing, canPlay, wanted, choose, toggle } = useTurns(TURNS.length, TURN);
  const id = useId();
  const now = TURNS[active];
  const open = (tab: number, shot = 0) => choose(TURNS.findIndex((turn) => turn.tab === tab && turn.shot === shot));
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = STORIES.length - 1;
    const next = { ArrowRight: now.tab === last ? 0 : now.tab + 1, ArrowLeft: now.tab ? now.tab - 1 : last, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault(); open(next); document.getElementById(`${id}-tab-${next}`)?.focus();
  };
  return <div ref={box} className={styles.showcase}>
    <div role="tablist" aria-label="Message types" onKeyDown={move} className={styles.tabs}>
      {STORIES.map(({ key, label, Icon, shots }, index) => <button key={key} type="button" role="tab" id={`${id}-tab-${index}`} aria-controls={`${id}-panel-${index}`} aria-selected={index === now.tab} tabIndex={index === now.tab ? 0 : -1} onClick={() => open(index)}>
        <Icon size={17} aria-hidden="true" />{label}
        {playing && index === now.tab && <i style={{ animationDuration: `${TURN * shots.length}ms` }} aria-hidden="true" />}
      </button>)}
    </div>
    <div className={styles.stage}>
      {canPlay && <button type="button" className={styles.pause} onClick={toggle} aria-label={wanted ? "Pause message examples" : "Play message examples"}>{wanted ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}</button>}
      {STORIES.map((story, tab) => {
        const at = tab === now.tab ? now.shot : 0;
        const shot = story.shots[at];
        return <div key={story.key} role="tabpanel" id={`${id}-panel-${tab}`} aria-labelledby={`${id}-tab-${tab}`} hidden={tab !== now.tab} className={styles.scene}>
          <div className={styles.copy}>
            <div className={styles.build}><p>Step {at + 1} of {story.shots.length}</p><ul key={at}>{shot.chips.map((chip, index) => <li key={chip} style={{ "--i": index } as CSSProperties}><Check size={14} aria-hidden="true" />{chip}</li>)}</ul></div>
            <div><h3 key={at}>{shot.title}</h3><Link href={story.href}>{story.link}<ArrowRight size={16} aria-hidden="true" /></Link>
              <div className={styles.shots}>{story.shots.map((item, index) => <button key={item.title} type="button" aria-label={`${story.label}, step ${index + 1}`} aria-current={index === at ? "step" : undefined} onClick={() => open(tab, index)}><i /></button>)}</div></div>
          </div>
          <PhoneFrame name="Rivaaz Studio" status="Sample chat"><div key={at} className={styles.lines}>{shot.view}</div></PhoneFrame>
        </div>;
      })}
    </div>
  </div>;
}
