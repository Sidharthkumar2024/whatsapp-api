"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { ReportsTabs } from "../../../src/components/ReportsTabs";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface Day {
  day: string;
  sent: number;
  delivered: number;
  read: number;
}

interface CampaignDelivery {
  totals: Omit<Day, "day"> & { failed: number };
  period: { from: string; through: string; timeZone: "UTC" };
  days: Day[];
  campaigns: {
    id: string; name: string; status: string; createdAt: string; totalContacts: number;
    sentCount: number; deliveredCount: number; readCount: number; failedCount: number;
  }[];
  next: string | null;
}

const dateFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const shortDate = (value: string) => dateFormat.format(new Date(value));
const count = (value: number) => value.toLocaleString("en-IN");
const readRate = (read: number, delivered: number) => delivered > 0 ? `${(100 * read / delivered).toFixed(1)}%` : "—";
const SERIES = [
  { key: "sent", label: "Sent", color: "bg-[#5147c3]" },
  { key: "delivered", label: "Delivered", color: "bg-[#159669]" },
  { key: "read", label: "Read", color: "bg-[#2885b5]" },
] as const;

export default function CampaignReportsPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [cursors, setCursors] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: CampaignDelivery; error?: string; blocked?: boolean }>();
  const funnelHeading = useRef<HTMLHeadingElement>(null);
  const failure = useRef<HTMLParagraphElement>(null);
  const focusNextPage = useRef(false);
  const after = cursors.at(-1);
  const key = JSON.stringify([user?.id, user?.tenantId, after, attempt]);
  const userId = user?.id;
  const current = result?.key === key ? result : undefined;

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const query = after ? `?${new URLSearchParams({ after })}` : "";
    void api.get<CampaignDelivery>(`/api/v1/campaigns/delivery-summary${query}`, { signal: controller.signal, cache: "no-store" })
      .then((data) => { if (!controller.signal.aborted) setResult({ key, data }); })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setResult({
          key,
          error: error instanceof ApiClientError ? error.message : "Unable to load campaign reports.",
          blocked: error instanceof ApiClientError && error.status === 403,
        });
      });
    return () => controller.abort();
  }, [after, key, userId]);

  useEffect(() => {
    if (!current || !focusNextPage.current) return;
    focusNextPage.current = false;
    (current.data ? funnelHeading.current : failure.current)?.focus();
  }, [current]);

  function moveToPage(nextCursors: string[]) {
    focusNextPage.current = true;
    setCursors(nextCursors);
  }

  if (loading || !user) return <div className="p-8 text-sm text-slate-500">Loading…</div>;
  const report = current?.data;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[#5147c3]">Reports</p>
          <h1 className="nx-display mt-1 text-3xl font-semibold text-slate-950 sm:text-4xl">Campaign delivery</h1>
          <p className="mt-2 text-sm text-slate-600">Review delivery across this workspace and open any campaign to inspect its attempts.</p>
        </div>
        {!current?.blocked && <Link href="/campaigns" className="nx-workspace-button">Manage campaigns</Link>}
      </header>
      <ReportsTabs showAnalytics={products?.analytics !== false} />

      {!current && <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Loading campaign reports…</p>}
      {current?.error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p role="alert" tabIndex={-1} ref={failure}>{current.error}</p>
          <div className="flex gap-4">
            {after && !current.blocked && <button type="button" className="font-semibold underline" onClick={() => moveToPage([])}>First page</button>}
            {!current.blocked && <button type="button" className="font-semibold underline" onClick={() => setAttempt((value) => value + 1)}>Retry report</button>}
          </div>
        </div>
      )}
      {report && (
        <div className="space-y-5">
          <section aria-labelledby="campaign-totals-heading">
            <h2 id="campaign-totals-heading" className="text-lg font-semibold text-slate-950">All-time campaign totals</h2>
            <p className="mb-3 mt-1 text-xs text-slate-600">Recorded campaign counters across this workspace.</p>
            <dl className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              {[
                ["Total sent", report.totals.sent], ["Delivered", report.totals.delivered],
                ["Read", report.totals.read], ["Failed", report.totals.failed],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
                  <dt className="text-sm font-medium text-slate-600">{label}</dt>
                  <dd className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">{count(Number(value))}</dd>
                </div>
              ))}
            </dl>
          </section>
          <CampaignActivity days={report.days} period={report.period} />
          <section aria-labelledby="per-campaign-heading" className="rounded-xl border border-slate-200 bg-white">
            <div className="p-4">
              <h2 id="per-campaign-heading" tabIndex={-1} ref={funnelHeading} className="text-base font-semibold text-slate-950">Per campaign</h2>
              <p className="mt-1 text-xs text-slate-600">Recorded campaign totals. Read rate is read ÷ delivered.</p>
            </div>
            {report.campaigns.length === 0 ? <p className="border-t border-slate-200 p-4 text-sm text-slate-600">No campaign data yet.</p> : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm tabular-nums">
                  <caption className="sr-only">Campaign delivery funnel</caption>
                  <thead className="border-y border-slate-200 bg-slate-50 text-xs text-slate-700">
                    <tr>{["Campaign", "Status", "Audience", "Sent", "Delivered", "Read", "Failed", "Read rate"].map((label) => <th key={label} scope="col" className="whitespace-nowrap px-3 py-2.5">{label}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.campaigns.map((campaign) => (
                      <tr key={campaign.id}>
                        <th scope="row" className="min-w-40 px-3 py-2.5 font-semibold">
                          <Link href={`/campaigns/${encodeURIComponent(campaign.id)}/report`} className="break-words text-[#5147c3] hover:underline">{campaign.name}</Link>
                          <span className="mt-0.5 block text-xs font-normal text-slate-600">{shortDate(campaign.createdAt)}</span>
                        </th>
                        <td className="whitespace-nowrap px-3 py-2.5 capitalize">{campaign.status.toLowerCase().replace(/_/g, " ")}</td>
                        {[campaign.totalContacts, campaign.sentCount, campaign.deliveredCount, campaign.readCount, campaign.failedCount].map((value, index) => (
                          <td key={index} className="px-3 py-2.5">{count(value)}</td>
                        ))}
                        <td className="px-3 py-2.5">{readRate(campaign.readCount, campaign.deliveredCount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {(report.next || after) && (
              <nav aria-label="Campaign report pages" className="flex items-center justify-end gap-3 border-t border-slate-200 p-3 text-sm">
                <button type="button" className="nx-workspace-button" disabled={!after} onClick={() => moveToPage(cursors.slice(0, -1))}>Previous page</button>
                <span>Page {cursors.length + 1}</span>
                <button type="button" className="nx-workspace-button" disabled={!report.next} onClick={() => { if (report.next) moveToPage([...cursors, report.next]); }}>Next page</button>
              </nav>
            )}
          </section>
        </div>
      )}
    </DashboardShell>
  );
}

function CampaignActivity({ days, period }: { days: Day[]; period: CampaignDelivery["period"] }) {
  const max = Math.max(0, ...days.map((day) => Math.max(day.sent, day.delivered, day.read)));
  return (
    <section aria-labelledby="campaign-activity-heading" className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="campaign-activity-heading" className="text-base font-semibold text-slate-950">Last 30 days</h2>
          <p className="mt-1 text-xs text-slate-600">{shortDate(period.from)} – {shortDate(period.through)} ({period.timeZone}) · Current receipt status by send day</p>
        </div>
        <div className="flex flex-wrap gap-3 text-xs text-slate-600">
          {SERIES.map(({ key, label, color }) => <span key={key} className="inline-flex items-center gap-1"><span aria-hidden="true" className={`h-2 w-2 rounded-sm ${color}`} />{label}</span>)}
        </div>
      </div>
      {max === 0 ? <p className="py-8 text-center text-sm text-slate-600">No campaign sending activity in this period.</p> : (
        <div aria-hidden="true" className="mt-4 grid h-28 grid-cols-[repeat(30,minmax(0,1fr))] gap-px border-b border-slate-200 sm:gap-1">
          {days.map((day) => (
            <div key={day.day} className="flex min-w-0 items-end gap-px" title={`${shortDate(day.day)} · ${day.sent} sent · ${day.delivered} delivered · ${day.read} read`}>
              {SERIES.map(({ key, color }) => <span key={key} className={`min-w-0 flex-1 rounded-t-sm ${color}`} style={{ height: `${100 * day[key] / max}%` }} />)}
            </div>
          ))}
        </div>
      )}
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-semibold text-[#5147c3]">View daily campaign counts</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <caption className="sr-only">Daily campaign delivery</caption>
            <thead><tr className="border-b border-slate-200"><th scope="col" className="py-2">Date (UTC)</th>{SERIES.map(({ key, label }) => <th key={key} scope="col">{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {days.map((day) => <tr key={day.day}><th scope="row" className="py-2 font-medium">{shortDate(day.day)}</th>{SERIES.map(({ key }) => <td key={key}>{count(day[key])}</td>)}</tr>)}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
