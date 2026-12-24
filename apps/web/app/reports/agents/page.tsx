"use client";

// Reports → Agents. Per-agent table (conversations handled, open, avg
// first-response, SLA breaches), reusing the existing agent-performance
// endpoint (GET /api/v1/agent-performance?sinceDays=N).

import { useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { ReportsTabs } from "../../../src/components/ReportsTabs";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface Row {
  agentId: string;
  agentName: string;
  agentEmail: string;
  openConversationCount: number;
  handledInWindow: number;
  avgFirstResponseSeconds: number | null;
  slaBreachedCount: number;
}

interface Summary {
  windowDays: number;
  totalActiveAgents: number;
  rows: Row[];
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

export default function ReportsAgentsPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        setErr(null);
        setData(await api.get<Summary>(`/api/v1/agent-performance?sinceDays=${days}`));
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to load agents report.");
      }
    })();
  }, [user, days]);

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Reports</p>
        <h1 className="text-2xl font-semibold text-slate-950">Agents</h1>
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
              <th className="px-4 py-3">Agent</th>
              <th className="px-4 py-3">No. of conversations</th>
              <th className="px-4 py-3">Open</th>
              <th className="px-4 py-3">Avg First Response</th>
              <th className="px-4 py-3">SLA breaches</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data && data.rows.length > 0 ? (
              data.rows.map((r) => (
                <tr key={r.agentId}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{r.agentName}</div>
                    <div className="text-xs text-slate-500">{r.agentEmail}</div>
                  </td>
                  <td className="px-4 py-3">{r.handledInWindow}</td>
                  <td className="px-4 py-3">{r.openConversationCount}</td>
                  <td className="px-4 py-3">{fmtSeconds(r.avgFirstResponseSeconds)}</td>
                  <td className="px-4 py-3">{r.slaBreachedCount}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                  {data ? "No agents to show." : "Loading…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
