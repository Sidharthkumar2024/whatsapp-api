"use client";

import { phoneLabel } from "../../../../src/lib/contactIdentity";
import { PortalLoading } from "../../../../src/components/PortalLoading";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, CheckCheck, Clock3, Download, RefreshCw, Send, Users } from "lucide-react";
import { DashboardShell } from "../../../../src/components/DashboardShell";
import { useAuth } from "../../../../src/hooks/useAuth";
import { api, API_BASE, getBrowserAccessToken } from "../../../../src/lib/api";

const statuses = ["PENDING", "SENT", "DELIVERED", "READ", "FAILED"] as const;
const statusLabels = { PENDING: "Processing", SENT: "Sent", DELIVERED: "Delivered", READ: "Read", FAILED: "Failed" } as const;
const statusTones = {
  PENDING: "bg-amber-50 text-amber-700",
  SENT: "bg-slate-100 text-slate-700",
  DELIVERED: "bg-emerald-50 text-emerald-700",
  READ: "bg-blue-50 text-blue-700",
  FAILED: "bg-red-50 text-red-700",
} as const;

interface AttemptBreakdown {
  attempt: number;
  total: number;
  processing: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
}

interface CampaignReport {
  campaign: {
    name: string;
    status: string;
    totalContacts: number;
    sentCount: number;
    deliveredCount: number;
    readCount: number;
    failedCount: number;
    processingCount?: number;
    attemptBreakdown?: AttemptBreakdown[];
    failureReasons?: { reason: string | null; count: number }[];
    repliedWithin3Days?: number;
    skippedCount?: number;
    template: { name: string };
  };
  rows: {
    id: string;
    attempt?: number;
    status: string;
    createdAt: string;
    deliveredAt: string | null;
    readAt: string | null;
    failureReason: string | null;
    conversation: { contact: { name: string; phoneNumber: string } };
  }[];
  next: string | null;
}

function attemptLabel(attempt: number) {
  if (attempt === 1) return "First attempt";
  if (attempt === 2) return "Second attempt";
  return `Attempt ${attempt}`;
}

