"use client";

import Link from "next/link";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { ArrowRight, BarChart3, Bot, Check, CheckCheck, Inbox, Megaphone, MessageCircle, ShoppingBag, Workflow } from "lucide-react";
import { PRODUCT_NAME } from "../../../lib/brand";
import styles from "./LandingExperience.module.css";

const views = [
  { key: "inbox", label: "Inbox", Icon: Inbox, title: "Every conversation. A clear owner.", description: "A shared space for your team to reply with context.", href: "/features/inbox" },
  { key: "automation", label: "Automation", Icon: Workflow, title: "Build the next step into the conversation.", description: "Connect a greeting, a question and a handover visually.", href: "/features/workflows" },
  { key: "commerce", label: "Commerce", Icon: ShoppingBag, title: "Bring the order into the conversation.", description: "Keep product enquiries and linked orders together.", href: "/features/integrations" },
  { key: "campaigns", label: "Campaigns", Icon: Megaphone, title: "The right message. A considered audience.", description: "Review consent, an approved template and your send.", href: "/features/campaigns" },
  { key: "analytics", label: "Analytics", Icon: BarChart3, title: "See what happened after you hit send.", description: "Review activity, delivery and your team's workload.", href: "/features/analytics" },
] as const;

function InboxPreview() {
  return <div className={styles.inboxPreview}>
    <div className={styles.conversations}>
      <p className={styles.smallLabel}>Conversations</p>
      {[['P', 'Priya', 'A hair spa tomorrow?'], ['A', 'Arjun', 'Thanks for the details'], ['M', 'Meera', 'Can I reschedule?']].map(([initial, name, message], index) => <div key={name} className={`${styles.contact} ${index === 0 ? styles.activeContact : ''}`}>
        <span className={styles.avatar}>{initial}</span><div><strong>{name}</strong><p>{message}</p></div>
      </div>)}
      <div className={styles.contactNote}><Check aria-hidden="true" size={13} /> One chat, one owner</div>
    </div>
    <div className={styles.thread}>
      <div className={styles.threadHeader}><span className={styles.avatar}>P</span><div><strong>Priya</strong><span><MessageCircle aria-hidden="true" size={11} /> WhatsApp</span></div><span className={styles.assignee}>Asha</span></div>
      <div className={styles.messages}>
        <span className={styles.dateLabel}>Example conversation</span>
        <p className={styles.incoming}>I'd love a hair spa tomorrow. Any slots?</p>
        <p className={styles.outgoing}>Of course! We have 11:30 AM and 4:00 PM. Which works for you?<CheckCheck aria-label="Read" size={14} /></p>
        <p className={styles.incoming}>11:30 is perfect, thank you!</p>
        <span className={styles.bookingNote}><Check aria-hidden="true" size={13} /> Booking enquiry · assigned to Asha</span>
      </div>
    </div>
  </div>;
}

function AutomationPreview() {
  return <div className={styles.flowPreview}>
    <span className={styles.canvasLabel}>Appointment enquiry · visual chatbot</span>
    {[{ Icon: MessageCircle, title: 'Customer says “hi”', detail: 'Start with an incoming message' }, { Icon: Bot, title: 'Ask for a preferred time', detail: 'Collect the answer in the conversation' }, { Icon: Inbox, title: 'Hand over to your team', detail: 'Keep the conversation and its context' }].map(({ Icon, title, detail }, index) => <div key={title} className={styles.flowStep}>
      {index > 0 && <span aria-hidden="true" className={styles.connector} />}
      <span className={styles.nodeIcon}><Icon aria-hidden="true" size={18} /></span><div><strong>{title}</strong><p>{detail}</p></div><Check aria-hidden="true" size={14} />
    </div>)}
    <span className={styles.canvasLabel}>Draft → test → publish</span>
  </div>;
}

function CommercePreview() {
  return <div className={styles.commercePreview}>
    <div className={styles.orderHeading}><span className={styles.nodeIcon}><ShoppingBag aria-hidden="true" size={20} /></span><div><p className={styles.smallLabel}>Order linked to this chat</p><strong>A little more context, in one place.</strong></div></div>
    <div className={styles.productRow}><div aria-hidden="true" className={styles.productIllustration}><ShoppingBag size={42} strokeWidth={1.2} /></div><div><strong>Everyday tote</strong><p>Sand · 1 item</p><span className={styles.tag}>Example catalogue item</span></div></div>
    <ol className={styles.orderJourney}>{['Product enquiry', 'Linked order', 'Follow-up'].map((label, index) => <li key={label}><span>{index + 1}</span>{label}</li>)}</ol>
    <p className={styles.contextNote}>Your team can see the conversation behind the order.</p>
  </div>;
}

