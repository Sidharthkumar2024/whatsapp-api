"use client";

// Try-it demo: comment a keyword on a sample post and watch the private reply,
// the saved contact and the follow-up. It plays by itself until someone taps a
// word. Runs in the browser with sample data; nothing is sent.

import Image from "next/image";
import { Bookmark, Check, Heart, MessageCircle, Pause, Send, UserPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./story.module.css";

const PHOTO = "/demo/sidhita/olive-utility-hoodie.png";
const WORDS = [
  { word: "PRICE", reply: "Hi Asha! It is ₹1,499, with free delivery this week.", button: "See sizes", answer: "Medium please", tag: "Asked for price" },
  { word: "SIZE", reply: "We have S to XL in stock. Shall I send the size guide?", button: "Open size guide", answer: "Yes, thank you", tag: "Needs size help" },
  { word: "BOOK", reply: "You can try it in store. We are free at 11 am and 4 pm tomorrow.", button: "Pick a time", answer: "4 pm works", tag: "Wants a visit" },
] as const;
const STEPS = ["Comment noticed", "Keyword matched", "Private reply sent", "Contact saved"] as const;
const LAST = STEPS.length + 1;

export function CommentDemo() {
  const box = useRef<HTMLDivElement>(null);
  // Starts finished, so the panel is never empty.
  const [picked, setPicked] = useState(0);
  const [step, setStep] = useState(LAST);
  const [auto, setAuto] = useState(false);
  const used = useRef(false);
  useEffect(() => {
    if (!box.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const observer = new IntersectionObserver(([entry]) => { if (!used.current) setAuto(entry.isIntersecting); }, { threshold: 0.35 });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (step >= LAST && !auto) return;
    const quiet = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      if (step < LAST) setStep(step + 1);
      else { setPicked((picked + 1) % WORDS.length); setStep(0); }
    }, quiet ? 0 : step >= LAST ? 5000 : 550);
    return () => window.clearTimeout(timer);
  }, [auto, picked, step]);
  const choice = WORDS[picked];
  const pick = (index: number) => { used.current = true; setAuto(false); setPicked(index); setStep(0); };

  return <div ref={box} className={styles.comment} role="group" aria-label="Comment to message demo">
    <div className={styles.post}>
      <p className={styles.postHead}><i aria-hidden="true">R</i><span>Rivaaz Studio<small>Sample post</small></span></p>
      <div className={styles.postArt}><Image src={PHOTO} width={300} height={398} alt="Olive hoodie with patch pockets" /><b>The winter edit</b></div>
      <p className={styles.postBar} aria-hidden="true"><Heart size={21} /><MessageCircle size={21} /><Send size={21} /><Bookmark size={21} /></p>
      <p className={styles.caption}><b>Rivaaz Studio</b> Warm, roomy and back in stock. Comment PRICE, SIZE or BOOK.</p>
      <p key={choice.word} className={styles.typed}><i aria-hidden="true">A</i><span><b>Asha</b> {choice.word}</span></p>
      <div className={styles.hint}><p id="comment-demo-hint">Tap a word to comment</p>{auto && <button type="button" aria-label="Pause the comment example" onClick={() => { used.current = true; setAuto(false); }}><Pause size={16} aria-hidden="true" /></button>}</div>
      <div className={styles.words} aria-describedby="comment-demo-hint">{WORDS.map(({ word }, index) => <button key={word} type="button" aria-pressed={picked === index} onClick={() => pick(index)}>{word}</button>)}</div>
    </div>
    <ol className={styles.checks}>{STEPS.map((text, index) => <li key={text} data-state={index < step ? "done" : index === step ? "now" : "next"}><i aria-hidden="true">{index < step ? <Check size={15} /> : index + 1}</i>{text}</li>)}</ol>
    <div className={styles.direct}>
      <p className={styles.postHead}><i aria-hidden="true">R</i><span>Private message<small>Sample chat with Asha</small></span></p>
      <div className={styles.thread} aria-live={auto ? "off" : "polite"}>
        <div className={styles.quote}><Image src={PHOTO} width={44} height={58} alt="" /><p><small>Asha commented on your post</small><b>{choice.word}</b></p></div>
        {step >= 3 ? <><span data-side="out">{choice.reply}</span><b data-side="out">{choice.button}</b></> : step >= 1 && <em aria-label="Preparing the reply"><i /><i /><i /></em>}
        {step >= LAST && <span data-side="in">{choice.answer}</span>}
      </div>
      <p className={styles.saved} data-on={step >= 4 || undefined}><UserPlus size={18} aria-hidden="true" /><span>{step >= 4 ? <><b>Asha</b> saved to contacts</> : "Waiting for the reply"}</span>{step >= 4 && <small>{choice.tag}</small>}</p>
    </div>
  </div>;
}
