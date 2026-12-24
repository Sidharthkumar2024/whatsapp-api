"use client";

// Reports → Inbox. Conversation volume and responsiveness by inbox and date range.

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { ReportsTabs } from "../../../src/components/ReportsTabs";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, API_BASE, ApiClientError, getBrowserAccessToken } from "../../../src/lib/api";

interface Row {
  inboxId?: string;
  wabaNumberId?: string;
  inboxName: string;
  conversations: number;
  avgFirstResponseSeconds: number | null;
  resolutionCount: number;
}

interface Report {
  rows: Row[];
  days: number;
  hourlyActivity?: { timeZone: string; counts: Array<{ weekday: number; hour: number; received: number }> };
}

const RANGES = [
  { d: 7, label: "Last 7 days" },
  { d: 30, label: "Last 30 days" },
  { d: 90, label: "Last 90 days" },
];

function reportQuery(days: number, wabaNumberId: string) {
  const params = new URLSearchParams({ days: String(days) });
  if (wabaNumberId) params.set("wabaNumberId", wabaNumberId);
  return params.toString();
}

function fmtSeconds(s: number | null): string {
  if (s === null) return "—";
  if (s < 60) return `${s} Sec`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem ? `${m}m ${rem}s` : `${m}m`;
}

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const TRAFFIC_COLORS = [
  "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]",
  "bg-emerald-100 text-emerald-950 dark:bg-emerald-400/20 dark:text-emerald-100",
  "bg-emerald-200 text-emerald-950 dark:bg-emerald-400/40 dark:text-emerald-50",
  "bg-emerald-700 text-white dark:bg-emerald-400/65 dark:text-emerald-950",
  "bg-emerald-800 text-white dark:bg-emerald-300 dark:text-emerald-950",
];

function hourLabel(hour: number) {
  return `${String(hour).padStart(2, "0")}:00`;
}

