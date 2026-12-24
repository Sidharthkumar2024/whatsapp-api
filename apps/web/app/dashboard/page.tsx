"use client";

import { Suspense, useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { AuthUserPublic } from "@nexaflow/shared";
import { showPlatformLink } from "../../src/lib/platformNavigation";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { HomeNumberHealth, useHomeNumbers } from "../../src/components/HomeNumberHealth";
import { HomeWhatsAppConnect } from "../../src/components/HomeWhatsAppConnect";
import { api, ApiClientError } from "../../src/lib/api";
import { useI18n } from "../../src/i18n/I18nProvider";
import {
  billingIntentHref,
  readBillingIntentFromWindow,
  type BillingIntent,
} from "../../src/lib/billingIntent";
import { PUBLIC_BRAND } from "../../src/lib/brand";
import { platformAppHref } from "../../src/lib/platformOrigins";
import { HomeAssistant, HomeNumberLink, HomeShortcuts, HomeWalletPlan } from "../../src/components/HomeSide";
import { HomeUpcomingBookings } from "../../src/components/HomeUpcomingBookings";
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
  RefreshCw,
  Workflow,
  Smartphone,
  ArrowRight,
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  FileBarChart2,
  MailOpen,
  Plus,
  Send,
  Timer,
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
    <Suspense fallback={<PortalLoading />}>
      <DashboardContent />
    </Suspense>
  );
}

function DashboardContent() {
  const { t } = useI18n();
  const { user, features, products, loading, signOut } = useAuth({ required: true });
  const params = useSearchParams();
  const router = useRouter();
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

  // Partners have their own home. A chosen plan still shows here first.
  const toPartnerHome = role === "WHITE_LABEL_ADMIN" && !billingIntent.billing;
  useEffect(() => {
    if (toPartnerHome && !readBillingIntentFromWindow().billing) router.replace("/partner/dashboard");
  }, [toPartnerHome, router]);

  if (loading || !user || toPartnerHome) {
    return <PortalLoading />;
  }

  const businessWorkspace = user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD";
  const canManageWorkspace = user.role === "BUSINESS_ADMIN";
  const numberId = canManageWorkspace ? params?.get("number")?.trim() || "" : "";

  return (
    <DashboardShell
      user={user}
      features={features}
      products={products}
      signOut={signOut}
    >
      {!businessWorkspace && (
        <header className={`mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 sm:flex-row sm:items-center sm:p-6 ${user.role === "SUPER_ADMIN" ? "nx-sa-welcome" : ""}`}>
          <div className={user.role === "SUPER_ADMIN" ? "nx-sa-heading-copy" : undefined}>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--ag-green-strong)]">
              {user.role === "SUPER_ADMIN" ? PUBLIC_BRAND : "WhatsApp customer operations"}
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)] sm:text-3xl">
              {t("dashboard.welcome", { name: user.name.split(" ")[0] })}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">
              {user.role === "SUPER_ADMIN"
                ? t("dashboard.subtitleSuperAdmin")
                : t("dashboard.subtitleBusiness")}
            </p>
          </div>
          <div className={`inline-flex w-fit items-center gap-2 rounded-lg border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] px-3 py-2 text-xs font-semibold text-[var(--ag-green-strong)] ${user.role === "SUPER_ADMIN" ? "nx-sa-role" : ""}`}>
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
        <SuperAdminCards summary={summary} platformRole={user.platformRole} failed={summaryFailed} onRetry={() => setSummaryRetry((value) => value + 1)} />
      )}
      {businessWorkspace && (
        <BusinessCards
          name={user.name.trim().split(/\s+/)[0]}
          summary={summary}
          canManageWorkspace={canManageWorkspace}
          onboarding={onboarding}
          onboardingLoading={onboardingLoading}
          summaryFailed={summaryFailed}
          userId={user.id}
          tenantId={user.tenantId}
          features={features}
          products={products}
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
    <div className="nx-sa-stat">
      <div className="nx-sa-stat-label">{label}</div>
      <div className="nx-sa-stat-value">{value}</div>
      {hint && <div className="nx-sa-stat-hint">{hint}</div>}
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
  { title: "Payment gateways", description: "Manage checkout settings and payment activity.", href: "/payments", icon: CreditCard },
  { title: "Plans & billing", description: "Set software plans and manage subscriptions.", href: "/billing", icon: CreditCard },
  { title: "Customer support", description: "Respond to support tickets across accounts.", href: "/platform-support", icon: LifeBuoy },
  { title: "Platform health", description: "Check service availability and job queues.", href: "/platform-health", icon: HeartPulse },
  { title: "Partner health", description: "Review domain, email and billing status across partner accounts.", href: "/partner-health", icon: HeartPulse },
  { title: "Backup & releases", description: "Review backup status, release history and operational controls.", href: "/platform-operations", icon: Workflow },
] as const;

function PlatformAction({ icon: Icon, href, title, description }: (typeof platformActions)[number]) {
  return (
    <Link href={href} className="nx-sa-action">
      <span className="nx-sa-action-icon"><Icon aria-hidden="true" size={19} /></span>
      <span className="nx-sa-action-copy">
        <span className="nx-sa-action-title">{title}</span>
        <span className="nx-sa-action-description">{description}</span>
      </span>
      <ArrowRight aria-hidden="true" size={16} className="nx-sa-action-arrow" />
    </Link>
  );
}

const WORK_LABELS: Record<string, [string, string]> = {
  tickets: ["Support tickets without an answer", "Reply"],
  planRequests: ["Customers asking for a plan", "Activate"],
  recharges: ["Wallet recharges to approve", "Review"],
  tokens: ["WhatsApp connections about to expire", "Open customers"],
  domains: ["Custom domains with a problem", "Fix"],
  applications: ["Partner applications", "Review"],
  trials: ["Trials ending within 3 days", "Follow up"],
  renewals: ["Plans ending within 7 days", "Renew"],
  migrations: ["Number migrations in progress", "Continue"],
};

/** Everything waiting for a person, collected from the whole platform. */
function AdminWorkQueue({ platformRole }: { platformRole: AuthUserPublic["platformRole"] }) {
  const [items, setItems] = useState<Array<{ key: string; count: number; examples: string[]; href: string; urgent: boolean }> | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    api.get<{ items: NonNullable<typeof items> }>("/api/v1/admin/work-queue")
      .then((data) => { if (alive) { setItems(data.items); setFailed(false); } })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [attempt]);
  const visible = items?.filter((item) => WORK_LABELS[item.key] && showPlatformLink(platformRole, item.href));
  return (
    <section aria-labelledby="work-queue-heading" className="nx-surface mt-4 overflow-hidden">
      <h2 id="work-queue-heading" className="border-b border-[var(--nx-border)] px-4 py-3 text-base font-semibold text-[var(--nx-text)] sm:px-5">Waiting for you</h2>
      {failed ? <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm sm:px-5"><p role="status">This list could not be loaded.</p><button type="button" className="nx-workspace-button min-h-10 px-4" onClick={() => setAttempt((value) => value + 1)}>Load the list again</button></div>
        : !visible ? <p role="status" className="p-4 text-sm text-[var(--nx-muted)] sm:px-5">Checking the platform…</p>
        : !visible.length ? <p className="p-4 text-sm text-[var(--nx-muted)] sm:px-5">Nothing is waiting. You are up to date.</p>
        : <ul className="divide-y divide-[var(--nx-border)]">{visible.map((item) => (
          <li key={item.key}><Link href={item.href} className="flex min-h-14 items-center gap-4 px-4 py-3 hover:bg-[var(--nx-surface-raised)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--nx-focus-ring)] sm:px-5">
            <span className={`grid h-8 min-w-8 shrink-0 place-items-center rounded-lg px-2 text-sm font-semibold tabular-nums ${item.urgent ? "bg-[#126641] text-white" : "bg-[var(--nx-surface-raised)] text-[var(--nx-text)]"}`}>{item.count}</span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-[var(--nx-text)]">{WORK_LABELS[item.key][0]}</span><span className="block truncate text-xs text-[var(--nx-muted)]">{item.examples.filter(Boolean).join(", ")}</span></span>
            <span className="shrink-0 text-sm font-medium text-[var(--ag-green-strong)]">{WORK_LABELS[item.key][1]}</span>
          </Link></li>))}</ul>}
    </section>
  );
}

