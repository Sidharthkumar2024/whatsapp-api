"use client";

// Chat-Bot Sessions Analytics (reference parity, screenshots 3–5): headline
// stat cards + daily interactions + most-reached steps + a recent-sessions
// table, backed by GET /api/v1/flows/:id/analytics (FlowRun aggregation).

import { useEffect, useState } from "react";
import { PortalLoading } from "../../../../src/components/PortalLoading";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useAuth } from "../../../../src/hooks/useAuth";
import { DashboardShell } from "../../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../../src/lib/api";

interface Summary {
  totalSessions: number;
  completed: number;
  dropped: number;
  running: number;
  dropOffRate: number;
  uniqueUsers: number;
  avgDurationSec: number;
  dailyInteractions: Array<{ date: string; count: number }>;
  mostReachedSteps: Array<{ step: string; count: number }>;
}
interface Session {
  id: string;
  contactId: string | null;
  startedAt: string;
  status: string;
  steps: number;
  durationSec: number | null;
}
interface AnalyticsResponse {
  flow: { id: string; name: string };
  summary: Summary;
  sessions: Session[];
}

function fmtDuration(sec: number | null): string {
  if (sec == null) return "—";
  if (sec < 60) return `${sec}s`;
  return `${Math.floor(sec / 60)}m ${sec % 60}s`;
}
function fmtDate(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function statusBadge(s: string): string {
  switch (s) {
    case "COMPLETED":
      return "bg-indigo-100 text-indigo-800";
    case "RUNNING":
    case "WAITING":
      return "bg-emerald-100 text-emerald-800";
    case "FAILED":
      return "bg-red-100 text-red-700";
    default:
      return "bg-slate-200 text-slate-600";
  }
}

function AnalyticsBody({ data }: { data: AnalyticsResponse }) {
  const sm = data.summary;
  const maxDaily = Math.max(1, ...sm.dailyInteractions.map((d) => d.count));
  const maxStep = Math.max(1, ...sm.mostReachedSteps.map((d) => d.count));
  const cards: Array<{ label: string; value: string | number }> = [
    { label: "Total Sessions", value: sm.totalSessions },
    { label: "Completed", value: sm.completed },
    { label: "Dropped", value: sm.dropped },
    { label: "Drop-off Rate", value: `${Math.round(sm.dropOffRate * 100)}%` },
    { label: "Unique Users", value: sm.uniqueUsers },
    { label: "Avg Duration", value: fmtDuration(sm.avgDurationSec) },
  ];

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {cards.map((c) => (
          <div key={c.label} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="text-2xl font-semibold text-slate-900">{c.value}</div>
            <div className="mt-1 text-xs text-slate-500">{c.label}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-800">Daily Interactions</h2>
          {sm.dailyInteractions.length === 0 ? (
            <p className="mt-6 text-center text-xs text-slate-400">No interactions yet.</p>
          ) : (
            <div className="mt-4 flex h-40 items-end gap-1">
              {sm.dailyInteractions.map((d) => (
                <div
                  key={d.date}
                  className="flex flex-1 flex-col items-center gap-1"
                  title={`${d.date}: ${d.count}`}
                >
                  <div
                    className="w-full rounded-t bg-emerald-500"
                    style={{ height: `${(d.count / maxDaily) * 100}%` }}
                  />
                  <span className="truncate text-[9px] text-slate-400">{d.date.slice(5)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-800">Most Reached Steps</h2>
          {sm.mostReachedSteps.length === 0 ? (
            <p className="mt-6 text-center text-xs text-slate-400">No step data yet.</p>
          ) : (
            <div className="mt-4 space-y-2">
              {sm.mostReachedSteps.map((st) => (
                <div key={st.step}>
                  <div className="flex justify-between text-xs text-slate-600">
                    <span className="font-mono">{st.step}</span>
                    <span>{st.count}</span>
                  </div>
                  <div className="mt-0.5 h-2 rounded bg-slate-100">
                    <div
                      className="h-2 rounded bg-blue-500"
                      style={{ width: `${(st.count / maxStep) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white">
        <h2 className="border-b border-slate-100 px-5 py-3 text-sm font-semibold text-slate-800">
          Recent Sessions
        </h2>
        {data.sessions.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-400">No sessions yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-5 py-3 font-medium">User</th>
                  <th className="px-5 py-3 font-medium">Start Time</th>
                  <th className="px-5 py-3 font-medium">Duration</th>
                  <th className="px-5 py-3 font-medium">Steps</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.sessions.map((sess) => (
                  <tr key={sess.id} className="border-b border-slate-50 last:border-0">
                    <td className="px-5 py-3 font-mono text-[11px] text-slate-600">
                      {sess.contactId ? sess.contactId.slice(0, 12) : "—"}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                      {fmtDate(sess.startedAt)}
                    </td>
                    <td className="px-5 py-3 text-slate-600">{fmtDuration(sess.durationSec)}</td>
                    <td className="px-5 py-3 text-slate-600">{sess.steps}</td>
                    <td className="px-5 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${statusBadge(
                          sess.status,
                        )}`}
                      >
                        {sess.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function FlowAnalyticsPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [data, setData] = useState<AnalyticsResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !id) return;
    api
      .get<AnalyticsResponse>(`/api/v1/flows/${id}/analytics`)
      .then(setData)
      .catch((e) => setErr(e instanceof ApiClientError ? e.message : "Load failed"));
  }, [user, id]);

  if (loading || !user) return <PortalLoading />;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6">
        <Link href="/chatbot" className="text-xs text-slate-500 hover:underline">
          ← Automation
        </Link>
        <h1 className="mt-0.5 text-2xl font-semibold tracking-tight">
          Analytics{data ? `: ${data.flow.name}` : ""}
        </h1>
        <nav className="mt-1 text-xs text-slate-400">
          WhatsApp <span className="px-1">•</span> Bot <span className="px-1">•</span>{" "}
          <span className="text-slate-600">Analytics</span>
        </nav>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
        </div>
      )}

      {!data ? (
        <div className="p-10 text-sm text-slate-500">Loading analytics…</div>
      ) : (
        <AnalyticsBody data={data} />
      )}
    </DashboardShell>
  );
}
