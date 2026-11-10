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
  const [data, setData] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const report = data?.days === days ? data : null;
  const query = reportQuery(days, wabaNumberId);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void (async () => {
      try {
        setErr(null);
        const next = await api.get<Report>(`/api/v1/reports/inbox?${query}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setData(next);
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
  }, [user, query, wabaNumberId]);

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
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Reports</p>
        <h1 className="text-2xl font-semibold text-slate-950">Inbox</h1>
      </div>
      <ReportsTabs />

      {(err || exportError) && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {err || exportError}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {numbers.length > 0 && (
          <select
            aria-label="Report inbox"
            value={wabaNumberId}
            disabled={exporting}
            onChange={(e) => {
              setData(null);
              setExportError(null);
              setWabaNumberId(e.target.value);
            }}
            className="max-w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">All inboxes</option>
            {numbers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
        <select
          aria-label="Report date range"
          value={days}
          disabled={exporting}
          onChange={(e) => {
            setData(null);
            setExportError(null);
            setDays(Number(e.target.value));
          }}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
        >
          {RANGES.map((r) => (
            <option key={r.d} value={r.d}>
              {r.label}
            </option>
          ))}
        </select>
        <button type="button" className="nx-workspace-button" disabled={!report || exporting} onClick={() => void exportCsv()}>
          {exporting ? "Exporting…" : "Export CSV"}
        </button>
      </div>

      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full text-sm">
          <thead className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Inbox</th>
              <th className="px-4 py-3">No. of conversations</th>
              <th className="px-4 py-3">Avg First Response</th>
              <th className="px-4 py-3">Resolution Count</th>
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
                  {report ? "No inbox data." : err ? "Unable to load inbox report." : "Loading…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
