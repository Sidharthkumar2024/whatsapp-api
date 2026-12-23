"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, CheckCheck, MessageCircle, RotateCcw } from "lucide-react";
import styles from "./stories.module.css";

export function ChatStory({ chat, name }: {
  chat: readonly { from: string; text: string }[];
  name: string;
}) {
  const box = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [count, setCount] = useState(chat.length);
  const [manual, setManual] = useState(false);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    if (box.current) observer.observe(box.current);
    setCount(1);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (manual || !visible || count >= chat.length) return;
    const timer = window.setTimeout(() => setCount(n => n + 1), 1500);
    return () => window.clearTimeout(timer);
  }, [chat.length, visible, manual, count]);
  const done = count >= chat.length;
  return <figure ref={box} className={styles.stage}>
    <div className={styles.handset}>
      <figcaption><MessageCircle aria-hidden="true" /><span><b>{name}</b><small>Sample WhatsApp conversation</small></span></figcaption>
      <ol>{chat.map(({ from, text }, i) =>
        <li key={i} className={i < count ? styles.enter : styles.waiting} aria-hidden={i >= count} data-side={from}>
          <span className="sr-only">{from === "business" ? "Business" : "Customer"}</span>
          {text} {from === "business" && <CheckCheck size={15} aria-hidden="true" />}
        </li>)}</ol>
      <div className={styles.control}>
        <span>{count} / {chat.length}</span>
        <button type="button" onClick={() => { setManual(!done); setCount(done ? 1 : count + 1); }}>
          {done ? <>Replay chat <RotateCcw size={16}/></> : <>Next message <ArrowRight size={16}/></>}
        </button>
      </div>
    </div>
  </figure>;
}
