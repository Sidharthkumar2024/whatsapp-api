"use client";

import Image from "next/image";
import { useState } from "react";
import { ArrowLeft, Bot, CheckCheck, CornerDownRight, Headphones, PackageCheck, Send, Truck } from "lucide-react";
import styles from "./orderInbox.module.css";

const examples = [
  { label: "Delivery", question: "Has my hoodie shipped?", answer: "Yes, it left this morning. Delivery is due Friday.", icon: Truck },
  { label: "Size", question: "Which size did I order?", answer: "You ordered the olive hoodie in medium. Would you like the size chart?", icon: PackageCheck },
  { label: "Talk to support", question: "Can I speak with someone?", answer: "Hi Mira, I’m Anya from support. How can I help?", icon: Headphones },
];

export function OrderInbox() {
  const [choice, choose] = useState(0);
  const [sent, send] = useState(false);
  const demo = examples[choice];
  return <section className={styles.frame} aria-label="Try a sample inbox conversation">
    <div className={styles.top}><div className={styles.avatar}>M</div>
      <div><strong>Mira Kapoor</strong><small>WhatsApp · Sample chat</small></div>
      <span><Headphones size={16}/> Anya</span>
    </div>
    <div className={styles.log}>
      <div className={styles.order}>
        <Image src="/demo/sidhita/olive-utility-hoodie.png" width={72} height={80} alt="Olive hoodie" unoptimized/>
        <div><small>ORDER #2048</small><strong>Utility hoodie</strong><small>Olive · Medium</small></div>
        <span><Truck size={16}/> In transit</span>
      </div>
      <div className={styles.bubble} key={choice}>{demo.question}</div>
      <div className={styles.assignment}><Bot size={17}/> Order enquiry <CornerDownRight size={14}/> Support</div>
      <div aria-live="polite"><div className={styles.answer} key={String(sent)+choice}>
        <small>{sent ? "Anya" : "Suggested reply"}</small>{demo.answer}
        {sent && <CheckCheck size={17} aria-label="Sample sent"/>}
      </div></div>
    </div>
    <div className={styles.actions}>
      <div>{examples.map((item,i)=><button type="button" key={item.label} aria-pressed={choice===i} onClick={()=>{choose(i);send(false);}}><item.icon size={16}/>{item.label}</button>)}</div>
      <button className={styles.send} type="button" onClick={()=>send(!sent)}>{sent ? <ArrowLeft size={16}/> : <Send size={16}/>}{sent ? "Try again" : "Send sample reply"}</button>
    </div>
  </section>;
}
