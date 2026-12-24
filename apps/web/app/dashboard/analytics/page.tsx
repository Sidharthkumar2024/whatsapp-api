"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import type { ReactNode } from "react";
import {
  BarChart3,
  CalendarClock,
  Download,
  FileText,
  Mail,
  PlayCircle,
  RefreshCcw,
  Save,
  Send,
  TrendingUp,
} from "lucide-react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { ReportsTabs } from "../../../src/components/ReportsTabs";
import { API_BASE, api, ApiClientError, getBrowserAccessToken } from "../../../src/lib/api";
import { WhatsAppActivity } from "./WhatsAppActivity";
import distribution from "./distribution.module.css";

interface AnalyticsSummary {
  scope: "platform" | "tenant";
  tenantId?: string;
  totals: Record<string, number>;
  sendQuota?: {
    monthlyUsed: number;
    monthlyQuota: number | null;
    monthlySafetyCapEnabled: boolean;
    perSecondLimit: number;
    percentUsed: number | null;
  };
  planQuotas?: {
    contacts?: { used: number; limit: number };
    campaigns?: { used: number; limit: number };
    agentSeats?: { used: number; limit: number };
    aiCreditsPerMonth?: number;
  } | null;
  leadsByStatus?: Record<string, number>;
  campaignsByStatus?: Record<string, number>;
  conversationsByChannel?: Record<string, number>;
}

interface ReportSchedule {
  id: string;
  recipientEmail: string;
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  format: "CSV" | "PDF";
  enabled: boolean;
  nextRunAt: string;
  lastRunAt?: string | null;
  lastSentAt?: string | null;
  lastStatus: "SENT" | "FAILED" | "NEVER_RUN";
  lastError?: string | null;
}

interface ReportScheduleForm {
  recipientEmail: string;
  frequency: "DAILY" | "WEEKLY" | "MONTHLY";
  format: "CSV" | "PDF";
  enabled: boolean;
}

type DistributionTone = "neutral" | "blue" | "green" | "teal" | "violet" | "amber" | "red";

const campaignTones: Record<string, DistributionTone> = {
  DRAFT: "neutral", SCHEDULED: "blue", RUNNING: "teal", PAUSED: "amber", COMPLETED: "green", FAILED: "red",
};
const leadTones: Record<string, DistributionTone> = {
  NEW: "blue", QUALIFIED: "teal", NEGOTIATION: "amber", PROPOSAL_SENT: "violet",
  NEGOTIATION_FAILED: "red", CLOSED_WON: "green", CLOSED_LOST: "red",
};
const channelTones: Record<string, DistributionTone> = {
  WHATSAPP: "green", INSTAGRAM: "violet", FACEBOOK: "blue", WEBCHAT: "teal",
};
const platformTones: Record<string, DistributionTone> = {
  tenants: "violet", contacts: "blue", conversations: "teal", campaigns: "green",
};
const distributionCount = new Intl.NumberFormat("en-IN");
const distributionShare = new Intl.NumberFormat("en-IN", { style: "percent", maximumFractionDigits: 1 });

function compact(value: number | undefined) {
  return new Intl.NumberFormat("en-IN", {
    notation: Math.abs(value ?? 0) >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value ?? 0);
}

function currencyPaisa(value: number | undefined) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format((value ?? 0) / 100);
}

function titleize(value: string) {
  return value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (match) => match.toUpperCase());
}

function fileNameFromDisposition(disposition: string | null, fallbackExt: string) {
  const match = disposition?.match(/filename="?([^"]+)"?/);
  return (
    match?.[1] ??
    `nexaflow-analytics-${new Date().toISOString().slice(0, 10)}.${fallbackExt}`
  );
}