function SuperAdminCards({
  summary,
  platformRole,
  failed,
  onRetry,
}: {
  summary: DashboardSummary | null;
  platformRole: AuthUserPublic["platformRole"];
  failed: boolean;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const totals = summary?.scope === "platform" ? summary.totals : undefined;
  const invalidScope = summary !== null && summary.scope !== "platform";
  const actions = platformActions.filter(({ href }) => showPlatformLink(platformRole, href));
  const workflows = actions.filter(({ href }) => ["/tenants", "/partner-overview", "/platform-settings", "/billing"].includes(href));
  const operations = actions.filter(action => !workflows.includes(action));
  return (
    <>
      {failed || invalidScope ? (
        <div className="nx-sa-error nx-surface flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <p role="status">Platform activity could not be loaded.</p>
          <button type="button" className="nx-workspace-button min-h-9" onClick={onRetry}>Retry platform activity</button>
        </div>
      ) : <div aria-label="Platform activity" aria-busy={!summary} className="nx-sa-stats">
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
        <StatCard label="Active conversations" value={totals?.activeConversations?.toString() ?? "—"}
          hint={totals?.conversations === undefined ? undefined : `${totals.conversations} total`} />
        {showPlatformLink(platformRole, "/billing") && <StatCard
          label={t("dashboard.mrr")}
          value={formatCurrencyFromPaisa(totals?.mrrInPaisa)}
          hint={t("dashboard.fromActiveSubs")}
        />}
      </div>}
      <AdminWorkQueue platformRole={platformRole} />
      <div className="nx-sa-layout" data-layout={workflows.length > 0 && operations.length > 0 ? "split" : "single"}>
        {workflows.length > 0 && <section aria-labelledby="platform-actions-heading" className="nx-sa-panel">
          <h2 id="platform-actions-heading" className="nx-sa-section-title">Manage the platform</h2>
          <div className="nx-sa-action-list">
            {workflows.map(action => (
              <PlatformAction key={action.href} {...action} />
            ))}
          </div>
        </section>}
        {operations.length > 0 && <aside aria-labelledby="platform-operations-heading" className="nx-sa-panel">
          <h2 id="platform-operations-heading" className="nx-sa-section-title">Operations</h2>
          <div className="nx-sa-action-list">
            {operations.map(action => (
              <PlatformAction key={action.href} {...action} />
            ))}
          </div>
        </aside>}
      </div>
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

function BusinessDashboardHeader({ name, numberId, analyticsHref, campaignsEnabled }: {
  name: string;
  numberId: string;
  analyticsHref: string | null;
  campaignsEnabled: boolean;
}) {
  const { t } = useI18n();
  const [hour, setHour] = useState<number | null>(null);
  useEffect(() => {
    const updateHour = () => setHour(new Date().getHours());
    updateHour();
    const timer = window.setInterval(updateHour, 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const greeting = hour === null ? "welcome" : hour < 5 ? "goodNight" : hour < 12 ? "goodMorning"
    : hour < 17 ? "goodAfternoon" : hour < 21 ? "goodEvening" : "goodNight";
  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 sm:p-6">
      <div>
        <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--ag-green-strong)]">Business account</p>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)] sm:text-3xl">
          {t(`dashboard.${greeting}`, { name })}
        </h1>
        <p className="mt-2 text-sm text-[var(--nx-muted)]">Your conversations, team and business activity at a glance.</p>
      </div>
      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
        {analyticsHref && <Link href={analyticsHref} className="nx-workspace-button min-h-10 flex-1 whitespace-nowrap px-3 sm:flex-none">Open analytics</Link>}
        <a
          href={platformAppHref(numberId ? `/inbox?${new URLSearchParams({ number: numberId })}` : "/inbox")}
          className={`nx-workspace-button min-h-10 flex-1 whitespace-nowrap px-3 sm:flex-none${campaignsEnabled ? "" : " nx-workspace-button-primary"}`}
        >
          <MessageSquare aria-hidden="true" className="h-4 w-4" /> Open inbox
        </a>
        {campaignsEnabled && <Link href="/broadcast/create" className="nx-workspace-button nx-workspace-button-primary min-h-10 flex-1 whitespace-nowrap px-3 sm:flex-none">
          <Plus aria-hidden="true" className="h-4 w-4" /> New campaign
        </Link>}
      </div>
    </header>
  );
}

const dailyTools = [
  { title: "Templates", description: "Review and manage WhatsApp templates", href: "/templates", icon: FileText, product: "templates" },
  { title: "Contacts", description: "Add, import and organize your audience", href: "/dashboard/contacts", icon: Users, product: "contacts" },
  { title: "Campaigns", description: "Create and track broadcasts", href: "/dashboard/campaigns", icon: Megaphone, product: "campaigns", feature: "campaigns" },
  { title: "Chatbots", description: "Manage automated conversations", href: "/chatbot", icon: Bot, product: "chatbot_builder", feature: "flows" },
] as const;

function BusinessCards({
  name,
  summary,
  canManageWorkspace,
  onboarding,
  onboardingLoading,
  summaryFailed,
  userId,
  tenantId,
  features,
  products,
  numberId,
  retrySummary,
  retrySetup,
}: {
  name: string;
  summary: DashboardSummary | null;
  canManageWorkspace: boolean;
  onboarding: OnboardingSummary | null;
  onboardingLoading: boolean;
  summaryFailed: boolean;
  userId: string;
  tenantId: string | null;
  features: Record<string, boolean> | null;
  products: Record<string, boolean> | null;
  numberId: string;
  retrySummary: () => void;
  retrySetup: () => void;
}) {
  const { t } = useI18n();
  const totals = summary?.totals;
  const quota = summary?.sendQuota;
  const plan = summary?.planQuotas;
  const { numbers, capacity } = useHomeNumbers(tenantId, canManageWorkspace);
  const selectedNumber = numbers?.find((number) => number.id === numberId);
  const analyticsHref = products?.analytics === false ? null : numberId
    ? `/dashboard/analytics?${new URLSearchParams({ number: numberId })}` : "/dashboard/analytics";
  const { report, localPreview: previewWorkspace, retry: retryHomeActivity } = useHomeActivity(userId, tenantId, numberId);
  const campaignsEnabled = !!(report && "data" in report && report.data.recentCampaigns)
    && products?.campaigns !== false && features?.campaigns !== false;
  const availableTools = dailyTools.filter((tool) =>
    products?.[tool.product] !== false && (!("feature" in tool) || features?.[tool.feature] !== false),
  );
  const primaryConfigured = onboarding?.steps.find((step) => step.key === "connect_whatsapp")?.done;
  const activeNumbers = numbers?.filter((number) => number.status === "ACTIVE");
  const connectedNumbers = activeNumbers?.filter((number) => number.hasOwnToken || primaryConfigured);
  const primaryNumber = connectedNumbers?.find((number) => number.isPrimary);
  const connectedNumber = connectedNumbers?.find((number) => number.id === numberId) ?? primaryNumber ?? connectedNumbers?.[0];
  const workspaceConnected = Boolean(connectedNumber || (numbers === null && primaryConfigured));
  const localPreview = !workspaceConnected && previewWorkspace;
  const healthNumber = numberId ? selectedNumber : connectedNumber;
  const savedActiveNumber = !workspaceConnected && activeNumbers?.length ? activeNumbers[0] : null;
  const showConnect = !localPreview && !workspaceConnected && !savedActiveNumber && activeNumbers?.length === 0;
  const setup = canManageWorkspace && !localPreview && !savedActiveNumber && (!workspaceConnected || onboarding) ? (
    <BusinessActivationCard onboarding={onboarding} loading={onboardingLoading} onRetry={retrySetup} connectionStatus={workspaceConnected ? "connected" : showConnect ? "disconnected" : "unknown"} />
  ) : null;
  const attentionNumber = !numberId
    ? connectedNumbers?.find((number) => number.qualityRating === "RED" || number.qualityRating === "YELLOW")
    : undefined;
  const activity = [
    { title: t("dashboard.openConversations"), value: totals?.activeConversations },
    { title: "Messages today", value: totals?.messagesToday },
    { title: "Messages this month", value: totals?.messagesMonth },
    { title: t("dashboard.contacts"), value: totals?.contacts },
  ];
  return (
    <>
      <BusinessDashboardHeader name={name} numberId={numberId} analyticsHref={analyticsHref} campaignsEnabled={campaignsEnabled} />
      {localPreview && (
        <section aria-label="Local preview" className="nx-card mb-4 flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]"><Smartphone aria-hidden="true" className="size-5" /></span>
            <div>
              <h2 className="font-semibold text-[var(--nx-text)]">Local preview · Demo data</h2>
              <p className="mt-1 text-sm text-[var(--nx-muted)]">Sample business activity. Live WhatsApp delivery and Meta billing are unavailable for these sample numbers.</p>
            </div>
          </div>
          {canManageWorkspace && <Link href="/whatsapp-numbers" className="nx-workspace-button min-h-10">View sample numbers <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" /></Link>}
        </section>
      )}

      {attentionNumber && (
        <section aria-label="Number needs attention" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--nx-warning)] bg-[var(--nx-warning-soft)] p-4 text-[var(--nx-text)] sm:p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[var(--nx-warning)]" />
            <div>
              <h2 className="text-sm font-semibold">WhatsApp number needs attention</h2>
              <p className="mt-1 text-sm text-[var(--nx-muted)]">{attentionNumber.label || attentionNumber.displayPhoneNumber || "A connected number"} has a {attentionNumber.qualityRating === "RED" ? "low" : "medium"} quality rating.</p>
            </div>
          </div>
          <Link href={`/dashboard?${new URLSearchParams({ number: attentionNumber.id })}`} className="nx-workspace-button min-h-9">Review number</Link>
        </section>
      )}
      <div className={canManageWorkspace ? "grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_21rem] xl:grid-rows-[auto_1fr]" : undefined}>
      {canManageWorkspace && features?.aiStudio !== false && <div className="min-w-0 xl:col-start-1 xl:row-start-1"><HomeAssistant /></div>}
      {canManageWorkspace && <aside aria-label="Setup and account" className="grid min-w-0 gap-4 xl:col-start-2 xl:row-span-2 xl:row-start-1 [&>section]:mb-0">
      {canManageWorkspace && (workspaceConnected || showConnect) && (
        <section aria-labelledby="home-whatsapp-connection" className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 sm:p-5 ${workspaceConnected ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)]" : "nx-card"}`}>
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--nx-surface)] text-[var(--ag-green-strong)]">
              {workspaceConnected ? <CheckCircle2 aria-hidden="true" className="size-5" /> : <Smartphone aria-hidden="true" className="size-5" />}
            </span>
            <div className="min-w-0">
              <h2 id="home-whatsapp-connection" className="font-semibold text-[var(--nx-text)]">{workspaceConnected ? "WhatsApp Business connected" : "Connect WhatsApp Business"}</h2>
              <p className="mt-1 break-words text-sm text-[var(--nx-muted)]">
                {workspaceConnected ? [connectedNumber?.label, connectedNumber?.displayPhoneNumber].filter(Boolean).join(" · ") || "Manage your connection in WhatsApp settings."
                  : "Connect a WhatsApp number to use Inbox, templates and campaigns."}
              </p>
            </div>
          </div>
          {workspaceConnected ? <Link href="/whatsapp-numbers" className="nx-workspace-button min-h-10 rounded-xl">Manage numbers <ArrowRight aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" /></Link>
            : <HomeWhatsAppConnect key={`${tenantId}:${userId}`} scopeKey={`${tenantId}:${userId}`} />}
        </section>
      )}

      {canManageWorkspace && savedActiveNumber && !localPreview && (
        <section className="nx-card flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <h2 className="font-semibold">WhatsApp number saved</h2>
            <p className="text-sm text-[var(--nx-muted)]">Verify the Meta connection in WhatsApp Numbers.</p>
          </div>
          <Link href="/whatsapp-numbers" className="nx-workspace-button min-h-10">Manage numbers</Link>
        </section>
      )}
      {canManageWorkspace && healthNumber && !localPreview && (
        <HomeNumberHealth key={`number-health:${healthNumber.id}`} numberId={healthNumber.id} number={healthNumber} />
      )}

      {canManageWorkspace && workspaceConnected && (!numberId || selectedNumber?.isPrimary) && (
        <HomeMetaPaymentWarning key={`meta-payment:${primaryNumber?.id ?? "primary"}`} />
      )}
      {setup && <div>{setup}</div>}

      {workspaceConnected && connectedNumber?.displayPhoneNumber && !localPreview && <HomeNumberLink label={connectedNumber.label} phone={connectedNumber.displayPhoneNumber} />}
      {tenantId && <HomeWalletPlan tenantId={tenantId} />}
      <HomeShortcuts />
      </aside>}
      <div className="min-w-0 xl:col-start-1 [&>section:first-child]:mt-0">
      {tenantId && <HomeWorkspaceAnalytics report={report} retry={retryHomeActivity} numberId={numberId} campaignsEnabled={campaignsEnabled} />}

      <section className="mt-7" aria-labelledby="business-activity-heading" aria-busy={!summary && !summaryFailed}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="business-activity-heading" className="text-lg font-semibold text-[var(--nx-text)]">Business activity</h2>
            <p className="text-sm text-[var(--nx-muted)]">A snapshot across your business account.</p>
          </div>
          <Link href="/reports/overview" className="nx-workspace-button min-h-10">
            <FileBarChart2 aria-hidden="true" className="h-4 w-4" /> Open reports
          </Link>
        </div>
        {summaryFailed ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-sm text-[var(--nx-text)]">
            <span role="status">Business activity could not be loaded.</span>
            <button type="button" onClick={retrySummary} className="font-semibold text-[var(--ag-green-strong)] hover:underline">Retry activity</button>
          </div>
        ) : (
          <dl className="grid auto-rows-fr grid-cols-2 gap-3 xl:grid-cols-4">
            {activity.map(({ title, value }) => (
              <div key={title} className="nx-card min-w-0 p-3 sm:p-4">
                <dt className="text-xs font-medium text-slate-600">{title}</dt>
                <dd className="mt-1 break-words text-xl font-semibold tabular-nums text-slate-900 sm:text-2xl">{value?.toLocaleString() ?? "—"}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {availableTools.length > 0 && <section className="mt-7" aria-labelledby="business-tools-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="business-tools-heading" className="text-lg font-semibold text-slate-900">Daily tools</h2>
        </div>
        <div className="mt-3 grid auto-rows-fr grid-cols-2 gap-3">
          {availableTools.map(({ title, description, href, icon: Icon }) => (
            <Link key={href} href={href} className="nx-card flex min-h-14 min-w-0 items-center gap-3 rounded-xl p-3 text-left transition-colors hover:border-[var(--nx-border-strong)] hover:bg-[var(--nx-surface-raised)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-focus-ring)] sm:p-4">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]">
                <Icon aria-hidden="true" className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-900">{title}</span>
                <span className="hidden text-xs leading-relaxed text-slate-600 sm:block">{description}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>}

      {canManageWorkspace && (quota || plan || capacity) && (
        <section aria-labelledby="home-plan-heading" className="nx-card mt-7 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="home-plan-heading" className="font-semibold text-[var(--nx-text)]">Plan usage and sending limits</h2>
            <Link href="/dashboard/billing" className="nx-workspace-button min-h-9">Manage plan</Link>
          </div>
          {capacity && (capacity.limit !== null && capacity.limit > 0 ? (
            <div className="mt-4"><PlanQuotaBar label={localPreview ? "Sample WhatsApp numbers" : "WhatsApp numbers in use"} used={capacity.used} limit={capacity.limit} /></div>
          ) : (
            <p className="mt-3 text-sm text-[var(--nx-muted)]">{capacity.used.toLocaleString()}{capacity.limit === 0 ? " / 0" : ""} {localPreview ? "sample WhatsApp numbers" : "WhatsApp numbers in use"}</p>
          ))}
          {(quota || plan) && <div className={`mt-5 grid gap-3${quota && plan ? " lg:grid-cols-2" : ""}`}>
          {quota && (
            <section className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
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
            <section className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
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
          </div>}
        </section>
      )}
      </div>
      </div>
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
  localPreview?: boolean;
  scope: { numberId: string; label: string | null; phone: string | null } | null;
  period: { from: string; through: string; timeZone: "UTC" };
  days: HomeDay[];
  totals: Omit<HomeDay, "day">;
  conversations: {
    open: number; unassigned: number; started: number; closed: number; medianFirstHumanReplySeconds?: number | null;
    firstHumanReplySamples?: number;
  };
  recentCampaigns: Array<{
    id: string; name: string; status: string; createdAt: string; sentCount: number; deliveredCount: number; readCount: number; totalContacts?: number;
  }> | null;
}

const homeDateFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const formatHomeDate = (value: string) => homeDateFormat.format(new Date(value));
const formatHomeRate = (total: number, sent: number) => sent > 0 ? `${(total / sent * 100).toFixed(1)}%` : "—";
const HOME_CHART_SERIES = [
  { key: "sent", label: "Sent", color: "#259970" },
  { key: "delivered", label: "Delivered", color: "#6180df" },
  { key: "read", label: "Read", color: "#c47c32" },
] as const;

function chartPoints(values: number[], width: number, height: number, max: number) {
  return values.map((value, index) => {
    const x = index / Math.max(1, values.length - 1) * width;
    const y = height - value / max * height;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}

function formatFirstReply(seconds: number | null) {
  if (seconds === null) return "—";
  const rounded = Math.round(seconds);
  if (rounded >= 3600) return `${Math.floor(rounded / 3600)}h ${Math.floor(rounded % 3600 / 60)}m`;
  return rounded < 60 ? `${rounded}s` : `${Math.floor(rounded / 60)}m ${rounded % 60}s`;
}

type HomeActivityResult = { key: string; data: HomeAnalytics } | { key: string; error: string };

function useHomeActivity(userId: string, tenantId: string | null, numberId: string) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<HomeActivityResult | null>(null);
  const [previewWorkspace, setPreviewWorkspace] = useState<{ userId: string; tenantId: string; enabled: boolean } | null>(null);
  const key = JSON.stringify([userId, tenantId, numberId, attempt]);
  const report = result?.key === key ? result : null;

  useEffect(() => {
    if (!tenantId) return;
    const controller = new AbortController();
    const query = numberId ? `?${new URLSearchParams({ wabaNumberId: numberId })}` : "";
    void api.get<HomeAnalytics>(`/api/v1/analytics/home${query}`, { signal: controller.signal, cache: "no-store" })
      .then((data) => {
        if (!controller.signal.aborted) {
          setResult({ key, data });
          setPreviewWorkspace({ userId, tenantId, enabled: data.localPreview === true });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ key, error: error instanceof ApiClientError ? error.message : "WhatsApp activity could not be loaded." });
        }
      });
    return () => controller.abort();
  }, [key, numberId, tenantId, userId]);

  return { report, localPreview: previewWorkspace?.userId === userId && previewWorkspace.tenantId === tenantId && previewWorkspace.enabled, retry: () => setAttempt((value) => value + 1) };
}

function HomeWorkspaceAnalytics({ report, retry, numberId, campaignsEnabled }: {
  report: HomeActivityResult | null;
  retry: () => void;
  numberId: string;
  campaignsEnabled: boolean;
}) {
  const data = report && "data" in report ? report.data : null;
  const error = report && "error" in report ? report.error : null;
  const today = data?.days.at(-1);
  const scopeLabel = data?.scope
    ? [data.scope.label, data.scope.phone].filter(Boolean).join(" · ") || "Selected WhatsApp number"
    : numberId ? "Selected WhatsApp number" : "All WhatsApp numbers";

  return (
    <section aria-labelledby="home-whatsapp-heading" aria-busy={!report} className="mt-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
        <h2 id="home-whatsapp-heading" className="text-lg font-semibold text-[var(--nx-text)]">WhatsApp activity</h2>
        <p className="mt-1 break-words text-sm text-[var(--nx-muted)]">
          {scopeLabel} · Last 14 calendar days
          {data && ` · ${formatHomeDate(data.period.from)} – ${formatHomeDate(data.period.through)} (${data.period.timeZone})`}
        </p>
        </div>
        <button type="button" aria-label="Refresh WhatsApp activity" onClick={retry} disabled={!report} className="nx-workspace-button min-h-10 gap-2 disabled:opacity-60">
          <RefreshCw aria-hidden="true" className={`size-4 ${!report ? "motion-safe:animate-spin" : ""}`} />
          {!report ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <p role="alert" className="text-slate-700">{error}</p>
          <div className="flex flex-wrap gap-3">
            {numberId && <Link href="/dashboard" className="font-semibold text-[#5147c3] hover:underline">Show all numbers</Link>}
            <button type="button" onClick={retry} className="nx-workspace-button min-h-10">Retry WhatsApp activity</button>
          </div>
        </div>
      )}
      {!report && <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">Loading WhatsApp activity…</p>}
      {data && (
        <>
          <dl className="grid auto-rows-fr grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              { label: "Messages sent", value: data.totals.sent.toLocaleString(), hint: `${(today?.sent ?? 0).toLocaleString()} sent today`, Icon: Send, series: HOME_CHART_SERIES[0] },
              { label: "Delivery rate", value: formatHomeRate(data.totals.delivered, data.totals.sent), hint: `${(today?.delivered ?? 0).toLocaleString()} delivered today`, Icon: CheckCheck, series: HOME_CHART_SERIES[1] },
              { label: "Read rate", value: formatHomeRate(data.totals.read, data.totals.sent), hint: `${(today?.read ?? 0).toLocaleString()} read today`, Icon: MailOpen, series: HOME_CHART_SERIES[2] },
              { label: "Median first human reply", value: formatFirstReply(data.conversations.medianFirstHumanReplySeconds ?? null), hint: data.conversations.firstHumanReplySamples
                ? `${data.conversations.firstHumanReplySamples.toLocaleString()} conversations measured`
                : "New conversations with a recorded Inbox reply", Icon: Timer },
            ].map(({ label, value, hint, Icon, series }) => {
              const values = series ? data.days.map((day) => day[series.key]) : [];
              const max = Math.max(0, ...values);
              return (
                <div key={label} className="nx-card flex min-w-0 flex-col p-3 sm:p-4">
                  <dt className="flex items-start justify-between gap-2 text-xs font-medium text-[var(--nx-muted)] sm:text-sm">
                    {label}<Icon aria-hidden="true" className="size-4 shrink-0 text-[var(--ag-green-strong)]" />
                  </dt>
                  <dd className="mt-2 break-words text-2xl font-semibold tabular-nums text-[var(--nx-text)] sm:text-[28px]">{value}</dd>
                  <dd className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">{hint}</dd>
                  {series && max > 0 && <dd aria-hidden="true" className="mt-auto pt-3">
                    <svg viewBox="0 -2 180 28" preserveAspectRatio="none" className="h-7 w-full overflow-visible">
                      <polyline fill="none" stroke={series.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" points={chartPoints(values, 180, 24, max)} />
                    </svg>
                  </dd>}
                </div>
              );
            })}
          </dl>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <HomeMessageChart days={data.days} selectedNumber={!!data.scope} />
            <section aria-labelledby="home-conversations-heading" className="nx-card p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 id="home-conversations-heading" className="font-semibold text-[var(--nx-text)]">Conversations</h3>
                  <p className="mt-1 text-xs text-[var(--nx-muted)]">Inbox workload and 14-day activity</p>
                </div>
                <a href={platformAppHref(numberId ? `/inbox?${new URLSearchParams({ number: numberId })}` : "/inbox")} className="nx-workspace-button">
                  <MessageSquare aria-hidden="true" className="size-3.5" /> Inbox
                </a>
              </div>
              <dl className="mt-4 divide-y divide-[var(--nx-border)]">
                {[
                  ["Open now", data.conversations.open],
                  ["Unassigned now", data.conversations.unassigned],
                  ["Started in this period", data.conversations.started],
                  ["Closed chats", data.conversations.closed],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-sm text-[var(--nx-muted)]">{label}</dt>
                    <dd className="font-semibold tabular-nums text-[var(--nx-text)]">{value.toLocaleString()}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-xs leading-5 text-[var(--nx-muted)]">Open counts exclude snoozed chats. Closed chats were updated in this period.</p>
            </section>
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            {campaignsEnabled && data.recentCampaigns && <HomeCampaigns campaigns={data.recentCampaigns} />}
            <HomeUpcomingBookings />
          </div>
        </>
      )}
    </section>
  );
}

function HomeMessageChart({ days, selectedNumber }: { days: HomeDay[]; selectedNumber: boolean }) {
  const maxVolume = Math.max(0, ...days.map(({ sent, delivered, read }) => Math.max(sent, delivered, read)));
  const scale = 10 ** Math.floor(Math.log10(Math.max(1, maxVolume / 2)));
  const ceiling = Math.max(2, Math.ceil(maxVolume / (2 * scale)) * 2 * scale);
  return (
    <section aria-labelledby="home-message-chart-heading" className="nx-card min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="home-message-chart-heading" className="font-semibold text-[var(--nx-text)]">Messages over time</h3>
          <p className="mt-1 text-xs text-[var(--nx-muted)]">Sent, delivered and read by send date</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--nx-muted)]">
          {HOME_CHART_SERIES.map(({ key, label, color }) => (
            <span key={key} className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-0.5 w-3 rounded-full" style={{ backgroundColor: color }} /> {label}</span>
          ))}
        </div>
      </div>
      {maxVolume === 0 ? (
        <div className="mt-4 grid min-h-40 place-items-center rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
          <p className="text-center text-sm text-[var(--nx-muted)]">No sending activity in this period.</p>
        </div>
      ) : (
        <>
          <div aria-hidden="true" className="mt-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
            <div className="flex h-40 flex-col justify-between text-right text-xs tabular-nums text-[var(--nx-muted)]">
              <span>{ceiling.toLocaleString()}</span>
              <span>{Math.round(ceiling / 2).toLocaleString()}</span>
              <span>0</span>
            </div>
            <svg viewBox="0 -2 360 164" preserveAspectRatio="none" className="h-40 w-full overflow-visible">
              {[0, 40, 80, 120, 160].map((y) => (
                <line key={y} x1="0" x2="360" y1={y} y2={y} stroke="var(--nx-border)" vectorEffect="non-scaling-stroke" />
              ))}
              {HOME_CHART_SERIES.map(({ key, color }) => (
                <polyline key={key} fill="none" stroke={color} strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" points={chartPoints(days.map((day) => day[key]), 360, 160, ceiling)} />
              ))}
            </svg>
            <div className="col-start-2 mt-2 flex justify-between text-xs text-[var(--nx-muted)]">
              <span>{formatHomeDate(days[0].day)}</span>
              <span>{formatHomeDate(days[days.length - 1].day)}</span>
            </div>
          </div>
        </>
      )}
      <p className="mt-3 text-xs leading-5 text-[var(--nx-muted)]">
        Delivery and read rates use messages sent in this period.
        {selectedNumber && " Campaign sends count under All WhatsApp numbers."}
      </p>
      <details className="group mt-3 text-sm">
        <summary className="nx-home-disclosure">
          <span>View daily values</span>
          <ChevronDown aria-hidden="true" className="nx-home-chevron group-open:rotate-180" />
        </summary>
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
    <section aria-labelledby="home-campaigns-heading" className="nx-card min-w-0 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="home-campaigns-heading" className="font-semibold text-slate-950">Recent campaigns</h3>
          <p className="mt-1 text-xs text-slate-600">Latest five across this workspace.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/campaigns" className="nx-workspace-button min-h-10">All campaigns</Link>
        </div>
      </div>
      {campaigns.length === 0 ? <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">No campaigns have been created yet.</p> : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[23rem] text-left text-sm">
            <caption className="sr-only">Recent campaign progress</caption>
            <thead className="text-xs text-[var(--nx-muted)]"><tr className="border-b border-[var(--nx-border)]"><th scope="col" className="py-2 pr-3">Campaign</th><th scope="col" className="py-2 pr-3">Status</th><th scope="col" className="py-2">Progress</th></tr></thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
          {campaigns.map((campaign) => (
              <tr key={campaign.id}>
                <th scope="row" className="py-3 pr-3">
                  <Link href={`/campaigns/${encodeURIComponent(campaign.id)}/report`} className="break-words font-semibold text-[var(--nx-text)] hover:underline">{campaign.name}</Link>
                  <span className="mt-0.5 block text-xs font-normal text-[var(--nx-muted)]">{formatHomeDate(campaign.createdAt)}</span>
                </th>
                <td className="py-3 pr-3"><span className="rounded-full bg-[var(--nx-surface-raised)] px-2 py-1 text-xs capitalize text-[var(--nx-text)]">{campaign.status.toLowerCase().replaceAll("_", " ")}</span></td>
                <td className="py-3 text-xs tabular-nums text-[var(--nx-muted)]">
                  <span className="whitespace-nowrap">{campaign.sentCount.toLocaleString()}{campaign.totalContacts ? ` / ${campaign.totalContacts.toLocaleString()}` : ""} sent</span>
                  <span className="mt-0.5 block">{campaign.deliveredCount.toLocaleString()} delivered · {campaign.readCount.toLocaleString()} read</span>
                </td>
              </tr>
          ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function BusinessActivationCard({
  onboarding,
  loading,
  onRetry,
  connectionStatus,
}: {
  onboarding: OnboardingSummary | null;
  loading: boolean;
  onRetry: () => void;
  connectionStatus: "connected" | "disconnected" | "unknown";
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

  const steps = onboarding.steps.map((step) => {
    if (step.key !== "connect_whatsapp" || connectionStatus === "unknown") return step;
    return { ...step, done: connectionStatus === "connected", ctaLabel: connectionStatus === "connected" ? "Manage connection" : "Connect a number" };
  });
  const connectionWasDone = onboarding.steps.find((step) => step.key === "connect_whatsapp")?.done;
  const connectionIsDone = steps.find((step) => step.key === "connect_whatsapp")?.done;
  const completedSteps = onboarding.completedSteps + Number(connectionIsDone ?? false) - Number(connectionWasDone ?? false);
  if (completedSteps === onboarding.totalSteps && onboarding.totalSteps > 0) {
    return (
      <section aria-label="WhatsApp setup" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex min-w-0 items-center gap-3">
          <CheckCircle2 aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-700" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Setup checklist complete</h2>
            <p className="text-sm text-slate-600">Review number health, registration and Meta billing in WhatsApp settings.</p>
          </div>
        </div>
        <a href="/whatsapp-settings" className="nx-workspace-button min-h-10">
          WhatsApp settings <ArrowRight aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" />
        </a>
      </section>
    );
  }

  const orderedSteps = steps.sort((a, b) =>
    Number(b.key === "connect_whatsapp") - Number(a.key === "connect_whatsapp"),
  );
  const nextStep = orderedSteps.find((step) => !step.done);
  const progress = onboarding.totalSteps > 0 ? 100 * completedSteps / onboarding.totalSteps : 0;
  return (
    <section aria-label="Getting started">
      <details open className="nx-card group">
        <summary className="nx-home-disclosure">
          <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span>Getting started</span>
            {onboarding.totalSteps > 0 && <span className="text-xs font-medium text-[var(--nx-muted)]">{completedSteps} of {onboarding.totalSteps} steps complete</span>}
          </span>
          <ChevronDown aria-hidden="true" className="nx-home-chevron group-open:rotate-180" />
        </summary>
        <div className="border-t border-[var(--nx-border)] p-4 sm:p-5">
          <div aria-hidden="true" className="mb-4 h-2 overflow-hidden rounded-full bg-[var(--nx-control-selected)]">
            <div className="h-full rounded-full bg-[#0b8560]" style={{ width: `${progress}%` }} />
          </div>
          <ol className="divide-y divide-[var(--nx-border)] overflow-hidden rounded-xl border border-[var(--nx-border)]">
            {orderedSteps.map((step, index) => (
              <li key={step.key} className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 sm:px-4 ${step === nextStep ? "bg-[var(--nx-live-soft)]" : ""}`}>
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-[var(--nx-border)] bg-[var(--nx-surface)] text-sm font-semibold text-[var(--ag-green-strong)]">
                  {step.done ? <><CheckCircle2 aria-hidden="true" className="size-4" /><span className="sr-only">Completed</span></> : index + 1}
                </span>
                <div className="min-w-[9rem] flex-1">
                  <h2 className="text-sm font-semibold text-[var(--nx-text)]">{step.title}</h2>
                  {step === nextStep && step.description && <p className="mt-0.5 text-sm text-[var(--nx-muted)]">{step.description}</p>}
                </div>
                {!step.done && (
                  <Link href={platformAppHref(step.ctaHref)} className={`nx-workspace-button min-h-10 rounded-xl ${step === nextStep ? "nx-workspace-button-primary" : ""}`}>
                    {step.ctaLabel}<ArrowRight aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" />
                  </Link>
                )}
              </li>
            ))}
          </ol>
          <Link href="/onboarding" className="nx-workspace-button mt-3 min-h-10 rounded-xl">View checklist <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" /></Link>
        </div>
      </details>
    </section>
  );
}

function HomeMetaPaymentWarning() {
  const [actionRequired, setActionRequired] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const config = await api.get<{ metaBillingDirect: boolean }>("/api/v1/whatsapp/config", { signal });
        if (signal.aborted || !config.metaBillingDirect) return;
        const result = await api.post<{ status: string }>("/api/v1/whatsapp/config/meta-billing/recheck", undefined, { signal });
        if (!signal.aborted) setActionRequired(result.status === "action_required");
      } catch {
        // Keep the connection card available when Meta cannot confirm billing.
      }
    })();
    return () => controller.abort();
  }, []);

  if (!actionRequired) return null;
  return (
    <section aria-labelledby="home-meta-payment" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--nx-warning)] bg-[var(--nx-warning-soft)] p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <AlertTriangle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-[var(--nx-warning)]" />
        <div>
          <h2 id="home-meta-payment" className="text-sm font-semibold text-[var(--nx-text)]">Meta payment needs attention</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Add or update your payment method in WhatsApp Manager to send business-initiated messages.</p>
        </div>
      </div>
      <Link href="/whatsapp-settings#meta-payment" className="nx-workspace-button min-h-10 rounded-xl">Review Meta payment <ArrowRight aria-hidden="true" className="size-4 shrink-0 rtl:rotate-180" /></Link>
    </section>
  );
}