function CampaignPreview() {
  return <div className={styles.campaignPreview}>
    <div className={styles.campaignHeading}><Megaphone aria-hidden="true" size={20} /><div><p className={styles.smallLabel}>Campaign review</p><strong>A reason to come back</strong></div><span className={styles.tag}>Draft</span></div>
    <div className={styles.campaignMessage}><p>Hi {'{{1}}'}, ready for your next visit?</p><p>Book a time that works for you. We'd love to see you again.</p><span>Approved template example</span></div>
    <ul className={styles.reviewList}>{['Audience with recorded WhatsApp consent', 'Personalisation reviewed before sending', 'Opt-outs respected on every send'].map(label => <li key={label}><Check aria-hidden="true" size={14} />{label}</li>)}</ul>
  </div>;
}

function AnalyticsPreview() {
  return <div className={styles.analyticsPreview}>
    <div className={styles.analyticsHeading}><div><p className={styles.smallLabel}>WhatsApp activity</p><strong>See the conversation take shape.</strong></div><BarChart3 aria-hidden="true" size={20} /></div>
    <div role="img" aria-label="Illustrative sent, delivered and read activity across seven days" className={styles.chart}>
      {[42, 65, 53, 82, 68, 96, 75].map((height, index) => <div key={index} className={styles.chartDay}><div className={styles.barGroup}><span style={{ height: `${height}%` }} /><span style={{ height: `${height * .85}%` }} /><span style={{ height: `${height * .62}%` }} /></div><span>{['M', 'T', 'W', 'T', 'F', 'S', 'S'][index]}</span></div>)}
    </div>
    <ul className={styles.chartLegend}><li>Sent</li><li>Delivered</li><li>Read</li></ul>
    <div className={styles.analyticsNotes}><span>Activity by number</span><span>Campaign results</span><span>Team workload</span></div>
  </div>;
}

const panels = [InboxPreview, AutomationPreview, CommercePreview, CampaignPreview, AnalyticsPreview];

export function ProductExperience() {
  const [active, setActive] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const id = useId();
  const view = views[active];
  const Panel = panels[active];

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const next = event.key === 'ArrowRight' ? (active + 1) % views.length : event.key === 'ArrowLeft' ? (active + views.length - 1) % views.length : event.key === 'Home' ? 0 : event.key === 'End' ? views.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return <div className={styles.previewWrap}>
    <div className={styles.previewIntro}><span><span aria-hidden="true" className={styles.brandDot} /> One connected workspace</span><span>Take a look inside ↓</span></div>
    <figure className={styles.productPreview} aria-label={`${PRODUCT_NAME} Team Inbox and workspace preview`}>
      <figcaption className={styles.previewHeader}><span className={styles.previewBrand}><span className={styles.brandMark}><MessageCircle aria-hidden="true" size={17} /></span>{PRODUCT_NAME}<span className={styles.workspaceLabel}>Workspace</span></span><span className={styles.exampleLabel}>Example data</span></figcaption>
      <div role="tablist" aria-label="Explore the product" onKeyDown={onKeyDown} className={styles.previewTabs}>
        {views.map(({ key, label, Icon }, index) => <button key={key} ref={element => { tabs.current[index] = element; }} type="button" role="tab" id={`${id}-${key}`} aria-selected={active === index} aria-controls={`${id}-panel`} tabIndex={active === index ? 0 : -1} onClick={() => setActive(index)}><Icon aria-hidden="true" size={16} /><span>{label}</span></button>)}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${view.key}`} tabIndex={0} className={styles.previewPanel}><div key={view.key} className={styles.panelTransition}><Panel /></div></div>
      <div className={styles.previewFooter}><div><strong>{view.title}</strong><p>{view.description}</p></div><Link href={view.href} aria-label={`Explore ${view.label.toLowerCase()}`}><ArrowRight aria-hidden="true" size={19} /></Link></div>
    </figure>
    <p className={styles.previewDisclaimer}>An interactive product illustration. No messages are sent.</p>
  </div>;
}
