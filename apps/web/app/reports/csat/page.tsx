"use client";

// Reports → CSAT. Customer-satisfaction score, response rate, and per-response
// table over a window, backed by GET /api/v1/reports/csat?days=N.

import { useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { ReportsTabs } from "../../../src/components/ReportsTabs";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface CsatRow {
  contactName: string | null;
  agentName: string | null;
  rating: number;
  comment: string | null;
  at: string;
}

interface Report {
  totalResponses: number;
  satisfactionScorePct: number;
  responseRatePct: number;
  rows: CsatRow[];
  days: number;
}

const RANGES = [
  { d: 7, label: "Last 7 days" },
  { d: 30, label: "Last 30 days" },
  { d: 90, label: "Last 90 days" },
];

export default function ReportsCsatPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        setErr(null);
        setData(await api.get<Report>(`/api/v1/reports/csat?days=${days}`));
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to load CSAT report.");
      }
    })();
  }, [user, days]);

  if (loading || !user) {
    return <PortalLoading />;
  }

  const cards = [
    { label: "Total responses", value: data ? data.totalResponses : "—" },
    { label: "Satisfaction score", value: data ? `${data.satisfactionScorePct}%` : "—" },
    { label: "Response rate", value: data ? `${data.responseRatePct}%` : "—" },
  ];

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Reports</p>
        <h1 className="text-2xl font-semibold text-slate-950">CSAT</h1>
      </div>
      <ReportsTabs showAnalytics={products?.analytics !== false} />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {err}
        </div>
      )}

      <div className="mb-4">
        <select
          aria-label="Report date range"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="nx-workspace-select nx-workspace-field min-h-10"
        >
          {RANGES.map((r) => (
            <option key={r.d} value={r.d}>
              {r.label}
            </option>
          ))}
        </select>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <div key={c.label} className="rounded-md border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {c.label}
            </div>
            <div className="mt-2 text-3xl font-semibold text-slate-950">{c.value}</div>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full text-sm">
          <thead className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">Assigned agent</th>
              <th className="px-4 py-3">Rating</th>
              <th className="px-4 py-3">Feedback comment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data && data.rows.length > 0 ? (
              data.rows.map((r, i) => (
                <tr key={i}>
                  <td className="px-4 py-3 text-slate-900">{r.contactName ?? "—"}</td>
                  <td className="px-4 py-3 text-slate-600">{r.agentName ?? "—"}</td>
                  <td className="px-4 py-3">
                    <span className="text-amber-500">{"★".repeat(r.rating)}</span>
                    <span className="text-slate-300">{"★".repeat(Math.max(0, 5 - r.rating))}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{r.comment ?? "—"}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                  {data ? "There are no CSAT survey responses available." : "Loading…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
