"use client";

// The Hindi reels in one row. It moves along by itself while on screen, and
// each reel opens in a tall player.
import Link from "next/link";
import { ArrowLeft, ArrowRight, Pause, Play, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./story.module.css";
import { useTurns } from "./useTurns";

const REELS = [
  { id: "order-lookup", title: "Where is my order?", text: "Match the order to the customer, or pass it to support.", href: "/features/workflows" },
  { id: "enquiry-form", title: "Take a booking enquiry", text: "Ask for a service and a time in a WhatsApp form.", href: "/features/forms" },
  { id: "support-route", title: "Hand a chat to a teammate", text: "Let the next person read the chat before they reply.", href: "/features/inbox" },
  { id: "tags-segments", title: "Tags, segments and consent", text: "Send campaigns only to people who agreed.", href: "/features/campaigns" },
  { id: "pdf-qa", title: "Answers from your PDF", text: "Add your documents and test the answers first.", href: "/features/ai-agents" },
  { id: "whatsapp-calling-beta", title: "Incoming WhatsApp calls", text: "In beta. Your number must be eligible with Meta.", href: "/features/calling" },
] as const;

export function ReelSlider() {
  const { box, active, canPlay, wanted, choose, toggle } = useTurns(REELS.length, 4500);
  const row = useRef<HTMLUListElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<(typeof REELS)[number] | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const list = row.current;
    const card = list?.children[active] as HTMLElement | undefined;
    // Scrolls the row only, never the page.
    if (list && card) list.scrollTo({ left: card.offsetLeft - list.offsetLeft, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [active]);
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);

  return <div ref={box} className={styles.reels}>
    <ul ref={row} aria-label="Hindi reels" tabIndex={0}>{REELS.map((reel, index) => <li key={reel.id} data-active={index === active}>
      <button type="button" aria-label={`Play reel: ${reel.title}`} onClick={() => { choose(index); setOpen(reel); }}>
        {/* The covers are cropped to the artwork above their built-in captions. */}
        <span className={styles.cover} style={{ backgroundImage: `url(/demos/reels/${reel.id}.jpg)` }} />
        <i aria-hidden="true"><Play size={20} fill="currentColor" /></i>
      </button>
      <h3>{reel.title}</h3><p>{reel.text}</p>
      <Link href={reel.href}>Setup details<ArrowRight size={15} aria-hidden="true" /></Link>
    </li>)}</ul>
    <div className={styles.reelBar}>
      <div>{REELS.map((reel, index) => <button key={reel.id} type="button" aria-label={`Go to reel ${index + 1}`} aria-current={index === active ? "true" : undefined} onClick={() => choose(index)}><i /></button>)}</div>
      {canPlay && <button type="button" onClick={toggle} aria-label={wanted ? "Pause the slider" : "Play the slider"}>{wanted ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}</button>}
      <button type="button" aria-label="Previous reel" onClick={() => choose((active + REELS.length - 1) % REELS.length)}><ArrowLeft size={19} aria-hidden="true" /></button>
      <button type="button" aria-label="Next reel" onClick={() => choose((active + 1) % REELS.length)}><ArrowRight size={19} aria-hidden="true" /></button>
    </div>
    {open && <dialog ref={dialog} className={styles.reelDialog} aria-label={open.title} onClose={() => setOpen(null)} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div><h3>{open.title}</h3><button type="button" aria-label="Close reel" onClick={() => dialog.current?.close()}><X size={21} aria-hidden="true" /></button></div>
      <video controls autoPlay playsInline src={`/demos/reels/${open.id}.mp4`} aria-label={open.title} />
    </dialog>}
  </div>;
}