function formatDateTime(value?: string | null) {
  if (!value) return "Not yet";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function scheduleDeliveryStatus(schedule: ReportSchedule | null) {
  if (schedule?.lastStatus === "SENT") return { label: "Sent", color: "text-[var(--ag-green-strong)]" };
  if (schedule?.lastStatus === "FAILED") return { label: "Delivery failed", color: "text-red-700" };
  if (schedule?.enabled) return { label: "Awaiting first send", color: "text-[var(--nx-text)]" };
  return null;
}

export default function AnalyticsPage() {
  const { user, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN", "BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const userEmail = user?.email;
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [schedule, setSchedule] = useState<ReportSchedule | null>(null);
  const [scheduleLoaded, setScheduleLoaded] = useState(false);
  const [scheduleLoadError, setScheduleLoadError] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleSaved, setScheduleSaved] = useState(false);
  const [scheduleForm, setScheduleForm] = useState<ReportScheduleForm>({
    recipientEmail: "",
    frequency: "WEEKLY",
    format: "PDF",
    enabled: false,
  });
  const [err, setErr] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<"csv" | "pdf" | null>(null);
  const [scheduleBusy, setScheduleBusy] = useState<"save" | "run" | null>(null);
  const canEditSchedule = user?.role !== "SUPER_ADMIN" || !user.platformRole || user.platformRole === "OWNER";

  const loadSummary = useCallback(async () => {
    setErr(null);
    try {
      const data = await api.get<AnalyticsSummary>("/api/v1/analytics/summary");
      setSummary(data);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to load analytics");
    }
  }, []);

  const loadSchedule = useCallback(async ({ keepForm = false } = {}) => {
    if (!keepForm) setScheduleLoadError(null);
    try {
      const data = await api.get<ReportSchedule | null>(
        "/api/v1/analytics/report-schedule",
      );
      setSchedule(data);
      if (!keepForm) {
        setScheduleForm({
          recipientEmail: data?.recipientEmail ?? userEmail ?? "",
          frequency: data?.frequency ?? "WEEKLY",
          format: data?.format ?? "PDF",
          enabled: data?.enabled ?? false,
        });
      }
      setScheduleLoaded(true);
    } catch (e) {
      if (!keepForm) {
        setScheduleLoadError(
          e instanceof ApiClientError ? e.message : "Failed to load report schedule",
        );
      }
    }
  }, [userEmail]);

  async function saveSchedule() {
    if (!canEditSchedule || !scheduleLoaded || scheduleBusy) return;
    setScheduleError(null);
    setScheduleSaved(false);
    setScheduleBusy("save");
    try {
      const data = await api.put<ReportSchedule>(
        "/api/v1/analytics/report-schedule",
        scheduleForm,
      );
      setSchedule(data);
      setScheduleSaved(true);
    } catch (e) {
      setScheduleError(e instanceof ApiClientError ? e.message : "Failed to save schedule");
    } finally {
      setScheduleBusy(null);
    }
  }

  async function runScheduleNow() {
    if (!canEditSchedule || !scheduleLoaded || !schedule || scheduleBusy) return;
    setScheduleError(null);
    setScheduleSaved(false);
    setScheduleBusy("run");
    try {
      const data = await api.post<ReportSchedule>(
        "/api/v1/analytics/report-schedule/run-now",
      );
      setSchedule(data);
    } catch (e) {
      setScheduleError(e instanceof ApiClientError ? e.message : "Failed to send report");
      await loadSchedule({ keepForm: true });
    } finally {
      setScheduleBusy(null);
    }
  }

  async function downloadExport(kind: "csv" | "pdf") {
    setErr(null);
    setDownloading(kind);
    try {
      const token = await getBrowserAccessToken();
      const res = await fetch(`${API_BASE}/api/v1/analytics/export.${kind}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        throw new Error(`Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = fileNameFromDisposition(
        res.headers.get("Content-Disposition"),
        kind,
      );
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (e) {
      setErr(e instanceof Error ? e.message : `${kind.toUpperCase()} export failed`);
    } finally {
      setDownloading(null);
    }
  }

  useEffect(() => {
    if (!user) return;
    void loadSummary();
    void loadSchedule();
  }, [loadSchedule, loadSummary, user]);

  const cards = useMemo(() => {
    if (!summary) return [];
    if (summary.scope === "platform") {
      return [
        ["Active tenants", compact(summary.totals.activeTenants), "of platform accounts"],
        ["MRR", currencyPaisa(summary.totals.mrrInPaisa), "active subscriptions"],
        ["Messages this month", compact(summary.totals.messagesMonth), "all tenants"],
        ["AI cost this month", new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format((summary.totals.aiCostInCentsThisMonth ?? 0) / 100), "tracked usage"],
      ];
    }
    return [
      ["Contacts", compact(summary.totals.contacts), "CRM records"],
      ["Messages this month", compact(summary.totals.messagesMonth), "tenant usage"],
      ["Active conversations", compact(summary.totals.activeConversations), "open threads"],
      ["Leads", compact(summary.totals.leads), "pipeline records"],
    ];
  }, [summary]);

  if (loading || !user) {
    return <PortalLoading />;
  }

  const scheduleState = scheduleLoadError ? "Unavailable" : !scheduleLoaded ? "Loading…" : !schedule ? "Not scheduled" : schedule.enabled ? "Enabled" : "Disabled";
  const deliveryStatus = scheduleDeliveryStatus(schedule);

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <header className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
            {summary?.scope === "platform" ? "Platform report" : "Account report"}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">
            Analytics
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Live performance summary with export-ready reporting.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void loadSummary()}
            className="nx-workspace-button min-h-10 rounded-xl px-3"
          >
            <RefreshCcw className="h-4 w-4" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void downloadExport("csv")}
            disabled={Boolean(downloading) || !summary}
            className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-3"
          >
            <Download className="h-4 w-4" />
            {downloading === "csv" ? "Exporting..." : "Download CSV"}
          </button>
          <button
            type="button"
            onClick={() => void downloadExport("pdf")}
            disabled={Boolean(downloading) || !summary}
            className="nx-workspace-button min-h-10 rounded-xl px-3"
          >
            <FileText className="h-4 w-4" />
            {downloading === "pdf" ? "Exporting..." : "Download PDF"}
          </button>
        </div>
      </header>

      {(user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD") && <ReportsTabs showAnalytics={products?.analytics !== false} />}

      {user.role !== "SUPER_ADMIN" && (
        <Suspense fallback={<p role="status" className="p-4 text-sm">Loading WhatsApp activity…</p>}>
          <WhatsAppActivity tenantId={user.tenantId} canSelectNumber={user.role === "BUSINESS_ADMIN"} />
        </Suspense>
      )}

      {err && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value, hint]) => (
          <MetricCard key={label} label={label} value={value} hint={hint} />
        ))}
      </section>

      <section className="mt-6 grid gap-6 xl:grid-cols-2">
        <StatusPanel
          title="Campaigns"
          icon={<BarChart3 className="h-4 w-4" />}
          rows={summary?.campaignsByStatus}
          tones={campaignTones}
        />
        {summary?.scope === "tenant" ? (
          <StatusPanel
            title="Leads"
            icon={<TrendingUp className="h-4 w-4" />}
            rows={summary.leadsByStatus}
            tones={leadTones}
          />
        ) : (
          <StatusPanel
            title="Platform Totals"
            icon={<TrendingUp className="h-4 w-4" />}
            tones={platformTones}
            showShare={false}
            rows={{
              tenants: summary?.totals.tenants ?? 0,
              contacts: summary?.totals.contacts ?? 0,
              conversations: summary?.totals.conversations ?? 0,
              campaigns: summary?.totals.campaigns ?? 0,
            }}
          />
        )}
      </section>

      {summary?.scope === "tenant" && (
        <section className="mt-6">
          <StatusPanel
            title="Conversation channels"
            icon={<Send className="h-4 w-4" />}
            rows={summary.conversationsByChannel}
            tones={channelTones}
          />
        </section>
      )}

      {summary?.sendQuota && (
        <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-emerald-50 p-2 text-emerald-700">
                <Send className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-slate-950">
                  WhatsApp send controls
                </h2>
                <p className="text-xs text-slate-500">
                  {summary.sendQuota.monthlySafetyCapEnabled &&
                  summary.sendQuota.monthlyQuota
                    ? `${compact(summary.sendQuota.monthlyUsed)} of ${compact(
                        summary.sendQuota.monthlyQuota,
                      )} monthly safety cap used`
                    : `${compact(
                        summary.sendQuota.monthlyUsed,
                      )} wallet-metered sends this month`}
                </p>
              </div>
            </div>
            {summary.sendQuota.monthlySafetyCapEnabled &&
            summary.sendQuota.percentUsed !== null ? (
              <div className="text-sm font-semibold text-slate-900">
                {summary.sendQuota.percentUsed}%
              </div>
            ) : (
              <div className="rounded-full bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700">
                No plan cap
              </div>
            )}
          </div>
          {summary.sendQuota.monthlySafetyCapEnabled &&
          summary.sendQuota.percentUsed !== null ? (
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${Math.min(100, summary.sendQuota.percentUsed)}%` }}
              />
            </div>
          ) : null}
          <p className="mt-3 text-xs text-slate-500">
            Per-second smoothing limit: {summary.sendQuota.perSecondLimit}/sec.
            Monthly sends follow your workspace safety cap and provider limits.
            Direct Meta customers pay Meta for messaging.
          </p>
        </section>
      )}

      <section aria-labelledby="scheduled-report-title" className="mt-6 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div className="flex gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]">
              <CalendarClock aria-hidden="true" className="size-5" />
            </span>
            <div>
              <h2 id="scheduled-report-title" className="text-sm font-semibold text-[var(--nx-text)]">
                Scheduled report delivery
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Email this report automatically on a schedule.
              </p>
            </div>
          </div>
          <span
            className={`inline-flex w-fit rounded-full px-2.5 py-1 text-xs font-semibold ${
              schedule?.enabled
                ? "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]"
                : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"
            }`}
          >
            {scheduleState}
          </span>
        </div>

        {scheduleLoadError && (
          <div className="mt-4 flex items-center gap-3 text-sm text-red-700" role="alert">
            <span>{scheduleLoadError}</span>
            <button type="button" onClick={() => void loadSchedule()} className="nx-workspace-button min-h-10 rounded-xl px-3">Retry loading</button>
          </div>
        )}
        <fieldset disabled={!canEditSchedule || !scheduleLoaded} className="mt-5 grid min-w-0 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,0.8fr)_minmax(0,0.8fr)_auto]">
          <label className="grid min-w-0 gap-1">
            <span className="text-xs font-medium text-slate-600">Recipient email</span>
            <div className="flex h-10 min-w-0 items-center gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 text-[var(--nx-text)] focus-within:border-[var(--ag-green-strong)] focus-within:ring-2 focus-within:ring-[var(--nx-control-selected)]">
              <Mail aria-hidden="true" className="size-4 shrink-0 text-[var(--nx-muted)]" />
              <input
                type="email"
                autoComplete="email"
                disabled={Boolean(scheduleBusy)}
                value={scheduleForm.recipientEmail}
                onChange={(event) =>
                  setScheduleForm((current) => ({
                    ...current,
                    recipientEmail: event.target.value,
                  }))
                }
                placeholder="owner@example.com"
                className="min-w-0 flex-1 bg-transparent text-sm focus-visible:[outline:none]"
              />
            </div>
          </label>

          <label className="grid min-w-0 gap-1">
            <span className="text-xs font-medium text-slate-600">Frequency</span>
            <select
              value={scheduleForm.frequency}
              disabled={Boolean(scheduleBusy)}
              onChange={(event) =>
                setScheduleForm((current) => ({
                  ...current,
                  frequency: event.target.value as ReportScheduleForm["frequency"],
                }))
              }
              className="nx-workspace-select nx-workspace-field min-h-10 w-full text-sm"
            >
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
            </select>
          </label>

          <label className="grid min-w-0 gap-1">
            <span className="text-xs font-medium text-slate-600">Format</span>
            <select
              value={scheduleForm.format}
              disabled={Boolean(scheduleBusy)}
              onChange={(event) =>
                setScheduleForm((current) => ({
                  ...current,
                  format: event.target.value as ReportScheduleForm["format"],
                }))
              }
              className="nx-workspace-select nx-workspace-field min-h-10 w-full text-sm"
            >
              <option value="PDF">PDF</option>
              <option value="CSV">CSV</option>
            </select>
          </label>

          <label className="flex min-h-10 items-center gap-2 text-sm text-[var(--nx-text)]">
            <input
              type="checkbox"
              disabled={Boolean(scheduleBusy)}
              checked={scheduleForm.enabled}
              onChange={(event) =>
                setScheduleForm((current) => ({
                  ...current,
                  enabled: event.target.checked,
                }))
              }
              className="size-5 shrink-0 accent-[#0b8560]"
            />
            Auto-send
          </label>
        </fieldset>

        <div className="mt-4 flex flex-col justify-between gap-3 border-t border-[var(--nx-border)] pt-4 xl:flex-row xl:items-center">
          <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-[var(--nx-muted)]">
            <span>Next run <strong className="font-medium text-[var(--nx-text)]">{schedule?.enabled ? formatDateTime(schedule.nextRunAt) : "—"}</strong></span>
            <span>Last sent <strong className="font-medium text-[var(--nx-text)]">{formatDateTime(schedule?.lastSentAt)}</strong></span>
            {deliveryStatus && <span>Last delivery <strong className={`font-semibold ${deliveryStatus.color}`}>{deliveryStatus.label}</strong></span>}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void saveSchedule()}
              disabled={!canEditSchedule || !scheduleLoaded || Boolean(scheduleBusy)}
              className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-3"
            >
              <Save className="h-4 w-4" />
              {scheduleBusy === "save" ? "Saving..." : "Save schedule"}
            </button>
            <button
              type="button"
              onClick={() => void runScheduleNow()}
              disabled={!canEditSchedule || !scheduleLoaded || Boolean(scheduleBusy) || !schedule}
              className="nx-workspace-button min-h-10 rounded-xl px-3"
            >
              <PlayCircle className="h-4 w-4" />
              {scheduleBusy === "run" ? "Sending..." : "Send now"}
            </button>
          </div>
        </div>

        {scheduleError && (
          <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{scheduleError}</p>
        )}
        {scheduleSaved && <p role="status" className="mt-3 text-sm font-medium text-[var(--ag-green-strong)]">Schedule saved.</p>}
        {schedule?.lastStatus === "FAILED" && schedule.lastError && schedule.lastError !== scheduleError && (
          <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            {schedule.lastError}
          </div>
        )}
      </section>

      {summary?.planQuotas && (
        <section className="mt-6 grid gap-4 md:grid-cols-3">
          <QuotaCard label="Contacts" quota={summary.planQuotas.contacts} />
          <QuotaCard label="Campaigns" quota={summary.planQuotas.campaigns} />
          <QuotaCard label="Agent seats" quota={summary.planQuotas.agentSeats} />
        </section>
      )}
    </DashboardShell>
  );
}

function MetricCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </div>
      <div className="mt-2 text-2xl font-semibold text-slate-950">{value}</div>
      <div className="mt-1 text-xs text-slate-500">{hint}</div>
    </div>
  );
}

function StatusPanel({
  title,
  rows,
  icon,
  tones,
  showShare = true,
}: {
  title: string;
  rows?: Record<string, number>;
  icon: ReactNode;
  tones: Readonly<Record<string, DistributionTone>>;
  showShare?: boolean;
}) {
  const entries = Object.entries(rows ?? {}).filter(([, value]) => value > 0);
  const scale = showShare
    ? entries.reduce((sum, [, value]) => sum + value, 0)
    : Math.max(0, ...entries.map(([, value]) => value));

  return (
    <section aria-label={title} className={`nx-surface min-w-0 p-4 sm:p-5 ${distribution.panel}`}>
      <h2 className="flex items-center gap-2.5 text-sm font-semibold text-[var(--nx-text)]">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]">{icon}</span>
        {title}
      </h2>
      {entries.length ? (
        <ul className="mt-4 space-y-4">
          {entries.map(([key, value]) => {
            const share = value / scale;
            const label = key === "WHATSAPP" ? "WhatsApp" : key === "WEBCHAT" ? "Web chat" : titleize(key);
            return (
              <li key={key}>
                <div className="mb-1.5 flex items-baseline gap-2.5 text-xs">
                  <span className="min-w-0 flex-1 break-words font-medium text-[var(--nx-text)]">{label}</span>
                  <span className="font-semibold tabular-nums text-[var(--nx-text)]">{distributionCount.format(value)}</span>
                  {showShare && <span className="min-w-[3.25rem] text-right tabular-nums text-[var(--nx-muted)]">{share < 0.001 ? "<0.1%" : distributionShare.format(share)}</span>}
                </div>
                <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-[var(--nx-border)]">
                  <div className={`h-full min-w-px rounded-full ${distribution[tones[key] ?? "neutral"]}`} style={{ width: `${share * 100}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="mt-4 rounded-xl border border-dashed border-[var(--nx-border)] px-4 py-7 text-center text-sm text-[var(--nx-muted)]">No data yet.</p>}
    </section>
  );
}

function QuotaCard({
  label,
  quota,
}: {
  label: string;
  quota?: { used: number; limit: number };
}) {
  const percent = quota ? Math.round((quota.used / Math.max(1, quota.limit)) * 100) : 0;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-950">{label}</h3>
        <span className="text-xs font-medium text-slate-500">{percent}%</span>
      </div>
      <div className="mt-2 text-sm text-slate-600">
        {compact(quota?.used)} / {compact(quota?.limit)}
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-indigo-500"
          style={{ width: `${Math.min(100, percent)}%` }}
        />
      </div>
    </div>
  );
}
