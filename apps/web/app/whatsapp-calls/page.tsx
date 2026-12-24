"use client";

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { BookOpen, ExternalLink, Phone, RefreshCw, Settings2 } from "lucide-react";
import { WHATSAPP_HISTORY_STATUSES, whatsAppHistoryDuration, whatsAppHistoryQuery, whatsAppHistoryStatus, whatsAppHistoryTone, type WhatsAppHistoryFilters, type WhatsAppHistoryResponse } from "@nexaflow/shared";
import { DashboardShell } from "../../src/components/DashboardShell";
import { ListPagination } from "../../src/components/ListPagination";
import { useAuth } from "../../src/hooks/useAuth";
import { ApiClientError } from "../../src/lib/api";
import { callAccountIsCurrent, callAccountRequest, type CallAccount } from "../../src/lib/whatsappCallAccount";
import { platformAppHref } from "../../src/lib/platformOrigins";

const endpoint = "/api/v1/whatsapp-calls";
const empty: WhatsAppHistoryFilters = { numberId: "", status: "", from: "", to: "" };
const field = "nx-workspace-field mt-1.5 min-h-11 w-full min-w-0 px-3 text-sm";
const button = "nx-workspace-button min-h-10 px-3 text-sm";

export default function WhatsAppCallsPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] });
  const tenantId = user?.tenantId, userId = user?.id, role = user?.role;
  const account = useMemo<CallAccount | null>(() => tenantId && userId && role ? { key: `${tenantId}:${userId}:${role}`, tenantId, userId, role } : null, [tenantId, userId, role]);
  if (loading || !user || !account) return <PortalLoading label="Loading WhatsApp Calling…" />;
  return <DashboardShell user={user} features={features} signOut={signOut}>
    <WhatsAppCallHistory key={account.key} account={account} />
  </DashboardShell>;
}

