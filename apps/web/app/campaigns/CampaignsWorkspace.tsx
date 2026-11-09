"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { useI18n } from "../../src/i18n/I18nProvider";
import { NxPageHeader } from "../../src/components/ui/Nexa";

interface Campaign {
  id: string;
  name: string;
  status: string;
  type: string;
  totalContacts: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  clickCount: number;
  conversionCount: number;
  variantId: string | null;
  abTestGroupId: string | null;
  abAllocationPercent: number | null;
  abWinner: boolean;
  createdAt: string;
  scheduledFor?: string | null;
  failedCount?: number;
  template: { id: string; name: string };
  recurrence?: {
    seriesId: string;
    frequency: "DAILY" | "WEEKLY";
    totalRuns: number;
    timeZone: string;
    runNumber: number;
    stoppedAt: string | null;
    skippedAt?: string | null;
  } | null;
}

function displayCampaignStatus(campaign: Campaign) {
  return campaign.recurrence?.skippedAt ? "SKIPPED" : campaign.status;
}

const EXPERIMENT_METRICS = [
  { key: "DELIVERY_RATE", label: "Delivery rate" },
  { key: "READ_RATE", label: "Read rate" },
  { key: "CLICK_RATE", label: "Click rate" },
  { key: "CONVERSION_RATE", label: "Conversion rate" },
] as const;
type ExperimentMetric = (typeof EXPERIMENT_METRICS)[number]["key"];

interface ExperimentVariant {
  id: string;
  variant: string;
  status: string;
  allocationPercent: number;
  totalContacts: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  clickCount: number;
  conversionCount: number;
  numerator: number;
  denominator: number;
  rate: number;
  confidenceLow: number;
  confidenceHigh: number;
  winner: boolean;
}

interface ExperimentResult {
  groupId: string;
  metric: ExperimentMetric;
  readyForWinner: boolean;
  recommendedWinnerId: string | null;
  selectedWinnerId: string | null;
  selectedWinnerMetric: ExperimentMetric | null;
  winnerSelectedAt: string | null;
  significance: {
    zScore: number;
    pValue: number;
    statisticallySignificant: boolean;
  };
  variants: ExperimentVariant[];
}

function percent(value: number) {
  return `${(value * 100).toFixed(1)}%`;
}

// Phase 2a: engagement states a finished broadcast can be re-targeted on.
const RETARGET_STATES = [
  { key: "delivered", label: "Delivered" },
  { key: "read", label: "Read" },
  { key: "not_read", label: "Delivered but not read" },
  { key: "replied", label: "Replied" },
  { key: "not_replied", label: "Did not reply" },
  { key: "failed", label: "Failed" },
] as const;
type RetargetStateKey = (typeof RETARGET_STATES)[number]["key"];

interface RetargetPreview {
  matched: number;
  counts: Record<RetargetStateKey, number>;
  sourceRecipients: number;
}

