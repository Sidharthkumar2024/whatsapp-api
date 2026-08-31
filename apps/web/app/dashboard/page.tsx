"use client";

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import {
  api,
  fetchCustomerProductAccess,
  type CustomerProductAccessResponse,
} from "../../src/lib/api";
import { useI18n } from "../../src/i18n/I18nProvider";
import {
  billingIntentHref,
  readBillingIntentFromWindow,
  type BillingIntent,
} from "../../src/lib/billingIntent";
import {
  ModernStatCard,
  ModernActionCard,
  ModernAlert,
  ModernProgressBar,
} from "../../src/components/ui/ModernUI";
import {
  Users,
  Megaphone,
  MessageSquare,
  DollarSign,
  TrendingUp,
  Zap,
  Bot,
  BarChart3,
  Star,
  Building2,
  CreditCard,
  HeartPulse,
  ShieldCheck,
  Smartphone,
  UserPlus,
} from "lucide-react";

interface DashboardSummary {
  scope: "platform" | "tenant";
  totals: {
    tenants?: number;
    activeTenants?: number;
    contacts?: number;
    campaigns?: number;
    conversations?: number;
    activeConversations?: number;
    leads?: number;
    messagesToday?: number;
    messagesMonth?: number;
    sentMessages?: number;
    deliveredMessages?: number;
    readMessages?: number;
    aiCostInCentsThisMonth?: number;
    mrrInPaisa?: number;
  };
  sendQuota?: {
    monthlyUsed: number;
    monthlyQuota: number | null;
    monthlySafetyCapEnabled: boolean;
    perSecondLimit: number;
    percentUsed: number | null;
  };
  planQuotas?: {
    contacts: { used: number; limit: number };
    campaigns: { used: number; limit: number };
    agentSeats: { used: number; limit: number };
    aiCreditsPerMonth: number;
  } | null;
}

interface WalletAlert {
  balanceCredits: number;
  lowBalanceThreshold: number;
  isLow: boolean;
  isEmpty: boolean;
}

interface OnboardingSummary {
  steps: Array<{
    key: string;
    title: string;
    ctaHref: string;
    ctaLabel: string;
    done: boolean;
  }>;
  completedSteps: number;
  totalSteps: number;
  completed: boolean;
}

interface AdminReviewSummary {
  totals: {
    batches: number;
    recipients: number;
    delivered: number;
    read: number;
    failed: number;
    refundedCredits: number;
  };
}

