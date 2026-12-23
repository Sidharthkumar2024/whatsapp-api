"use client";

// Try-it demo: comment a keyword on a sample post and watch the private reply,
// the saved contact and the follow-up. Runs in the browser with sample data;
// nothing is sent.

import { AtSign, Check, Heart, MessageCircle, RotateCcw, Send } from "lucide-react";
import { useEffect, useState } from "react";
import styles from "./motion.module.css";

const WORDS = [
  { word: "PRICE", reply: "Hi! The linen shirt is ₹1,499, with free delivery this week.", button: "See sizes", tag: "Asked for price" },
  { word: "SIZE", reply: "We have S to XL in stock. Shall I send the size guide?", button: "Send size guide", tag: "Needs size help" },
  { word: "BOOK", reply: "Our stylist is free at 11 am and 4 pm tomorrow. Which suits you?", button: "Pick a time", tag: "Wants a visit" },
] as const;
const STEPS = ["Comment noticed", "Keyword matched", "Private reply sent", "Contact saved with a tag"] as const;

export function CommentDemo() {
  const [picked, setPicked] = useState<number | null>(null);
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (picked === null || step >= STEPS.length) return;
    const timer = window.setTimeout(() => setStep(step + 1), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 750);
    return () => window.clearTimeout(timer);
  }, [picked, step]);
  const choice = picked === null ? null : WORDS[picked];
  return <div className={styles.comment} role="group" aria-label="Comment to message demo">
    <div className={styles.post}>
      <p className={styles.postHead}><i aria-hidden="true">R</i>Rivaaz Studio<small>Sample post</small></p>
      <div className={styles.postArt} aria-hidden="true"><b>New linen edit</b><span>Comment PRICE, SIZE or BOOK</span></div>
      <p className={styles.postBar} aria-hidden="true"><Heart size={18} /><MessageCircle size={18} /><Send size={18} /></p>
      {choice && <p className={styles.typed}><b>you</b> {choice.word}</p>}
      <p className={styles.hint} id="comment-demo-hint">{choice ? "Your comment is in. Try another word." : "Tap a word to comment"}</p>
      <div className={styles.words} aria-describedby="comment-demo-hint">{WORDS.map(({ word }, index) => <button key={word} type="button" aria-pressed={picked === index} onClick={() => { setPicked(index); setStep(0); }}>{word}</button>)}</div>
    </div>
    <ol className={styles.checks}>{STEPS.map((text, index) => <li key={text} data-state={index < step ? "done" : choice && index === step ? "now" : "next"}><i aria-hidden="true">{index < step ? <Check size={14} /> : index + 1}</i>{text}</li>)}</ol>
    <div className={styles.direct}>
      <p className={styles.postHead}><i aria-hidden="true"><AtSign size={15} /></i>Private message<small>Sample</small></p>
      <div className={styles.thread} aria-live="polite">
        {choice && step >= 3 ? <><span>{choice.reply}</span><b>{choice.button}</b></> : <em>{choice ? "Preparing the reply…" : "The reply appears here"}</em>}
      </div>
      <p className={styles.saved} data-on={step >= 4 || undefined}>{choice && step >= 4 ? <><Check size={16} aria-hidden="true" />Saved: {choice.tag}</> : "No contact yet"}</p>
      <button type="button" className={styles.again} disabled={!choice} onClick={() => { setPicked(null); setStep(0); }}><RotateCcw size={15} aria-hidden="true" />Start again</button>
    </div>
  </div>;
}