export function CampaignsWorkspace({ initialView = "all" }: { initialView?: "all" | "broadcast" }) {
  const { t } = useI18n();
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState(initialView);
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [campaignAction, setCampaignAction] = useState<{ id: string; kind: "send" | "stop" } | null>(null);
  const query = search.trim().toLowerCase();
  const visibleCampaigns = campaigns.filter((campaign) =>
    (view === "all" || campaign.type === "BROADCAST") &&
    (!status || displayCampaignStatus(campaign) === status) &&
    (!query || campaign.name.toLowerCase().includes(query) || campaign.template?.name.toLowerCase().includes(query)),
  );


  // Retarget dialog state (Phase 2a).
  const [retargetFor, setRetargetFor] = useState<Campaign | null>(null);
  const [retargetStates, setRetargetStates] = useState<RetargetStateKey[]>([
    "not_read",
  ]);
  const [retargetPreview, setRetargetPreview] =
    useState<RetargetPreview | null>(null);
  const [retargetBusy, setRetargetBusy] = useState(false);
  const [experimentFor, setExperimentFor] = useState<Campaign | null>(null);
  const [experimentMetric, setExperimentMetric] =
    useState<ExperimentMetric>("READ_RATE");
  const [experimentResult, setExperimentResult] =
    useState<ExperimentResult | null>(null);
  const [experimentBusy, setExperimentBusy] = useState(false);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    setBusy(true);
    setErr(null);
    try {
      const rows = await api.get<Campaign[]>("/api/v1/campaigns", { signal });
      if (!signal?.aborted) setCampaigns(rows);
    } catch (error) {
      if (!signal?.aborted) setErr(error instanceof ApiClientError ? error.message : t("campaigns.loadFailed"));
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, [t]);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh, userId]);

  // Live audience preview whenever the dialog is open and states change.
  useEffect(() => {
    if (!retargetFor || retargetStates.length === 0) {
      setRetargetPreview(null);
      return;
    }
    let cancelled = false;
    api
      .get<RetargetPreview>(
        `/api/v1/campaigns/${retargetFor.id}/retarget-audience?states=${retargetStates.join(",")}`,
      )
      .then((preview) => {
        if (!cancelled) setRetargetPreview(preview);
      })
      .catch(() => {
        if (!cancelled) setRetargetPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [retargetFor, retargetStates]);

  function toggleRetargetState(key: RetargetStateKey) {
    setRetargetStates((prev) =>
      prev.includes(key) ? prev.filter((s) => s !== key) : [...prev, key],
    );
  }

  async function createRetarget() {
    if (!retargetFor || retargetStates.length === 0) return;
    setRetargetBusy(true);
    setErr(null);
    try {
      const created = await api.post<Campaign>(
        `/api/v1/campaigns/${retargetFor.id}/retarget`,
        { states: retargetStates },
      );
      setNotice(
        `Re-broadcast "${created.name}" created as a draft with ${created.totalContacts} recipients. Review and send it from the list below.`,
      );
      setRetargetFor(null);
      const fresh = await api.get<Campaign[]>("/api/v1/campaigns");
      setCampaigns(fresh);
    } catch (e) {
      setErr(
        e instanceof ApiClientError ? e.message : "Retarget campaign failed.",
      );
    } finally {
      setRetargetBusy(false);
    }
  }

  async function send(campaign: Campaign) {
    if (campaignAction || !confirm(t("campaigns.confirmSend"))) return;
    setCampaignAction({ id: campaign.id, kind: "send" });
    setErr(null);
    setNotice(null);
    try {
      await api.post(
        campaign.abTestGroupId && campaign.status !== "PAUSED"
          ? `/api/v1/campaigns/${campaign.id}/experiment/send`
          : `/api/v1/campaigns/${campaign.id}/send`,
      );
      setNotice("Campaign queued. Delivery results appear here as messages are processed.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : t("campaigns.sendFailed"));
    } finally {
      setCampaignAction(null);
    }
  }

  async function stopSchedule(campaign: Campaign) {
    const recurring = Boolean(campaign.recurrence);
    const confirmation = recurring
      ? "Stop all future runs of this broadcast? A run already in progress can still send."
      : "Stop this scheduled send? You can send the campaign manually later.";
    if (campaignAction || !confirm(confirmation)) return;
    setCampaignAction({ id: campaign.id, kind: "stop" });
    setErr(null);
    setNotice(null);
    try {
      await api.post(`/api/v1/campaigns/${campaign.id}/stop-schedule`);
      if (recurring) {
        await refresh();
        setNotice("Future runs stopped. Results from previous runs are still available.");
      } else {
        setCampaigns((current) => current.map((row) => row.id === campaign.id
          ? { ...row, status: "PAUSED", scheduledFor: null }
          : row));
        setNotice("Scheduled send stopped. The campaign is paused and can be sent manually.");
      }
    } catch (error) {
      await refresh();
      setErr(error instanceof ApiClientError ? error.message : "Unable to stop the scheduled send.");
    } finally {
      setCampaignAction(null);
    }
  }

  async function loadExperiment(
    campaign: Campaign,
    metric: ExperimentMetric = experimentMetric,
  ) {
    setExperimentFor(campaign);
    setExperimentMetric(metric);
    setExperimentBusy(true);
    setErr(null);
    try {
      setExperimentResult(
        await api.get<ExperimentResult>(
          `/api/v1/campaigns/${campaign.id}/experiment?metric=${metric}`,
        ),
      );
    } catch (error) {
      setErr(
        error instanceof ApiClientError
          ? error.message
          : "Unable to load A/B results.",
      );
      setExperimentFor(null);
    } finally {
      setExperimentBusy(false);
    }
  }

  async function selectExperimentWinner(variantId?: "A" | "B") {
    if (!experimentFor) return;
    setExperimentBusy(true);
    setErr(null);
    try {
      const result = await api.post<ExperimentResult>(
        `/api/v1/campaigns/${experimentFor.id}/experiment/winner`,
        { metric: experimentMetric, ...(variantId ? { variantId } : {}) },
      );
      setExperimentResult(result);
      setNotice(
        `Variant ${result.variants.find((variant) => variant.id === result.selectedWinnerId)?.variant ?? "winner"} selected using ${EXPERIMENT_METRICS.find((metric) => metric.key === experimentMetric)?.label.toLowerCase()}.`,
      );
      setCampaigns(await api.get<Campaign[]>("/api/v1/campaigns"));
    } catch (error) {
      setErr(
        error instanceof ApiClientError
          ? error.message
          : "Unable to select the experiment winner.",
      );
    } finally {
      setExperimentBusy(false);
    }
  }

  if (loading || !user)
    return (
      <div className="p-10 text-sm text-slate-500">{t("common.loading")}</div>
    );

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <NxPageHeader
        kicker="WhatsApp · Marketing"
        title={t("campaigns.title")}
        subtitle="Send one WhatsApp template to a selected audience and review the results."
        actions={
          <>
            <Link
              href="/dashboard/templates"
              className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
            >
              Manage templates
            </Link>
            <Link
              href="/broadcast/create"
              className="inline-flex h-10 items-center rounded-xl bg-[#5c52d6] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#4e45c4]"
            >
              Create broadcast
            </Link>
          </>
        }
      />

      {err && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
          <button type="button" className="font-semibold underline" onClick={() => void refresh()}>Refresh campaigns</button>
        </div>
      )}
      {notice && (
        <div role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <label className="min-w-36 text-xs font-semibold text-slate-700">
          Campaign type
          <select value={view} onChange={(event) => setView(event.target.value === "broadcast" ? "broadcast" : "all")} className="nx-input mt-1">
            <option value="all">All campaigns</option>
            <option value="broadcast">Broadcasts</option>
          </select>
        </label>
        <label className="min-w-36 text-xs font-semibold text-slate-700">
          Status
          <select value={status} onChange={(event) => setStatus(event.target.value)} className="nx-input mt-1">
            <option value="">All statuses</option>
            {["DRAFT", "SCHEDULED", "RUNNING", "PAUSED", "COMPLETED", "FAILED", "SKIPPED"].map((value) => (
              <option key={value} value={value}>{value[0] + value.slice(1).toLowerCase()}</option>
            ))}
          </select>
        </label>
        <label className="min-w-40 flex-1 text-xs font-semibold text-slate-700">
          Search campaigns
          <input type="search" className="nx-input mt-1" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Campaign or template name" />
        </label>
        <button type="button" disabled={busy} onClick={() => void refresh()} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Refresh</button>
        <Link href="/dashboard/workflow-builder" className="px-2 py-2 text-sm font-semibold text-[#5c52d6] hover:underline">Drip sequences</Link>
      </div>

      {busy ? (
        <div role="status" className="rounded-2xl border border-slate-100 bg-white px-6 py-16 text-center shadow-soft">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-[#dedcff] border-t-[#5c52d6]" />
          <p className="mt-3 text-sm font-medium text-slate-600">
            Loading campaigns…
          </p>
        </div>
      ) : campaigns.length === 0 && !err ? (
        <div className="overflow-hidden rounded-3xl border border-[#e5e2ff] bg-white shadow-soft">
          <div className="grid gap-8 px-6 py-10 md:grid-cols-[1fr_auto] md:items-center md:px-10">
            <div>
              <span className="inline-flex rounded-full bg-[#eeecff] px-3 py-1 text-xs font-bold text-[#5c52d6]">
                Ready for your first broadcast
              </span>
              <h2 className="mt-4 text-2xl font-bold tracking-tight text-slate-950">
                Create your first WhatsApp broadcast
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
                Choose a contact group or add a list of numbers, preview an approved template, and save a draft, queue it, or schedule it.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/broadcast/create"
                  className="inline-flex h-10 items-center rounded-xl bg-[#5c52d6] px-4 text-sm font-semibold text-white transition hover:bg-[#4e45c4]"
                >
                  Create first broadcast
                </Link>
                <Link
                  href="/dashboard/templates"
                  className="inline-flex h-10 items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Create a template
                </Link>
              </div>
            </div>
            <div className="hidden h-32 w-32 items-center justify-center rounded-[2rem] bg-gradient-to-br from-[#eeecff] to-[#e8f5ff] text-5xl md:flex">
              📣
            </div>
          </div>
          <div className="grid border-t border-slate-100 bg-slate-50/70 sm:grid-cols-3">
            {[
              "Select audience",
              "Choose approved template",
              "Send or schedule",
            ].map((step, index) => (
              <div
                key={step}
                className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0"
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white text-xs font-bold text-[#5c52d6] shadow-sm">
                  {index + 1}
                </span>
                <span className="text-xs font-semibold text-slate-600">
                  {step}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : visibleCampaigns.length === 0 ? (
        err ? null : (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
            <p>No campaigns match these filters.</p>
            <button type="button" onClick={() => { setView("all"); setStatus(""); setSearch(""); }} className="mt-3 font-semibold text-[#5c52d6] hover:underline">
              Clear filters
            </button>
          </div>
        )
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-100 bg-white shadow-soft">
          <table className="min-w-[760px] w-full text-sm">
            <thead className="bg-slate-50/70 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-4 py-3">{t("campaigns.colName")}</th>
                <th className="px-4 py-3">{t("campaigns.colTemplate")}</th>
                <th className="px-4 py-3">{t("campaigns.colStatus")}</th>
                <th className="px-4 py-3 text-right">
                  {t("campaigns.colSentTotal")}
                </th>
                <th className="px-4 py-3 text-right">
                  {t("campaigns.colDelivered")}
                </th>
                <th className="px-4 py-3 text-right">
                  {t("campaigns.colRead")}
                </th>
                <th className="px-4 py-3 text-right">Failed</th>
                <th className="px-4 py-3">Timing</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleCampaigns.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-medium">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{c.name}</span>
                      {c.recurrence && (
                        <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                          {c.recurrence.frequency === "DAILY" ? "Daily" : "Weekly"} · Run {c.recurrence.runNumber} of {c.recurrence.totalRuns}
                        </span>
                      )}
                      {c.abTestGroupId ? (
                        <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-700">
                          A/B · {c.variantId} · {c.abAllocationPercent}%
                        </span>
                      ) : null}
                      {c.abWinner ? (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                          Winner
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {c.template.name}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">
                      {displayCampaignStatus(c)}
                    </span>
                    {c.recurrence?.skippedAt && <span className="mt-1 block text-xs text-slate-600">Send window elapsed</span>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {c.sentCount} / {c.totalContacts || (c.status === "DRAFT" || c.status === "SCHEDULED" ? "—" : 0)}
                  </td>
                  <td className="px-4 py-3 text-right">{c.deliveredCount}</td>
                  <td className="px-4 py-3 text-right">{c.readCount}</td>
                  <td className="px-4 py-3 text-right">{c.failedCount ?? 0}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-500">
                    {c.recurrence && c.scheduledFor ? (
                      <>
                        <span className="block text-xs font-medium text-slate-700">
                          {c.recurrence.stoppedAt && c.status === "PAUSED" ? "Stopped" : c.status === "SCHEDULED" ? "Scheduled" : "Scheduled for"}
                        </span>
                        <time dateTime={c.scheduledFor}>{new Date(c.scheduledFor).toLocaleString(undefined, {
                          timeZone: c.recurrence.timeZone,
                        })}</time>
                        <span className="block text-xs">{c.recurrence.timeZone}</span>
                      </>
                    ) : c.status === "SCHEDULED" && c.scheduledFor ? (
                      <><span className="block text-xs font-medium text-slate-700">Scheduled</span><time dateTime={c.scheduledFor}>{new Date(c.scheduledFor).toLocaleString()}</time></>
                    ) : <time dateTime={c.createdAt}>{new Date(c.createdAt).toLocaleDateString()}</time>}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-2">
                      {!c.recurrence && (c.status === "DRAFT" || c.status === "SCHEDULED" || c.status === "PAUSED") && (
                        <button
                          type="button"
                          disabled={campaignAction !== null}
                          onClick={() => void send(c)}
                          className="rounded-md border border-slate-300 px-3 py-1 text-xs hover:bg-slate-50"
                        >
                          {campaignAction?.id === c.id && campaignAction.kind === "send" ? "Queuing…"
                            : c.status === "PAUSED" ? "Resume now" : t("campaigns.sendNow")}
                        </button>
                      )}
                      {c.status === "SCHEDULED" && !c.recurrence?.stoppedAt && (
                        <button
                          type="button"
                          disabled={campaignAction !== null}
                          onClick={() => void stopSchedule(c)}
                          className="rounded-md border border-amber-300 px-3 py-1 text-xs text-amber-900 hover:bg-amber-50"
                        >
                          {campaignAction?.id === c.id && campaignAction.kind === "stop" ? "Stopping…" : c.recurrence ? "Stop future runs" : "Stop schedule"}
                        </button>
                      )}
                      {(c.status === "COMPLETED" || c.status === "RUNNING") &&
                        c.sentCount > 0 && (
                          <button
                            onClick={() => {
                              setRetargetFor(c);
                              setRetargetStates(["not_read"]);
                              setNotice(null);
                            }}
                            className="rounded-md border border-indigo-300 bg-indigo-50 px-3 py-1 text-xs text-indigo-700 hover:bg-indigo-100"
                          >
                            Retarget
                          </button>
                        )}
                      {c.abTestGroupId ? (
                        <button
                          onClick={() => void loadExperiment(c)}
                          className="rounded-md border border-violet-300 bg-violet-50 px-3 py-1 text-xs font-medium text-violet-700 hover:bg-violet-100"
                        >
                          Analyse A/B
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {retargetFor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-xl">
            <h2 className="text-sm font-semibold">
              Retarget “{retargetFor.name}”
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Re-broadcast to recipients of this campaign based on how they
              engaged. A new draft campaign is created — you pick the template
              and send it from the list.
            </p>

            <div className="mt-4 space-y-2">
              {RETARGET_STATES.map((s) => (
                <label
                  key={s.key}
                  className="flex items-center justify-between gap-2 text-sm"
                >
                  <span className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={retargetStates.includes(s.key)}
                      onChange={() => toggleRetargetState(s.key)}
                      className="h-4 w-4"
                    />
                    {s.label}
                  </span>
                  {retargetPreview && (
                    <span className="text-xs text-slate-400">
                      {retargetPreview.counts[s.key]}
                    </span>
                  )}
                </label>
              ))}
            </div>

            <div className="mt-4 rounded-md bg-slate-50 p-3 text-xs text-slate-600">
              {retargetStates.length === 0
                ? "Pick at least one state."
                : retargetPreview
                  ? `${retargetPreview.matched} unique recipient${retargetPreview.matched === 1 ? "" : "s"} match (of ${retargetPreview.sourceRecipients} reached).`
                  : "Counting recipients…"}
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setRetargetFor(null)}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                onClick={() => void createRetarget()}
                disabled={
                  retargetBusy ||
                  retargetStates.length === 0 ||
                  (retargetPreview?.matched ?? 0) === 0
                }
                className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {retargetBusy ? "Creating…" : "Create re-broadcast"}
              </button>
            </div>
          </div>
        </div>
      )}

      {experimentFor ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl border border-[#dedbea] bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#5c52d6]">
                  Campaign experiment
                </p>
                <h2 className="mt-1 text-xl font-bold text-slate-950">
                  A/B performance
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Compare raw evidence, 95% confidence intervals and the
                  selected winner.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setExperimentFor(null);
                  setExperimentResult(null);
                }}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
              >
                Close
              </button>
            </div>

            <label className="mt-5 block max-w-xs text-xs font-semibold text-slate-600">
              Winning metric
              <select
                value={experimentMetric}
                onChange={(event) =>
                  void loadExperiment(
                    experimentFor,
                    event.target.value as ExperimentMetric,
                  )
                }
                className="nx-input mt-1"
              >
                {EXPERIMENT_METRICS.map((metric) => (
                  <option key={metric.key} value={metric.key}>
                    {metric.label}
                  </option>
                ))}
              </select>
            </label>

            {experimentBusy && !experimentResult ? (
              <div className="py-16 text-center text-sm text-slate-500">
                Calculating experiment results…
              </div>
            ) : experimentResult ? (
              <>
                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  {experimentResult.variants.map((variant) => (
                    <article
                      key={variant.id}
                      className={`rounded-2xl border p-5 ${
                        variant.winner
                          ? "border-emerald-300 bg-emerald-50/50"
                          : variant.id === experimentResult.recommendedWinnerId
                            ? "border-violet-300 bg-violet-50/50"
                            : "border-slate-200 bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <h3 className="font-bold text-slate-950">
                          Variant {variant.variant}
                        </h3>
                        <span className="rounded-full bg-white px-2 py-1 text-[10px] font-bold text-slate-600 shadow-sm">
                          {variant.allocationPercent}% allocation
                        </span>
                      </div>
                      <div className="mt-5 text-3xl font-black text-slate-950">
                        {percent(variant.rate)}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        95% CI {percent(variant.confidenceLow)}–
                        {percent(variant.confidenceHigh)} · {variant.numerator}/
                        {variant.denominator}
                      </p>
                      <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
                        <div className="rounded-xl bg-white/80 p-3">
                          <dt className="text-slate-500">Delivered</dt>
                          <dd className="mt-1 font-bold text-slate-900">
                            {variant.deliveredCount}
                          </dd>
                        </div>
                        <div className="rounded-xl bg-white/80 p-3">
                          <dt className="text-slate-500">Read</dt>
                          <dd className="mt-1 font-bold text-slate-900">
                            {variant.readCount}
                          </dd>
                        </div>
                        <div className="rounded-xl bg-white/80 p-3">
                          <dt className="text-slate-500">Clicks</dt>
                          <dd className="mt-1 font-bold text-slate-900">
                            {variant.clickCount}
                          </dd>
                        </div>
                        <div className="rounded-xl bg-white/80 p-3">
                          <dt className="text-slate-500">Conversions</dt>
                          <dd className="mt-1 font-bold text-slate-900">
                            {variant.conversionCount}
                          </dd>
                        </div>
                      </dl>
                      {experimentResult.readyForWinner ? (
                        <button
                          type="button"
                          onClick={() =>
                            void selectExperimentWinner(
                              variant.variant as "A" | "B",
                            )
                          }
                          disabled={experimentBusy}
                          className="mt-4 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          Select Variant {variant.variant}
                        </button>
                      ) : null}
                    </article>
                  ))}
                </div>

                <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-slate-900">
                        {experimentResult.significance.statisticallySignificant
                          ? "Statistically significant difference"
                          : "More evidence may be needed"}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Two-sided proportion test · p=
                        {experimentResult.significance.pValue.toFixed(4)}.
                        Winner selection remains an audited operator action.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void selectExperimentWinner()}
                      disabled={
                        !experimentResult.readyForWinner || experimentBusy
                      }
                      className="rounded-xl bg-[#5c52d6] px-4 py-2 text-sm font-bold text-white hover:bg-[#4e45c4] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {experimentBusy
                        ? "Selecting…"
                        : "Select recommended winner"}
                    </button>
                  </div>
                  {!experimentResult.readyForWinner ? (
                    <p className="mt-3 text-xs text-amber-700">
                      Both variants must finish and send at least one message
                      before a winner can be selected.
                    </p>
                  ) : null}
                </div>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </DashboardShell>
  );
}
