"use client";

// Reports → Conversations. Volume + responsiveness over a window, backed by
// GET /api/v1/reports/conversations?days=N.

import { useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { ReportsTabs } from "../../../src/components/ReportsTabs";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface Report {
  conversations: number;
  messagesReceived: number;
  messagesSent: number;
  avgFirstResponseSeconds: number | null;
  resolutionCount: number;
  days: number;
}

const RANGES = [
  { d: 7, label: "Last 7 days" },
  { d: 30, label: "Last 30 days" },
  { d: 90, label: "Last 90 days" },
];

function fmtSeconds(s: number | null): string {
  if (s === null) return "—";
  if (s < 60) return `${s} Sec`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem ? `${m}m ${rem}s` : `${m}m`;
}

export default function ReportsConversationsPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        setErr(null);
        setData(await api.get<Report>(`/api/v1/reports/conversations?days=${days}`));
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to load report.");
      }
    })();
  }, [user, days]);

  if (loading || !user) {
    return <PortalLoading />;
  }

  const cards = [
    { label: "Conversations", value: data ? data.conversations : "—" },
    { label: "Messages received", value: data ? data.messagesReceived : "—" },
    { label: "Messages sent", value: data ? data.messagesSent : "—" },
    { label: "First Response Time", value: data ? fmtSeconds(data.avgFirstResponseSeconds) : "—" },
    { label: "Resolution Count", value: data ? data.resolutionCount : "—" },
  ];

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Reports</p>
        <h1 className="text-2xl font-semibold text-slate-950">Conversations</h1>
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
