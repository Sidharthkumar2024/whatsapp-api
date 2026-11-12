"use client";

// Reports → Inbox. Conversation volume and responsiveness by inbox and date range.

import { useEffect, useState } from "react";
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

export default function ReportsInboxPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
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
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5">
        <p className="text-sm font-semibold text-[#5147c3]">Reports</p>
        <h1 className="nx-display mt-1 text-3xl font-semibold text-slate-950 sm:text-4xl">Inbox activity</h1>
        <p className="mt-2 text-sm text-slate-600">Compare conversation volume, average first response and resolutions by inbox.</p>
      </header>
      <ReportsTabs />

      {(err || exportError) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span role="alert">{err || exportError}</span>
          {err && <button type="button" onClick={() => setAttempt((value) => value + 1)} className="font-semibold underline">Retry report</button>}
        </div>
      )}

      <section aria-label="Inbox report filters" className="mb-4 flex flex-wrap items-end gap-x-4 gap-y-3 rounded-2xl border border-slate-200 bg-white p-4">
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
                className={`min-h-10 rounded-lg border px-2.5 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5c52d6] disabled:opacity-50 ${
                  days === d ? "border-[#ccc7f1] bg-[#eeedff] text-[#5147c3]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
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
            className="block min-h-10 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 disabled:opacity-60"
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
