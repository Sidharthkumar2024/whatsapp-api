"use client";

import { useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { ArrowUpRight, BarChart2, Inbox, Megaphone, RefreshCw, Users } from "lucide-react";
import Link from "next/link";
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
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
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

  if (loading || !user) return <PortalLoading />;
  const refreshing = !snapshot && !error;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <header className="mb-5">
        <p className="text-sm font-semibold text-[var(--ag-green-strong)]">Reports</p>
        <h1 className="nx-display mt-1 text-3xl font-semibold text-[var(--nx-text)] sm:text-4xl">Inbox reports</h1>
        <p className="mt-2 text-sm text-[var(--nx-muted)]">Track conversation workload, response times and team activity across your workspace.</p>
      </header>
      <ReportsTabs showAnalytics={products?.analytics !== false} />

      <section aria-labelledby="snapshot-heading" aria-busy={refreshing} className="nx-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]">
              <BarChart2 aria-hidden="true" className="h-5 w-5" />
            </span>
            <div>
              <h2 id="snapshot-heading" className="text-base font-semibold text-[var(--nx-text)]">Conversation snapshot</h2>
              <p className="mt-0.5 text-sm text-[var(--nx-muted)]">All inboxes. Categories may overlap.</p>
            </div>
          </div>
          <button
            type="button"
            className="nx-workspace-button min-h-10 hover:border-[var(--nx-control-selected-border)]"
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
              <div key={key} className="min-w-0 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 sm:p-4">
                <dt className="text-sm font-semibold text-[var(--nx-text)]">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums text-[var(--nx-text)] sm:text-3xl">{snapshot?.data[key].toLocaleString() ?? "—"}</dd>
                <dd className="mt-1 text-xs text-[var(--nx-muted)]">{hint}</dd>
              </div>
            ))}
          </dl>
        )}
        <p role="status" className="mt-3 text-xs text-[var(--nx-muted)]">
          {snapshot
            ? `Updated ${snapshot.checkedAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
            : refreshing ? "Loading conversation snapshot…" : "Snapshot unavailable"}
        </p>
      </section>

      <section className="mt-6" aria-labelledby="report-destinations-heading">
        <h2 id="report-destinations-heading" className="text-lg font-semibold text-[var(--nx-text)]">Explore reports</h2>
        <div className="mt-3 grid gap-3 lg:grid-cols-3">
          {REPORTS.map(({ title, description, href, icon: Icon }) => (
            <Link key={href} href={href} className="group flex min-w-0 items-start gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 transition-colors hover:border-[var(--nx-control-selected-border)] hover:bg-[var(--nx-surface-raised)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] active:bg-[var(--nx-control-selected)]">
              <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]">
                <Icon aria-hidden="true" className="size-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-[var(--nx-text)]">{title}</h3>
                <p className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">{description}</p>
              </div>
              <ArrowUpRight aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--nx-muted)] group-hover:text-[var(--ag-green-strong)] group-focus-visible:text-[var(--ag-green-strong)]" />
            </Link>
          ))}
        </div>
      </section>
    </DashboardShell>
  );
}
