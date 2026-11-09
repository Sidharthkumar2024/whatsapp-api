"use client";

import { useEffect, useState } from "react";
import type { AuthUserPublic } from "@nexaflow/shared";
import { showPlatformLink } from "../../src/lib/platformNavigation";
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
import { PUBLIC_BRAND } from "../../src/lib/brand";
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
  LifeBuoy,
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
    description?: string;
    ctaHref: string;
    ctaLabel: string;
    done: boolean;
  }>;
  completedSteps: number;
  totalSteps: number;
  completed: boolean;
}

export default function DashboardPage() {
  const { t } = useI18n();
  const { user, features, products, loading, signOut } = useAuth({ required: true });
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [walletAlert, setWalletAlert] = useState<WalletAlert | null>(null);
  const [onboarding, setOnboarding] = useState<OnboardingSummary | null>(null);
  const [onboardingLoading, setOnboardingLoading] = useState(true);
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
        .catch(() => setOnboarding(null))
        .finally(() => setOnboardingLoading(false));
      fetchCustomerProductAccess()
        .then(setMarketplace)
        .catch(() => setMarketplace(null));
    }
  }, [user]);

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">{t("common.loading")}</div>;
  }

  const businessWorkspace = user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD";

  return (
    <DashboardShell
      user={user}
      features={features}
      products={products}
      signOut={signOut}
    >
      {businessWorkspace ? (
        <BusinessDashboardHeader name={user.name.split(" ")[0]} />
      ) : (
      <header className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="nx-mono mb-2 text-[9px] font-semibold text-[#5c52d6]">
            {user.role === "SUPER_ADMIN" ? PUBLIC_BRAND : "WhatsApp customer operations"}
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
          {user.role === "SUPER_ADMIN" ? "Super Admin" : "Workspace"}
        </div>
      </header>
      )}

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
          .
        </div>
      )}

      {user.role === "SUPER_ADMIN" && (
        <SuperAdminCards summary={summary} platformRole={user.platformRole} />
      )}
      {businessWorkspace && (
        <BusinessCards
          summary={summary}
          marketplace={marketplace}
          onboarding={onboarding}
          onboardingLoading={onboardingLoading}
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

const platformActions = [
  { title: "Customers", description: "Manage business workspaces and their access.", href: "/tenants", icon: Building2 },
  { title: "Partners", description: "Review agencies and their customer workspaces.", href: "/partner-overview", icon: Users },
  { title: "WhatsApp setup", description: "Configure Meta onboarding and verify webhook readiness.", href: "/platform-settings", icon: Smartphone },
  { title: "Plans & billing", description: "Set software plans and manage subscriptions.", href: "/billing", icon: CreditCard },
  { title: "Customer support", description: "Respond to support tickets across workspaces.", href: "/platform-support", icon: LifeBuoy },
  { title: "Platform health", description: "Check service availability and job queues.", href: "/platform-health", icon: HeartPulse },
] as const;

function SuperAdminCards({
  summary,
  platformRole,
}: {
  summary: DashboardSummary | null;
  platformRole: AuthUserPublic["platformRole"];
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
      <section className="mt-6" aria-labelledby="platform-actions-heading">
        <h2 id="platform-actions-heading" className="mb-3 text-lg font-semibold text-slate-950">
          Manage the platform
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {platformActions
            .filter(({ href }) => showPlatformLink(platformRole, href))
            .map(({ icon: Icon, ...action }) => (
              <ModernActionCard key={action.href} {...action} icon={<Icon className="h-6 w-6" />} />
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

function BusinessDashboardHeader({ name }: { name: string }) {
  const { t } = useI18n();
  return (
    <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="nx-mono text-[10px] font-semibold text-[#5147c3]">{PUBLIC_BRAND}</p>
        <h1 className="nx-display mt-2 text-3xl text-[#17171f] sm:text-4xl">
          {t("dashboard.welcome", { name })}
        </h1>
        <p className="mt-2 text-sm text-slate-600">{t("dashboard.subtitleBusiness")}</p>
      </div>
      <a
        href="/dashboard/inbox"
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:border-[#c6c2ef] hover:text-[#5147c3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5c52d6] focus-visible:ring-offset-2 sm:w-auto"
      >
        <MessageSquare aria-hidden="true" className="h-4 w-4" />
        Open inbox
      </a>
    </header>
  );
}

function BusinessCards({
  summary,
  marketplace,
  onboarding,
  onboardingLoading,
}: {
  summary: DashboardSummary | null;
  marketplace: CustomerProductAccessResponse | null;
  onboarding: OnboardingSummary | null;
  onboardingLoading: boolean;
}) {
  const { t } = useI18n();
  const totals = summary?.totals;
  const quota = summary?.sendQuota;
  const plan = summary?.planQuotas;
  const whatsappSaved = onboarding?.steps.find((step) => step.key === "connect_whatsapp")?.done;
  return (
    <>
      <BusinessActivationCard onboarding={onboarding} loading={onboardingLoading} />

      <section className="mt-8" aria-labelledby="business-activity-heading">
        <h2 id="business-activity-heading" className="mb-3 text-lg font-semibold text-slate-900">Workspace activity</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <ModernStatCard
            title={t("dashboard.contacts")}
            value={totals?.contacts?.toLocaleString() ?? "—"}
            icon={<Users className="h-6 w-6" />}
            gradient="from-indigo-600 to-violet-600"
            subtitle={totals?.messagesMonth === undefined
              ? undefined
              : `${totals.messagesMonth.toLocaleString()} messages this month`}
          />
          <ModernStatCard
            title={t("dashboard.campaigns")}
            value={totals?.campaigns?.toLocaleString() ?? "—"}
            icon={<Megaphone className="h-6 w-6" />}
            gradient="from-indigo-600 to-violet-600"
          />
          <ModernStatCard
            title={t("dashboard.openConversations")}
            value={totals?.activeConversations?.toLocaleString() ?? "—"}
            icon={<MessageSquare className="h-6 w-6" />}
            gradient="from-indigo-600 to-violet-600"
            subtitle={totals?.leads === undefined
              ? undefined
              : `${totals.leads.toLocaleString()} leads in pipeline`}
          />
          <ModernStatCard
            title={t("dashboard.aiSpend")}
            value={formatCurrencyFromCents(totals?.aiCostInCentsThisMonth)}
            icon={<Bot className="h-6 w-6" />}
            gradient="from-indigo-600 to-violet-600"
            subtitle={totals?.aiCostInCentsThisMonth === undefined ? undefined : "USD this month"}
          />
        </div>
      </section>

      <section className="mt-8" aria-labelledby="business-tools-heading">
        <h2 id="business-tools-heading" className="text-lg font-semibold text-slate-900">Workspace tools</h2>
        <p className="mt-1 text-sm text-slate-600">Manage your WhatsApp number, contacts and customer conversations.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <ModernActionCard
            title={whatsappSaved ? "WhatsApp Settings" : "Connect WhatsApp"}
            description={whatsappSaved ? "Review your saved number and Meta billing settings" : "Connect your number and manage Meta billing"}
            icon={<Smartphone className="h-6 w-6" />}
            href="/whatsapp-settings"
          />
          <ModernActionCard
            title="Add Contacts"
            description="Import or manually add new contacts"
            icon={<Users className="h-6 w-6" />}
            href="/dashboard/contacts"
          />
          <ModernActionCard
            title="Create Campaign"
            description="Create a broadcast with an approved template"
            icon={<Megaphone className="h-6 w-6" />}
            href="/dashboard/campaigns"
          />
          <ModernActionCard
            title="Chatbot Builder"
            description="Design automated conversation flows"
            icon={<Bot className="h-6 w-6" />}
            href="/flows"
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
          />
        </div>
      </section>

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
                  {quota.monthlySafetyCapEnabled && quota.monthlyQuota !== null
                    ? `/ ${quota.monthlyQuota.toLocaleString()} ${t("dashboard.thisMonth")}`
                    : t("dashboard.thisMonth")}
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

      {marketplace ? (
        <MarketplaceSummaryCard marketplace={marketplace} />
      ) : (
        <section className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-5">
          <div>
            <h2 className="font-semibold text-slate-950">Product marketplace</h2>
            <p className="mt-1 text-sm text-slate-600">Open the marketplace to check product access and add-ons.</p>
          </div>
          <a href="/dashboard/products" className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            View all products
          </a>
        </section>
      )}
    </>
  );
}

function BusinessActivationCard({
  onboarding,
  loading,
}: {
  onboarding: OnboardingSummary | null;
  loading: boolean;
}) {
  const nextStep = onboarding?.steps.find((step) => !step.done);
  const whatsappStep = onboarding?.steps.find((step) => step.key === "connect_whatsapp");
  const primaryHref = onboarding?.completed ? "/whatsapp-settings" : (nextStep?.ctaHref ?? "/onboarding");
  const primaryLabel = onboarding?.completed ? "Review WhatsApp settings" : (nextStep?.ctaLabel ?? "Open setup checklist");
  const completed = onboarding?.completedSteps ?? 0;
  const total = onboarding?.totalSteps ?? 0;
  const progress = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;

  return (
    <section aria-labelledby="business-setup-heading" className="overflow-hidden rounded-2xl border border-[#dedee8] bg-white shadow-sm">
      <div className="grid gap-5 bg-[#211d40] px-5 py-5 text-white sm:px-6 sm:py-6 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,.55fr)] lg:items-center">
        <div>
          <p className="nx-mono text-[10px] font-semibold text-[#c6c0ff]">WhatsApp setup</p>
          <h2 id="business-setup-heading" className="nx-display mt-2 text-xl text-white sm:text-2xl">
            {onboarding?.completed ? "Your setup checklist is complete" : (nextStep?.title ?? "Set up WhatsApp for your business")}
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#dedcf0]">
            {onboarding?.completed
              ? "Review your number registration and Meta billing before sending messages."
              : (nextStep?.description ?? "Use the setup checklist to prepare your number, contacts and first message.")}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <a
              href={primaryHref}
              className="inline-flex w-full items-center justify-center rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-[#292447] transition hover:bg-[#eeedff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#211d40] sm:w-auto"
            >
              {primaryLabel}
            </a>
            {primaryHref !== "/onboarding" && (
              <a href="/onboarding" className="text-sm font-medium text-[#e5e1ff] underline-offset-4 hover:underline">
                View full checklist
              </a>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-white/15 bg-white/5 p-4">
          {onboarding ? (
            <>
              <p className="text-xs font-medium text-[#dedcf0]">Checklist progress</p>
              <p className="mt-1 text-lg font-semibold">{completed} of {total} steps complete</p>
              {total > 0 && (
                <div
                  className="mt-3 h-2 overflow-hidden rounded-full bg-white/15"
                  role="progressbar"
                  aria-label="Workspace checklist"
                  aria-valuemin={0}
                  aria-valuemax={total}
                  aria-valuenow={Math.min(completed, total)}
                >
                  <div className="h-full rounded-full bg-[#a99fff]" style={{ width: `${progress}%` }} />
                </div>
              )}
              {whatsappStep && (
                <p className="mt-3 flex items-center gap-2 text-xs text-[#dedcf0]">
                  <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${whatsappStep.done ? "bg-emerald-300" : "bg-amber-300"}`} />
                  {whatsappStep.done ? "Number setup saved" : "WhatsApp number pending"}
                </p>
              )}
            </>
          ) : (
            <p role="status" className="text-sm text-[#dedcf0]">
              {loading ? "Checking setup progress…" : "Setup progress unavailable."}
            </p>
          )}
        </div>
      </div>
      {onboarding && !onboarding.completed && (
        <ol className="grid gap-2 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-4">
          {onboarding.steps.map((step, index) => (
            <li key={step.key} className="min-w-0">
              <a
                href={step.ctaHref}
                className={`flex h-full items-center gap-3 rounded-xl border px-3 py-3 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5c52d6] ${
                  step.done
                    ? "border-emerald-100 bg-emerald-50/70 text-emerald-900 hover:border-emerald-300"
                    : step.key === nextStep?.key
                      ? "border-[#ccc6ff] bg-[#f3f1ff] text-[#342a8c] hover:border-[#8a7be8]"
                      : "border-slate-200 bg-white text-slate-700 hover:border-[#c9c2f8]"
                }`}
              >
                <span aria-hidden="true" className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${step.done ? "bg-emerald-700 text-white" : "bg-[#eeedff] text-[#5147c3]"}`}>
                  {step.done ? "✓" : index + 1}
                </span>
                <span className="min-w-0">
                  <span className="block">{step.title}</span>
                  <span className="mt-0.5 block font-medium text-slate-600">
                    {step.done ? "Done" : step.key === nextStep?.key ? "Up next" : "To do"}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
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
