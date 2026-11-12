"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { AuthUserPublic } from "@nexaflow/shared";
import { showPlatformLink } from "../../src/lib/platformNavigation";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { HomeNumberHealth } from "../../src/components/HomeNumberHealth";
import { api, ApiClientError } from "../../src/lib/api";
import { useI18n } from "../../src/i18n/I18nProvider";
import {
  billingIntentHref,
  readBillingIntentFromWindow,
  type BillingIntent,
} from "../../src/lib/billingIntent";
import { PUBLIC_BRAND } from "../../src/lib/brand";
import { platformAppHref } from "../../src/lib/platformOrigins";
import { ModernActionCard } from "../../src/components/ui/ModernUI";
import {
  Users,
  Megaphone,
  MessageSquare,
  Bot,
  FileText,
  Building2,
  CreditCard,
  HeartPulse,
  LifeBuoy,
  Smartphone,
  ArrowUpRight,
  CheckCircle2,
  FileBarChart2,
  Plus,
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
  } | null;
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
  return (
    <Suspense fallback={<div className="p-10 text-sm text-slate-500">Loading…</div>}>
      <DashboardContent />
    </Suspense>
  );
}

function DashboardContent() {
  const { t } = useI18n();
  const { user, features, products, loading, signOut } = useAuth({ required: true });
  const params = useSearchParams();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [summaryFailed, setSummaryFailed] = useState(false);
  const [summaryRetry, setSummaryRetry] = useState(0);
  const [onboarding, setOnboarding] = useState<OnboardingSummary | null>(null);
  const [onboardingLoading, setOnboardingLoading] = useState(true);
  const [setupRetry, setSetupRetry] = useState(0);
  const [billingIntent, setBillingIntent] = useState<BillingIntent>({
    billing: false,
    plan: null,
  });

  useEffect(() => {
    setBillingIntent(readBillingIntentFromWindow());
  }, []);

  const userId = user?.id;
  const role = user?.role;
  useEffect(() => {
    if (!userId || (role !== "SUPER_ADMIN" && role !== "BUSINESS_ADMIN" && role !== "TEAM_LEAD")) return;
    const controller = new AbortController();
    setSummary(null);
    setSummaryFailed(false);
    void api.get<DashboardSummary>("/api/v1/analytics/summary", { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setSummary(data); })
      .catch(() => { if (!controller.signal.aborted) setSummaryFailed(true); });
    return () => controller.abort();
  }, [userId, role, summaryRetry]);

  useEffect(() => {
    if (!userId || role !== "BUSINESS_ADMIN") return;
    const controller = new AbortController();
    setOnboarding(null);
    setOnboardingLoading(true);
    void api.get<OnboardingSummary>("/api/v1/onboarding/status", { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setOnboarding(data); })
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setOnboardingLoading(false); });
    return () => controller.abort();
  }, [userId, role, setupRetry]);

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">{t("common.loading")}</div>;
  }

  const businessWorkspace = user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD";
  const canManageWorkspace = user.role === "BUSINESS_ADMIN";
  const nextStep = canManageWorkspace ? onboarding?.steps.find((step) => !step.done) : undefined;
  const numberId = canManageWorkspace ? params?.get("number")?.trim() || "" : "";

  return (
    <DashboardShell
      user={user}
      features={features}
      products={products}
      signOut={signOut}
    >
      {businessWorkspace ? (
        <BusinessDashboardHeader name={user.name.split(" ")[0]} needsSetup={Boolean(nextStep)} numberId={numberId} />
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
          {user.role === "SUPER_ADMIN" ? "Super Admin" : "Portal"}
        </div>
      </header>
      )}

      {billingIntent.billing && (canManageWorkspace || user.role === "WHITE_LABEL_ADMIN") && (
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

      {user.role === "SUPER_ADMIN" && (
        <SuperAdminCards summary={summary} platformRole={user.platformRole} />
      )}
      {businessWorkspace && (
        <BusinessCards
          summary={summary}
          canManageWorkspace={canManageWorkspace}
          onboarding={onboarding}
          onboardingLoading={onboardingLoading}
          nextStep={nextStep}
          summaryFailed={summaryFailed}
          userId={user.id}
          tenantId={user.tenantId}
          numberId={numberId}
          retrySummary={() => setSummaryRetry((value) => value + 1)}
          retrySetup={() => setSetupRetry((value) => value + 1)}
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

const platformActions = [
  { title: "Customers", description: "Manage business accounts and their access.", href: "/tenants", icon: Building2 },
  { title: "Partners", description: "Review agencies and their customer accounts.", href: "/partner-overview", icon: Users },
  { title: "WhatsApp setup", description: "Configure Meta onboarding and verify webhook readiness.", href: "/platform-settings", icon: Smartphone },
  { title: "Plans & billing", description: "Set software plans and manage subscriptions.", href: "/billing", icon: CreditCard },
  { title: "Customer support", description: "Respond to support tickets across accounts.", href: "/platform-support", icon: LifeBuoy },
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

function BusinessDashboardHeader({ name, needsSetup, numberId }: { name: string; needsSetup: boolean; numberId: string }) {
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
      <div className="flex flex-wrap items-center gap-3">
        <a
          href={platformAppHref(numberId ? `/inbox?${new URLSearchParams({ number: numberId })}` : "/inbox")}
          className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5c52d6] focus-visible:ring-offset-2 ${
            needsSetup ? "border border-slate-200 bg-white text-slate-800 hover:border-[#c6c2ef]" : "bg-[#5147c3] text-white hover:bg-[#40369e]"
          }`}
        >
          <MessageSquare aria-hidden="true" className="h-4 w-4" /> Open inbox
        </a>
      </div>
    </header>
  );
}

const dailyTools = [
  { title: "Templates", description: "Create and review approved messages", href: "/templates", icon: FileText },
  { title: "Contacts", description: "Add, import and organize your audience", href: "/dashboard/contacts", icon: Users },
  { title: "Campaigns", description: "Create and track broadcasts", href: "/dashboard/campaigns", icon: Megaphone },
  { title: "Chatbots", description: "Build automated conversations", href: "/flows", icon: Bot },
];

function BusinessCards({
  summary,
  canManageWorkspace,
  onboarding,
  onboardingLoading,
  nextStep,
  summaryFailed,
  userId,
  tenantId,
  numberId,
  retrySummary,
  retrySetup,
}: {
  summary: DashboardSummary | null;
  canManageWorkspace: boolean;
  onboarding: OnboardingSummary | null;
  onboardingLoading: boolean;
  nextStep?: OnboardingSummary["steps"][number];
  summaryFailed: boolean;
  userId: string;
  tenantId: string | null;
  numberId: string;
  retrySummary: () => void;
  retrySetup: () => void;
}) {
  const { t } = useI18n();
  const totals = summary?.totals;
  const quota = summary?.sendQuota;
  const plan = summary?.planQuotas;
  const activity = [
    { title: t("dashboard.openConversations"), value: totals?.activeConversations },
    { title: "Messages today", value: totals?.messagesToday },
    { title: "Messages this month", value: totals?.messagesMonth },
    { title: t("dashboard.contacts"), value: totals?.contacts },
  ];
  return (
    <>
      {canManageWorkspace && <BusinessActivationCard onboarding={onboarding} loading={onboardingLoading} nextStep={nextStep} onRetry={retrySetup} />}

      {canManageWorkspace && numberId && <HomeNumberHealth key={numberId} numberId={numberId} />}

      <HomeWorkspaceAnalytics userId={userId} tenantId={tenantId} numberId={numberId} />

      <section className="mt-7" aria-labelledby="business-activity-heading" aria-busy={!summary && !summaryFailed}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="business-activity-heading" className="text-lg font-semibold text-slate-900">Workspace activity</h2>
            <p className="text-sm text-slate-600">A snapshot across this workspace.</p>
          </div>
          <a href="/reports/overview" className="inline-flex items-center gap-1.5 rounded-lg px-1 py-2 text-sm font-semibold text-[#5147c3] hover:underline">
            <FileBarChart2 aria-hidden="true" className="h-4 w-4" /> Open reports
          </a>
        </div>
        {summaryFailed ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
            <span role="status">Workspace activity could not be loaded.</span>
            <button type="button" onClick={retrySummary} className="font-semibold text-[#5147c3] hover:underline">Retry activity</button>
          </div>
        ) : (
          <dl className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
            {activity.map(({ title, value }) => (
              <div key={title} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
                <dt className="text-xs font-medium text-slate-600">{title}</dt>
                <dd className="mt-1 break-words text-xl font-semibold tabular-nums text-slate-900 sm:text-2xl">{value?.toLocaleString() ?? "—"}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section className="mt-7" aria-labelledby="business-tools-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="business-tools-heading" className="text-lg font-semibold text-slate-900">Daily tools</h2>
          <a href="/dashboard/analytics" className="rounded-lg px-1 py-2 text-sm font-semibold text-[#5147c3] hover:underline">View analytics</a>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          {dailyTools.map(({ title, description, href, icon: Icon }) => (
            <a key={href} href={href} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-2.5 transition hover:border-[#c6c2ef] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5c52d6] sm:p-3">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#eeedff] text-[#5147c3]">
                <Icon aria-hidden="true" className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900">{title}</span>
                <span className="hidden text-xs leading-relaxed text-slate-600 sm:block">{description}</span>
              </span>
            </a>
          ))}
        </div>
      </section>

      {(quota || plan) && (
        <details className="mt-7 rounded-xl border border-slate-200 bg-white px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold text-slate-900">Plan usage and sending limits</summary>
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
            </section>
          )}
        </details>
      )}

      <nav aria-label="Account resources" className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-slate-600">
        {canManageWorkspace && <a href="/dashboard/billing" className="hover:text-[#5147c3] hover:underline">Subscription</a>}
        <a href="/dashboard/products" className="hover:text-[#5147c3] hover:underline">Product marketplace</a>
      </nav>
    </>
  );
}

interface HomeDay {
  day: string;
  sent: number;
  delivered: number;
  read: number;
  received: number;
}

interface HomeAnalytics {
  scope: { numberId: string; label: string | null; phone: string | null } | null;
  period: { from: string; through: string; timeZone: "UTC" };
  days: HomeDay[];
  totals: Omit<HomeDay, "day">;
  conversations: {
    open: number; unassigned: number; started: number; closed: number; medianFirstResponseSeconds: number | null;
  };
  recentCampaigns: Array<{
    id: string; name: string; status: string; createdAt: string; sentCount: number; deliveredCount: number; readCount: number;
  }> | null;
}

const homeDateFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const formatHomeDate = (value: string) => homeDateFormat.format(new Date(value));
const formatHomeRate = (total: number, sent: number) => sent > 0 ? `${(total / sent * 100).toFixed(1)}%` : "—";
const HOME_CHART_SERIES = [
  { key: "sent", label: "Sent", color: "bg-[#5147c3]" },
  { key: "delivered", label: "Delivered", color: "bg-[#159669]" },
  { key: "read", label: "Read", color: "bg-[#2885b5]" },
] as const;

function formatFirstReply(seconds: number | null) {
  if (seconds === null) return "—";
  const rounded = Math.round(seconds);
  return rounded < 60 ? `${rounded}s` : `${Math.floor(rounded / 60)}m ${rounded % 60}s`;
}

function HomeWorkspaceAnalytics({ userId, tenantId, numberId }: { userId: string; tenantId: string | null; numberId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data: HomeAnalytics } | { key: string; error: string } | null>(null);
  const key = JSON.stringify([userId, tenantId, numberId, attempt]);
  const report = result?.key === key ? result : null;

  useEffect(() => {
    if (!tenantId) return;
    const controller = new AbortController();
    const query = numberId ? `?${new URLSearchParams({ wabaNumberId: numberId })}` : "";
    void api.get<HomeAnalytics>(`/api/v1/analytics/home${query}`, { signal: controller.signal, cache: "no-store" })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ key, error: error instanceof ApiClientError ? error.message : "WhatsApp activity could not be loaded." });
        }
      });
    return () => controller.abort();
  }, [key, numberId, tenantId]);

  if (!tenantId) return null;
  const data = report && "data" in report ? report.data : null;
  const error = report && "error" in report ? report.error : null;
  const scopeLabel = data?.scope
    ? [data.scope.label, data.scope.phone].filter(Boolean).join(" · ") || "Selected WhatsApp number"
    : numberId ? "Selected WhatsApp number" : "All WhatsApp numbers";

  return (
    <section aria-labelledby="home-whatsapp-heading" aria-busy={!report} className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="home-whatsapp-heading" className="text-lg font-semibold text-slate-950">WhatsApp activity</h2>
          <p className="mt-1 break-words text-sm text-slate-600">
            {scopeLabel} · Last 14 calendar days
            {data && ` · ${formatHomeDate(data.period.from)} – ${formatHomeDate(data.period.through)} (${data.period.timeZone})`}
          </p>
        </div>
        <Link href="/dashboard/analytics" className="rounded-lg px-1 py-2 text-sm font-semibold text-[#5147c3] hover:underline">Open analytics</Link>
      </div>
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <p role="alert" className="text-slate-700">{error}</p>
          <div className="flex flex-wrap gap-3">
            {numberId && <Link href="/dashboard" className="font-semibold text-[#5147c3] hover:underline">Show all numbers</Link>}
            <button type="button" onClick={() => setAttempt((value) => value + 1)} className="font-semibold text-[#5147c3] hover:underline">Retry WhatsApp activity</button>
          </div>
        </div>
      )}
      {!report && <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Loading WhatsApp activity…</p>}
      {data && (
        <>
          <dl className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
            {[
              ["Sent", data.totals.sent.toLocaleString(), "Outbound messages"],
              ["Delivery rate", formatHomeRate(data.totals.delivered, data.totals.sent), `${data.totals.delivered.toLocaleString()} delivered / sent`],
              ["Read rate", formatHomeRate(data.totals.read, data.totals.sent), `${data.totals.read.toLocaleString()} read / sent`],
              ["Median first reply", formatFirstReply(data.conversations.medianFirstResponseSeconds), "Includes automated replies"],
            ].map(([label, value, hint]) => (
              <div key={label} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
                <dt className="text-sm font-medium text-slate-600">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tabular-nums text-slate-950">{value}</dd>
                <dd className="mt-1 text-xs text-slate-600">{hint}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-slate-600">
            Delivery and read rates use messages sent in this period. Open counts exclude chats snoozed until later.
            {data.scope && " Campaign sends count under All WhatsApp numbers."}
          </p>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <HomeMessageChart days={data.days} />
            <section aria-labelledby="home-conversations-heading" className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 id="home-conversations-heading" className="font-semibold text-slate-950">Conversations</h3>
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-4">
                {[
                  ["Open now", data.conversations.open],
                  ["Unassigned now", data.conversations.unassigned],
                  ["Started", data.conversations.started],
                  ["Closed chats", data.conversations.closed],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-slate-600">{label}</dt>
                    <dd className="mt-1 text-xl font-semibold tabular-nums text-slate-950">{value.toLocaleString()}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-xs leading-5 text-slate-600">Closed chats are currently closed conversations updated in this period.</p>
            </section>
          </div>
          {data.recentCampaigns && <HomeCampaigns campaigns={data.recentCampaigns} />}
        </>
      )}
    </section>
  );
}

function HomeMessageChart({ days }: { days: HomeDay[] }) {
  const maxVolume = Math.max(0, ...days.map(({ sent, delivered, read }) => Math.max(sent, delivered, read)));
  return (
    <section aria-labelledby="home-message-chart-heading" className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="home-message-chart-heading" className="font-semibold text-slate-950">Messages per day</h3>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
          {HOME_CHART_SERIES.map(({ key, label, color }) => (
            <span key={key} className="inline-flex items-center gap-1"><span aria-hidden="true" className={`h-2 w-2 rounded-sm ${color}`} /> {label}</span>
          ))}
        </div>
      </div>
      {maxVolume === 0 ? <p className="py-10 text-center text-sm text-slate-600">No sending activity in this period.</p> : (
        <>
          <div aria-hidden="true" className="mt-4 grid h-24 grid-cols-[repeat(14,minmax(0,1fr))] gap-1 border-b border-slate-200 sm:gap-2">
            {days.map((row) => (
              <div key={row.day} className="flex min-w-0 items-end gap-px" title={`${formatHomeDate(row.day)} · ${row.sent} sent · ${row.delivered} delivered · ${row.read} read`}>
                {HOME_CHART_SERIES.map(({ key, color }) => (
                  <span key={key} className={`min-w-0 flex-1 rounded-t-sm ${color}`} style={{ height: `${row[key] / maxVolume * 100}%` }} />
                ))}
              </div>
            ))}
          </div>
          <div aria-hidden="true" className="mt-2 flex justify-between text-xs text-slate-600">
            <span>{formatHomeDate(days[0].day)}</span>
            <span>{formatHomeDate(days[days.length - 1].day)}</span>
          </div>
        </>
      )}
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-semibold text-[#5147c3]">View daily values</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <caption className="sr-only">Daily WhatsApp activity</caption>
            <thead><tr className="border-b border-slate-200"><th scope="col" className="py-2">Date (UTC)</th><th scope="col">Sent</th><th scope="col">Received</th><th scope="col">Delivered</th><th scope="col">Read</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {days.map((day) => (
                <tr key={day.day}><th scope="row" className="whitespace-nowrap py-2 font-medium">{formatHomeDate(day.day)}</th><td>{day.sent}</td><td>{day.received}</td><td>{day.delivered}</td><td>{day.read}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function HomeCampaigns({ campaigns }: { campaigns: NonNullable<HomeAnalytics["recentCampaigns"]> }) {
  return (
    <section aria-labelledby="home-campaigns-heading" className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="home-campaigns-heading" className="font-semibold text-slate-950">Recent campaigns</h3>
          <p className="mt-1 text-xs text-slate-600">Latest five across this workspace.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm font-semibold text-[#5147c3]">
          <Link href="/dashboard/campaigns" className="hover:underline">All campaigns</Link>
          <Link href="/broadcast/create" className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-[#eeedff] px-3 hover:bg-[#e4e0fb]">
            <Plus aria-hidden="true" className="h-4 w-4" /> New campaign
          </Link>
        </div>
      </div>
      {campaigns.length === 0 ? <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">No campaigns have been created yet.</p> : (
        <ul className="mt-3 divide-y divide-slate-100">
          {campaigns.map((campaign) => (
            <li key={campaign.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
              <Link href={`/campaigns/${encodeURIComponent(campaign.id)}/report`} className="min-w-0 break-words text-sm font-semibold text-slate-950 hover:text-[#5147c3] hover:underline">
                {campaign.name}
              </Link>
              <p className="text-xs text-slate-600">
                <span className="capitalize">{campaign.status.toLowerCase().replace(/_/g, " ")}</span> · {formatHomeDate(campaign.createdAt)} · {campaign.sentCount} sent · {campaign.deliveredCount} delivered · {campaign.readCount} read
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function BusinessActivationCard({
  onboarding,
  loading,
  nextStep,
  onRetry,
}: {
  onboarding: OnboardingSummary | null;
  loading: boolean;
  nextStep?: OnboardingSummary["steps"][number];
  onRetry: () => void;
}) {
  if (!onboarding) {
    return (
      <section aria-label="WhatsApp setup" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
        <p role="status">{loading ? "Checking setup progress…" : "Setup progress could not be loaded."}</p>
        <div className="flex flex-wrap items-center gap-3">
          {!loading && <button type="button" onClick={onRetry} className="font-semibold text-[#5147c3] hover:underline">Retry setup status</button>}
          <a href="/onboarding" className="font-semibold text-slate-800 hover:underline">View checklist</a>
        </div>
      </section>
    );
  }

  const whatsappSaved = onboarding.steps.some((step) => step.key === "connect_whatsapp" && step.done);
  if (onboarding.completed) {
    return (
      <section aria-label="WhatsApp setup" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex min-w-0 items-center gap-3">
          <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-700" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Setup checklist complete</h2>
            <p className="text-sm text-slate-600">Review number health, registration and Meta billing in WhatsApp settings.</p>
          </div>
        </div>
        <a href="/whatsapp-settings" className="inline-flex min-h-10 items-center gap-1 rounded-lg px-1 text-sm font-semibold text-[#5147c3] hover:underline">
          WhatsApp settings <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
        </a>
      </section>
    );
  }

  return (
    <section aria-label="Getting started">
      <details open className="rounded-2xl border border-[#dedaf5] bg-[#f6f5ff]">
        <summary className="cursor-pointer rounded-2xl px-4 py-3 font-semibold text-[#332878] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5c52d6] sm:px-5">
          Getting started
          {onboarding.totalSteps > 0 && <span className="ml-2 text-xs font-medium text-slate-700">{onboarding.completedSteps} of {onboarding.totalSteps} steps complete</span>}
        </summary>
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#e4e0f7] px-4 py-4 sm:px-5">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white text-[#5147c3]">
              <Smartphone aria-hidden="true" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900">{nextStep?.title ?? "Review your setup"}</h2>
              <p className="mt-1 text-sm text-slate-700">{nextStep?.description ?? (whatsappSaved ? "Your number details are saved. Finish the remaining setup steps." : "Follow the checklist to set up your workspace.")}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a href="/onboarding" className="inline-flex min-h-10 items-center text-sm font-semibold text-slate-800 hover:underline">View checklist</a>
            {nextStep && nextStep.ctaHref !== "/onboarding" && (
              <a href={platformAppHref(nextStep.ctaHref)} className="inline-flex min-h-11 items-center rounded-xl bg-[#5147c3] px-4 text-sm font-semibold text-white hover:bg-[#40369e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5c52d6] focus-visible:ring-offset-2">
                {nextStep.ctaLabel}
              </a>
            )}
          </div>
        </div>
      </details>
    </section>
  );
}
