"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { DashboardShell } from "../../../../src/components/DashboardShell";
import { useAuth } from "../../../../src/hooks/useAuth";
import { api, API_BASE, getBrowserAccessToken } from "../../../../src/lib/api";

const statuses = ["PENDING", "SENT", "DELIVERED", "READ", "FAILED"] as const;

interface CampaignReport {
  campaign: {
    name: string;
    status: string;
    totalContacts: number;
    sentCount: number;
    deliveredCount: number;
    readCount: number;
    failedCount: number;
    repliedWithin3Days?: number;
    skippedCount?: number;
    template: { name: string };
  };
  rows: {
    id: string;
    status: string;
    createdAt: string;
    deliveredAt: string | null;
    readAt: string | null;
    failureReason: string | null;
    conversation: { contact: { name: string; phoneNumber: string } };
  }[];
  next: string | null;
}

// Skipped recipients (ADR-086).
const SKIP_REASONS: Record<string, string> = {
  opted_out: "Opted out",
  not_on_whatsapp: "Not on WhatsApp",
  not_whatsapp_contact: "Not a WhatsApp contact",
  duplicate_number: "Repeated in the upload",
  opted_out_before_send: "Opted out before sending",
};
interface SkipRow { id: string; phone: string; name: string | null; reason: string; createdAt: string }

