"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, MessageCircle, Pause, Play, ShoppingBag, Sparkles, Users } from "lucide-react";
import styles from "./walkthrough.module.css";

const DEMOS = [
  { id: "inbox", label: "Team inbox", status: "Product walkthrough", title: "A question becomes a conversation.", description: "Bring the customer's message, history and next step into one place. Assign a teammate when the conversation needs a person.", prompt: "Help a customer find the right next step", steps: ["Customer sends a question", "Review context and assign an agent", "Your team replies from the shared inbox"], event: "Assigned to customer support", reply: "Hi! I can help you with your order. What would you like to know?", href: "/features/inbox", Icon: MessageCircle },
  { id: "campaign", label: "Campaigns", status: "Product walkthrough", title: "A useful message. The right audience.", description: "Choose opted-in contacts, personalise an approved template and review the campaign before dispatch. Track the delivery results your provider reports.", prompt: "Prepare a helpful follow-up for opted-in customers", steps: ["Select consented contacts", "Choose an approved template", "Review, schedule and follow delivery"], event: "Campaign draft ready for review", reply: "Hello {{1}}, your requested product update is ready. Tap below to see the details.", href: "/features/campaigns", Icon: Users },
  { id: "commerce", label: "Commerce", status: "Product walkthrough", title: "Keep the order in the conversation.", description: "Connect your store, keep order context close and help shoppers with useful updates. Shopify and WooCommerce setup stays with your workspace integrations.", prompt: "Bring an order enquiry into the team inbox", steps: ["Connect your store", "Match the customer and order", "Reply with the relevant order update"], event: "Order context available to the team", reply: "I found the order linked to your account. Let me check its latest update for you.", href: "/features/commerce", Icon: ShoppingBag },
  { id: "ads", label: "Ads Agent", status: "Coming soon · concept preview", title: "From a campaign brief to a clear review.", description: "An original preview of a planned workflow: describe the offer, inspect creative options and review audience and spend. Publishing ads is not available in this demo.", prompt: "Prepare a launch campaign for my store", steps: ["Describe your offer", "Review creative and audience concepts", "Approve the plan before any future publishing"], event: "Concept only · no ad created or published", reply: "Your team stays in control of creative, audience and spend. This preview does not contact Meta.", href: "/feature-preview/ads-planner", Icon: Sparkles },
] as const;

export function ProductWalkthrough() {
  const host = useRef<HTMLElement>(null);
  const [selected, select] = useState(0);
  const [paused, pause] = useState(false);
  const demo = DEMOS[selected];
  useEffect(() => {
    let cancelled = false;
    let cleanup = () => {};
    import("gsap").then(({ gsap }) => {
      if (cancelled || !host.current) return;
      const media = gsap.matchMedia();
      media.add("(prefers-reduced-motion: no-preference)", () => {
        const context = gsap.context(() => {
          const timeline = gsap.timeline({ repeat: -1, repeatDelay: 2, paused: true });
          timeline.fromTo("[data-demo-card]", { y: 16, rotateX: 6, opacity: 0.65 }, { y: 0, rotateX: 0, opacity: 1, stagger: 0.18, duration: 0.6, ease: "power2.out" })
            .to("[data-demo-float]", { y: -6, duration: 1.4, yoyo: true, repeat: 1, ease: "sine.inOut" });
          let visible = false;
          const update = () => { if (visible && !document.hidden && !paused) timeline.play(); else timeline.pause(); };
          const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); }, { threshold: 0.15 });
          observer.observe(host.current!); document.addEventListener("visibilitychange", update);
          return () => { observer.disconnect(); document.removeEventListener("visibilitychange", update); timeline.kill(); };
        }, host);
        return () => context.revert();
      }, host);
      cleanup = () => media.revert();
    });
    return () => { cancelled = true; cleanup(); };
  }, [selected, paused]);

  return <section ref={host} className={styles.section} aria-labelledby="walkthrough-title">
    <div className={styles.intro}><p className={styles.eyebrow}>NEXA FLOW, IN MOTION</p><h2 id="walkthrough-title">See the next step.<br /><span>Before you take it.</span></h2><p>Explore the flow of a customer conversation. These are illustrative product demos, with future features clearly marked.</p></div>
    <div className={styles.choices} aria-label="Choose a product demonstration">{DEMOS.map((item, index) => <button type="button" key={item.id} aria-pressed={selected === index} onClick={() => select(index)}><item.Icon aria-hidden="true" size={18} />{item.label}{item.id === "ads" && <small>Soon</small>}</button>)}</div>
    <div className={styles.layout}>
      <div className={styles.copy}><span className={styles.badge}>{demo.status}</span><h3>{demo.title}</h3><p>{demo.description}</p><ol>{demo.steps.map((step, index) => <li key={step}><span>{index + 1}</span>{step}</li>)}</ol><a href={demo.href}>Explore this workflow <ArrowRight aria-hidden="true" size={17} /></a></div>
      <div className={styles.stage} aria-label={`${demo.label} illustrative preview`}>
        <div className={styles.grid} aria-hidden="true" />
        <div data-demo-card className={styles.workspace}>
          <div className={styles.chrome}><span className={styles.mark}>N</span><strong>Nexa Flow</strong><span>Demo workspace</span></div>
          <div className={styles.screen}><aside><MessageCircle size={19} /><Users size={19} /><ShoppingBag size={19} /><Sparkles size={19} /></aside><div className={styles.screenContent}><p className={styles.smallLabel}>YOUR NEXT STEP</p><h4>{demo.prompt}</h4><div className={styles.customer}>Hi, could you help me with this?</div><div className={styles.reply}><span>Nexa Flow · illustrative reply</span>{demo.reply}</div><div className={styles.action}><Check size={15} aria-hidden="true" />{demo.event}</div></div></div>
        </div>
        <div data-demo-card data-demo-float className={styles.floating}><demo.Icon size={21} aria-hidden="true" /><div><strong>Context travels with the chat</strong><span>Your team chooses the next action</span></div></div>
      </div>
    </div>
    <div className={styles.controls}><button type="button" onClick={() => pause(!paused)} aria-pressed={paused}>{paused ? <Play size={16} /> : <Pause size={16} />}{paused ? "Play motion" : "Pause motion"}</button><span>No messages, ads or payments are sent by this preview.</span><a href="/product-tour">Watch the product film <ArrowRight size={15} /></a></div>
  </section>;
}