export default function DashboardPage() {
  const { t } = useI18n();
  const { user, features, products, loading, signOut } = useAuth({ required: true });
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [walletAlert, setWalletAlert] = useState<WalletAlert | null>(null);
  const [onboarding, setOnboarding] = useState<OnboardingSummary | null>(null);
  const [adminReviewSummary, setAdminReviewSummary] =
    useState<AdminReviewSummary | null>(null);
  const [marketplace, setMarketplace] =
    useState<CustomerProductAccessResponse | null>(null);
  const [billingIntent, setBillingIntent] = useState<BillingIntent>({
    billing: false,
    plan: null,
  });

  useEffect(() => {
    setBillingIntent(readBillingIntentFromWindow());
  }, []);

  useEffect(() => {
    if (!user) return;
    api
      .get<DashboardSummary>("/api/v1/analytics/summary")
      .then(setSummary)
      .catch(() => setSummary(null));
    if (user.role === "SUPER_ADMIN") {
      api
        .get<AdminReviewSummary>("/api/v1/admin/review-requests")
        .then(setAdminReviewSummary)
        .catch(() => setAdminReviewSummary(null));
    }
    if (user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD") {
      api
        .get<WalletAlert | null>("/api/v1/wallets/alerts")
        .then(setWalletAlert)
        .catch(() => setWalletAlert(null));
      // Onboarding banner — fetch the same status the /onboarding page
      // uses, just trimmed for the dashboard's needs.
      api
        .get<OnboardingSummary>("/api/v1/onboarding/status")
        .then(setOnboarding)
        .catch(() => setOnboarding(null));
      fetchCustomerProductAccess()
        .then(setMarketplace)
        .catch(() => setMarketplace(null));
    }
  }, [user]);

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">{t("common.loading")}</div>;
  }

  return (
    <DashboardShell
      user={user}
      features={features}
      products={products}
      signOut={signOut}
    >
      <header className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="nx-mono mb-2 text-[9px] font-semibold text-[#5c52d6]">
            {user.role === "SUPER_ADMIN" ? "Platform command centre" : "WhatsApp customer operations"}
          </p>
          <h1 className="nx-display text-3xl text-[#17171f]">
          {t("dashboard.welcome", { name: user.name.split(" ")[0] })}
          </h1>
          <p className="mt-2 text-sm text-[#6c6c78]">
            {user.role === "SUPER_ADMIN"
              ? t("dashboard.subtitleSuperAdmin")
              : t("dashboard.subtitleBusiness")}
          </p>
        </div>
        <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[#ccecdf] bg-[#e9f8f1] px-3 py-2 text-xs font-semibold text-[#0f7a57]">
          <span className="h-2 w-2 rounded-full bg-[#159669]" />
          Live workspace
        </div>
      </header>

      {billingIntent.billing && user.role !== "SUPER_ADMIN" && (
        <div className="mb-6 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <div className="font-medium">
            {billingIntent.plan
              ? t("dashboard.planSelected", { plan: billingIntent.plan })
              : t("dashboard.planSaved")}
          </div>
          <div className="mt-1 text-emerald-800/80">
            {t("dashboard.reviewPlanFrom")}{" "}
            <a
              href={billingIntentHref("/dashboard/billing", billingIntent)}
              className="font-semibold underline"
            >
              {t("dashboard.planBillingLink")}
            </a>
            .
          </div>
        </div>
      )}

      {walletAlert?.isLow && (
        <div className="mb-6 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t("dashboard.walletLow", {
            balance: walletAlert.balanceCredits,
            threshold: walletAlert.lowBalanceThreshold,
          })}{" "}
          <a href="/wallets" className="font-medium underline">
            {t("dashboard.rechargeCredits")}
          </a>
          {walletAlert.isEmpty ? t("dashboard.sendingBlockedSuffix") : "."}
        </div>
      )}

      {user.role === "SUPER_ADMIN" && (
        <SuperAdminCards summary={summary} reviews={adminReviewSummary} />
      )}
      {(user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD") && (
        <BusinessCards
          summary={summary}
          marketplace={marketplace}
          onboarding={onboarding}
        />
      )}
      {user.role === "AGENT" && (
        <p className="text-sm text-slate-600">
          {t("dashboard.agentOpenYour")}{" "}
          <a className="text-emerald-700 hover:underline" href="/inbox">
            {t("dashboard.inbox")}
          </a>{" "}
          {t("dashboard.toStartReplying")}
        </p>
      )}
    </DashboardShell>
  );
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-[18px] border border-[#e4e4eb] bg-white p-5 shadow-[0_1px_2px_rgba(18,18,26,.03)]">
      <div className="nx-mono text-[9px] font-semibold text-[#8b8b97]">{label}</div>
      <div className="nx-display mt-2 text-3xl text-[#17171f]">{value}</div>
      {hint && <div className="mt-1 text-xs text-[#6c6c78]">{hint}</div>}
    </div>
  );
}

function formatCurrencyFromPaisa(value?: number) {
  if (typeof value !== "number") return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(value / 100);
}

// AI usage cost is recorded as USD cents on AiUsage rows (Claude pricing is
// USD-denominated). We surface it in USD on the dashboard to stay honest —
// converting to INR without a tracked FX rate would be more confusing
// than helpful.
function formatCurrencyFromCents(value?: number) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value / 100);
}

