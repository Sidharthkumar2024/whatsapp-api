"use client";

// Reports → SLA. Hit rate / misses / conversation count over a date window,
// backed by GET /api/v1/reports/sla?days=N.

import { useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { ReportsTabs } from "../../../src/components/ReportsTabs";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface Sla {
  total: number;
  misses: number;
  hitRatePct: number;
  days: number;
}

const RANGES = [
  { d: 7, label: "Last 7 days" },
  { d: 30, label: "Last 30 days" },
  { d: 90, label: "Last 90 days" },
];

export default function ReportsSlaPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Sla | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        setErr(null);
        setData(await api.get<Sla>(`/api/v1/reports/sla?days=${days}`));
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to load SLA report.");
      }
    })();
  }, [user, days]);

  if (loading || !user) {
    return <PortalLoading />;
  }

  const cards = [
    { label: "Hit Rate", value: data ? `${data.hitRatePct}%` : "—" },
    { label: "Number of Misses", value: data ? data.misses : "—" },
    { label: "Number of Conversations", value: data ? data.total : "—" },
  ];

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Reports</p>
        <h1 className="text-2xl font-semibold text-slate-950">SLA</h1>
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

      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <div key={c.label} className="rounded-md border border-slate-200 bg-white p-5 shadow-sm">
            <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {c.label}
            </div>
            <div className="mt-2 text-3xl font-semibold text-slate-950">{c.value}</div>
          </div>
        ))}
      </div>
    </DashboardShell>
  );
}