// Skipped recipients (ADR-086).
const SKIP_REASONS: Record<string, string> = {
  opted_out: "Opted out",
  not_on_whatsapp: "Not on WhatsApp",
  not_whatsapp_contact: "Not a WhatsApp contact",
  duplicate_number: "Repeated in the upload",
  opted_out_before_send: "Opted out before sending",
  personalized_compliance: "Personalized message failed compliance",
  blocked: "Blocked by your team",
  marketing_limit: "Reached your weekly marketing limit",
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
                  <td className="px-4 py-2 font-medium">{row.name ?? "—"}<span className="block text-xs text-slate-600">{phoneLabel(row.phone)}</span></td>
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

function DeliveryOverview({ campaign, onStatus }: {
  campaign: CampaignReport["campaign"];
  onStatus: (status: string) => void;
}) {
  const metrics = [
    { label: "Audience", value: campaign.totalContacts, icon: Users, tone: "bg-slate-100 text-slate-700" },
    { label: "Processing", value: campaign.processingCount, icon: Clock3, tone: statusTones.PENDING, status: "PENDING" },
    { label: "Sent", value: campaign.sentCount, icon: Send, tone: statusTones.SENT },
    { label: "Delivered", value: campaign.deliveredCount, icon: Check, tone: statusTones.DELIVERED },
    { label: "Read", value: campaign.readCount, icon: CheckCheck, tone: statusTones.READ, status: "READ" },
    { label: "Failed", value: campaign.failedCount, icon: AlertTriangle, tone: statusTones.FAILED, status: "FAILED" },
  ];

  return (
    <section aria-labelledby="delivery-overview" className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <h2 id="delivery-overview" className="font-semibold text-slate-950">Delivery overview</h2>
      <dl className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        {metrics.map(({ label, value, icon: Icon, tone, status }) => (
          <div key={label} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">
            <dt className="flex items-center gap-2 text-xs font-medium text-slate-600">
              <span className={`inline-flex size-7 shrink-0 items-center justify-center rounded-lg ${tone}`}><Icon aria-hidden="true" size={15} /></span>
              {label}
            </dt>
            <dd className="mt-2 text-xl font-semibold tabular-nums text-slate-950">{value?.toLocaleString() ?? "—"}</dd>
            {status && <dd className="mt-2"><button type="button" className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-emerald-700 hover:underline" aria-label={`View ${label.toLowerCase()} recipients`} onClick={() => onStatus(status)}>View recipients <ArrowRight aria-hidden="true" size={12} /></button></dd>}
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-slate-600">{(campaign.repliedWithin3Days ?? 0).toLocaleString()} replied within 3 days <span aria-hidden="true">·</span> {(campaign.skippedCount ?? 0).toLocaleString()} skipped</p>
    </section>
  );
}

function AttemptResults({ attempts, failures, onFailed }: {
  attempts: AttemptBreakdown[];
  failures: NonNullable<CampaignReport["campaign"]["failureReasons"]>;
  onFailed: () => void;
}) {
  if (!attempts.length && !failures.length) return null;

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <section aria-labelledby="results-by-attempt" className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <h2 id="results-by-attempt" className="px-4 py-3 font-semibold text-slate-950">Results by attempt</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[490px] text-left text-sm">
            <thead className="border-y border-slate-200 bg-slate-50 text-xs text-slate-600">
              <tr>{["Attempt", "Total", "Processing", "Sent", "Delivered", "Read", "Failed"].map((label, index) => <th key={label} scope="col" className={`px-3 py-2.5 ${index ? "text-right" : ""}`}>{label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {attempts.map(({ attempt, total, processing, sent, delivered, read, failed }) => (
                <tr key={attempt}>
                  <th scope="row" className="whitespace-nowrap px-3 py-2.5 font-medium text-slate-950">{attemptLabel(attempt)}</th>
                  {[total, processing, sent, delivered, read, failed].map((count, index) => <td key={index} className="px-3 py-2.5 text-right tabular-nums text-slate-700">{count.toLocaleString()}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section aria-labelledby="failure-reasons" className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="failure-reasons" className="font-semibold text-slate-950">Failure reasons</h2>
          {failures.length > 0 && <button type="button" className="rounded-sm text-xs font-medium text-emerald-700 hover:underline" onClick={onFailed}>View failed attempts</button>}
        </div>
        {failures.length ? (
          <ul className="mt-2 max-h-48 divide-y divide-slate-100 overflow-y-auto">
            {failures.map(({ reason, count }) => (
              <li key={reason === null ? "missing" : `reason:${reason}`} className="flex items-start justify-between gap-3 py-2 text-sm text-slate-700">
                <span className="min-w-0 break-words">{reason || "No reason recorded"}</span>
                <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium tabular-nums text-red-700">{count.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-slate-600">No failed attempts recorded.</p>}
      </section>
    </div>
  );
}

export default function CampaignReportPage() {
  const id = useParams<{ id: string }>()?.id;
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [attempt, setAttempt] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const [result, setResult] = useState<{ key: string; report?: CampaignReport; error?: string }>();
  const [summary, setSummary] = useState<{ id: string; campaign: CampaignReport["campaign"] }>();
  const [revision, setRevision] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const attemptsHeading = useRef<HTMLHeadingElement>(null);

  const path = `/api/v1/campaigns/${encodeURIComponent(id ?? "")}/report`;
  const filters = new URLSearchParams();
  if (search) filters.set("search", search);
  if (status) filters.set("status", status);
  if (attempt) filters.set("attempt", attempt);
  const filterQuery = filters.toString();
  const after = cursors.at(-1);
  if (after) filters.set("after", after);
  const reportPath = `${path}?${filters}`;

  useEffect(() => {
    if (!user || !id) return;
    const controller = new AbortController();
    void api.get<CampaignReport>(reportPath, { signal: controller.signal }).then((report) => {
      if (!controller.signal.aborted) {
        setResult({ key: reportPath, report });
        setSummary({ id, campaign: report.campaign });
      }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setResult({ key: reportPath, error: error instanceof Error ? error.message : "Unable to load the report." });
      }
    });
    return () => controller.abort();
  }, [id, reportPath, revision, user]);

  const current = result?.key === reportPath ? result : undefined;
  const report = current?.report;
  const campaign = summary?.id === id ? summary?.campaign : undefined;
  const attemptOptions = campaign?.attemptBreakdown?.map(({ attempt }) => String(attempt)) ?? [];
  if (attempt && !attemptOptions.includes(attempt)) attemptOptions.push(attempt);

  useEffect(() => {
    if (campaign?.status !== "RUNNING") return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") setRevision((value) => value + 1);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [campaign?.status]);

  function viewRecipients(nextStatus: string) {
    setSearch("");
    setSearchInput("");
    setStatus(nextStatus);
    setAttempt("");
    setCursors([]);
    attemptsHeading.current?.focus();
  }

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

  if (loading || !user) return <PortalLoading />;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mx-auto max-w-6xl space-y-5">
        <Link href="/campaigns" className="inline-flex items-center gap-2 text-sm font-medium text-emerald-700 hover:underline"><ArrowLeft aria-hidden="true" size={16} /> Back to campaigns</Link>
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold text-slate-950">{campaign?.name ?? "Campaign report"}</h1>
            {campaign && <p className="mt-1 text-sm text-slate-600">{campaign.status} · {campaign.template.name}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="nx-workspace-button" onClick={() => setRevision((value) => value + 1)}><RefreshCw aria-hidden="true" size={15} /> Refresh</button>
            <button type="button" className="nx-workspace-button" disabled={!report || exporting} onClick={() => void exportCsv()}>
              <Download aria-hidden="true" size={16} /> {exporting ? "Exporting…" : "Export CSV"}
            </button>
          </div>
        </header>
        {exportError && <p role="alert" className="text-sm text-red-700">{exportError}</p>}
        {campaign && <DeliveryOverview campaign={campaign} onStatus={viewRecipients} />}
        {campaign && <AttemptResults attempts={campaign.attemptBreakdown ?? []} failures={campaign.failureReasons ?? []} onFailed={() => viewRecipients("FAILED")} />}
        <section aria-labelledby="delivery-attempts" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="space-y-3 p-4">
            <div>
              <h2 id="delivery-attempts" ref={attemptsHeading} tabIndex={-1} className="scroll-mt-20 font-semibold text-slate-950">Delivery attempts</h2>
              <p className="text-sm text-slate-600">Each number’s attempts are listed separately. CSV export follows these filters.</p>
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
                <select className="nx-workspace-select nx-workspace-field min-h-10" value={status} onChange={(event) => {
                  setStatus(event.target.value);
                  setCursors([]);
                }}>
                  <option value="">All statuses</option>
                  {statuses.map((value) => <option key={value} value={value}>{statusLabels[value]}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-xs font-medium text-slate-700">
                Attempt
                <select className="nx-workspace-select nx-workspace-field min-h-10" value={attempt} onChange={(event) => {
                  setAttempt(event.target.value);
                  setCursors([]);
                }}>
                  <option value="">All attempts</option>
                  {attemptOptions.map((value) => <option key={value} value={value}>{attemptLabel(Number(value))}</option>)}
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
                  <tr>{["Contact", "Attempt", "Status", "Attempted", "Delivered", "Read", "Failure reason"].map((label) => (
                    <th key={label} scope="col" className="px-4 py-2">{label}</th>
                  ))}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.rows.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-2 font-medium">{row.conversation.contact.name}
                        <span className="block text-xs text-slate-600">{phoneLabel(row.conversation.contact.phoneNumber)}</span>
                      </td>
                      <td className="px-4 py-2 tabular-nums text-slate-600">{row.attempt ?? "—"}</td>
                      <td className="px-4 py-2">
                        {statuses.includes(row.status as typeof statuses[number]) ? (
                          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${statusTones[row.status as typeof statuses[number]]}`}>
                            {statusLabels[row.status as typeof statuses[number]]}
                          </span>
                        ) : row.status}
                      </td>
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