function InboxTraffic({ activity }: { activity: NonNullable<Report["hourlyActivity"]> }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const cells = useRef<Array<HTMLButtonElement | null>>([]);
  const counts = new Map(activity.counts.map(({ weekday, hour, received }) => [(weekday - 1) * HOURS.length + hour, received]));
  const peak = Math.max(0, ...counts.values());
  const active = hovered ?? selected;
  const activeCount = active === null ? 0 : counts.get(active) ?? 0;

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, row: number, hour: number) {
    const current = row * HOURS.length + hour;
    let next: number;
    switch (event.key) {
      case "ArrowLeft": next = current - Number(hour > 0); break;
      case "ArrowRight": next = current + Number(hour < HOURS.length - 1); break;
      case "ArrowUp": next = current - (row > 0 ? HOURS.length : 0); break;
      case "ArrowDown": next = current + (row < WEEKDAYS.length - 1 ? HOURS.length : 0); break;
      case "Home": next = current - hour; break;
      case "End": next = current - hour + HOURS.length - 1; break;
      default: return;
    }
    event.preventDefault();
    setHovered(null);
    cells.current[next]?.focus();
  }

  return (
    <section aria-labelledby="inbox-traffic-heading" className="nx-card mb-4 min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="inbox-traffic-heading" className="text-base font-semibold text-[var(--nx-text)]">Hourly inbox traffic</h2>
          <p className="mt-1 text-xs text-[var(--nx-muted)]">Incoming messages by weekday and hour ({activity.timeZone}).</p>
        </div>
        {peak > 0 && (
          <div aria-hidden="true" className="flex items-center gap-1.5 text-xs text-[var(--nx-muted)]">
            <span>Fewer</span>
            {TRAFFIC_COLORS.map((color) => <span key={color} className={`size-3 rounded-sm ${color}`} />)}
            <span>More</span>
          </div>
        )}
      </div>
      {peak === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 text-sm text-[var(--nx-muted)]">No incoming messages in this date range.</p>
      ) : (
        <>
          <div role="region" aria-label="Hourly traffic details" className="mt-4 flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-2 text-sm">
            {active === null ? (
              <p className="text-[var(--nx-muted)]">Hover, tap, or use the arrow keys to inspect a cell.</p>
            ) : (
              <>
                <p className="font-medium text-[var(--nx-text)]">{WEEKDAYS[Math.floor(active / HOURS.length)]} · {hourLabel(active % HOURS.length)} {activity.timeZone}</p>
                <p className="font-semibold text-[var(--ag-green-strong)]">{activeCount.toLocaleString()} {activeCount === 1 ? "message" : "messages"}</p>
              </>
            )}
          </div>
          <div role="region" aria-label="Hourly traffic grid" className="nx-scroll mt-3 overflow-x-auto rounded-lg">
            <table className="w-full min-w-[58rem] border-separate border-spacing-1 text-center text-xs tabular-nums">
              <caption className="sr-only">Incoming messages by weekday and hour ({activity.timeZone})</caption>
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 z-10 bg-[var(--nx-surface)] px-1.5 text-left font-medium text-[var(--nx-muted)]">Day</th>
                  {HOURS.map((hour) => <th key={hour} scope="col" className="font-medium text-[var(--nx-muted)]">{hourLabel(hour)}</th>)}
                </tr>
              </thead>
              <tbody>
                {WEEKDAYS.map((day, index) => (
                  <tr key={day}>
                    <th scope="row" className="sticky left-0 z-10 bg-[var(--nx-surface)] px-1.5 text-left font-medium text-[var(--nx-text)]">{day.slice(0, 3)}</th>
                    {HOURS.map((hour) => {
                      const slot = index * HOURS.length + hour;
                      const count = counts.get(slot) ?? 0;
                      const level = Math.ceil((count / peak) * 4);
                      return (
                        <td key={hour}>
                          <button
                            ref={(element) => { cells.current[slot] = element; }}
                            type="button"
                            aria-label={`${day}, ${hourLabel(hour)} ${activity.timeZone}, ${count.toLocaleString()} ${count === 1 ? "message" : "messages"}`}
                            tabIndex={slot === (selected ?? 0) ? 0 : -1}
                            onFocus={() => { setHovered(null); setSelected(slot); }}
                            onClick={() => setSelected(slot)}
                            onPointerEnter={(event) => { if (event.pointerType !== "touch") setHovered(slot); }}
                            onPointerLeave={() => setHovered(null)}
                            onKeyDown={(event) => moveFocus(event, index, hour)}
                            className={`h-8 min-w-8 w-full scroll-mx-10 rounded-md px-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ag-green-strong)] ${TRAFFIC_COLORS[level]} ${active === slot ? "ring-2 ring-inset ring-[var(--ag-green-strong)]" : ""}`}
                          >
                            {count.toLocaleString()}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

export default function ReportsInboxPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [days, setDays] = useState(7);
  const [wabaNumberId, setWabaNumberId] = useState("");
  const [numbers, setNumbers] = useState<{ id: string; name: string }[]>([]);
  const [data, setData] = useState<{ query: string; report: Report } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const userId = user?.id;
  const query = reportQuery(days, wabaNumberId);
  const report = data?.query === query ? data.report : null;
  const scopeName = numbers.find((number) => number.id === wabaNumberId)?.name ?? "All inboxes";

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    void (async () => {
      try {
        setErr(null);
        const next = await api.get<Report>(`/api/v1/reports/inbox?${query}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setData({ query, report: next });
        if (!wabaNumberId) {
          setNumbers(next.rows.flatMap((row) => row.wabaNumberId
            ? [{ id: row.wabaNumberId, name: row.inboxName }]
            : []));
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          setErr(e instanceof ApiClientError ? e.message : "Unable to load inbox report.");
        }
      }
    })();
    return () => controller.abort();
  }, [userId, query, wabaNumberId, attempt]);

  async function exportCsv() {
    if (!report || exporting) return;
    const filename = `inbox-report-${report.days}-days.csv`;
    setExporting(true);
    setExportError(null);
    try {
      const token = await getBrowserAccessToken();
      const response = await fetch(`${API_BASE}/api/v1/reports/inbox/export.csv?${query}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!response.ok) throw new Error(`Unable to export the inbox report (${response.status}).`);
      const href = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = href;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Unable to export the inbox report.");
    } finally {
      setExporting(false);
    }
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <header className="mb-5">
        <p className="text-sm font-semibold text-[var(--ag-green-strong)]">Reports</p>
        <h1 className="nx-display mt-1 text-3xl font-semibold text-slate-950 sm:text-4xl">Inbox activity</h1>
        <p className="mt-2 text-sm text-slate-600">Compare conversation volume, average first response and resolutions by inbox.</p>
      </header>
      <ReportsTabs showAnalytics={products?.analytics !== false} />

      {(err || exportError) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span role="alert">{err || exportError}</span>
          {err && <button type="button" onClick={() => setAttempt((value) => value + 1)} className="font-semibold underline">Retry report</button>}
        </div>
      )}

      <section aria-label="Inbox report filters" className="nx-card mb-4 flex flex-wrap items-end gap-x-4 gap-y-3 p-4 sm:p-5">
        <fieldset disabled={exporting} className="min-w-0">
          <legend className="mb-1 text-xs font-semibold text-slate-700">Date range</legend>
          <div className="flex flex-wrap gap-1">
            {RANGES.map(({ d, label }) => (
              <button
                key={d}
                type="button"
                aria-pressed={days === d}
                onClick={() => {
                  if (days === d) return;
                  setData(null);
                  setExportError(null);
                  setDays(d);
                }}
                className="nx-workspace-button min-h-10"
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        <label className="min-w-0 text-xs font-semibold text-slate-700">
          <span className="mb-1 block">Inbox</span>
          <select
            aria-label="Report inbox"
            value={wabaNumberId}
            disabled={exporting || numbers.length === 0}
            onChange={(e) => {
              setData(null);
              setExportError(null);
              setWabaNumberId(e.target.value);
            }}
            className="nx-workspace-field nx-workspace-select block min-h-10 max-w-full disabled:opacity-60"
          >
            <option value="">All inboxes</option>
            {numbers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <button type="button" className="nx-workspace-button min-h-10 sm:ml-auto" disabled={!report || exporting} onClick={() => void exportCsv()}>
          {exporting ? "Exporting…" : "Export CSV"}
        </button>
        <p role="status" className="w-full text-xs text-slate-600">
          {scopeName} · Last {days} days. CSV uses these filters.
        </p>
      </section>

      {report?.hourlyActivity && <InboxTraffic activity={report.hourlyActivity} />}

      <div aria-busy={!report && !err} className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="min-w-full text-sm">
          <caption className="sr-only">Inbox activity by number and channel</caption>
          <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold text-slate-700">
            <tr>
              <th scope="col" className="px-4 py-3">Inbox</th>
              <th scope="col" className="px-4 py-3">Conversations</th>
              <th scope="col" className="px-4 py-3">Avg. first response</th>
              <th scope="col" className="px-4 py-3">Resolutions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report && report.rows.length > 0 ? (
              report.rows.map((r) => (
                <tr key={r.inboxId ?? r.inboxName}>
                  <td className="px-4 py-3 font-medium text-slate-900">{r.inboxName}</td>
                  <td className="px-4 py-3">{r.conversations}</td>
                  <td className="px-4 py-3">{fmtSeconds(r.avgFirstResponseSeconds)}</td>
                  <td className="px-4 py-3">{r.resolutionCount}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                  {report ? "No inbox activity in this date range." : err ? "Inbox report unavailable." : "Loading inbox report…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
