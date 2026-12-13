"use client";

import { useRef, useState, type FormEvent } from "react";
import { ApiClientError } from "../../../src/lib/api";
import { useScopedPlatformApi } from "../../../src/hooks/useScopedPlatformApi";

export const INSTAGRAM_DM_DRAFT_DESCRIPTION = "Instagram DM chatbot draft";

export function InstagramDmDraft({ created, close }: { created: (id: string) => void; close: () => void }) {
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [trigger, setTrigger] = useState("message_received");
  const [keyword, setKeyword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current || !isCurrent()) return;
    if (!name.trim() || !message.trim() || trigger === "keyword" && !keyword.trim()) { setError("Enter a name, reply message and any required keyword."); return; }
    pending.current = true; setBusy(true); setError(null);
    try {
      const flow = await api.post<{ id: string }>("/api/v1/flows", {
        name: name.trim(), description: INSTAGRAM_DM_DRAFT_DESCRIPTION, trigger,
        triggerKeywords: trigger === "keyword" ? [keyword.trim()] : [],
        isActive: false, isPublished: false, whatsappEnabled: false,
        definition: { nodes: [
          { id: "start", type: "START", isEntry: true, config: {}, next: "reply" },
          { id: "reply", type: "MESSAGE", config: { text: message.trim() }, next: "done" },
          { id: "done", type: "END", config: {} },
        ] },
      });
      if (isCurrent()) created(flow.id);
    } catch (cause) { if (isCurrent()) setError(cause instanceof ApiClientError ? cause.message : "The draft could not save. Your inputs are kept."); }
    finally { pending.current = false; if (isCurrent()) setBusy(false); }
  }
  if (invalidated) return null;
  const field = "nx-workspace-field min-h-11 w-full";
  return <form aria-labelledby="new-instagram-draft-heading" onSubmit={save} className="nx-surface space-y-4 p-4 sm:p-5">
    <div><h3 id="new-instagram-draft-heading" className="font-semibold text-[var(--nx-text)]">New Instagram DM chatbot</h3><p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">Create an inactive draft with a text reply. Review and test it in the visual editor, then publish and assign an Instagram account separately.</p></div>
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <legend className="sr-only">Instagram chatbot draft</legend>
      <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Chatbot name<input autoFocus className={field} required maxLength={120} value={name} onChange={event => setName(event.target.value)} /></label>
      <div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">DM trigger<select className={`${field} nx-workspace-select`} value={trigger} onChange={event => setTrigger(event.target.value)}><option value="message_received">Any incoming DM</option><option value="first_message">First incoming DM</option><option value="keyword">DM keyword</option><option value="outside_business_hours">Outside business hours</option><option value="unmatched_message">Unmatched incoming DM</option></select></label>{trigger === "keyword" && <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Keyword<input className={field} required maxLength={40} value={keyword} onChange={event => setKeyword(event.target.value)} /></label>}</div>
      <label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">First reply<textarea className={`${field} min-h-28 py-2`} required maxLength={1000} rows={4} value={message} onChange={event => setMessage(event.target.value)} /><span className="text-xs font-normal text-[var(--nx-muted)]">{message.length} / 1,000 characters</span></label>
    </fieldset>
    {error && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm">{error}</p>}
    <p className="text-xs leading-5 text-[var(--nx-muted)]">Creating this draft does not publish it, assign any account or send a message. WhatsApp starts off for this new draft.</p>
    <div className="flex flex-wrap gap-2"><button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4">{busy ? "Creating draft…" : "Create draft"}</button><button type="button" disabled={busy} className="nx-workspace-button min-h-11 px-4" onClick={() => { if ((!name && !message && !keyword) || window.confirm("Discard this unsaved Instagram chatbot draft?")) close(); }}>Cancel draft</button></div>
  </form>;
}
