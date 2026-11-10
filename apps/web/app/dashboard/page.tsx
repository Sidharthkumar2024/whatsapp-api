"use client";

import { useEffect, useState } from "react";
import type { AuthUserPublic } from "@nexaflow/shared";
import { showPlatformLink } from "../../src/lib/platformNavigation";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api } from "../../src/lib/api";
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
  const { t } = useI18n();
  const { user, features, products, loading, signOut } = useAuth({ required: true });
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [onboarding, setOnboarding] = useState<OnboardingSummary | null>(null);
  const [onboardingLoading, setOnboardingLoading] = useState(true);
  const [billingIntent, setBillingIntent] = useState<BillingIntent>({
    billing: false,
    plan: null,
  });

  useEffect(() => {
    setBillingIntent(readBillingIntentFromWindow());
  }, []);

  useEffect(() => {
    if (!user) return;
    if (user.role === "SUPER_ADMIN" || user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD") {
      api
        .get<DashboardSummary>("/api/v1/analytics/summary")
        .then(setSummary)
        .catch(() => setSummary(null));
    }
    if (user.role === "BUSINESS_ADMIN") {
      // Onboarding banner — fetch the same status the /onboarding page
      // uses, just trimmed for the dashboard's needs.
      api
        .get<OnboardingSummary>("/api/v1/onboarding/status")
        .then(setOnboarding)
        .catch(() => setOnboarding(null))
        .finally(() => setOnboardingLoading(false));
    }
  }, [user]);

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">{t("common.loading")}</div>;
  }

  const businessWorkspace = user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD";
  const canManageWorkspace = user.role === "BUSINESS_ADMIN";
  const nextStep = canManageWorkspace ? onboarding?.steps.find((step) => !step.done) : undefined;

  return (
    <DashboardShell
      user={user}
      features={features}
      products={products}
      signOut={signOut}
    >
      {businessWorkspace ? (
        <BusinessDashboardHeader name={user.name.split(" ")[0]} nextStep={nextStep} />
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

function BusinessDashboardHeader({ name, nextStep }: { name: string; nextStep?: OnboardingSummary["steps"][number] }) {
  const { t } = useI18n();
  const nextHref = nextStep?.ctaHref ?? "/inbox";
  const nextIsInbox = nextHref === "/inbox" || nextHref === "/dashboard/inbox";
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
        {!nextIsInbox && (
          <a href={platformAppHref("/inbox")} className="rounded-lg px-2 py-2 text-sm font-semibold text-[#5147c3] hover:underline">
            Open inbox
          </a>
        )}
        <a
          href={platformAppHref(nextHref)}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#5147c3] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#40369e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5c52d6] focus-visible:ring-offset-2"
        >
          {nextIsInbox && <MessageSquare aria-hidden="true" className="h-4 w-4" />}
          {nextStep?.ctaLabel ?? "Open inbox"}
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
}: {
  summary: DashboardSummary | null;
  canManageWorkspace: boolean;
  onboarding: OnboardingSummary | null;
  onboardingLoading: boolean;
  nextStep?: OnboardingSummary["steps"][number];
}) {
  const { t } = useI18n();
  const totals = summary?.totals;
  const quota = summary?.sendQuota;
  const plan = summary?.planQuotas;
  const activity = [
    { title: t("dashboard.openConversations"), value: totals?.activeConversations },
    { title: "Messages this month", value: totals?.messagesMonth },
    { title: t("dashboard.contacts"), value: totals?.contacts },
  ];
  return (
    <>
      {canManageWorkspace && <BusinessActivationCard onboarding={onboarding} loading={onboardingLoading} nextStep={nextStep} />}

      <section className="mt-7" aria-labelledby="business-tools-heading">
        <h2 id="business-tools-heading" className="text-lg font-semibold text-slate-900">Daily tools</h2>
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

      <section className="mt-7" aria-labelledby="business-activity-heading">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="business-activity-heading" className="text-lg font-semibold text-slate-900">Account activity</h2>
          <a href="/dashboard/analytics" className="text-sm font-semibold text-[#5147c3] hover:underline">View analytics</a>
        </div>
        <dl className="grid grid-cols-3 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {activity.map(({ title, value }) => (
            <div key={title} className="min-w-0 p-3 sm:p-4">
              <dt className="text-xs font-medium text-slate-600">{title}</dt>
              <dd className="mt-1 break-words text-xl font-semibold text-slate-900 sm:text-2xl">{value?.toLocaleString() ?? "—"}</dd>
            </div>
          ))}
        </dl>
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

function BusinessActivationCard({
  onboarding,
  loading,
  nextStep,
}: {
  onboarding: OnboardingSummary | null;
  loading: boolean;
  nextStep?: OnboardingSummary["steps"][number];
}) {
  const whatsappSaved = onboarding?.steps.find((step) => step.key === "connect_whatsapp")?.done;
  const heading = nextStep?.title ?? (onboarding?.completed ? "Setup checklist complete" : "WhatsApp setup");
  return (
    <section aria-labelledby="business-setup-heading" className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#dedee8] bg-white px-4 py-4 sm:px-5">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-[#eeedff] text-[#5147c3]">
          <Smartphone aria-hidden="true" className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 id="business-setup-heading" className="text-base font-semibold text-slate-900">{heading}</h2>
          {onboarding ? (
            <>
              <p className="mt-1 text-sm text-slate-600">
                {nextStep?.description ?? (whatsappSaved ? "Number setup saved. Check registration and Meta billing in WhatsApp settings." : "Review your setup checklist.")}
              </p>
              {!onboarding.completed && (
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium">
                  {onboarding.totalSteps > 0 && (
                    <span className="text-[#5147c3]">{onboarding.completedSteps} of {onboarding.totalSteps} steps complete</span>
                  )}
                  {typeof whatsappSaved === "boolean" && (
                    <span className={whatsappSaved ? "text-emerald-800" : "text-amber-800"}>
                      {whatsappSaved ? "Number setup saved" : "Number setup pending"}
                    </span>
                  )}
                </div>
              )}
            </>
          ) : (
            <p role="status" className="mt-1 text-sm text-slate-600">
              {loading ? "Checking setup progress…" : "Setup progress unavailable."}
            </p>
          )}
        </div>
      </div>
      <a
        href={onboarding?.completed ? "/whatsapp-settings" : "/onboarding"}
        className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-800 hover:border-[#c6c2ef] hover:text-[#5147c3]"
      >
        {onboarding?.completed ? "WhatsApp settings" : "View checklist"}
      </a>
    </section>
  );
}
