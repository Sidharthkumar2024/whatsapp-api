"use client";

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
type Campaign = { id: string; subject: string; status: string; scheduledAt: string | null; createdAt: string; _count: { deliveries: number } };
type Detail = Campaign & { body: string; deliveries: Array<{ id: string; email: string; status: string; error: string | null }> };
const button = "nx-workspace-button min-h-11 px-3 py-2 text-sm";
const status = (value: string) => ({ ACCEPTED: "Accepted by mail transport", PENDING: "Queued", SENDING: "Processing", UNKNOWN: "Needs provider review", FAILED: "Failed", SKIPPED: "Skipped", COMPLETE: "Complete", PARTIAL: "Partially accepted", DRAFT: "Draft", RUNNING: "Processing", SCHEDULED: "Scheduled", CANCELLED: "Cancelled" } as Record<string, string>)[value] ?? value;
export function EmailCampaignHistory({ revision, canStart, canCancel, active }: { revision: number; canStart: boolean; canCancel: boolean; active: boolean }) {
  const [session] = useState(captureBrowserSession);
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const detailRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setLoadError(null);
    void api.get<Campaign[]>("/api/v1/email-marketing/campaigns", { signal: controller.signal }).then(value => { if (!controller.signal.aborted && browserSessionIsCurrent(session)) setCampaigns(value); }).catch(failure => { if (!controller.signal.aborted && browserSessionIsCurrent(session)) setLoadError(failure instanceof ApiClientError ? failure.message : "Email campaign history could not load."); }).finally(() => { if (!controller.signal.aborted && browserSessionIsCurrent(session)) setLoading(false); });
    return () => controller.abort();
  }, [revision, refresh, session]);
  useEffect(() => {
    if (!active || !campaigns?.some(item => ["RUNNING", "SCHEDULED"].includes(item.status))) return;
    const timer = setInterval(() => { if (browserSessionIsCurrent(session)) setRefresh(value => value + 1); }, 15_000);
    return () => clearInterval(timer);
  }, [active, campaigns, session]);
  useEffect(() => () => detailRequest.current?.abort(), []);
  async function open(id: string) {
    detailRequest.current?.abort(); const controller = new AbortController(); detailRequest.current = controller;
    setError(null);
    try { const value = await api.get<Detail>(`/api/v1/email-marketing/campaigns/${encodeURIComponent(id)}`, { signal: controller.signal }); if (!controller.signal.aborted && browserSessionIsCurrent(session)) setDetail(value); }
    catch (failure) { if (!controller.signal.aborted && browserSessionIsCurrent(session)) setError(failure instanceof ApiClientError ? failure.message : "Campaign details could not load."); }
  }
  async function action(item: Campaign, kind: "start" | "cancel") {
    if (lock.current || !browserSessionIsCurrent(session) || (kind === "start" ? !canStart : !canCancel)) return;
    if (!window.confirm(kind === "start" ? "Queue this saved campaign draft for sending? Its saved audience and content will be used." : "Cancel remaining unclaimed emails? An email already being processed may still finish.")) return;
    lock.current = true; setBusy(true); setError(null);
    try { await api.post(`/api/v1/email-marketing/campaigns/${encodeURIComponent(item.id)}/${kind}`, {}); if (browserSessionIsCurrent(session)) { setRefresh(value => value + 1); if (detail?.id === item.id) await open(item.id); } }
    catch (failure) { if (browserSessionIsCurrent(session)) setError(failure instanceof ApiClientError ? failure.message : "The campaign action failed. Refresh its recorded status."); }
    finally { lock.current = false; if (browserSessionIsCurrent(session)) setBusy(false); }
  }
  const query = search.trim().toLocaleLowerCase();
  const visible = campaigns?.filter(item => (filter === "ALL" || item.status === filter) && (!query || item.subject.toLocaleLowerCase().includes(query)));
  return <section aria-labelledby="email-history-heading" className="nx-surface col-span-full min-w-0 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 id="email-history-heading" className="text-lg font-semibold text-[var(--nx-text)]">Email campaign history</h2><button type="button" className={button} disabled={busy || loading} onClick={() => { setError(null); setRefresh(value => value + 1); }}>Refresh campaigns</button></div>
    <p className="mt-2 text-xs text-[var(--nx-muted)]">Up to 100 recent saved campaigns. Accepted means the mail transport accepted the request. Inbox delivery, opens and bounces need provider receipts. Unknown outcomes require a provider check and are never automatically retried.</p>
    <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]"><label className="grid min-w-0 gap-1 text-sm text-[var(--nx-text)]">Search campaigns<input className="nx-workspace-field min-h-11 w-full" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search saved subjects" /></label><label className="grid min-w-0 gap-1 text-sm text-[var(--nx-text)]">Campaign status<select className="nx-workspace-field min-h-11 w-full" value={filter} onChange={event => setFilter(event.target.value)}><option value="ALL">All statuses</option>{["DRAFT", "SCHEDULED", "RUNNING", "COMPLETE", "PARTIAL", "CANCELLED"].map(value => <option key={value} value={value}>{status(value)}</option>)}</select></label></div>
    {loadError && <p role="alert" className="nx-status-danger mt-3 rounded-lg border p-3 text-sm">{loadError} Refresh campaigns to retry.</p>}
    {error && <p role="alert" className="nx-status-danger mt-3 rounded-lg border p-3 text-sm">{error}</p>}
    {!campaigns ? loading ? <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading email campaigns…</p> : <p className="mt-3 text-sm text-[var(--nx-muted)]">Campaign history is unavailable until it loads successfully.</p> : campaigns.length === 0 ? <p className="mt-3 text-sm text-[var(--nx-muted)]">No email campaigns yet.</p> : visible?.length === 0 ? <p className="mt-3 text-sm text-[var(--nx-muted)]">No saved campaigns match these filters.</p> : <ul aria-label="Saved email campaigns" className="mt-3 divide-y divide-[var(--nx-border)]">{visible?.map(item => <li key={item.id} className="min-w-0 space-y-2 py-3">
      <h3 className="break-words font-medium text-[var(--nx-text)]">{item.subject}</h3><p className="text-sm text-[var(--nx-muted)]">{status(item.status)} · {item._count.deliveries} recipients{item.scheduledAt ? ` · ${new Date(item.scheduledAt).toLocaleString()}` : ""}</p>
      <div className="flex flex-wrap gap-2"><button type="button" className={button} onClick={() => void open(item.id)} aria-label={`Open campaign ${item.subject}`}>Details</button>{item.status === "DRAFT" && canStart && <button type="button" className={`${button} nx-workspace-button-primary`} disabled={busy} onClick={() => void action(item, "start")}>Start saved draft</button>}{canCancel && ["DRAFT", "SCHEDULED", "RUNNING"].includes(item.status) && <button type="button" className={`${button} nx-button-danger`} disabled={busy} onClick={() => void action(item, "cancel")}>Cancel remaining emails</button>}</div>
    </li>)}</ul>}
    <Dialog.Root open={detail !== null} onOpenChange={open => { if (!open) { detailRequest.current?.abort(); setDetail(null); } }}><Dialog.Portal><Dialog.Overlay className="fixed inset-0 z-50 bg-black/45" />{detail && <Dialog.Content data-portal-appearance-overlay className="nx-surface fixed inset-x-3 top-1/2 z-50 mx-auto max-h-[85dvh] max-w-2xl -translate-y-1/2 overflow-y-auto rounded-xl p-5"><div className="flex items-start justify-between gap-3"><Dialog.Title className="break-words text-lg font-semibold text-[var(--nx-text)]">{detail.subject}</Dialog.Title><Dialog.Close className={button}>Close campaign</Dialog.Close></div><Dialog.Description className="mt-2 text-sm text-[var(--nx-muted)]">{status(detail.status)}. Saved content and individual recipient outcomes.</Dialog.Description><p className="my-4 break-words whitespace-pre-wrap rounded-lg border border-[var(--nx-border)] p-3 text-sm text-[var(--nx-text)]">{detail.body}</p><ul aria-label="Email delivery outcomes" className="space-y-2">{detail.deliveries.map(item => <li key={item.id} className="min-w-0 rounded-lg border border-[var(--nx-border)] p-3 text-sm"><p className="break-words text-[var(--nx-text)]">{item.email} · {status(item.status)}</p>{item.error && <p className="nx-status-danger mt-2 break-words rounded border p-2 text-xs">{item.error}</p>}</li>)}</ul></Dialog.Content>}</Dialog.Portal></Dialog.Root>
  </section>;
}
