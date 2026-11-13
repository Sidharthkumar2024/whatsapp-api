"use client";

import { Download } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { API_BASE, api, ApiClientError, getBrowserAccessToken } from "../../../src/lib/api";
import { useHomeNumbers } from "../../../src/components/HomeNumberHealth";

type Metrics = { sent: number; delivered: number; read: number; failed: number; received: number };
type Activity = {
  days: (Metrics & { day: string })[];
  totals: Metrics;
  conversations: { started: number; closed: number; open: number; unassigned: number; medianFirstHumanReplySeconds?: number | null; firstHumanReplySamples?: number };
};

const DAY_MS = 86_400_000;
const SERIES = [
  { key: "sent", label: "Sent", color: "bg-[#159669]" },
  { key: "delivered", label: "Delivered", color: "bg-[#5147c3]" },
  { key: "read", label: "Read", color: "bg-[#2885b5]" },
  { key: "failed", label: "Failed", color: "bg-[#db635e]" },
] as const;
const columns = [...SERIES, { key: "received", label: "Received" }] as const;
const numberFormat = new Intl.NumberFormat("en-IN");
const shortDay = new Intl.DateTimeFormat("en-IN", { month: "short", day: "numeric", timeZone: "UTC" });

function rangeFor(days: number) {
  const now = Date.now();
  return { from: new Date(now - (days - 1) * DAY_MS).toISOString().slice(0, 10), to: new Date(now).toISOString().slice(0, 10) };
}

const percent = (count: number, total: number) => total ? `${(100 * count / total).toFixed(1)}%` : "—";

