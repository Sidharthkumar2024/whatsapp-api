"use client";

// Lesson films in one row. It moves along by itself while on screen, and each
// film opens in a player with captions.
import Link from "next/link";
import { ArrowLeft, ArrowRight, Play, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./story.module.css";
import { useTurns } from "./useTurns";
import { filmLength } from "../../../../app/learn/LessonFilms";
import { LESSON_VIDEOS } from "../../../../app/learn/lessonVideos";

const LESSONS = [
  { id: "connect-whatsapp", text: "Sign in with Meta and choose your number." },
  { id: "team-inbox", text: "Answer a customer and hand the chat to a teammate." },
  { id: "chatbot", text: "Start from a template and test it before it goes live." },
  { id: "campaigns", text: "Message only the customers who agreed." },
  { id: "whatsapp-forms", text: "Collect a booking or an enquiry inside the chat." },
  { id: "ai-agent", text: "Add your documents and test the answers first." },
  { id: "payment-links", text: "Connect your gateway and collect money in a chat." },
  { id: "white-label", text: "Put your own brand on the customer portal." },
].flatMap(({ id, text }) => LESSON_VIDEOS.filter((film) => film.id === id).map((film) => ({ ...film, text })));

export function ReelSlider() {
  const { box, active, choose } = useTurns(LESSONS.length, 4500);
  const row = useRef<HTMLUListElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState<(typeof LESSONS)[number] | null>(null);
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
    <ul ref={row} aria-label="Lesson films" tabIndex={0}>{LESSONS.map((film, index) => <li key={film.id} data-active={index === active}>
      <button type="button" aria-label={`Play lesson: ${film.title}`} onClick={() => { choose(index); setOpen(film); }}>
        <img className={styles.cover} src={`/demos/learn/${film.id}.jpg`} alt="" width={960} height={540} loading="lazy" decoding="async" />
        <i aria-hidden="true"><Play size={20} fill="currentColor" /></i>
        <span className={styles.length}>{filmLength(film.seconds)}</span>
      </button>
      <h3>{film.title}</h3><p>{film.text}</p>
      <Link href={`/learn/guide/${film.guideId}`} aria-label={`Read the steps: ${film.title}`}>Read the steps<ArrowRight size={15} aria-hidden="true" /></Link>
    </li>)}</ul>
    <div className={styles.reelBar}>
      <div>{LESSONS.map((film, index) => <button key={film.id} type="button" aria-label={`Go to lesson ${index + 1}`} aria-current={index === active ? "true" : undefined} onClick={() => choose(index)}><i /></button>)}</div>
      <button type="button" aria-label="Previous lesson" onClick={() => choose((active + LESSONS.length - 1) % LESSONS.length)}><ArrowLeft size={19} aria-hidden="true" /></button>
      <button type="button" aria-label="Next lesson" onClick={() => choose((active + 1) % LESSONS.length)}><ArrowRight size={19} aria-hidden="true" /></button>
    </div>
    {open && <dialog ref={dialog} className={styles.reelDialog} aria-label={open.title} onClose={() => setOpen(null)} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div><h3>{open.title}</h3><button type="button" aria-label="Close lesson" onClick={() => dialog.current?.close()}><X size={21} aria-hidden="true" /></button></div>
      <video controls autoPlay playsInline poster={`/demos/learn/${open.id}.jpg`} aria-label={open.title}>
        <source src={`/demos/learn/${open.id}.mp4`} type="video/mp4" />
        <track kind="captions" src={`/demos/learn/${open.id}.vtt`} srcLang="en" label="English" />
      </video>
    </dialog>}
  </div>;
}
