"use client";

// Reports → Labels. Conversation count per label over a window, backed by
// GET /api/v1/reports/labels?days=N.

import { useEffect, useState } from "react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { ReportsTabs } from "../../../src/components/ReportsTabs";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface LabelCount {
  label: string;
  conversations: number;
}

interface Report {
  labels: LabelCount[];
  days: number;
}

const RANGES = [
  { d: 7, label: "Last 7 days" },
  { d: 30, label: "Last 30 days" },
  { d: 90, label: "Last 90 days" },
];

export default function ReportsLabelsPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        setErr(null);
        setData(await api.get<Report>(`/api/v1/reports/labels?days=${days}`));
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to load labels report.");
      }
    })();
  }, [user, days]);

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Reports</p>
        <h1 className="text-2xl font-semibold text-slate-950">Labels</h1>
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

      <div className="overflow-x-auto rounded-md border border-slate-200 bg-white shadow-sm">
        <table className="min-w-full text-sm">
          <thead className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Label</th>
              <th className="px-4 py-3">No. of conversations</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data && data.labels.length > 0 ? (
              data.labels.map((l) => (
                <tr key={l.label}>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center rounded-full bg-slate-900 px-2 py-0.5 text-xs font-medium text-white">
                      {l.label}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">{l.conversations}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={2} className="px-4 py-8 text-center text-slate-400">
                  {data ? "No labelled conversations in this window." : "Loading…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
