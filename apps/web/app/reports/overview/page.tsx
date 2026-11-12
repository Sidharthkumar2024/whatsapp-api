"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight, BarChart2, Inbox, Megaphone, RefreshCw, Users } from "lucide-react";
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
  { key: "open", label: "Open", hint: "All active conversations" },
  { key: "unattended", label: "Needs first reply", hint: "Customer has written and no reply is recorded" },
  { key: "unassigned", label: "Unassigned", hint: "Open with no assigned agent" },
  { key: "pending", label: "Awaiting customer", hint: "The last message was outbound" },
];

const REPORTS = [
  { title: "Inbox activity", description: "Filter conversations, first response and resolutions by inbox and time range.", href: "/reports/inbox", icon: Inbox },
  { title: "Agent performance", description: "Review assignments, replies and response times for the team.", href: "/reports/agents", icon: Users },
  { title: "Campaign results", description: "Compare campaign delivery and open the individual attempts.", href: "/reports/campaigns", icon: Megaphone },
];

export default function ReportsOverviewPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [snapshot, setSnapshot] = useState<{ data: Overview; checkedAt: Date } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [request, setRequest] = useState(0);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    setSnapshot(null);
    setError(null);
    void api.get<Overview>("/api/v1/reports/overview", { signal: controller.signal, cache: "no-store" })
      .then((data) => {
        if (!controller.signal.aborted) setSnapshot({ data, checkedAt: new Date() });
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(err instanceof ApiClientError ? err.message : "Unable to load the conversation snapshot.");
      });
    return () => controller.abort();
  }, [userId, request]);

  if (loading || !user) return <div className="p-8 text-sm text-slate-500">Loading…</div>;
  const refreshing = !snapshot && !error;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5">
        <p className="text-sm font-semibold text-[#5147c3]">Reports</p>
        <h1 className="nx-display mt-1 text-3xl font-semibold text-slate-950 sm:text-4xl">Inbox reports</h1>
        <p className="mt-2 text-sm text-slate-600">Track conversation workload, response times and team activity across your workspace.</p>
      </header>
      <ReportsTabs />

      <section aria-labelledby="snapshot-heading" aria-busy={refreshing} className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#eeedff] text-[#5147c3]">
              <BarChart2 aria-hidden="true" className="h-5 w-5" />
            </span>
            <div>
              <h2 id="snapshot-heading" className="text-base font-semibold text-slate-950">Conversation snapshot</h2>
              <p className="mt-0.5 text-sm text-slate-600">All inboxes. Categories may overlap.</p>
            </div>
          </div>
          <button
            type="button"
            className="nx-workspace-button inline-flex min-h-10 items-center gap-2"
            disabled={refreshing}
            onClick={() => setRequest((value) => value + 1)}
          >
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            {error ? "Retry snapshot" : "Refresh snapshot"}
          </button>
        </div>

        {error ? (
          <p role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>
        ) : (
          <dl className="mt-4 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
            {TILES.map(({ key, label, hint }) => (
              <div key={key} className="min-w-0 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:p-4">
                <dt className="text-sm font-semibold text-slate-800">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums text-slate-950 sm:text-3xl">{snapshot?.data[key].toLocaleString() ?? "—"}</dd>
                <dd className="mt-1 text-xs text-slate-600">{hint}</dd>
              </div>
            ))}
          </dl>
        )}
        <p role="status" className="mt-3 text-xs text-slate-600">
          {snapshot
            ? `Updated ${snapshot.checkedAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
            : refreshing ? "Loading conversation snapshot…" : "Snapshot unavailable"}
        </p>
      </section>

      <section className="mt-6" aria-labelledby="report-destinations-heading">
        <h2 id="report-destinations-heading" className="text-lg font-semibold text-slate-950">Explore reports</h2>
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          {REPORTS.map(({ title, description, href, icon: Icon }) => (
            <a key={href} href={href} className="flex min-w-0 items-start gap-3 rounded-xl border border-slate-200 bg-white p-4 hover:border-[#c6c2ef] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5c52d6]">
              <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[#5147c3]" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-950">{title}</div>
                <p className="mt-1 text-xs leading-5 text-slate-600">{description}</p>
              </div>
              <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500" />
            </a>
          ))}
        </div>
      </section>
    </DashboardShell>
  );
}