function SkippedSection({ campaignId, count }: { campaignId: string; count: number }) {
  const [rows, setRows] = useState<SkipRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState("");
  async function load(after?: string) {
    try {
      const page = await api.get<{ rows: SkipRow[]; next: string | null }>(`/api/v1/campaigns/${encodeURIComponent(campaignId)}/report/skipped${after ? `?after=${encodeURIComponent(after)}` : ""}`);
      setRows((current) => [...(after ? current ?? [] : []), ...page.rows]);
      setNext(page.next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load skipped recipients.");
    }
  }
  return (
    <section aria-labelledby="skipped-recipients" className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 p-4">
        <div>
          <h2 id="skipped-recipients" className="font-semibold text-slate-950">Skipped ({count})</h2>
          <p className="text-sm text-slate-600">People in the audience who weren&apos;t sent this campaign, and why.</p>
        </div>
        {rows === null && count > 0 && <button type="button" className="nx-workspace-button" onClick={() => void load()}>Show skipped</button>}
      </div>
      {error && <p role="alert" className="px-4 pb-4 text-sm text-red-700">{error}</p>}
      {rows && (rows.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="border-y border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
              <tr>{["Contact", "Reason", "When"].map((label) => <th key={label} scope="col" className="px-4 py-2">{label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-2 font-medium">{row.name ?? "—"}<span className="block text-xs text-slate-600">{row.phone}</span></td>
                  <td className="px-4 py-2">{SKIP_REASONS[row.reason] ?? row.reason}</td>
                  <td className="whitespace-nowrap px-4 py-2">{new Date(row.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {next && <div className="border-t border-slate-100 p-4"><button type="button" className="nx-workspace-button" onClick={() => void load(next)}>Show more</button></div>}
        </div>
      ) : <p className="px-4 pb-4 text-sm text-slate-600">Nobody was skipped.</p>)}
    </section>
  );
}

function formatTime(value: string | null) {
  return value ? new Date(value).toLocaleString() : "—";
}

export default function CampaignReportPage() {
  const id = useParams<{ id: string }>()?.id;
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const [result, setResult] = useState<{ key: string; report?: CampaignReport; error?: string }>();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  const path = `/api/v1/campaigns/${encodeURIComponent(id ?? "")}/report`;
  const filters = new URLSearchParams();
  if (search) filters.set("search", search);
  if (status) filters.set("status", status);
  const filterQuery = filters.toString();
  const after = cursors.at(-1);
  if (after) filters.set("after", after);
  const reportPath = `${path}?${filters}`;

  useEffect(() => {
    if (!user || !id) return;
    const controller = new AbortController();
    void api.get<CampaignReport>(reportPath, { signal: controller.signal }).then((report) => {
      if (!controller.signal.aborted) setResult({ key: reportPath, report });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setResult({ key: reportPath, error: error instanceof Error ? error.message : "Unable to load the report." });
      }
    });
    return () => controller.abort();
  }, [id, reportPath, user]);

  const current = result?.key === reportPath ? result : undefined;
  const report = current?.report;
  const campaign = report?.campaign;

  async function exportCsv() {
    setExporting(true);
    setExportError("");
    try {
      const token = await getBrowserAccessToken();
      const response = await fetch(`${API_BASE}${path}.csv?${filterQuery}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!response.ok) throw new Error(`Unable to export the report (${response.status}).`);
      const href = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = href;
      link.download = "campaign-delivery.csv";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Unable to export the report.");
    } finally {
      setExporting(false);
    }
  }

  if (loading || !user) return <div className="p-8 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mx-auto max-w-6xl space-y-5">
        <Link href="/campaigns" className="text-sm font-medium text-emerald-700 hover:underline">Back to campaigns</Link>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-slate-950">{campaign?.name ?? "Campaign report"}</h1>
            {campaign && <p className="mt-1 text-sm text-slate-600">{campaign.status} · {campaign.template.name}</p>}
          </div>
          <button type="button" className="nx-workspace-button" disabled={!report || exporting} onClick={() => void exportCsv()}>
            {exporting ? "Exporting…" : "Export CSV"}
          </button>
        </header>
        {exportError && <p role="alert" className="text-sm text-red-700">{exportError}</p>}
        {campaign && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {[
              ["Audience", campaign.totalContacts], ["Sent", campaign.sentCount],
              ["Delivered", campaign.deliveredCount], ["Read", campaign.readCount], ["Replied in 3 days", campaign.repliedWithin3Days ?? 0], ["Failed", campaign.failedCount], ["Skipped", campaign.skippedCount ?? 0],
            ].map(([label, value]) => (
              <div key={label} className="rounded-lg border border-slate-200 bg-white p-3">
                <dt className="text-xs font-medium text-slate-600">{label}</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-950">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <section aria-labelledby="delivery-attempts" className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="space-y-3 p-4">
            <div>
              <h2 id="delivery-attempts" className="font-semibold text-slate-950">Delivery attempts</h2>
              <p className="text-sm text-slate-600">Retries appear as separate attempts. Export includes all attempts matching these filters.</p>
            </div>
            <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => {
              event.preventDefault();
              setSearch(searchInput.trim());
              setCursors([]);
            }}>
              <label className="grid gap-1 text-xs font-medium text-slate-700">
                Contact or phone
                <input type="search" className="nx-workspace-field" maxLength={120} value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)} />
              </label>
              <button type="submit" className="nx-workspace-button">Search</button>
              <label className="grid gap-1 text-xs font-medium text-slate-700">
                Delivery status
                <select className="nx-workspace-field" value={status} onChange={(event) => {
                  setStatus(event.target.value);
                  setCursors([]);
                }}>
                  <option value="">All statuses</option>
                  {statuses.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
            </form>
          </div>
          {!current && <p role="status" className="p-4 text-sm text-slate-600">Loading report…</p>}
          {current?.error && <p role="alert" className="p-4 text-sm text-red-700">{current.error}</p>}
          {report && (report.rows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-y border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <tr>{["Contact", "Status", "Attempted", "Delivered", "Read", "Failure reason"].map((label) => (
                    <th key={label} scope="col" className="px-4 py-2">{label}</th>
                  ))}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.rows.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-2 font-medium">{row.conversation.contact.name}
                        <span className="block text-xs text-slate-600">{row.conversation.contact.phoneNumber}</span>
                      </td>
                      <td className="px-4 py-2">{row.status}</td>
                      <td className="whitespace-nowrap px-4 py-2">{formatTime(row.createdAt)}</td>
                      <td className="whitespace-nowrap px-4 py-2">{formatTime(row.deliveredAt)}</td>
                      <td className="whitespace-nowrap px-4 py-2">{formatTime(row.readAt)}</td>
                      <td className="max-w-xs break-words px-4 py-2 text-slate-600">{row.failureReason ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="p-4 text-sm text-slate-600">No delivery attempts match this view.</p>)}
          <div className="flex gap-2 border-t border-slate-100 p-4">
            <button type="button" className="nx-workspace-button" disabled={!report || !cursors.length}
              onClick={() => setCursors((current) => current.slice(0, -1))}>Previous</button>
            <button type="button" className="nx-workspace-button" disabled={!report?.next} onClick={() => {
              const next = report?.next;
              if (next) setCursors((current) => [...current, next]);
            }}>Next</button>
          </div>
        </section>
        {campaign && id && <SkippedSection campaignId={id} count={campaign.skippedCount ?? 0} />}
      </div>
    </DashboardShell>
  );
}
