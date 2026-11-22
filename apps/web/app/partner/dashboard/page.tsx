"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { api, ApiClientError } from "../../../src/lib/api";
import { navigatePlatform, platformAppHref } from "../../../src/lib/platformOrigins";

const USAGE_PERIOD_LABELS = {
  "7d": "Last 7 days",
  "30d": "Last 30 days",
  all: "All time",
} as const;
type UsagePeriod = keyof typeof USAGE_PERIOD_LABELS;

interface PartnerDashboard {
  partnerName: string;
  customers: number;
  activeCustomers: number;
  contacts: number;
  usage: { period: UsagePeriod; messages: number; aiCostInCents: number };
  walletBalanceCredits: number;
  creditLimitCredits: number;
  demosExpiringSoon: number;
  billingCurrency: string;
  activeSubscriptionCount: number;
  baseMrrInPaisa: number;
  agencyProfitInPaisa: number;
  partnerMarginEnabled: boolean;
  partnerMarginBps: number;
  planDistribution: Array<{
    planId: string;
    name: string;
    count: number;
    percentage: number;
    mrrInPaisa: number;
  }>;
}

type DashboardResult = { key: string } & (
  | { data: PartnerDashboard; error?: never }
  | { error: string; data?: never }
);

interface CustomerHealthRow {
  tenantId: string;
  tenantName: string;
  status: string;
  score: number;
  tier: "THRIVING" | "HEALTHY" | "AT_RISK" | "CHURNING";
  recommendation: string;
  assessedAt: string;
  metrics: {
    messages30d: number;
    complianceReview30d: number;
    complianceBlock30d: number;
    walletRiskTier: string | null;
  };
}

interface PartnerAssistantSummary {
  partnerTenantId: string;
  generatedAt: string;
  totals: Record<CustomerHealthRow["tier"], number>;
  totalTenants: number;
  headline: string;
  actions: Array<{
    title: string;
    rationale: string;
    tenantIds: string[];
  }>;
  worstAccounts: Array<{
    tenantId: string;
    tenantName: string;
    score: number;
    tier: CustomerHealthRow["tier"];
    recommendation: string;
  }>;
}

