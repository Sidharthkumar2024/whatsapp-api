import type { CSSProperties } from "react";
import { ArrowRight, CheckCheck, FileText, Inbox, MessageCircle, MoreHorizontal, Search, Send, ShieldCheck, Sparkles, Users, Workflow } from "lucide-react";
import styles from "./ProductWorkspacePreview.module.css";

/** Static product illustration, with no account state, generated data or send action. */
export function ProductWorkspacePreview({ accent }: { accent?: string | null }) {
  const accentColor = accent && /^#(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(accent) ? accent : undefined;
  const style = accentColor ? { "--preview-brand": accentColor } as CSSProperties : undefined;
  return (
    <figure className={styles.preview} style={style} aria-label="Shared inbox and automation product illustration">
      <div className={styles.topline}>
        <span className={styles.workspace}><span className={styles.workspaceMark}><MessageCircle aria-hidden="true" size={16} /></span> Your workspace</span>
        <span className={styles.sample}>Product illustration</span>
      </div>
      <div className={styles.workspaceBody}>
        <div className={styles.rail} aria-hidden="true">
          <span className={styles.activeRail}><Inbox size={18} /></span>
          <span><Users size={18} /></span>
          <span><FileText size={18} /></span>
          <span><Workflow size={18} /></span>
        </div>
        <div className={styles.chatList}>
          <div className={styles.listTitle}><strong>Team inbox</strong><Search aria-hidden="true" size={14} /></div>
          <span className={styles.listScope}>All conversations</span>
          <div className={styles.selectedChat}>
            <span className={styles.avatar} aria-hidden="true">S</span>
            <span><strong>Sample customer</strong><small>Can you show me a demo?</small><em>Assigned to your team</em></span>
          </div>
          <div className={styles.otherChat} aria-hidden="true"><span className={styles.avatar}>A</span><span><strong>Appointment enquiry</strong><small>Thanks, that works for me.</small></span></div>
          <div className={styles.otherChat} aria-hidden="true"><span className={styles.avatar}>P</span><span><strong>Product question</strong><small>I have a quick question.</small></span></div>
          <div className={styles.teamNote}><Users aria-hidden="true" size={14} /><span>Clear ownership.<br />A shared customer history.</span></div>
        </div>
        <div className={styles.conversation}>
          <div className={styles.conversationHeader}><span className={styles.avatar} aria-hidden="true">S</span><span><strong>Sample customer</strong><small>WhatsApp conversation</small></span><MoreHorizontal aria-hidden="true" size={18} /></div>
          <div className={styles.messages}>
            <span className={styles.today}>Sample conversation</span>
            <p className={styles.incoming}>Hi! Can you show me a demo?</p>
            <p className={styles.outgoing}>Of course. What would you like to explore?<CheckCheck aria-hidden="true" size={14} /></p>
            <div className={styles.suggestion}><Sparkles aria-hidden="true" size={15} /><span><strong>AI reply assistance</strong><small>Your team reviews the next reply.</small></span></div>
          </div>
          <div className={styles.composer} aria-hidden="true"><span>Reply to your customer…</span><span><Send size={15} /></span></div>
        </div>
      </div>
      <div className={styles.handoff}><span className={styles.workflowIcon}><Workflow aria-hidden="true" size={17} /></span><div><strong>A conversation with a next step</strong><p><span>Enquiry</span><ArrowRight aria-hidden="true" size={12} /><span>Helpful reply</span><ArrowRight aria-hidden="true" size={12} /><span>Team handoff</span></p></div><ShieldCheck aria-hidden="true" size={18} className={styles.handoffCheck} /></div>
      <figcaption>Illustrative workspace · demo messages, no customer data</figcaption>
    </figure>
  );
}
