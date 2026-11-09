"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { api, ApiClientError } from "../../../src/lib/api";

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
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });

  const [dashboardResult, setDashboardResult] = useState<DashboardResult | null>(null);
  const [retry, setRetry] = useState(0);
  const [healthRows, setHealthRows] = useState<CustomerHealthRow[]>([]);
  const [assistantSummary, setAssistantSummary] =
    useState<PartnerAssistantSummary | null>(null);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [selectedPeriod, setSelectedPeriod] = useState<UsagePeriod>("30d");
  const requestKey = user ? `${user.id}:${user.tenantId}:${selectedPeriod}:${retry}` : null;
  const dashboard = dashboardResult?.key === requestKey ? dashboardResult : null;
  const data = dashboard?.data;

  function refreshAssistantSummary() {
    setAssistantLoading(true);
    api.get<PartnerAssistantSummary>("/api/v1/partner/assistant/summary")
      .then(setAssistantSummary)
      .catch(() => setAssistantSummary(null))
      .finally(() => setAssistantLoading(false));
  }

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
    if (!user) return;
    api.get<CustomerHealthRow[]>("/api/v1/partner/customer-health?limit=6")
      .then(setHealthRows)
      .catch(() => setHealthRows([]));
    refreshAssistantSummary();
  }, [user]);

  if (loading || !user) {
    return <div className="p-10 text-center text-sm text-slate-500">Loading Agency Dashboard…</div>;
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
      {/* Upper header action board */}
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Welcome back, {data?.partnerName ?? user.name}
          </h1>
          <p className="text-sm text-slate-400">
            Agency Sales, Client WhatsApp Usage, and Revenue Margins.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Usage period"
            value={selectedPeriod}
            onChange={(e) => setSelectedPeriod(e.target.value as UsagePeriod)}
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="7d">{USAGE_PERIOD_LABELS["7d"]}</option>
            <option value="30d">{USAGE_PERIOD_LABELS["30d"]}</option>
            <option value="all">{USAGE_PERIOD_LABELS.all}</option>
          </select>
          <Link
            href="/partner/customers"
            className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/30 hover:bg-indigo-500 transition-all duration-300"
          >
            + Onboard Client
          </Link>
          <Link
            href="/partner/review-requests"
            className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-4 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-400/20"
          >
            Review usage
          </Link>
        </div>
      </div>

      {dashboard?.error && (
        <div role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-300">
          <p>{dashboard.error}</p>
          <button type="button" className="font-semibold underline" onClick={() => setRetry((value) => value + 1)}>
            Retry dashboard
          </button>
        </div>
      )}
      {!dashboard && <p role="status" className="mb-6 text-sm text-slate-400">Loading dashboard…</p>}

      {data && <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 mb-6">
        <StatCard
          label="Agency Monthly Profit"
          value={formatMoneyFromPaisa(agencyProfitInPaisa, billingCurrency)}
          subtext={`From ${formatMoneyFromPaisa(baseMrrInPaisa, billingCurrency)} managed customer MRR`}
          badge={data.partnerMarginEnabled ? `${marginPct}% margin` : "Margin off"}
          badgeColor={
            data.partnerMarginEnabled
              ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
              : "text-slate-400 bg-slate-500/10 border-slate-500/20"
          }
        />
        <StatCard
          label="Total Active Clients"
          value={`${data.activeCustomers.toLocaleString()} / ${data.customers.toLocaleString()}`}
          subtext={`${data.demosExpiringSoon.toLocaleString()} demos expiring in the next 7 days`}
          badge={data.customers > 0 ? `${Math.round(data.activeCustomers / data.customers * 100)}% active` : "No clients"}
          badgeColor="text-indigo-400 bg-indigo-500/10 border-indigo-500/20"
        />
        <StatCard
          label="Credits Balance"
          value={`${data.walletBalanceCredits.toLocaleString()} Cr`}
          subtext={`Credit limit ${data.creditLimitCredits.toLocaleString()}`}
          badge="Partner wallet"
          badgeColor="text-amber-400 bg-amber-500/10 border-amber-500/20"
        />
        <StatCard
          label="Client Messages"
          value={data.usage.messages.toLocaleString()}
          subtext="Inbound and outbound messages"
          badge={USAGE_PERIOD_LABELS[data.usage.period]}
          badgeColor="text-purple-400 bg-purple-500/10 border-purple-500/20"
        />
      </div>}

      <div className="mb-6 rounded-xl border border-indigo-500/20 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/40 p-6 backdrop-blur-md">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="max-w-3xl">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-indigo-400/20 bg-indigo-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-indigo-300">
                AI Partner Assistant
              </span>
              {assistantSummary && (
                <span className="text-[10px] uppercase tracking-wider text-slate-500">
                  {assistantSummary.totalTenants} customers scanned
                </span>
              )}
            </div>
            <h2 className="text-xl font-black tracking-tight text-white">
              {assistantSummary?.headline ??
                (assistantLoading ? "Reading portfolio signals…" : "Portfolio summary unavailable")}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              {assistantSummary
                ? "Top actions are generated from customer health, wallet risk, compliance, and engagement signals."
                : "Open customer accounts or refresh the summary after new health scans finish."}
            </p>
          </div>
          <button
            type="button"
            onClick={refreshAssistantSummary}
            disabled={assistantLoading}
            className="w-fit rounded-lg border border-indigo-400/20 bg-indigo-500/10 px-4 py-2 text-xs font-bold text-indigo-200 transition hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {assistantLoading ? "Refreshing…" : "Refresh assistant"}
          </button>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2">
            {(["THRIVING", "HEALTHY", "AT_RISK", "CHURNING"] as const).map((tier) => (
              <div key={tier} className="rounded-lg border border-slate-800 bg-slate-950/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <TierBadge tier={tier} />
                  <span className="text-xl font-black text-white">
                    {assistantSummary?.totals[tier] ?? "—"}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-3">
            {assistantSummary?.actions.slice(0, 3).map((action, index) => (
              <div key={`${action.title}-${index}`} className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="text-sm font-bold text-white">{action.title}</div>
                    <p className="mt-1 text-xs leading-5 text-slate-400">{action.rationale}</p>
                  </div>
                  {action.tenantIds.length > 0 && (
                    <span className="w-fit rounded-full border border-slate-700 px-2 py-1 text-[10px] font-semibold text-slate-400">
                      {action.tenantIds.length} account{action.tenantIds.length === 1 ? "" : "s"}
                    </span>
                  )}
                </div>
              </div>
            ))}
            {assistantSummary && assistantSummary.actions.length === 0 && (
              <p className="rounded-lg border border-slate-800 bg-slate-950/40 p-4 text-sm text-slate-400">
                No priority actions in this summary.
              </p>
            )}
          </div>
        </div>
      </div>

      {healthRows.length > 0 && (
        <div className="mb-6 rounded-xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md">
          <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-bold text-white">Customer Health Radar</h2>
              <p className="text-xs text-slate-400">
                Daily score from wallet risk, compliance, engagement, onboarding, and message activity.
              </p>
            </div>
            <span className={`w-fit rounded-full border px-3 py-1 text-[10px] font-semibold ${
              atRiskCount > 0
                ? "border-rose-500/20 bg-rose-500/10 text-rose-300"
                : "border-emerald-500/20 bg-emerald-500/10 text-emerald-300"
            }`}>
              {atRiskCount > 0 ? `${atRiskCount} need attention` : "Portfolio stable"}
            </span>
          </div>
          <div className="grid gap-3 lg:grid-cols-3">
            {healthRows.slice(0, 6).map((row) => (
              <div key={row.tenantId} className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-white">{row.tenantName}</div>
                    <div className="mt-1 text-[10px] uppercase tracking-wider text-slate-500">{row.status}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-black text-white">{row.score}</div>
                    <TierBadge tier={row.tier} />
                  </div>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full ${tierBarColor(row.tier)}`}
                    style={{ width: `${row.score}%` }}
                  />
                </div>
                <p className="mt-3 line-clamp-2 text-xs leading-5 text-slate-400">
                  {row.recommendation}
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-[10px] text-slate-500">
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
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md lg:col-span-2">
          <h2 className="text-base font-bold text-white">Client activity</h2>
          <p className="text-xs text-slate-400">Usage across your client workspaces</p>
          <dl className="mt-5 grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
              <dt className="text-xs font-semibold text-slate-400">Recorded AI cost</dt>
              <dd className="mt-2 text-xl font-bold text-white">
                {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(data.usage.aiCostInCents / 100)}
                <span className="mt-1 block text-xs font-normal text-slate-400">{USAGE_PERIOD_LABELS[data.usage.period]}</span>
              </dd>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
              <dt className="text-xs font-semibold text-slate-400">Total client contacts</dt>
              <dd className="mt-2 text-xl font-bold text-white">
                {data.contacts.toLocaleString()}
                <span className="mt-1 block text-xs font-normal text-slate-400">Current count across workspaces</span>
              </dd>
            </div>
          </dl>
          <Link href="/partner/demos" className="mt-5 inline-block text-xs font-semibold text-indigo-400 hover:text-indigo-300 hover:underline">
            Manage demos
          </Link>
        </section>

        {/* Client Plan Distribution */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-6 backdrop-blur-md">
          <h2 className="text-base font-bold text-white mb-2">Active License Allocations</h2>
          <p className="text-xs text-slate-400 mb-6">Subscriptions mapped under your agency domain name.</p>
          
          <div className="space-y-4">
            {plans.length > 0 ? plans.map((p) => (
              <div key={p.name} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">{p.name}</span>
                  <span className="text-slate-400">{p.count} accounts ({p.percentageText})</span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                  <div
                    style={{ width: p.percentageText }}
                    className={`h-full rounded-full ${p.color} transition-all duration-1000`}
                  ></div>
                </div>
              </div>
            )) : (
              <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-4 text-xs leading-5 text-slate-400">
                No active customer subscriptions yet. Once SuperAdmin assigns plans to your clients, this panel will show the live distribution.
              </div>
            )}
          </div>

          <div className="mt-6 border-t border-slate-800 pt-4 text-xs text-slate-400">
            <div className="flex justify-between py-1">
              <span>Commission margins</span>
              <span className="font-semibold text-white">
                {data.partnerMarginEnabled ? `${marginPct}% flat` : "Disabled"}
              </span>
            </div>
            <div className="flex justify-between py-1">
              <span>Total value resold</span>
              <span className="font-semibold text-indigo-400">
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
  badgeColor,
}: {
  label: string;
  value: string;
  subtext: string;
  badge: string;
  badgeColor: string;
}) {
  return (
    <div className="group relative rounded-xl border border-slate-800 bg-slate-900/60 p-5 backdrop-blur-md transition-all duration-300 hover:border-slate-700/50 hover:bg-slate-900 hover:scale-[1.01]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</span>
        <span className={`rounded-full px-2 py-0.5 text-[9px] font-semibold border ${badgeColor}`}>
          {badge}
        </span>
      </div>
      <div className="mt-4 text-3xl font-extrabold text-white tracking-tight">{value}</div>
      <div className="mt-1 text-xs text-slate-400">{subtext}</div>
    </div>
  );
}

function TierBadge({ tier }: { tier: CustomerHealthRow["tier"] }) {
  const className =
    tier === "THRIVING"
      ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/20"
      : tier === "HEALTHY"
        ? "bg-indigo-500/10 text-indigo-300 border-indigo-500/20"
        : tier === "AT_RISK"
          ? "bg-amber-500/10 text-amber-300 border-amber-500/20"
          : "bg-rose-500/10 text-rose-300 border-rose-500/20";
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[9px] font-semibold ${className}`}>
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
