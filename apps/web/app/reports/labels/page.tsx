"use client";

import { CalendarDays, Tag } from "lucide-react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useEffect, useState } from "react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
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

interface LabelDefinition {
  name: string;
  color: string;
}

const RANGES = [
  { d: 7, label: "Last 7 days" },
  { d: 30, label: "Last 30 days" },
  { d: 90, label: "Last 90 days" },
];
const validColor = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const countFormat = new Intl.NumberFormat();

export default function ReportsLabelsPage() {
  const { user, access, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Report | null>(null);
  const [colors, setColors] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const canReadLabelDefinitions = Boolean(user && RolePermissions[user.role].includes(Permissions.TEAM_MANAGE)
    && (!access || access.permissions.includes(Permissions.TEAM_MANAGE)));
  const userId = user?.id;
  const tenantId = user?.tenantId;

  useEffect(() => {
    if (!userId || !canReadLabelDefinitions) return;
    const controller = new AbortController();
    setColors({});
    void api.get<LabelDefinition[]>("/api/v1/labels", { signal: controller.signal }).then((labels) => {
      if (controller.signal.aborted) return;
      setColors(Object.fromEntries(labels.filter(({ color }) => validColor.test(color)).map(({ name, color }) => [name, color])));
    }).catch(() => {});
    return () => controller.abort();
  }, [userId, tenantId, canReadLabelDefinitions]);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    setErr(null);
    setData(null);
    void api.get<Report>(`/api/v1/reports/labels?days=${days}`, { signal: controller.signal }).then((report) => {
      if (!controller.signal.aborted) setData(report);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setErr(error instanceof ApiClientError ? error.message : "Unable to load labels report.");
    });
    return () => controller.abort();
  }, [userId, tenantId, days, retry]);

  if (loading || !user) return <PortalLoading />;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <header className="mb-5">
        <p className="mb-0.5 text-xs font-semibold text-[var(--ag-green-strong)]">Reports</p>
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Labels</h1>
      </header>
      <ReportsTabs showAnalytics={products?.analytics !== false} />

      <section aria-labelledby="label-counts-heading" aria-busy={!err && !data} className="overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 sm:px-5 sm:py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]">
              <Tag aria-hidden="true" className="size-4" />
            </span>
            <div className="min-w-0">
              <h2 id="label-counts-heading" className="text-sm font-semibold sm:text-base">Conversations by label</h2>
              <p className="mt-0.5 text-xs text-[var(--nx-muted)]">A conversation can have more than one label.</p>
            </div>
          </div>
          <label className="relative">
            <CalendarDays aria-hidden="true" className="pointer-events-none absolute start-2.5 top-3 size-4 text-[var(--nx-muted)]" />
            <span className="sr-only">Report date range</span>
            <select
              value={days}
              onChange={(event) => {
                setData(null);
                setErr(null);
                setDays(Number(event.target.value));
              }}
              className="nx-workspace-select nx-workspace-field min-h-10 !ps-9 text-sm"
            >
              {RANGES.map(({ d, label }) => <option key={d} value={d}>{label}</option>)}
            </select>
          </label>
        </div>

        {err ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nx-border)] bg-red-500/5 px-4 py-4 text-sm">
            <p>{err}</p>
            <button type="button" onClick={() => setRetry((current) => current + 1)} className="nx-workspace-button min-h-9">Retry</button>
          </div>
        ) : (
          <table className="w-full table-fixed text-sm">
            <thead className="border-y border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-start text-xs text-[var(--nx-muted)]">
              <tr>
                <th scope="col" className="px-3.5 py-2.5 text-start font-semibold sm:px-5">Label</th>
                <th scope="col" className="w-28 px-3.5 py-2.5 text-end font-semibold sm:w-40 sm:px-5">Conversations</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {data?.labels.length ? data.labels.map(({ label, conversations }) => (
                <tr key={label}>
                  <th scope="row" className="px-3.5 py-2.5 text-start sm:px-5">
                    <span className="inline-flex max-w-full items-center gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-2.5 py-1 text-sm font-medium text-[var(--nx-text)]">
                      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full border border-[var(--nx-border-strong)]"
                        style={{ backgroundColor: canReadLabelDefinitions && Object.hasOwn(colors, label) ? colors[label] : "var(--nx-muted)" }} />
                      <span className="min-w-0 break-words">{label}</span>
                    </span>
                  </th>
                  <td className="break-words px-3.5 py-2.5 text-end font-semibold tabular-nums sm:px-5">{countFormat.format(conversations)}</td>
                </tr>
              )) : (
                <tr>
                  <td colSpan={2} className="px-4 py-9 text-center text-sm text-[var(--nx-muted)]">
                    <span role="status">{data ? "No labelled conversations in this window." : "Loading labels…"}</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </section>
    </DashboardShell>
  );
}
