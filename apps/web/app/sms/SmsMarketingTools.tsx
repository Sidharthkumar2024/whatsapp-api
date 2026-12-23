"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";

type Template = { id: string; name: string; body: string; updatedAt: string };
type Schedule = { id: string; to: string; body: string; scheduledAt: string; status: string; error: string | null };
const field = "nx-workspace-field min-h-11 min-w-0 w-full px-3 py-2 text-sm";
const button = "nx-workspace-button min-h-10 px-3 py-2 text-sm";
function isFutureSchedule(date: Date) { return Number.isFinite(date.getTime()) && date.getTime() > Date.now(); }
export function SmsMarketingTools({ segments, onUse, onChanged, campaignBusy, canSchedule }: { segments: Array<{ id: string; name: string; matchCount: number }>; onUse: (kind: "test" | "broadcast", body: string) => void; onChanged: () => void; campaignBusy: boolean; canSchedule: boolean }) {
  const [session] = useState(captureBrowserSession);
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [schedules, setSchedules] = useState<Schedule[] | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [editor, setEditor] = useState<{ id?: string; name: string; body: string } | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const [audience, setAudience] = useState("SINGLE");
  const [to, setTo] = useState("");
  const [segmentId, setSegmentId] = useState("");
  const [body, setBody] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [search, setSearch] = useState("");
  const [scheduleStatus, setScheduleStatus] = useState("ALL");
  const requestId = useRef<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.allSettled([api.get<Template[]>("/api/v1/sms/templates", { signal: controller.signal }), api.get<Schedule[]>("/api/v1/sms/schedules", { signal: controller.signal })]).then(results => {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      if (results[0].status === "fulfilled") setTemplates(results[0].value);
      if (results[1].status === "fulfilled") setSchedules(results[1].value);
      const failed = results.find(result => result.status === "rejected");
      if (failed?.status === "rejected") setError(failed.reason instanceof ApiClientError ? failed.reason.message : "SMS templates or schedules could not load. Try refreshing.");
    });
    return () => controller.abort();
  }, [revision, session]);
  async function perform(action: () => Promise<void>) {
    if (lock.current) return;
    if (!browserSessionIsCurrent(session)) { setError("The browser account changed. Reopen SMS before saving."); return; }
    lock.current = true; setBusy(true); setError(null); setNotice(null);
    try { await action(); }
    catch (failure) { if (browserSessionIsCurrent(session)) setError(failure instanceof ApiClientError ? failure.message : "The SMS action failed. Your draft is still here."); }
    finally { lock.current = false; if (browserSessionIsCurrent(session)) setBusy(false); }
  }
  async function saveTemplate(event: FormEvent) {
    event.preventDefault(); if (!editor) return;
    const content = { name: editor.name.trim(), body: editor.body.trim() };
    if (!content.name || !content.body) { setError("Enter a template name and message."); return; }
    await perform(async () => {
      const saved = editor.id ? await api.patch<Template>(`/api/v1/sms/templates/${encodeURIComponent(editor.id)}`, content) : await api.post<Template>("/api/v1/sms/templates", content);
      if (!browserSessionIsCurrent(session)) return;
      setTemplates(current => [saved, ...(current ?? []).filter(item => item.id !== saved.id)]); setEditor(null); setNotice("SMS template saved. No message was sent.");
    });
  }
  async function schedule(event: FormEvent) {
    event.preventDefault();
    if (!canSchedule) return;
    const date = new Date(scheduledAt);
    if (!body.trim() || !isFutureSchedule(date) || (audience === "SINGLE" ? !to.trim() : !segmentId)) { setError("Choose a recipient or segment, enter a message and pick a future local time."); return; }
    await perform(async () => {
      requestId.current ??= crypto.randomUUID();
      const result = await api.post<{ scheduled: number; skipped: number }>("/api/v1/sms/schedules", { body: body.trim(), scheduledAt: date.toISOString(), clientRequestId: requestId.current, ...(audience === "SINGLE" ? { to: to.trim() } : { segmentId }) });
      if (!browserSessionIsCurrent(session)) return;
      setNotice(`${result.scheduled} SMS scheduled${result.skipped ? ` · ${result.skipped} ineligible recipients skipped` : ""}. Messages have not been sent.`);
      setBody(""); setScheduledAt(""); requestId.current = null; setRevision(current => current + 1); onChanged();
    });
  }
  function resetRequest() { requestId.current = null; }
  const query = search.trim().toLocaleLowerCase();
  const visibleTemplates = templates?.filter(template => !query || `${template.name} ${template.body}`.toLocaleLowerCase().includes(query));
  const visibleSchedules = schedules?.filter(item => scheduleStatus === "ALL" || item.status === scheduleStatus);
  return <div className="mt-6 grid items-start gap-5 lg:grid-cols-2">
    <section aria-labelledby="sms-template-heading" className="nx-surface min-w-0 rounded-xl border border-[var(--nx-border)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="sms-template-heading" className="text-lg font-semibold text-[var(--nx-text)]">SMS templates</h2><button type="button" className={button} disabled={busy || !templates} onClick={event => { opener.current = event.currentTarget; setError(null); setEditor({ name: "", body: "" }); }}>New SMS template</button></div>
      {notice && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">{notice}</p>}
      {error && <p role="alert" className="nx-status-danger mt-3 rounded-lg border p-3 text-sm">{error}</p>}
      <button type="button" className={`${button} mt-3`} disabled={busy} onClick={() => { setError(null); setRevision(current => current + 1); }}>Refresh templates and schedules</button>
      <label className="mt-4 grid gap-1 text-sm text-[var(--nx-text)]">Search SMS templates<input className={field} value={search} onChange={event => setSearch(event.target.value)} placeholder="Search saved name or message" /></label>
      {!templates ? !error && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading SMS templates…</p> : templates.length === 0 ? <p className="mt-3 text-sm text-[var(--nx-muted)]">No SMS templates yet.</p> : visibleTemplates?.length === 0 ? <p className="mt-3 text-sm text-[var(--nx-muted)]">No saved SMS templates match your search.</p> : <ul aria-label="Saved SMS templates" className="mt-3 divide-y divide-[var(--nx-border)]">
        {visibleTemplates?.map(template => <li key={template.id} className="space-y-2 py-3"><h3 className="break-words font-medium text-[var(--nx-text)]">{template.name}</h3><p className="break-words whitespace-pre-wrap text-sm text-[var(--nx-muted)]">{template.body}</p><div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={busy || campaignBusy} onClick={() => onUse("test", template.body)} aria-label={`Use ${template.name} in test SMS`}>Use in test</button>
          <button type="button" className={button} disabled={busy || campaignBusy} onClick={() => onUse("broadcast", template.body)} aria-label={`Use ${template.name} in broadcast`}>Use in broadcast</button>
          <button type="button" className={button} disabled={busy} onClick={event => { opener.current = event.currentTarget; setError(null); setEditor({ ...template }); }} aria-label={`Edit ${template.name}`}>Edit</button>
          <button type="button" className={`${button} nx-button-danger`} disabled={busy} aria-label={`Delete ${template.name}`} onClick={() => { if (window.confirm(`Delete SMS template “${template.name}”?`)) void perform(async () => { await api.delete(`/api/v1/sms/templates/${encodeURIComponent(template.id)}`); if (browserSessionIsCurrent(session)) { setTemplates(current => current?.filter(item => item.id !== template.id) ?? []); setNotice("SMS template deleted."); } }); }}>Delete</button>
        </div></li>)}
      </ul>}
      <Dialog.Root open={editor !== null} onOpenChange={open => { if (!open && !busy) setEditor(null); }}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-black/45" />{editor && <Dialog.Content data-portal-appearance-overlay className="nx-surface fixed inset-x-3 top-1/2 z-50 mx-auto max-h-[85dvh] max-w-xl -translate-y-1/2 overflow-y-auto rounded-xl p-5" onCloseAutoFocus={event => { event.preventDefault(); opener.current?.focus(); }}>
        <Dialog.Title className="text-lg font-semibold text-[var(--nx-text)]">{editor.id ? "Edit SMS template" : "New SMS template"}</Dialog.Title><Dialog.Description className="mt-2 text-sm text-[var(--nx-muted)]">Save reusable text. A template does not send a message.</Dialog.Description>
        <form onSubmit={event => void saveTemplate(event)} className="mt-4 space-y-4">{error && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm">{error}</p>}
          <label className="grid gap-1 text-sm text-[var(--nx-text)]">SMS template name<input required maxLength={120} className={field} value={editor.name} disabled={busy} onChange={event => setEditor({ ...editor, name: event.target.value })} /></label>
          <label className="grid gap-1 text-sm text-[var(--nx-text)]">SMS template message<textarea required maxLength={1600} rows={6} className={field} value={editor.body} disabled={busy} onChange={event => setEditor({ ...editor, body: event.target.value })} /></label>
          <div className="flex justify-end gap-2"><Dialog.Close className={button} disabled={busy}>Cancel</Dialog.Close><button type="submit" className={`${button} nx-workspace-button-primary`} disabled={busy}>{busy ? "Saving…" : "Save SMS template"}</button></div>
        </form></Dialog.Content>}</Dialog.Portal></Dialog.Root>
    </section>
    <section aria-labelledby="sms-schedule-heading" className="nx-surface min-w-0 rounded-xl border border-[var(--nx-border)] p-4 sm:p-5">
      <h2 id="sms-schedule-heading" className="text-lg font-semibold text-[var(--nx-text)]">Schedule SMS</h2><p className="mt-1 text-xs text-[var(--nx-muted)]">Times use this browser&apos;s local time. Only unclaimed sends can be cancelled. Gateway acceptance does not confirm phone delivery.</p>
      <form onSubmit={event => void schedule(event)} className="mt-4 space-y-3">
        <label className="grid gap-1 text-sm text-[var(--nx-text)]">Scheduled audience<select className={field} disabled={busy} value={audience} onChange={event => { setAudience(event.target.value); resetRequest(); }}><option value="SINGLE">One recipient</option><option value="SEGMENT">Existing segment</option></select></label>
        {audience === "SINGLE" ? <label className="grid gap-1 text-sm text-[var(--nx-text)]">Scheduled recipient<input required maxLength={25} className={field} value={to} disabled={busy} onChange={event => { setTo(event.target.value); resetRequest(); }} /></label> : <label className="grid gap-1 text-sm text-[var(--nx-text)]">Scheduled segment<select required className={field} value={segmentId} disabled={busy} onChange={event => { setSegmentId(event.target.value); resetRequest(); }}><option value="">Choose a segment</option>{segments.map(segment => <option key={segment.id} value={segment.id}>{segment.name} ({segment.matchCount})</option>)}</select></label>}
        <label className="grid gap-1 text-sm text-[var(--nx-text)]">Use saved SMS template<select className={field} value="" disabled={busy || !templates} onChange={event => { const template = templates?.find(item => item.id === event.target.value); if (template && (!body || window.confirm("Replace the scheduled message with this template?"))) { setBody(template.body); resetRequest(); } }}><option value="">Choose a template</option>{templates?.map(template => <option key={template.id} value={template.id}>{template.name}</option>)}</select></label>
        <label className="grid gap-1 text-sm text-[var(--nx-text)]">Scheduled message<textarea required maxLength={1600} rows={4} className={field} value={body} disabled={busy} onChange={event => { setBody(event.target.value); resetRequest(); }} /></label>
        <label className="grid gap-1 text-sm text-[var(--nx-text)]">Send at (local time)<input required type="datetime-local" className={field} value={scheduledAt} disabled={busy} onChange={event => { setScheduledAt(event.target.value); resetRequest(); }} /></label>
        <button type="submit" className={`${button} nx-workspace-button-primary`} disabled={busy || !canSchedule}>{busy ? "Saving…" : "Schedule SMS"}</button>
        {!canSchedule && <p className="text-sm text-[var(--nx-muted)]">Scheduling is unavailable. Check your campaign access and saved gateway settings. Existing unclaimed messages can still be cancelled.</p>}
      </form>
      <h3 className="mt-6 font-medium text-[var(--nx-text)]">Scheduled messages</h3>
      <label className="mt-3 grid gap-1 text-sm text-[var(--nx-text)]">Scheduled SMS status<select className={field} value={scheduleStatus} onChange={event => setScheduleStatus(event.target.value)}><option value="ALL">All recorded statuses</option>{["SCHEDULED", "SENDING", "SENT", "FAILED", "UNKNOWN", "CANCELLED"].map(value => <option value={value} key={value}>{value}</option>)}</select></label>
      {!schedules ? !error && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading scheduled messages…</p> : schedules.length === 0 ? <p className="mt-3 text-sm text-[var(--nx-muted)]">No scheduled SMS yet.</p> : visibleSchedules?.length === 0 ? <p className="mt-3 text-sm text-[var(--nx-muted)]">No scheduled messages match this status.</p> : <ul aria-label="SMS schedule history" className="mt-3 space-y-3">{visibleSchedules?.map(item => <li key={item.id} className="min-w-0 rounded-lg border border-[var(--nx-border)] p-3 text-sm">
        <p className="break-words font-medium text-[var(--nx-text)]">{item.to}</p><p className="break-words text-[var(--nx-muted)]">{item.body}</p><p className="mt-2 text-xs text-[var(--nx-muted)]">{new Date(item.scheduledAt).toLocaleString()}</p>
        <p className={`mt-2 text-xs ${["FAILED", "UNKNOWN"].includes(item.status) ? "nx-action-danger" : "text-[var(--nx-text)]"}`}>{({ SENT: "Accepted by gateway", SENDING: "Processing", UNKNOWN: "Needs provider review", FAILED: "Rejected or stopped", CANCELLED: "Cancelled", SCHEDULED: "Scheduled" } as Record<string, string>)[item.status] ?? item.status}</p>
        {item.error && <p className="nx-status-danger mt-2 break-words rounded border p-2 text-xs">{item.error}</p>}
        {item.status === "SCHEDULED" && <button type="button" className={`${button} nx-button-danger mt-2`} disabled={busy} aria-label={`Cancel scheduled SMS to ${item.to}`} onClick={() => { if (window.confirm(`Cancel scheduled SMS to ${item.to}?`)) void perform(async () => { await api.post(`/api/v1/sms/messages/${encodeURIComponent(item.id)}/cancel`, {}); if (browserSessionIsCurrent(session)) { setRevision(current => current + 1); setNotice("Scheduled SMS cancelled before dispatch."); onChanged(); } }); }}>Cancel scheduled SMS</button>}
      </li>)}</ul>}
    </section>
  </div>;
}
