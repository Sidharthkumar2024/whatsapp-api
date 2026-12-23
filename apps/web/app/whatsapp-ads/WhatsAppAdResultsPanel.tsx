"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { browserSessionIsCurrent, type BrowserSessionSnapshot } from "../../src/lib/api";
import { adResultsQuery, defaultAdFilters, whatsappAdsCsv, whatsappAdsError, whatsappAdsRequest,
  type WhatsAppAdFilters, type WhatsAppAdQuery, type WhatsAppAdReport, type WhatsAppAdsOptions } from "../../src/lib/whatsappAds";

const field = "nx-workspace-field mt-1 block min-h-11 w-full text-base";
const button = "nx-workspace-button inline-flex min-h-10 items-center justify-center rounded-xl border px-4 py-2 text-sm disabled:opacity-60";
const formatDay = (value: string, exclusiveEnd = false) => new Date(new Date(value).getTime() - (exclusiveEnd ? 1 : 0)).toLocaleDateString();

export function WhatsAppAdResultsPanel({ options, session, active }: { options: WhatsAppAdsOptions; session: BrowserSessionSnapshot; active: boolean }) {
  const [filters, setFilters] = useState<WhatsAppAdFilters>({ from: "", to: "", wabaNumberId: "", groupBy: "AD" });
  const [applied, setApplied] = useState<WhatsAppAdFilters | null>(null);
  const [query, setQuery] = useState<WhatsAppAdQuery | null>(null);
  const [report, setReport] = useState<WhatsAppAdReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const mounted = useRef(false);
  const started = useRef(false);
  const request = useRef<AbortController | null>(null);
  const exportRequest = useRef<AbortController | null>(null);
  const exportLock = useRef(false);
  const current = useCallback(() => mounted.current && browserSessionIsCurrent(session), [session]);
  const changed = JSON.stringify(filters) !== JSON.stringify(applied);
  const load = useCallback(async (selected: WhatsAppAdFilters) => {
    if (!current()) return;
    let next: WhatsAppAdQuery;
    try { next = adResultsQuery(selected); } catch (cause) { setError(whatsappAdsError(cause, "Choose valid report dates.")); return; }
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    exportRequest.current?.abort(); setExporting(false); exportLock.current = false;
    setLoading(true); setError(null); setNotice(null);
    try {
      const result = await whatsappAdsRequest<WhatsAppAdReport>("get", `/results?${new URLSearchParams(next)}`, session, undefined, controller.signal);
      if (!controller.signal.aborted && current()) { setReport(result); setApplied({ ...selected }); setQuery(next); }
    } catch (cause) { if (!controller.signal.aborted && current()) setError(whatsappAdsError(cause, "Results could not load. The previous report is unchanged.")); }
    finally { if (current() && request.current === controller) setLoading(false); }
  }, [current, session]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; request.current?.abort(); exportRequest.current?.abort(); }; }, []);
  useEffect(() => {
    if (!active || started.current) return;
    started.current = true; const initial = defaultAdFilters(); setFilters(initial); void load(initial);
  }, [active, load]);
  async function exportCsv() {
    if (!query || !report || changed || loading || exportLock.current || !options.canExport || !current()) return;
    const controller = new AbortController(); exportRequest.current = controller; exportLock.current = true; setExporting(true); setError(null); setNotice(null);
    try {
      const blob = await whatsappAdsCsv(query, session, controller.signal);
      if (!controller.signal.aborted && current()) {
        const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = "whatsapp-ad-results.csv"; link.click(); URL.revokeObjectURL(url);
        setNotice("CSV exported with the displayed report filters.");
      }
    } catch (cause) { if (!controller.signal.aborted && current()) setError(whatsappAdsError(cause, "Results could not be exported.")); }
    finally { if (exportRequest.current === controller) { exportLock.current = false; if (current()) setExporting(false); } }
  }
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void load({ ...filters }); }
  return <section aria-label="WhatsApp ad results" className="min-w-0 space-y-5">
    <p className="text-sm text-[var(--nx-muted)]">These results use the first ad attribution saved on each WhatsApp conversation. Dates filter when the conversation was created. Repeated ad clicks and later acquisitions are not counted as separate events.</p>
    <form onSubmit={submit} className="nx-surface grid min-w-0 items-end gap-4 p-5 sm:grid-cols-2 xl:grid-cols-5">
      <label className="text-sm font-medium">From date<input type="date" required className={field} value={filters.from} onChange={event => setFilters(previous => ({ ...previous, from: event.target.value }))} /></label>
      <label className="text-sm font-medium">Through date<input type="date" required className={field} value={filters.to} onChange={event => setFilters(previous => ({ ...previous, to: event.target.value }))} /></label>
      <label className="min-w-0 text-sm font-medium">Report WhatsApp number<select className={field} value={filters.wabaNumberId} onChange={event => setFilters(previous => ({ ...previous, wabaNumberId: event.target.value }))}><option value="">All visible numbers</option>{options.numbers.map(number => <option key={number.id} value={number.id}>{number.label || "WhatsApp number"}{number.displayPhoneNumber ? ` · ${number.displayPhoneNumber}` : ""}{number.status !== "ACTIVE" ? " · history" : ""}</option>)}</select></label>
      <label className="text-sm font-medium">Group results by<select className={field} value={filters.groupBy} onChange={event => setFilters(previous => ({ ...previous, groupBy: event.target.value as WhatsAppAdFilters["groupBy"] }))}><option value="AD">Ad</option><option value="DAY">Day</option><option value="PLATFORM">Platform (not recorded)</option></select></label>
      <button type="submit" className={`${button} nx-workspace-button-primary`} aria-busy={loading}>Run report</button>
      <p className="text-xs text-[var(--nx-muted)] sm:col-span-2 xl:col-span-5">Dates use your browser&apos;s time zone. The end date is included. Use up to 366 days; narrow the dates if the report reaches its conversation limit.</p>
    </form>
    {error && <p role="alert" className="nx-status-danger rounded-xl border p-4 text-sm">{error}{report ? " The previous report is still shown." : ""}</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {loading && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading ad results…{report ? " The previous report is still shown." : ""}</p>}
    {report && <>
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="text-sm text-[var(--nx-muted)]"><p>{report.totalConversations} conversations · {report.totalUniqueContacts} unique contacts</p><p>Report dates: {formatDay(report.from)} through {formatDay(report.to, true)}. Time zone: {report.timeZone}.</p></div><button type="button" className={button} disabled={!options.canExport || loading || changed || exporting} onClick={() => void exportCsv()}>{exporting ? "Exporting…" : "Export displayed CSV"}</button></div>
      {!options.canExport && <p className="text-xs text-[var(--nx-muted)]">CSV export is unavailable for your role.</p>}
      {changed && <p role="status" className="text-sm text-[var(--nx-muted)]">Filters changed. Run the report before exporting these selections.</p>}
      <p className="text-sm text-[var(--nx-muted)]">{report.note}</p>
      <div role="region" aria-label="Ad results table scroll area" tabIndex={0} className="nx-surface max-w-full overflow-x-auto focus-visible:outline-2 focus-visible:outline-[var(--nx-live)]">
        <table className="w-full min-w-[860px] text-left text-sm" aria-label="WhatsApp ad attribution results"><thead><tr className="border-b border-[var(--nx-border)]"><th className="p-3">{report.groupBy === "DAY" ? "Day" : report.groupBy === "PLATFORM" ? "Platform" : "Ad"}</th><th className="p-3">Conversations</th><th className="p-3">Unique contacts</th><th className="p-3" title="Conversations with a recorded business outbound timestamp, including automation replies.">Business replied</th><th className="p-3" title="The latest inbound message is later than the latest outbound message. This is a current conversation state, not a count of all later customer replies.">Latest customer response</th><th className="p-3" title="Visible contacts associated with a currently recorded closed-won deal. This does not establish that an ad caused the sale.">Contacts with won deals</th><th className="p-3">Ad cost</th></tr></thead>
          <tbody>{report.rows.map(row => <tr key={row.key} className="border-b border-[var(--nx-border)] last:border-0"><td className="max-w-xs break-words p-3 font-medium">{row.label}{report.groupBy === "AD" && row.adHeadline && row.adHeadline !== row.label && <span className="mt-1 block font-normal text-[var(--nx-muted)]">{row.adHeadline}</span>}</td><td className="p-3">{row.conversations}</td><td className="p-3">{row.uniqueContacts}</td><td className="p-3">{row.businessReplied}</td><td className="p-3">{row.latestCustomerResponse}</td><td className="p-3">{row.wonContacts ?? "—"}</td><td className="p-3">—</td></tr>)}{!report.rows.length && <tr><td colSpan={7} className="p-6 text-[var(--nx-muted)]">No attributed conversations match these dates and visible numbers.</td></tr>}</tbody>
        </table>
      </div>
      <p className="text-xs text-[var(--nx-muted)]">Ad spend is not recorded here. Facebook versus Instagram placement is shown as Unknown when it was not saved; a source link is not used to guess it.</p>
    </>}
  </section>;
}
