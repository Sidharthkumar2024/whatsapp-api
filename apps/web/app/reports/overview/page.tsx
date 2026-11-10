"use client";

// Reports → Overview. Live snapshot of open conversations (open / unattended /
// unassigned / pending), backed by GET /api/v1/reports/overview. First page of
// the Reports suite; sibling report pages slot in alongside it.

import { useEffect, useState } from "react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { ReportsTabs } from "../../../src/components/ReportsTabs";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface Overview {
  open: number;
  unassigned: number;
  unattended: number;
  pending: number;
}

const TILES: { key: keyof Overview; label: string; hint: string }[] = [
  { key: "open", label: "Open", hint: "Active conversations" },
  { key: "unattended", label: "Unattended", hint: "Received, not yet replied" },
  { key: "unassigned", label: "Unassigned", hint: "No agent assigned" },
  { key: "pending", label: "Pending", hint: "Awaiting customer" },
];

export default function ReportsOverviewPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [data, setData] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        setErr(null);
        setData(await api.get<Overview>("/api/v1/reports/overview"));
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to load reports.");
      }
    })();
  }, [user]);

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Reports</p>
        <h1 className="text-2xl font-semibold text-slate-950">Overview</h1>
        <p className="mt-1 text-sm text-slate-500">
          A live snapshot of your open conversations.
        </p>
      </div>
      <ReportsTabs />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {err}
        </div>
      )}

      <div className="rounded-md border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <p className="text-sm font-semibold text-slate-800">Open Conversations</p>
          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
            Live
          </span>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {TILES.map((t) => (
            <div key={t.key} className="rounded-md border border-slate-200 p-4">
              <div className="text-3xl font-semibold text-slate-950">
                {data ? data[t.key] : "—"}
              </div>
              <div className="mt-1 text-sm font-medium text-slate-700">{t.label}</div>
              <div className="text-xs text-slate-400">{t.hint}</div>
            </div>
          ))}
        </div>
      </div>
    </DashboardShell>
  );
}