export default function PartnerDashboardPage() {
  const router = useRouter();
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });

  const [dashboardResult, setDashboardResult] = useState<DashboardResult | null>(null);
  const [retry, setRetry] = useState(0);
  const [customerHealth, setCustomerHealth] = useState<{ workspace: string; rows: CustomerHealthRow[] } | null>(null);
  const [assistant, setAssistant] = useState<{ key: string; summary: PartnerAssistantSummary | null } | null>(null);
  const [assistantRevision, setAssistantRevision] = useState(0);
  const [selectedPeriod, setSelectedPeriod] = useState<UsagePeriod>("30d");
  const staff = user?.partnerRole === "STAFF";
  const workspace = user && !staff ? `${user.id}:${user.tenantId}` : null;
  const requestKey = workspace ? `${workspace}:${selectedPeriod}:${retry}` : null;
  const assistantKey = workspace ? `${workspace}:${assistantRevision}` : null;
  const dashboard = dashboardResult?.key === requestKey ? dashboardResult : null;
  const healthRows = customerHealth?.workspace === workspace ? customerHealth.rows : [];
  const assistantSummary = assistant?.key === assistantKey ? assistant.summary : null;
  const assistantLoading = Boolean(assistantKey && assistant?.key !== assistantKey);
  const data = dashboard?.data;

  useEffect(() => {
    if (!requestKey) return;
    const controller = new AbortController();
    api.get<PartnerDashboard>(`/api/v1/partner/dashboard?period=${selectedPeriod}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setDashboardResult({ key: requestKey, data: result });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setDashboardResult({
          key: requestKey,
          error: error instanceof ApiClientError ? error.message : "Could not load your agency dashboard.",
        });
      });
    return () => controller.abort();
  }, [requestKey, selectedPeriod]);

  useEffect(() => {
    if (staff) navigatePlatform(platformAppHref("/partner/tickets"), router.replace);
  }, [router, staff]);

  useEffect(() => {
    if (!workspace) return;
    const controller = new AbortController();
    void api.get<CustomerHealthRow[]>("/api/v1/partner/customer-health?limit=6", { signal: controller.signal })
      .then((rows) => {
        if (!controller.signal.aborted) setCustomerHealth({ workspace, rows });
      })
      .catch(() => {
        if (!controller.signal.aborted) setCustomerHealth({ workspace, rows: [] });
      });
    return () => controller.abort();
  }, [workspace]);

  useEffect(() => {
    if (!assistantKey) return;
    const controller = new AbortController();
    void api.get<PartnerAssistantSummary>("/api/v1/partner/assistant/summary", { signal: controller.signal })
      .then((summary) => {
        if (!controller.signal.aborted) setAssistant({ key: assistantKey, summary });
      })
      .catch(() => {
        if (!controller.signal.aborted) setAssistant({ key: assistantKey, summary: null });
      });
    return () => controller.abort();
  }, [assistantKey]);

  if (loading || !user || staff) {
    return <div className="p-10 text-center text-sm text-[var(--nx-muted)]">Loading Agency Dashboard…</div>;
  }

  const billingCurrency = data?.billingCurrency ?? "INR";
  const marginPct = ((data?.partnerMarginBps ?? 0) / 100).toFixed(1);
  const baseMrrInPaisa = data?.baseMrrInPaisa ?? 0;
  const agencyProfitInPaisa = data?.agencyProfitInPaisa ?? 0;
  const planColors = ["bg-emerald-500", "bg-indigo-500", "bg-purple-500", "bg-cyan-500", "bg-amber-500"];
  const plans = (data?.planDistribution ?? []).map((plan, index) => ({
    ...plan,
    percentageText: `${plan.percentage.toFixed(1)}%`,
    color: planColors[index % planColors.length],
  }));

  const atRiskCount = healthRows.filter((row) =>
    row.tier === "AT_RISK" || row.tier === "CHURNING"
  ).length;

  return (
    <PartnerShell user={user} signOut={signOut}>
      <header className="nx-surface mb-5 flex flex-col justify-between gap-5 p-5 sm:p-6 xl:flex-row xl:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--nx-text)]">
            Welcome back, {data?.partnerName ?? user.name}
          </h1>
          <p className="mt-1.5 text-sm leading-6 text-[var(--nx-muted)]">
            Manage client workspaces and review their usage and account health.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Usage period"
            value={selectedPeriod}
            onChange={(e) => setSelectedPeriod(e.target.value as UsagePeriod)}
            className="nx-workspace-field min-h-12 flex-1 sm:flex-none"
          >
            <option value="7d">{USAGE_PERIOD_LABELS["7d"]}</option>
            <option value="30d">{USAGE_PERIOD_LABELS["30d"]}</option>
            <option value="all">{USAGE_PERIOD_LABELS.all}</option>
          </select>
          <Link
            href="/partner/customers"
            className="nx-workspace-button nx-workspace-button-primary min-h-12 flex-1 px-4 sm:flex-none"
          >
            + Onboard Client
          </Link>
          <Link
            href="/partner/review-requests"
            className="nx-workspace-button min-h-12 flex-1 px-4 sm:flex-none"
          >
            Review usage
          </Link>
        </div>
      </header>

      {dashboard?.error && (
        <div role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--nx-warning)]/30 bg-[var(--nx-warning-soft)] p-4 text-sm text-[var(--nx-warning)]">
          <p>{dashboard.error}</p>
          <button type="button" className="nx-workspace-button min-h-11 px-4" onClick={() => setRetry((value) => value + 1)}>
            Retry dashboard
          </button>
        </div>
      )}
      {!dashboard && <p role="status" className="mb-6 text-sm text-[var(--nx-muted)]">Loading dashboard…</p>}

      {data && <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        <StatCard
          label="Agency Monthly Profit"
          value={formatMoneyFromPaisa(agencyProfitInPaisa, billingCurrency)}
          subtext={`From ${formatMoneyFromPaisa(baseMrrInPaisa, billingCurrency)} managed customer MRR`}
          badge={data.partnerMarginEnabled ? `${marginPct}% margin` : "Margin off"}
        />
        <StatCard
          label="Total Active Clients"
          value={`${data.activeCustomers.toLocaleString()} / ${data.customers.toLocaleString()}`}
          subtext={`${data.demosExpiringSoon.toLocaleString()} demos expiring in the next 7 days`}
          badge={data.customers > 0 ? `${Math.round(data.activeCustomers / data.customers * 100)}% active` : "No clients"}
        />
        <StatCard
          label="Credits Balance"
          value={`${data.walletBalanceCredits.toLocaleString()} Cr`}
          subtext={`Credit limit ${data.creditLimitCredits.toLocaleString()}`}
          badge="Partner wallet"
        />
        <StatCard
          label="Client Messages"
          value={data.usage.messages.toLocaleString()}
          subtext="Inbound and outbound messages"
          badge={USAGE_PERIOD_LABELS[data.usage.period]}
        />
      </div>}

      <div className="nx-surface mb-6 overflow-hidden p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="max-w-3xl">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-[var(--nx-border)] bg-[var(--nx-brand-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--nx-brand)]">
                AI Partner Assistant
              </span>
              {assistantSummary && (
                <span className="text-xs tracking-wide text-[var(--nx-muted)]">
                  {assistantSummary.totalTenants} customers scanned
                </span>
              )}
            </div>
            <h2 className="text-xl font-semibold tracking-tight text-[var(--nx-text)]">
              {assistantSummary?.headline ??
                (assistantLoading ? "Reading portfolio signals…" : "Portfolio summary unavailable")}
            </h2>
            <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">
              {assistantSummary
                ? "Top actions are generated from customer health, wallet risk, compliance, and engagement signals."
                : "Open customer accounts or refresh the summary after new health scans finish."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAssistantRevision((value) => value + 1)}
            disabled={assistantLoading}
            className="nx-workspace-button min-h-12 w-full px-4 sm:w-auto disabled:cursor-not-allowed"
          >
            {assistantLoading ? "Refreshing…" : "Refresh assistant"}
          </button>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2">
            {(["THRIVING", "HEALTHY", "AT_RISK", "CHURNING"] as const).map((tier) => (
              <div key={tier} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <TierBadge tier={tier} />
                  <span className="text-xl font-semibold text-[var(--nx-text)]">
                    {assistantSummary?.totals[tier] ?? "—"}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            {assistantSummary?.actions.slice(0, 3).map((action, index) => (
              <div key={`${action.title}-${index}`} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="text-sm font-bold text-[var(--nx-text)]">{action.title}</div>
                    <p className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">{action.rationale}</p>
                  </div>
                  {action.tenantIds.length > 0 && (
                    <span className="w-fit rounded-full border border-[var(--nx-border)] px-2 py-1 text-xs font-semibold text-[var(--nx-muted)]">
                      {action.tenantIds.length} account{action.tenantIds.length === 1 ? "" : "s"}
                    </span>
                  )}
                </div>
              </div>
            ))}
            {!assistantSummary && (
              <div className="rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-5 text-sm leading-6 text-[var(--nx-muted)]">
                {assistantLoading ? "Checking customer health and recent activity…" : "A portfolio summary is not available yet. Refresh to check again, or open your customer accounts."}
                <Link href="/partner/customers" className="mt-3 block font-medium text-[var(--nx-brand)] underline-offset-4 hover:underline">View customers</Link>
              </div>
            )}
            {assistantSummary && assistantSummary.actions.length === 0 && (
              <p className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 text-sm text-[var(--nx-muted)]">
                No priority actions in this summary.
              </p>
            )}
          </div>
        </div>
      </div>

      {healthRows.length > 0 && (
        <div className="mb-6 nx-surface p-5 sm:p-6">
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-bold text-[var(--nx-text)]">Customer Health Radar</h2>
              <p className="text-xs text-[var(--nx-muted)]">
                Daily score from wallet risk, compliance, engagement, onboarding, and message activity.
              </p>
            </div>
            <span className={`w-fit rounded-full border px-3 py-1 text-xs font-semibold ${
              atRiskCount > 0
                ? "border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                : "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
            }`}>
              {atRiskCount > 0 ? `${atRiskCount} need attention` : "Portfolio stable"}
            </span>
          </div>
          <div className="grid gap-3 lg:grid-cols-3">
            {healthRows.slice(0, 6).map((row) => (
              <div key={row.tenantId} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[var(--nx-text)]">{row.tenantName}</div>
                    <div className="mt-1 text-xs tracking-wide text-[var(--nx-muted)]">{row.status}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-semibold text-[var(--nx-text)]">{row.score}</div>
                    <TierBadge tier={row.tier} />
                  </div>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-[var(--nx-border)]">
                  <div
                    className={`h-full rounded-full ${tierBarColor(row.tier)}`}
                    style={{ width: `${row.score}%` }}
                  />
                </div>
                <p className="mt-3 line-clamp-2 text-xs leading-5 text-[var(--nx-muted)]">
                  {row.recommendation}
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs text-[var(--nx-muted)]">
                  <span>{row.metrics.messages30d.toLocaleString()} msgs</span>
                  <span>{row.metrics.walletRiskTier ?? "wallet n/a"}</span>
                  <span>{row.metrics.complianceBlock30d} blocked</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {data && <div className="grid gap-6 lg:grid-cols-3 mb-6">
        <section className="nx-surface p-5 sm:p-6 lg:col-span-2">
          <h2 className="text-base font-bold text-[var(--nx-text)]">Client activity</h2>
          <p className="text-xs text-[var(--nx-muted)]">Usage across your client accounts</p>
          <dl className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
              <dt className="text-xs font-semibold text-[var(--nx-muted)]">Recorded AI cost</dt>
              <dd className="mt-2 text-xl font-bold text-[var(--nx-text)]">
                {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(data.usage.aiCostInCents / 100)}
                <span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">{USAGE_PERIOD_LABELS[data.usage.period]}</span>
              </dd>
            </div>
            <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
              <dt className="text-xs font-semibold text-[var(--nx-muted)]">Total client contacts</dt>
              <dd className="mt-2 text-xl font-bold text-[var(--nx-text)]">
                {data.contacts.toLocaleString()}
                <span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">Current count across accounts</span>
              </dd>
            </div>
          </dl>
          <Link href="/partner/demos" className="nx-workspace-button mt-5 min-h-11 px-4">
            Manage demos
          </Link>
        </section>

        {/* Client Plan Distribution */}
        <div className="nx-surface p-5 sm:p-6">
          <h2 className="text-base font-bold text-[var(--nx-text)] mb-2">Customer plans</h2>
          <p className="text-xs text-[var(--nx-muted)] mb-6">Active subscriptions across your customer accounts.</p>
          
          <div className="space-y-4">
            {plans.length > 0 ? plans.map((p) => (
              <div key={p.name} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--nx-text)]">{p.name}</span>
                  <span className="text-[var(--nx-muted)]">{p.count} accounts ({p.percentageText})</span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--nx-border)] overflow-hidden">
                  <div
                    style={{ width: p.percentageText }}
                    className={`h-full rounded-full ${p.color} transition-all duration-1000`}
                  ></div>
                </div>
              </div>
            )) : (
              <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 text-xs leading-5 text-[var(--nx-muted)]">
                No active customer subscriptions yet. Assigned customer plans will appear here.
              </div>
            )}
          </div>

          <div className="mt-6 border-t border-[var(--nx-border)] pt-4 text-xs text-[var(--nx-muted)]">
            <div className="flex justify-between py-1">
              <span>Commission margins</span>
              <span className="font-semibold text-[var(--nx-text)]">
                {data.partnerMarginEnabled ? `${marginPct}% flat` : "Disabled"}
              </span>
            </div>
            <div className="flex justify-between py-1">
              <span>Total value resold</span>
              <span className="font-semibold text-[var(--nx-brand)]">
                {formatMoneyFromPaisa(baseMrrInPaisa, billingCurrency)} / mo
              </span>
            </div>
          </div>
        </div>
      </div>}
    </PartnerShell>
  );
}

function StatCard({
  label,
  value,
  subtext,
  badge,
}: {
  label: string;
  value: string;
  subtext: string;
  badge: string;
}) {
  return (
    <div className="nx-surface min-w-0 p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--nx-muted)]">{label}</span>
        <span className="rounded-full bg-[var(--nx-live-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--ag-green-strong)]">
          {badge}
        </span>
      </div>
      <div className="mt-4 break-words text-3xl font-semibold text-[var(--nx-text)] tracking-tight">{value}</div>
      <div className="mt-1 text-xs text-[var(--nx-muted)]">{subtext}</div>
    </div>
  );
}

function TierBadge({ tier }: { tier: CustomerHealthRow["tier"] }) {
  const className =
    tier === "THRIVING"
      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20"
      : tier === "HEALTHY"
        ? "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/20"
        : tier === "AT_RISK"
          ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/20"
          : "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20";
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${className}`}>
      {tier.replace("_", " ")}
    </span>
  );
}

function tierBarColor(tier: CustomerHealthRow["tier"]) {
  if (tier === "THRIVING") return "bg-emerald-500";
  if (tier === "HEALTHY") return "bg-indigo-500";
  if (tier === "AT_RISK") return "bg-amber-500";
  return "bg-rose-500";
}

function formatMoneyFromPaisa(valueInPaisa: number, currency: string) {
  const safeCurrency = currency && currency.length === 3 ? currency : "INR";
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: safeCurrency,
      maximumFractionDigits: 0,
    }).format(valueInPaisa / 100);
  } catch {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(valueInPaisa / 100);
  }
}