export function WhatsAppActivity({ tenantId, canSelectNumber }: { tenantId: string | null; canSelectNumber: boolean }) {
  const params = useSearchParams();
  const [range, setRange] = useState(() => rangeFor(30));
  const [view, setView] = useState<"chart" | "table">("chart");
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: Activity; error?: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const { numbers } = useHomeNumbers(tenantId, canSelectNumber, false);
  const numberId = canSelectNumber ? params?.get("number") ?? "" : "";
  const today = new Date().toISOString().slice(0, 10);
  const span = Date.parse(range.to) - Date.parse(range.from);
  const valid = span >= 0 && span < 90 * DAY_MS && range.to <= today;
  const query = new URLSearchParams({ ...range, ...(numberId && { wabaNumberId: numberId }) }).toString();
  const key = `${tenantId}:${query}:${refresh}`;
  const response = result?.key === key ? result : null;
  const numberLabel = canSelectNumber && numbers
    ? numberId ? numbers.find((item) => item.id === numberId)?.label || "Selected WhatsApp number" : "All WhatsApp numbers"
    : null;

  useEffect(() => {
    if (!tenantId || !valid) return;
    const controller = new AbortController();
    void api.get<Activity>(`/api/v1/analytics/activity?${query}`, { signal: controller.signal, cache: "no-store" })
      .then((data) => { if (!controller.signal.aborted) setResult({ key, data }); })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setResult({ key, error: error instanceof ApiClientError ? error.message : "Unable to load WhatsApp activity." });
      });
    return () => controller.abort();
  }, [key, query, tenantId, valid]);

  async function download() {
    setExportError("");
    setExporting(true);
    try {
      const token = await getBrowserAccessToken();
      const file = await fetch(`${API_BASE}/api/v1/analytics/activity.csv?${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : undefined });
      if (!file.ok) throw new Error(file.status === 403 ? "Your role cannot export activity." : "Unable to export WhatsApp activity.");
      const href = URL.createObjectURL(await file.blob());
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `whatsapp-activity-${range.from}-to-${range.to}.csv`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Unable to export WhatsApp activity.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <section aria-labelledby="activity-title" className="mb-8 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="activity-title" className="text-xl font-semibold text-[var(--nx-text)]">WhatsApp activity</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">{numberLabel ? `${numberLabel} · ` : ""}Message delivery and conversations by date (UTC).</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/reports/campaigns" className="nx-workspace-button min-h-10 rounded-xl px-3">Campaign reports</Link>
          <Link href="/meta-ads#click-to-whatsapp-attribution" className="nx-workspace-button min-h-10 rounded-xl px-3">Click-to-WhatsApp ads</Link>
        </div>
      </div>
      <div className="nx-surface flex flex-col gap-3 p-3 sm:flex-row sm:flex-wrap sm:items-end sm:p-4">
        <div className="grid grid-cols-3 gap-2" aria-label="Date presets" role="group">
          {[7, 30, 90].map((days) => {
            const preset = rangeFor(days);
            const active = preset.from === range.from && preset.to === range.to;
            return <button key={days} type="button" aria-pressed={active} onClick={() => setRange(preset)} className="nx-workspace-button min-h-10 rounded-xl px-3 whitespace-nowrap">{days} days</button>;
          })}
        </div>
        <div className="grid min-w-0 grid-cols-2 gap-2 sm:min-w-[18rem] sm:flex-1">
          <label className="grid min-w-0 gap-1 text-xs font-medium">From<input type="date" className="nx-workspace-field min-h-10 w-full rounded-xl" value={range.from} max={today} onChange={(event) => setRange({ ...range, from: event.target.value })} /></label>
          <label className="grid min-w-0 gap-1 text-xs font-medium">To<input type="date" className="nx-workspace-field min-h-10 w-full rounded-xl" value={range.to} max={today} onChange={(event) => setRange({ ...range, to: event.target.value })} /></label>
        </div>
        <button type="button" className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-3 sm:ms-auto" onClick={() => void download()} disabled={!valid || !response?.data || exporting}>
          <Download aria-hidden="true" className="size-4" />{exporting ? "Exporting…" : "Export activity CSV"}
        </button>
      </div>
      {!valid && <p role="status" className="text-sm text-[var(--nx-muted)]">Choose up to 90 calendar days ending today or earlier.</p>}
      {valid && !response && <p role="status" className="nx-surface p-4 text-sm">Loading WhatsApp activity…</p>}
      {response?.error && <div role="alert" className="nx-surface flex flex-wrap items-center justify-between gap-2 p-4 text-sm">{response.error}<button type="button" className="nx-workspace-button" onClick={() => setRefresh((value) => value + 1)}>Retry activity</button></div>}
      {exportError && <p role="alert" className="text-sm">{exportError}</p>}
      {response?.data && <ActivityResults data={response.data} view={view} onViewChange={setView} />}
    </section>
  );
}

function ActivityResults({ data, view, onViewChange }: { data: Activity; view: "chart" | "table"; onViewChange: (view: "chart" | "table") => void }) {
  const [activeDay, setActiveDay] = useState<string | null>(null);
  const { totals, conversations, days } = data;
  const reply = conversations.medianFirstHumanReplySeconds ?? null;
  const values = [
    ["Messages sent", numberFormat.format(totals.sent), `${numberFormat.format(totals.received)} received`],
    ["Delivered", percent(totals.delivered, totals.sent), `${numberFormat.format(totals.delivered)} messages`],
    ["Read", percent(totals.read, totals.sent), `${numberFormat.format(totals.read)} of sent`],
    ["Failed", numberFormat.format(totals.failed), `${percent(totals.failed, totals.sent + totals.failed)} of attempts`],
    ["Conversations started", numberFormat.format(conversations.started), `${numberFormat.format(conversations.open)} open now`],
    ["Closed conversations", numberFormat.format(conversations.closed), `${numberFormat.format(conversations.unassigned)} unassigned now`],
    ["Median first human reply", reply === null ? "—" : reply < 60 ? `${Math.round(reply)}s` : `${numberFormat.format(Math.round(reply / 60))} min`, conversations.firstHumanReplySamples
      ? `${numberFormat.format(conversations.firstHumanReplySamples)} conversations measured`
      : "New conversations with a recorded Inbox reply"],
  ];
  const max = Math.max(0, ...days.flatMap((day) => SERIES.map(({ key }) => day[key])));
  const inspected = days.find(({ day }) => day === activeDay);
  return (
    <>
      <dl className="grid auto-rows-fr grid-cols-2 gap-3 xl:grid-cols-4">
        {values.map(([label, value, hint]) => <div key={label} className="nx-surface min-w-0 p-4 sm:p-5">
          <dt className="text-sm text-[var(--nx-muted)]">{label}</dt><dd className="mt-1 break-words text-2xl font-semibold tabular-nums">{value}</dd><dd className="mt-1 text-xs text-[var(--nx-muted)]">{hint}</dd>
        </div>)}
      </dl>
      <section aria-label="Messages over time" className="nx-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold">Messages over time</h3>
          <div className="flex gap-1.5" role="group" aria-label="Activity display">
            <button type="button" aria-pressed={view === "chart"} onClick={() => onViewChange("chart")} className="nx-workspace-button min-h-10 rounded-xl px-3">Chart</button>
            <button type="button" aria-pressed={view === "table"} onClick={() => onViewChange("table")} className="nx-workspace-button min-h-10 rounded-xl px-3">Table</button>
          </div>
        </div>
        {view === "table" ? <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[32rem] text-left text-sm tabular-nums">
            <caption className="sr-only">Daily WhatsApp activity</caption>
            <thead><tr className="border-b border-[var(--nx-border)]"><th scope="col" className="py-2">Date (UTC)</th>{columns.map(({ key, label }) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-[var(--nx-border)]">{days.map((day) => <tr key={day.day}>
              <th scope="row" className="py-2 font-medium">{day.day}</th>{columns.map(({ key }) => <td key={key}>{numberFormat.format(day[key])}</td>)}
            </tr>)}</tbody>
          </table>
        </div> : max > 0 ? <>
          <div role="status" className="mt-3 flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-[var(--nx-border)] px-3 py-2 text-xs text-[var(--nx-muted)]">
            {inspected && <span className="font-semibold text-[var(--nx-text)]">{inspected.day}</span>}
            {SERIES.map(({ key, label, color }) => <span key={key} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className={`size-2 rounded-full ${color}`} />{label}
              {inspected && <strong className="tabular-nums text-[var(--nx-text)]">{numberFormat.format(inspected[key])}</strong>}
            </span>)}
          </div>
          <div aria-hidden="true" className="mt-4 flex h-36 items-stretch gap-px border-b border-[var(--nx-border)] sm:gap-1" onPointerLeave={() => setActiveDay(null)}>
            {days.map((day) => <div key={day.day} className="flex min-w-0 flex-1 items-end gap-px rounded-t hover:bg-[var(--nx-surface-raised)]" onPointerEnter={() => setActiveDay(day.day)} onPointerDown={() => setActiveDay(day.day)}>
              {SERIES.map(({ key, color }) => <span key={key} className={`min-w-0 flex-1 rounded-t-sm ${color}`} style={{ height: `${100 * day[key] / max}%` }} />)}
            </div>)}
          </div>
          <p className="mt-2 flex justify-between text-xs text-[var(--nx-muted)]"><span>{shortDay.format(new Date(days[0].day))}</span><span>{shortDay.format(new Date(days[days.length - 1].day))}</span></p>
        </> : <p className="py-10 text-center text-sm text-[var(--nx-muted)]">No outgoing message activity during these dates.</p>}
      </section>
    </>
  );
}
