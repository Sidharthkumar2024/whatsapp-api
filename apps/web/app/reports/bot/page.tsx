"use client";

// Reports → Bot. Bot-engagement stats (conversations, responses, resolution vs
// handoff) over a window, backed by GET /api/v1/reports/bot?days=N.

import { useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { ReportsTabs } from "../../../src/components/ReportsTabs";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface Report {
  conversations: number;
  totalResponses: number;
  resolutionCount: number;
  handoffCount: number;
  resolutionRatePct: number;
  handoffRatePct: number;
  days: number;
}

const RANGES = [
  { d: 7, label: "Last 7 days" },
  { d: 30, label: "Last 30 days" },
  { d: 90, label: "Last 90 days" },
];

export default function ReportsBotPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        setErr(null);
        setData(await api.get<Report>(`/api/v1/reports/bot?days=${days}`));
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to load bot report.");
      }
    })();
  }, [user, days]);

  if (loading || !user) {
    return <PortalLoading />;
  }

  const cards = [
    { label: "No. of Conversations", value: data ? data.conversations : "—" },
    { label: "Total Responses", value: data ? data.totalResponses : "—" },
    { label: "Resolution Rate", value: data ? `${data.resolutionRatePct}%` : "—" },
    { label: "Handoff Rate", value: data ? `${data.handoffRatePct}%` : "—" },
    { label: "Resolution Count", value: data ? data.resolutionCount : "—" },
    { label: "Handoff Count", value: data ? data.handoffCount : "—" },
  ];

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Reports</p>
        <h1 className="text-2xl font-semibold text-slate-950">Bot</h1>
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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