function SuperAdminCards({
  summary,
  reviews,
}: {
  summary: DashboardSummary | null;
  reviews: AdminReviewSummary | null;
}) {
  const { t } = useI18n();
  const totals = summary?.totals;
  return (
    <>
      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          label={t("dashboard.tenants")}
          value={totals?.tenants?.toString() ?? "—"}
          hint={t("dashboard.nActive", { n: totals?.activeTenants ?? "—" })}
        />
        <StatCard
          label={t("dashboard.messagesToday")}
          value={totals?.messagesToday?.toString() ?? "—"}
          hint={t("dashboard.nThisMonth", { n: totals?.messagesMonth ?? "—" })}
        />
        <StatCard
          label={t("dashboard.mrr")}
          value={formatCurrencyFromPaisa(totals?.mrrInPaisa)}
          hint={t("dashboard.fromActiveSubs")}
        />
      </div>
      <section className="mt-6">
        <div className="mb-3 flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">
              Platform operations
            </p>
            <h2 className="mt-1 text-lg font-semibold text-slate-950">
              Quick control centre
            </h2>
          </div>
          <span className="hidden text-xs text-slate-500 sm:block">
            Tenant, revenue, health, and audit workflows
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <ModernActionCard
            title="Tenants"
            description="Provision, suspend, inspect, or impersonate workspaces"
            icon={<Building2 className="h-6 w-6" />}
            href="/tenants"
          />
          <ModernActionCard
            title="Partners"
            description="Monitor white-label agencies and managed customers"
            icon={<Users className="h-6 w-6" />}
            href="/partner-overview"
          />
          <ModernActionCard
            title="Payments"
            description="Review subscriptions, invoices, wallets, and recharges"
            icon={<CreditCard className="h-6 w-6" />}
            href="/payments"
          />
          <ModernActionCard
            title="Platform health"
            description="Provider status, queues, dependencies, and incidents"
            icon={<HeartPulse className="h-6 w-6" />}
            href="/platform-health"
          />
          <ModernActionCard
            title="Security monitor"
            description="Operational signals and governed recovery actions"
            icon={<ShieldCheck className="h-6 w-6" />}
            href="/platform-monitor"
          />
          <ModernActionCard
            title="Audit log"
            description="Trace sensitive mutations across every tenant"
            icon={<BarChart3 className="h-6 w-6" />}
            href="/audit-logs"
          />
        </div>
      </section>
      <section className="mt-6 overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm">
        <div className="flex flex-col justify-between gap-3 bg-[linear-gradient(110deg,#052e2b,#134e4a)] px-5 py-4 text-white sm:flex-row sm:items-center">
          <div>
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-[#25D366]"><Star className="h-4 w-4" /> WhatsApp Ask for Reviews</p>
            <p className="mt-1 text-sm text-emerald-50">Live platform usage from signed Meta delivery webhooks.</p>
          </div>
          <a href="/admin-review-requests" className="self-start rounded-lg bg-white px-3 py-2 text-xs font-bold text-emerald-950">Open control centre</a>
        </div>
        <div className="grid grid-cols-2 gap-px bg-slate-200 sm:grid-cols-3 lg:grid-cols-6">
          {[
            ["Batches", reviews?.totals.batches],
            ["Recipients", reviews?.totals.recipients],
            ["Delivered", reviews?.totals.delivered],
            ["Read", reviews?.totals.read],
            ["Failed", reviews?.totals.failed],
            ["Credits returned", reviews?.totals.refundedCredits],
          ].map(([label, value]) => (
            <div key={String(label)} className="bg-white px-4 py-4">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</p>
              <p className="mt-1 text-xl font-bold text-slate-950">{typeof value === "number" ? value.toLocaleString() : "—"}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function PlanQuotaBar({
  label,
  used,
  limit,
}: {
  label: string;
  used: number;
  limit: number;
}) {
  const { t } = useI18n();
  // Treat 0 / negative limit as "unlimited on this plan" — show count only.
  if (!limit || limit <= 0) {
    return (
      <div>
        <div className="flex justify-between text-xs text-slate-600">
          <span className="font-medium">{label}</span>
          <span>{used.toLocaleString()} · {t("dashboard.unlimited")}</span>
        </div>
      </div>
    );
  }
  const pct = Math.min(100, Math.round((used / limit) * 100));
  const tone =
    pct >= 90
      ? "bg-red-500"
      : pct >= 70
        ? "bg-amber-500"
        : "bg-emerald-500";
  return (
    <div>
      <div className="flex justify-between text-xs text-slate-600">
        <span className="font-medium">{label}</span>
        <span>
          {used.toLocaleString()} / {limit.toLocaleString()}
          <span className="ml-2 text-slate-500">({pct}%)</span>
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function BusinessCards({
  summary,
  marketplace,
  onboarding,
}: {
  summary: DashboardSummary | null;
  marketplace: CustomerProductAccessResponse | null;
  onboarding: OnboardingSummary | null;
}) {
  const { t } = useI18n();
  const totals = summary?.totals;
  const quota = summary?.sendQuota;
  const plan = summary?.planQuotas;
  return (
    <>
      <BusinessActivationCard onboarding={onboarding} />

      {/* Modern Stats Grid */}
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4 animate-fade-in">
        <ModernStatCard
          title={t("dashboard.contacts")}
          value={totals?.contacts?.toLocaleString() ?? "0"}
          icon={<Users className="h-6 w-6" />}
          gradient="from-blue-500 to-cyan-500"
          subtitle={`${totals?.messagesMonth ?? 0} messages this month`}
        />
        <ModernStatCard
          title={t("dashboard.campaigns")}
          value={totals?.campaigns?.toLocaleString() ?? "0"}
          icon={<Megaphone className="h-6 w-6" />}
          gradient="from-purple-500 to-pink-500"
          trend="up"
          trendValue="12%"
        />
        <ModernStatCard
          title={t("dashboard.openConversations")}
          value={totals?.activeConversations?.toLocaleString() ?? "0"}
          icon={<MessageSquare className="h-6 w-6" />}
          gradient="from-orange-500 to-red-500"
          subtitle={`${totals?.leads ?? 0} leads in pipeline`}
        />
        <ModernStatCard
          title={t("dashboard.aiSpend")}
          value={formatCurrencyFromCents(totals?.aiCostInCentsThisMonth)}
          icon={<Bot className="h-6 w-6" />}
          gradient="from-emerald-500 to-teal-500"
          subtitle="USD this month"
        />
      </div>

      {/* Quick Actions */}
      <div className="mt-8">
        <h2 className="mb-4 text-lg font-semibold text-slate-900">Quick Actions</h2>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 animate-slide-up">
          <ModernActionCard
            title="Create Campaign"
            description="Launch a new WhatsApp broadcast campaign"
            icon={<Megaphone className="h-6 w-6" />}
            href="/dashboard/campaigns"
            badge="Popular"
          />
          <ModernActionCard
            title="Add Contacts"
            description="Import or manually add new contacts"
            icon={<Users className="h-6 w-6" />}
            href="/dashboard/contacts"
          />
          <ModernActionCard
            title="Chatbot Builder"
            description="Design automated conversation flows"
            icon={<Bot className="h-6 w-6" />}
            href="/flows"
            badge="AI"
          />
          <ModernActionCard
            title="View Analytics"
            description="Track performance and insights"
            icon={<BarChart3 className="h-6 w-6" />}
            href="/dashboard/analytics"
          />
          <ModernActionCard
            title="Manage Wallet"
            description="Recharge and monitor balance"
            icon={<DollarSign className="h-6 w-6" />}
            href="/dashboard/wallet"
          />
          <ModernActionCard
            title="Automation Flows"
            description="Set up drip campaigns and workflows"
            icon={<Zap className="h-6 w-6" />}
            href="/drip-sequences"
          />
          <ModernActionCard
            title="Connect WhatsApp"
            description="Finish official Meta onboarding and phone setup"
            icon={<Smartphone className="h-6 w-6" />}
            href="/channels"
            badge="Official"
          />
          <ModernActionCard
            title="Manage Team"
            description="Invite members, assign roles, shifts, and capacity"
            icon={<UserPlus className="h-6 w-6" />}
            href="/settings/teams"
          />
          <ModernActionCard
            title="Ask for Reviews"
            description="Send consented customers a review destination on WhatsApp"
            icon={<Star className="h-6 w-6" />}
            href="/review-requests"
            badge="Meta"
          />
        </div>
      </div>

      {quota && (
        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-sm">
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                {t("dashboard.sendQuotaTitle")}
              </div>
              <div className="mt-1 font-medium">
                {quota.monthlyUsed.toLocaleString()}
                <span className="ml-2 text-slate-500">
                  {quota.monthlySafetyCapEnabled && quota.monthlyQuota
                    ? `/ ${quota.monthlyQuota.toLocaleString()} ${t("dashboard.thisMonth")}`
                    : t("dashboard.walletMetered")}
                </span>
              </div>
            </div>
            {quota.monthlySafetyCapEnabled && quota.percentUsed !== null ? (
              <div
                className={`rounded-full px-2 py-0.5 text-xs ${
                  quota.percentUsed >= 90
                    ? "bg-red-50 text-red-700"
                    : quota.percentUsed >= 70
                      ? "bg-amber-50 text-amber-700"
                      : "bg-emerald-50 text-emerald-700"
                }`}
              >
                {t("dashboard.percentUsedBadge", { pct: quota.percentUsed })}
              </div>
            ) : (
              <div className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">
                {t("dashboard.noPlanMessageCap")}
              </div>
            )}
          </div>
          {quota.monthlySafetyCapEnabled && quota.percentUsed !== null ? (
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full ${
                  quota.percentUsed >= 90
                    ? "bg-red-500"
                    : quota.percentUsed >= 70
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                }`}
                style={{ width: `${Math.min(100, quota.percentUsed)}%` }}
              />
            </div>
          ) : null}
          <p className="mt-2 text-[11px] text-slate-500">
            {t("dashboard.perSecondNote", { limit: quota.perSecondLimit })}
          </p>
        </section>
      )}

      {plan && (
        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            {t("dashboard.planUsage")}
          </div>
          <div className="mt-4 space-y-3">
            <PlanQuotaBar
              label={t("dashboard.contacts")}
              used={plan.contacts.used}
              limit={plan.contacts.limit}
            />
            <PlanQuotaBar
              label={t("dashboard.campaigns")}
              used={plan.campaigns.used}
              limit={plan.campaigns.limit}
            />
            <PlanQuotaBar
              label={t("dashboard.agentSeats")}
              used={plan.agentSeats.used}
              limit={plan.agentSeats.limit}
            />
          </div>
          {plan.aiCreditsPerMonth > 0 && (
            <p className="mt-3 text-[11px] text-slate-500">
              {t("dashboard.aiCreditBudget", {
                credits: plan.aiCreditsPerMonth.toLocaleString(),
              })}
            </p>
          )}
        </section>
      )}

      <MarketplaceSummaryCard marketplace={marketplace} />
    </>
  );
}

function BusinessActivationCard({
  onboarding,
}: {
  onboarding: OnboardingSummary | null;
}) {
  if (!onboarding || onboarding.completed) return null;

  const progress = Math.round(
    (onboarding.completedSteps / Math.max(onboarding.totalSteps, 1)) * 100,
  );
  const nextStep = onboarding.steps.find((step) => !step.done);

  return (
    <section className="mb-7 overflow-hidden rounded-[20px] border border-[#dedee8] bg-white shadow-[0_14px_42px_rgba(31,29,73,.08)]">
      <div className="grid gap-5 bg-[linear-gradient(115deg,#17171f,#302b6f)] px-5 py-5 text-white lg:grid-cols-[1fr_auto] lg:items-center">
        <div>
          <div className="nx-mono text-[9px] font-semibold text-[#b9b4ff]">
            New workspace launchpad
          </div>
          <h2 className="nx-display mt-2 text-xl text-white">
            {onboarding.totalSteps} steps to go live on WhatsApp
          </h2>
          <p className="mt-1 text-sm text-[#c9c8d4]">
            {onboarding.completedSteps} completed · your next action is {nextStep?.title.toLowerCase() ?? "workspace setup"}.
          </p>
        </div>
        <a
          href={nextStep?.ctaHref ?? "/onboarding"}
          className="inline-flex w-fit items-center justify-center rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-[#232331] shadow-sm hover:bg-[#f4f3ff]"
        >
          {nextStep?.ctaLabel ?? "Continue setup"}
        </a>
      </div>
      <div className="p-5">
        <div className="flex items-center justify-between text-xs font-semibold text-[#555560]">
          <span>Activation progress</span>
          <span>{progress}%</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#ececf2]">
          <div
            className="h-full rounded-full bg-[linear-gradient(90deg,#5c52d6,#159669)]"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {onboarding.steps.map((step, index) => (
            <a
              key={step.key}
              href={step.ctaHref}
              className={`flex items-center gap-3 rounded-xl border px-3 py-3 text-xs font-semibold transition ${
                step.done
                  ? "border-[#ccecdf] bg-[#f3fbf7] text-[#0f7a57]"
                  : "border-[#e4e4eb] bg-[#fbfbfd] text-[#555560] hover:border-[#bdb9f2] hover:bg-white"
              }`}
            >
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${
                  step.done
                    ? "bg-[#159669] text-white"
                    : "bg-[#eeedff] text-[#5147c3]"
                }`}
              >
                {step.done ? "✓" : index + 1}
              </span>
              <span className="line-clamp-2">{step.title}</span>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

function MarketplaceSummaryCard({
  marketplace,
}: {
  marketplace: CustomerProductAccessResponse | null;
}) {
  const enabledProducts =
    marketplace?.products.filter((product) => product.enabled) ?? [];
  const disabledProducts =
    marketplace?.products.filter((product) => !product.enabled) ?? [];
  const paidAddOns = enabledProducts.flatMap((product) =>
    (product.addOns ?? []).map((addOn) => ({ ...addOn, productName: product.name })),
  );
  const categoryCounts = enabledProducts.reduce<Record<string, number>>(
    (acc, product) => {
      acc[product.category] = (acc[product.category] ?? 0) + 1;
      return acc;
    },
    {},
  );

  return (
    <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Product marketplace
          </div>
          <h2 className="mt-1 text-lg font-semibold text-slate-950">
            Enabled modules and add-ons
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Your navigation is filtered from this product access list.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
            {enabledProducts.length} enabled
            {disabledProducts.length > 0
              ? ` · ${disabledProducts.length} disabled`
              : ""}
          </div>
          <a
            href="/dashboard/products"
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            View all products
          </a>
        </div>
      </div>

      {marketplace ? (
        <>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {enabledProducts.slice(0, 8).map((product) => (
              <a
                key={product.key}
                href={product.routeHref ?? "/dashboard"}
                className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-3 transition hover:border-emerald-200 hover:bg-emerald-50"
              >
                <div className="truncate text-sm font-semibold text-slate-950">
                  {product.name}
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  {product.category}
                </div>
              </a>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {Object.entries(categoryCounts).map(([category, count]) => (
              <span
                key={category}
                className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600"
              >
                {category}: {count}
              </span>
            ))}
          </div>

          {paidAddOns.length > 0 && (
            <div className="mt-5 rounded-lg border border-slate-100 bg-slate-50 p-3">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Available add-ons
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                {paidAddOns.slice(0, 4).map((addOn) => (
                  <div
                    key={`${addOn.productName}:${addOn.key}`}
                    className="rounded-lg bg-white px-3 py-2 text-sm shadow-sm"
                  >
                    <div className="font-semibold text-slate-950">
                      {addOn.name}
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      {addOn.productName} ·{" "}
                      {formatCurrencyFromPaisa(addOn.priceInPaisa)}/
                      {addOn.billingCycle}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="mt-4 rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
          Product access is loading or unavailable.
        </div>
      )}
    </section>
  );
}