function WhatsAppCallHistory({ account }: { account: CallAccount }) {
  const [availability, setAvailability] = useState<"checking" | "enabled" | "disabled" | "error">("checking");
  const [data, setData] = useState<WhatsAppHistoryResponse | null>(null);
  const [draft, setDraft] = useState<WhatsAppHistoryFilters>(empty), [filters, setFilters] = useState<WhatsAppHistoryFilters>(empty);
  const [page, setPage] = useState(1), [pageSize, setPageSize] = useState(15), [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false), [error, setError] = useState("");
  const [timezone, setTimezone] = useState("");
  const generation = useRef(0), mounted = useRef(true);
  const request = useCallback(<T,>(path: string, current: () => boolean) => callAccountRequest<T>(account, current, "get", path), [account]);
  useEffect(() => { mounted.current = true; setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone); return () => { mounted.current = false; generation.current += 1; }; }, []);
  useEffect(() => {
    const ticket = ++generation.current;
    const current = () => mounted.current && generation.current === ticket && callAccountIsCurrent(account);
    setLoading(true); setError(""); setData(null); setAvailability("checking");
    void (async () => {
      let allowed = false;
      try {
        const discovery = await request<{ enabled: boolean }>(`${endpoint}/discovery`, current);
        if (!current()) return;
        if (discovery.enabled !== true) { setAvailability("disabled"); return; }
        allowed = true;
        setAvailability("enabled");
        const result = await request<WhatsAppHistoryResponse>(`${endpoint}/history?${whatsAppHistoryQuery(filters, page, pageSize)}`, current);
        if (!current()) return;
        setData(result);
      } catch (reason) {
        if (current()) { setAvailability(allowed ? "enabled" : "error"); setError(reason instanceof ApiClientError || reason instanceof Error ? reason.message : "Call history could not be loaded."); }
      } finally { if (current()) setLoading(false); }
    })();
    return () => { generation.current += 1; };
  }, [account, filters, page, pageSize, request, revision]);

  function apply(event: FormEvent) {
    event.preventDefault();
    try { whatsAppHistoryQuery(draft); setError(""); setPage(1); setFilters({ ...draft }); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Check the date range."); }
  }
  function reset() { setDraft(empty); setFilters(empty); setPage(1); setError(""); }
  const ready = availability === "enabled", canConfigure = account.role === "BUSINESS_ADMIN";

  return <div data-whatsapp-call-history className="mx-auto max-w-7xl space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="flex min-w-0 items-start gap-3">
        <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--nx-live)]"><Phone size={20} /></span>
        <div><div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">WhatsApp Calling</h1><span className="nx-status-info rounded-full px-2.5 py-1 text-xs font-medium">Beta</span></div>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">Answer customer calls, and call customers from their chat.</p></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/learn/guide/whatsapp-calling" className={button}><BookOpen size={16} aria-hidden="true" />Calling guide</Link>
        {canConfigure && <Link href="/whatsapp-numbers" className={button}><Settings2 size={16} aria-hidden="true" />Number settings</Link>}
        <button type="button" className={button} disabled={loading} onClick={() => setRevision(value => value + 1)}><RefreshCw size={16} aria-hidden="true" />{loading ? "Checking…" : "Refresh"}</button>
      </div>
    </header>

    <section className="rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:p-5" aria-labelledby="whatsapp-calling-availability">
      <h2 id="whatsapp-calling-availability" className="text-sm font-semibold text-[var(--nx-text)]">Calling · Beta</h2>
      <p role="status" className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">{availability === "checking" ? "Checking calling access for this workspace…" : availability === "disabled" ? "Calling is unavailable for this account. Your administrator needs to complete rollout, call permissions and Meta number setup." : availability === "error" ? "Calling availability or call history could not be verified. Refresh to try again." : "Answer, mute or end incoming calls using the WhatsApp calls panel. Keep the browser or supported Android app open while on a call."}</p>
      <p className="mt-2 text-xs leading-5 text-[var(--nx-muted)]">To call a customer, open their chat and choose Call on WhatsApp. Meta needs the customer’s permission first. This Beta does not provide AI voice, recording or background ringing.</p>
    </section>

    {error && <p role="alert" className="nx-status-danger rounded-xl border p-3 text-sm">{error}</p>}
    {ready && <section className="overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)]" aria-labelledby="whatsapp-call-history-heading">
      <div className="border-b border-[var(--nx-border)] p-4 sm:p-5">
        <h2 id="whatsapp-call-history-heading" className="font-semibold text-[var(--nx-text)]">Call history</h2>
        <p className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">Calls on numbers and conversations you can access. Times and inclusive date filters use {timezone || "your device’s time zone"}.</p>
        <form onSubmit={apply} className="mt-4">
          <fieldset disabled={loading} className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="min-w-0 text-xs font-medium text-[var(--nx-muted)]">Number<select className={field} value={draft.numberId} onChange={event => setDraft(old => ({ ...old, numberId: event.target.value }))}><option value="">All accessible numbers</option>{data?.numbers.map(number => <option key={number.id} value={number.id}>{number.label}{number.phone ? ` · ${number.phone}` : ""}</option>)}</select></label>
            <label className="min-w-0 text-xs font-medium text-[var(--nx-muted)]">Status<select className={field} value={draft.status} onChange={event => setDraft(old => ({ ...old, status: event.target.value as WhatsAppHistoryFilters["status"] }))}>{WHATSAPP_HISTORY_STATUSES.map(status => <option key={status.value} value={status.value}>{status.label}</option>)}</select></label>
            <label className="min-w-0 text-xs font-medium text-[var(--nx-muted)]">From<input type="date" className={field} value={draft.from} onChange={event => setDraft(old => ({ ...old, from: event.target.value }))} /></label>
            <label className="min-w-0 text-xs font-medium text-[var(--nx-muted)]">To<input type="date" className={field} value={draft.to} onChange={event => setDraft(old => ({ ...old, to: event.target.value }))} /></label>
            <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-4"><button type="submit" className={`${button} nx-workspace-button-primary`}>Apply filters</button><button type="button" className={button} onClick={reset}>Clear filters</button></div>
          </fieldset>
        </form>
      </div>
      <div aria-busy={loading}>
        {loading ? <p role="status" className="p-5 text-sm text-[var(--nx-muted)]">Loading call history…</p> : data && data.calls.length ? <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm"><caption className="sr-only">WhatsApp call history</caption><thead className="border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-xs text-[var(--nx-muted)]"><tr>{["Time", "Type", "Contact", "Agent", "Number", "Status", "Length", "Chat"].map(label => <th key={label} className="px-4 py-3 font-medium">{label}</th>)}</tr></thead>
              <tbody className="divide-y divide-[var(--nx-border)]">{data.calls.map(call => <tr key={call.id} className="align-top"><td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--nx-muted)]"><time dateTime={call.createdAt}>{new Date(call.createdAt).toLocaleString()}</time></td><td className="px-4 py-3 text-[var(--nx-muted)]">{call.direction === "OUTBOUND" ? "Outgoing" : "Incoming"}</td><th scope="row" className="max-w-56 break-words px-4 py-3 font-medium text-[var(--nx-text)]">{call.caller}</th><td className="max-w-40 break-words px-4 py-3 text-[var(--nx-muted)]">{call.agent?.name || "—"}</td><td className="max-w-48 break-words px-4 py-3 text-[var(--nx-muted)]">{call.number?.label || "WhatsApp number"}{call.number?.phone && <span className="mt-1 block text-xs">{call.number.phone}</span>}</td><td className="px-4 py-3"><span className={`nx-status-${whatsAppHistoryTone(call)} inline-flex rounded-full px-2.5 py-1 text-xs font-medium`}>{whatsAppHistoryStatus(call)}</span></td><td className="px-4 py-3 tabular-nums text-[var(--nx-muted)]">{whatsAppHistoryDuration(call.durationSeconds)}</td><td className="px-4 py-3">{call.conversationId ? <a className={`${button} whitespace-nowrap text-xs`} href={platformAppHref(`/inbox?conversation=${encodeURIComponent(call.conversationId)}`)} target="_blank" rel="noopener noreferrer">Open chat<ExternalLink size={14} aria-hidden="true" /></a> : <span className="text-xs text-[var(--nx-muted)]">No linked chat</span>}</td></tr>)}</tbody>
            </table>
          </div>
          <ul className="divide-y divide-[var(--nx-border)] md:hidden">{data.calls.map(call => <li key={call.id} className="space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><p className="min-w-0 break-words font-semibold text-[var(--nx-text)]">{call.caller}</p><span className={`nx-status-${whatsAppHistoryTone(call)} rounded-full px-2.5 py-1 text-xs font-medium`}>{whatsAppHistoryStatus(call)}</span></div>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-xs"><dt className="text-[var(--nx-muted)]">Time</dt><dd className="text-[var(--nx-text)]"><time dateTime={call.createdAt}>{new Date(call.createdAt).toLocaleString()}</time></dd><dt className="text-[var(--nx-muted)]">Type</dt><dd className="text-[var(--nx-text)]">{call.direction === "OUTBOUND" ? "Outgoing" : "Incoming"}</dd><dt className="text-[var(--nx-muted)]">Agent</dt><dd className="break-words text-[var(--nx-text)]">{call.agent?.name || "—"}</dd><dt className="text-[var(--nx-muted)]">Number</dt><dd className="break-words text-[var(--nx-text)]">{call.number?.label || "WhatsApp number"}{call.number?.phone ? ` · ${call.number.phone}` : ""}</dd><dt className="text-[var(--nx-muted)]">Length</dt><dd className="tabular-nums text-[var(--nx-text)]">{whatsAppHistoryDuration(call.durationSeconds)}</dd></dl>
            {call.conversationId && <a href={platformAppHref(`/inbox?conversation=${encodeURIComponent(call.conversationId)}`)} target="_blank" rel="noopener noreferrer" className={button}>Open chat<ExternalLink size={14} aria-hidden="true" /></a>}
          </li>)}</ul>
        </> : data ? <div className="p-8 text-center"><Phone size={24} aria-hidden="true" className="mx-auto text-[var(--nx-muted)]" /><p className="mt-3 text-sm font-medium text-[var(--nx-text)]">No calls in this view</p><p className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">Try another date range or number. Only recorded calls within your current access are shown.</p></div> : null}
      </div>
      {data && <fieldset disabled={loading} className="min-w-0"><ListPagination page={data.page} pageSize={data.pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} label="WhatsApp call history pages" /></fieldset>}
    </section>}
  </div>;
}
