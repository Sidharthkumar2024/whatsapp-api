"use client";

import Link from "next/link";
import { ArrowUpRight, ClipboardList, Package, Plus, X } from "lucide-react";
import { type FormEvent, type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { showPlatformLink } from "../../src/lib/platformNavigation";

const secondaryButton = "nx-workspace-button inline-flex min-h-11 items-center justify-center gap-2 px-4";
const primaryButton = `${secondaryButton} nx-workspace-button-primary`;
const control = "nx-workspace-field min-h-11 w-full";
const tablePanel = "nx-surface min-w-0 overflow-hidden";
const tableHeading = "bg-[var(--nx-surface-raised)] text-left text-xs font-semibold text-[var(--nx-muted)]";
const tableRows = "divide-y divide-[var(--nx-border)]";

interface Plan {
  id: string;
  name: string;
  displayName: string;
  description: string | null;
  priceInPaisa: number;
  billingCycle: string;
  messageQuota: number;
  contactLimit: number;
  agentLimit: number;
  aiCreditsPerMonth: number;
  campaignLimit: number;
  connectedNumberLimit?: number | null;
  chatbotEnabled: boolean;
  adsIntegrationEnabled: boolean;
  creativeStudioEnabled: boolean;
  apiAccessEnabled: boolean;
  _count?: { subscriptions: number };
}

interface PlanDraft {
  displayName: string;
  description: string;
  priceInRupees: string;
  billingCycle: string;
  messageQuota: string;
  contactLimit: string;
  agentLimit: string;
  aiCreditsPerMonth: string;
  campaignLimit: string;
  connectedNumberLimit: string;
  chatbotEnabled: boolean;
  adsIntegrationEnabled: boolean;
  creativeStudioEnabled: boolean;
  apiAccessEnabled: boolean;
}

interface Subscription {
  id: string;
  status: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  plan: Plan;
  tenant: {
    id: string;
    name: string;
    type: string;
    status: string;
    parentTenantId?: string | null;
    parentTenant?: {
      id: string;
      name: string;
      partnerMarginEnabled: boolean;
    } | null;
  };
}

interface PlanRequest {
  id: string;
  tenant: { id: string; name: string; status: string };
  user: { id: string; name: string; email: string };
  currentPlan: { displayName?: string; planName?: string } | null;
  requestedPlan: {
    requestedPlanId?: string;
    requestedDisplayName?: string;
    requestedPlanName?: string;
    priceInPaisa?: number;
    billingCycle?: string;
  } | null;
  createdAt: string;
}

interface Tenant {
  id: string;
  name: string;
  type: string;
  status: string;
}

interface BillingResponse {
  plans: Plan[];
  subscriptions: Subscription[];
  metrics: {
    activeSubscriptions: number;
    activeMrrInPaisa: number;
    directMrrInPaisa: number;
    partnerMrrInPaisa: number;
    partnerAgencyProfitInPaisa: number;
    planCount: number;
  };
  partnerSummaries: Array<{
    partnerTenantId: string;
    partnerName: string;
    customerCount: number;
    activeSubscriptions: number;
    baseMrrInPaisa: number;
    agencyProfitInPaisa: number;
    partnerMarginEnabled: boolean;
    partnerMarginBps: number;
    planBreakdown: Array<{
      planId: string;
      name: string;
      count: number;
      mrrInPaisa: number;
    }>;
  }>;
  planRequests: PlanRequest[];
}

function formatCurrencyFromPaisa(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value / 100);
}

function formatCompact(value: number) {
  return new Intl.NumberFormat("en-IN", { notation: "compact" }).format(value);
}

function planToDraft(plan: Plan): PlanDraft {
  return {
    displayName: plan.displayName,
    description: plan.description ?? "",
    priceInRupees: String(plan.priceInPaisa / 100),
    billingCycle: plan.billingCycle,
    messageQuota: String(plan.messageQuota),
    contactLimit: String(plan.contactLimit),
    agentLimit: String(plan.agentLimit),
    aiCreditsPerMonth: String(plan.aiCreditsPerMonth),
    campaignLimit: String(plan.campaignLimit),
    connectedNumberLimit: plan.connectedNumberLimit == null ? "" : String(plan.connectedNumberLimit),
    chatbotEnabled: plan.chatbotEnabled,
    adsIntegrationEnabled: plan.adsIntegrationEnabled,
    creativeStudioEnabled: plan.creativeStudioEnabled,
    apiAccessEnabled: plan.apiAccessEnabled,
  };
}

function parsePositiveInt(value: string, fallback: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.floor(parsed));
}

function readRequestedPlanFromWindow() {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("plan");
}

function findPlanByRequest(plans: Plan[], requestedPlan: string | null) {
  if (!requestedPlan) return null;
  const normalized = requestedPlan.toLowerCase();
  return (
    plans.find(
      (plan) =>
        plan.id.toLowerCase() === normalized ||
        plan.name.toLowerCase() === normalized ||
        plan.displayName.toLowerCase() === normalized,
    ) ?? null
  );
}

export default function BillingPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });
  const [billing, setBilling] = useState<BillingResponse | null>(null);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [tenantId, setTenantId] = useState("");
  const [planId, setPlanId] = useState("");
  const [status, setStatus] = useState("ACTIVE");
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planDraft, setPlanDraft] = useState<PlanDraft | null>(null);
  const [requestedPlan, setRequestedPlan] = useState<string | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [savingPlan, setSavingPlan] = useState(false);
  const [savingSubscription, setSavingSubscription] = useState(false);
  const [requestToActivate, setRequestToActivate] = useState<PlanRequest | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const canManagePlans = user != null && (user.platformRole ?? "OWNER") === "OWNER";

  const loadBilling = useCallback(async (signal?: AbortSignal) => {
    setErr(null);
    try {
      const [billingData, tenantData] = await Promise.all([
        api.get<BillingResponse>("/api/v1/admin/billing", { signal }),
        canManagePlans ? api.get<Tenant[]>("/api/v1/tenants?limit=100", { signal }) : [],
      ]);
      if (signal?.aborted) return;
      const eligibleTenants = tenantData.filter((tenant) => tenant.status !== "DELETED");
      setBilling(billingData);
      setTenants(eligibleTenants);
      setPlanId((current) => billingData.plans.some((plan) => plan.id === current) ? current : billingData.plans[0]?.id ?? "");
      setTenantId((current) => eligibleTenants.some((tenant) => tenant.id === current) ? current : eligibleTenants[0]?.id ?? "");
    } catch (e) {
      if (!signal?.aborted) setErr(e instanceof ApiClientError ? e.message : "Failed to load billing.");
    }
  }, [canManagePlans]);

  function startEditPlan(plan: Plan) {
    setEditingPlanId(plan.id);
    setPlanDraft(planToDraft(plan));
    setDialogError(null);
  }

  function closeEditor() {
    setEditingPlanId(null);
    setPlanDraft(null);
  }

  function startAssignment() {
    if (selectedRequestedPlan) setPlanId(selectedRequestedPlan.id);
    setStatus("ACTIVE");
    setDialogError(null);
    setAssigning(true);
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingPlanId || !planDraft || savingPlan) return;
    setSavingPlan(true);
    setDialogError(null);
    setNotice(null);
    try {
      const priceInPaisa = Math.max(
        0,
        Math.round(Number(planDraft.priceInRupees || "0") * 100),
      );
      const updated = await api.patch<Plan>(`/api/v1/admin/plans/${editingPlanId}`, {
        displayName: planDraft.displayName.trim(),
        description: planDraft.description.trim() || null,
        priceInPaisa,
        billingCycle: planDraft.billingCycle.trim() || "monthly",
        messageQuota: parsePositiveInt(planDraft.messageQuota, 1),
        contactLimit: parsePositiveInt(planDraft.contactLimit, 1),
        agentLimit: parsePositiveInt(planDraft.agentLimit, 1),
        aiCreditsPerMonth: parsePositiveInt(planDraft.aiCreditsPerMonth, 0),
        campaignLimit: parsePositiveInt(planDraft.campaignLimit, 1),
        connectedNumberLimit: planDraft.connectedNumberLimit === "" ? null : Number(planDraft.connectedNumberLimit),
        chatbotEnabled: planDraft.chatbotEnabled,
        adsIntegrationEnabled: planDraft.adsIntegrationEnabled,
        creativeStudioEnabled: planDraft.creativeStudioEnabled,
        apiAccessEnabled: planDraft.apiAccessEnabled,
      });
      setNotice(`${updated.displayName} updated. Public pricing will refresh from this catalog.`);
      closeEditor();
      await loadBilling();
    } catch (e) {
      setDialogError(e instanceof ApiClientError ? e.message : "Failed to update plan.");
    } finally {
      setSavingPlan(false);
    }
  }

  async function assignPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingSubscription) return;
    const targetTenant = requestToActivate?.tenant.id ?? tenantId;
    const targetPlan = requestToActivate ? requestToActivate.requestedPlan?.requestedPlanId : planId;
    if (!targetTenant || !targetPlan) {
      setDialogError("Select a workspace and a plan.");
      return;
    }
    const targetStatus = requestToActivate ? "ACTIVE" : status;
    setDialogError(null);
    setNotice(null);
    setSavingSubscription(true);
    try {
      await api.post("/api/v1/admin/subscriptions", {
        tenantId: targetTenant,
        planId: targetPlan,
        status: targetStatus,
      });
      setNotice(targetStatus === "ACTIVE" ? "Subscription created and workspace limits updated." : "Subscription created.");
      setAssigning(false);
      setRequestToActivate(null);
      await loadBilling();
    } catch (e) {
      setDialogError(e instanceof ApiClientError ? e.message : "Failed to create subscription.");
    } finally {
      setSavingSubscription(false);
    }
  }

  useEffect(() => {
    setRequestedPlan(readRequestedPlanFromWindow());
  }, []);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    void loadBilling(controller.signal);
    return () => controller.abort();
  }, [userId, loadBilling]);

  const selectedPlan = billing?.plans.find((plan) => plan.id === planId);
  const selectedRequestedPlan = findPlanByRequest(billing?.plans ?? [], requestedPlan);
  const editedPlan = billing?.plans.find((plan) => plan.id === editingPlanId);

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Plans &amp; billing</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">
            Manage subscription plans, customer upgrades and partner revenue. Meta bills direct customers for WhatsApp messaging.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {showPlatformLink(user.platformRole, "/plan-pricing") && (
            <Link className={secondaryButton} href="/plan-pricing">
              Commercial pricing <ArrowUpRight aria-hidden="true" className="size-4" />
            </Link>
          )}
          {canManagePlans && (
            <button type="button" onClick={startAssignment} disabled={savingSubscription || !billing?.plans.length || tenants.length === 0} className={primaryButton}>
              <Plus aria-hidden="true" className="size-4" /> Assign plan
            </button>
          )}
        </div>
      </header>

      {err && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
          <button type="button" className={secondaryButton} onClick={() => void loadBilling()}>Retry</button>
        </div>
      )}
      {notice && (
        <p role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>
      )}
      {requestedPlan && billing && (
        <div className="nx-surface mb-5 flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
          <p className="min-w-0 break-words">
            {selectedRequestedPlan ? <>Selected public plan <strong>{selectedRequestedPlan.displayName}</strong></> : "The requested plan is unavailable."}
          </p>
          {canManagePlans && selectedRequestedPlan && (
            <button type="button" onClick={() => startEditPlan(selectedRequestedPlan)} className={secondaryButton}>Edit selected plan</button>
          )}
        </div>
      )}

      <section aria-label="Subscription totals" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
        {[
          { label: "Monthly recurring revenue", value: billing && formatCurrencyFromPaisa(billing.metrics.activeMrrInPaisa) },
          { label: "Direct customer revenue", value: billing && formatCurrencyFromPaisa(billing.metrics.directMrrInPaisa) },
          { label: "Partner customer revenue", value: billing && formatCurrencyFromPaisa(billing.metrics.partnerMrrInPaisa) },
          { label: "Active subscriptions", value: billing?.metrics.activeSubscriptions },
          { label: "Partner margin", value: billing && formatCurrencyFromPaisa(billing.metrics.partnerAgencyProfitInPaisa) },
        ].map(({ label, value }) => (
          <dl key={label} className="nx-surface min-w-0 p-3 sm:p-4">
            <dt className="text-xs font-medium leading-5 text-[var(--nx-muted)]">{label}</dt>
            <dd className="mt-1 break-words text-lg font-semibold tabular-nums text-[var(--nx-text)] sm:text-xl">{value ?? "—"}</dd>
          </dl>
        ))}
      </section>

      <nav aria-label="Billing sections" className="mb-5 flex flex-wrap gap-2">
        {[
          { href: "#plan-catalog", label: "Plan catalog", icon: Package },
          { href: "#plan-requests", label: "Plan requests", icon: ClipboardList },
          { href: "#recent-subscriptions", label: "Subscriptions", icon: null },
          { href: "#partner-economics", label: "Partner revenue", icon: null },
        ].map(({ href, label, icon: Icon }) => (
          <a href={href} key={href} className={secondaryButton}>
            {Icon && <Icon aria-hidden="true" className="size-4" />}{label}
          </a>
        ))}
      </nav>

      <div className="grid gap-5">
        <section id="plan-catalog" className={`${tablePanel} scroll-mt-24`}>
          <BillingSectionHeader title="Plan catalog" description="Prices and limits used by the public site and customer subscriptions." />
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-sm">
              <thead className={tableHeading}>
                <tr>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Price</th>
                  <th className="px-4 py-3">Limits</th>
                  <th className="px-4 py-3">Features</th>
                  <th className="px-4 py-3">Subscriptions</th>
                  {canManagePlans && <th className="px-4 py-3 text-right">Manage</th>}
                </tr>
              </thead>
              <tbody className={tableRows}>
                {billing?.plans.map((plan) => (
                  <tr key={plan.id}>
                    <td className="px-4 py-3">
                      <div className="font-medium">{plan.displayName}</div>
                      <div className="text-xs text-[var(--nx-muted)]">{plan.name}</div>
                    </td>
                    <td className="px-4 py-3">
                      {formatCurrencyFromPaisa(plan.priceInPaisa)}
                      <span className="text-[var(--nx-muted)]"> / {plan.billingCycle === "annual" ? "year" : plan.billingCycle === "monthly" ? "month" : plan.billingCycle}</span>
                    </td>
                    <td className="px-4 py-3 text-[var(--nx-muted)]">
                      <div>{formatCompact(plan.contactLimit)} contacts</div>
                      <div>{plan.agentLimit} {plan.agentLimit === 1 ? "agent" : "agents"}</div>
                      <div>{formatCompact(plan.campaignLimit)} campaigns</div>
                    <div>{plan.connectedNumberLimit == null ? "No WhatsApp number cap" : `${plan.connectedNumberLimit} WhatsApp numbers`}</div>
                    </td>
                    <td className="px-4 py-3 text-[var(--nx-muted)]">
                      {plan.creativeStudioEnabled && <div>Creative Studio</div>}
                      {plan.chatbotEnabled && <div>Chatbot</div>}
                      {plan.adsIntegrationEnabled && <div>Ads integrations</div>}
                      {plan.apiAccessEnabled && <div>API access</div>}
                      {!plan.creativeStudioEnabled && !plan.chatbotEnabled && !plan.adsIntegrationEnabled && !plan.apiAccessEnabled && "—"}
                    </td>
                    <td className="px-4 py-3">{plan._count?.subscriptions ?? 0}</td>
                    {canManagePlans && (
                      <td className="px-4 py-3 text-right">
                        <button type="button" onClick={() => startEditPlan(plan)} aria-label={`Edit ${plan.displayName}`} className={secondaryButton}>
                          Edit
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {(!billing || billing.plans.length === 0) && (
                  <tr>
                    <td colSpan={canManagePlans ? 6 : 5} className="px-4 py-10 text-center text-sm text-slate-500">
                      {err ? "Plans are unavailable." : billing ? "No plans in the catalog." : "Loading plans…"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        <section id="plan-requests" className={`${tablePanel} scroll-mt-24`}>
          <BillingSectionHeader title="Plan requests" description="Review recent upgrade requests from customer workspaces." />
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-sm">
              <thead className={tableHeading}>
                <tr>
                  <th className="px-4 py-3">Tenant</th>
                  <th className="px-4 py-3">Requested Plan</th>
                  <th className="px-4 py-3">Current Plan</th>
                  <th className="px-4 py-3">Requested By</th>
                  <th className="px-4 py-3">Date</th>
                  {canManagePlans && <th className="px-4 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className={tableRows}>
                {billing?.planRequests.map((request) => (
                  <tr key={request.id}>
                    <td className="px-4 py-3 font-medium">{request.tenant.name}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium">
                        {request.requestedPlan?.requestedDisplayName ?? "-"}
                      </div>
                      {typeof request.requestedPlan?.priceInPaisa === "number" && (
                        <div className="text-xs text-[var(--nx-muted)]">
                          {formatCurrencyFromPaisa(request.requestedPlan.priceInPaisa)}
                          /{request.requestedPlan.billingCycle ?? "monthly"}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-[var(--nx-muted)]">
                      {request.currentPlan?.displayName ?? request.currentPlan?.planName ?? "None"}
                    </td>
                    <td className="px-4 py-3 text-[var(--nx-muted)]">
                      <div>{request.user.name}</div>
                      <div className="text-xs text-[var(--nx-muted)]">{request.user.email}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(request.createdAt).toLocaleString()}
                    </td>
                    {canManagePlans && (
                      <td className="px-4 py-3 text-right">
                        {billing.subscriptions.some((subscription) => subscription.tenant.id === request.tenant.id && subscription.status === "ACTIVE" && subscription.plan.id === request.requestedPlan?.requestedPlanId) ? (
                          <span className="text-xs font-medium text-[var(--nx-muted)]">Active on this plan</span>
                        ) : (
                          <button type="button" onClick={() => { setDialogError(null); setRequestToActivate(request); }} disabled={!request.requestedPlan?.requestedPlanId || savingSubscription} className={secondaryButton}>
                            Review
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
                {(!billing || billing.planRequests.length === 0) && (
                  <tr>
                    <td colSpan={canManagePlans ? 6 : 5} className="px-4 py-8 text-center text-sm text-slate-500">
                      {err ? "Plan requests are unavailable." : billing ? "No plan requests yet." : "Loading plan requests…"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section id="recent-subscriptions" className={`${tablePanel} scroll-mt-24`}>
          <BillingSectionHeader title="Recent subscriptions" />
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-sm">
              <thead className={tableHeading}>
                <tr>
                  <th className="px-4 py-3">Tenant</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Period End</th>
                </tr>
              </thead>
              <tbody className={tableRows}>
                {billing?.subscriptions.map((subscription) => (
                  <tr key={subscription.id}>
                    <td className="px-4 py-3 font-medium">{subscription.tenant.name}</td>
                    <td className="px-4 py-3">{subscription.plan.displayName}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          subscription.status === "ACTIVE"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {subscription.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(subscription.currentPeriodEnd).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
                {(!billing || billing.subscriptions.length === 0) && (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-sm text-slate-500">
                      {err ? "Subscriptions are unavailable." : billing ? "No subscriptions yet." : "Loading subscriptions…"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        <section id="partner-economics" className={`${tablePanel} scroll-mt-24`}>
          <BillingSectionHeader title="Partner revenue" description="Monthly revenue and plan distribution for active partner customer subscriptions." />
          <div className="overflow-x-auto">
            <table className="w-full min-w-max text-sm">
              <thead className={tableHeading}>
                <tr>
                  <th className="px-4 py-3">Partner</th>
                  <th className="px-4 py-3">Customers</th>
                  <th className="px-4 py-3">MRR</th>
                  <th className="px-4 py-3">Agency Profit</th>
                  <th className="px-4 py-3">Plan Mix</th>
                </tr>
              </thead>
              <tbody className={tableRows}>
                {billing?.partnerSummaries.map((partner) => (
                  <tr key={partner.partnerTenantId}>
                    <td className="px-4 py-3">
                      <div className="font-medium">{partner.partnerName}</div>
                      <div className="text-xs text-[var(--nx-muted)]">
                        {partner.partnerMarginEnabled
                          ? `${(partner.partnerMarginBps / 100).toFixed(1)}% margin enabled`
                          : "Margin disabled"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--nx-muted)]">
                      <div>{partner.customerCount} customers</div>
                      <div className="text-xs text-[var(--nx-muted)]">
                        {partner.activeSubscriptions} active subscriptions
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium">
                      {formatCurrencyFromPaisa(partner.baseMrrInPaisa)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          partner.partnerMarginEnabled
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {formatCurrencyFromPaisa(partner.agencyProfitInPaisa)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[var(--nx-muted)]">
                      <div className="flex flex-wrap gap-2">
                        {partner.planBreakdown.map((plan) => (
                          <span
                            key={plan.planId}
                            className="rounded-full border border-slate-200 px-2 py-0.5 text-xs"
                          >
                            {plan.name}: {plan.count}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
                {(!billing || billing.partnerSummaries.length === 0) && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                      {err ? "Partner revenue is unavailable." : billing ? "No active partner customer subscriptions." : "Loading partner revenue…"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {canManagePlans && planDraft && (
        <BillingDialog
          title={`Edit ${editedPlan?.displayName ?? "plan"}`}
          description="Changes apply to published plan details and future subscriptions."
          formId="edit-plan-form"
          submitLabel={savingPlan ? "Saving…" : "Save plan"}
          busy={savingPlan}
          error={dialogError}
          onClose={closeEditor}
        >
          <form id="edit-plan-form" onSubmit={savePlan} onChange={() => setDialogError(null)}>
            <fieldset disabled={savingPlan} className="grid gap-5">
              <legend className="mb-3 text-sm font-semibold">Public plan details</legend>
              <label className="block text-sm">
                <span className="mb-1 block text-sm font-medium">
                  Plan Name
                </span>
                <input
                  required
                  value={planDraft.displayName}
                  onChange={(event) =>
                    setPlanDraft({ ...planDraft, displayName: event.target.value })
                  }
                  className={control}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-sm font-medium">
                  Public Description
                </span>
                <textarea
                  value={planDraft.description}
                  onChange={(event) =>
                    setPlanDraft({ ...planDraft, description: event.target.value })
                  }
                  rows={3}
                  className={control}
                />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <NumberField
                  label="Price (₹)"
                  step="0.01"
                  value={planDraft.priceInRupees}
                  onChange={(value) =>
                    setPlanDraft({ ...planDraft, priceInRupees: value })
                  }
                />
                <label className="block text-sm">
                  <span className="mb-1 block text-sm font-medium">
                    Billing Cycle
                  </span>
                  <select
                    value={planDraft.billingCycle}
                    onChange={(event) =>
                      setPlanDraft({ ...planDraft, billingCycle: event.target.value })
                    }
                    className={control}
                  >
                    <option value="monthly">monthly</option>
                    <option value="annual">annual</option>
                    <option value="custom">custom</option>
                  </select>
                </label>
              </div>
            </fieldset>
            <fieldset disabled={savingPlan} className="mt-5 border-t border-[var(--nx-border)] pt-4">
              <legend className="text-sm font-semibold">Subscription limits</legend>
              <p className="mb-3 text-xs text-[var(--nx-muted)]">The WhatsApp safety cap limits usage. Messaging charges follow the workspace billing setup.</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <NumberField
                  label="WhatsApp safety cap"
                  value={planDraft.messageQuota}
                  onChange={(value) =>
                    setPlanDraft({ ...planDraft, messageQuota: value })
                  }
                />
                <NumberField
                  label="Contacts"
                  value={planDraft.contactLimit}
                  onChange={(value) =>
                    setPlanDraft({ ...planDraft, contactLimit: value })
                  }
                />
                <NumberField
                  label="Agents"
                  value={planDraft.agentLimit}
                  onChange={(value) =>
                    setPlanDraft({ ...planDraft, agentLimit: value })
                  }
                />
                <NumberField
                  label="AI Credits"
                  value={planDraft.aiCreditsPerMonth}
                  onChange={(value) =>
                    setPlanDraft({ ...planDraft, aiCreditsPerMonth: value })
                  }
                />
                <NumberField
                  label="Campaigns"
                  value={planDraft.campaignLimit}
                  onChange={(value) =>
                    setPlanDraft({ ...planDraft, campaignLimit: value })
                  }
                />
                <NumberField
                  label="Connected WhatsApp numbers (blank for uncapped)"
                  value={planDraft.connectedNumberLimit}
                  onChange={(value) => setPlanDraft({ ...planDraft, connectedNumberLimit: value })}
                />
              </div>
            </fieldset>
            <fieldset disabled={savingPlan} className="mt-5 border-t border-[var(--nx-border)] pt-4">
              <legend className="text-sm font-semibold">Included features</legend>
              <div className="grid gap-2 text-sm sm:grid-cols-2">
                <Toggle
                  label="Chatbot / Workflow"
                  checked={planDraft.chatbotEnabled}
                  onChange={(value) =>
                    setPlanDraft({ ...planDraft, chatbotEnabled: value })
                  }
                />
                <Toggle
                  label="AI Creative Studio"
                  checked={planDraft.creativeStudioEnabled}
                  onChange={(value) =>
                    setPlanDraft({ ...planDraft, creativeStudioEnabled: value })
                  }
                />
                <Toggle
                  label="Ads Integrations"
                  checked={planDraft.adsIntegrationEnabled}
                  onChange={(value) =>
                    setPlanDraft({ ...planDraft, adsIntegrationEnabled: value })
                  }
                />
                <Toggle
                  label="API Access"
                  checked={planDraft.apiAccessEnabled}
                  onChange={(value) =>
                    setPlanDraft({ ...planDraft, apiAccessEnabled: value })
                  }
                />
              </div>
            </fieldset>
          </form>
        </BillingDialog>
      )}
      {canManagePlans && assigning && (
        <BillingDialog
          title="Assign plan"
          description="Create a workspace subscription. An active subscription also applies its plan limits."
          formId="assign-plan-form"
          submitLabel={savingSubscription ? "Creating…" : "Create subscription"}
          busy={savingSubscription}
          submitDisabled={!tenantId || !planId}
          error={dialogError}
          onClose={() => setAssigning(false)}
        >
          <form id="assign-plan-form" onSubmit={assignPlan} onChange={() => setDialogError(null)}>
            <fieldset disabled={savingSubscription} className="space-y-4">
              <label className="block text-sm">
                <span className="mb-1 block text-sm font-medium">
                  Workspace
                </span>
                <select
                  value={tenantId}
                  onChange={(event) => setTenantId(event.target.value)}
                  className={control}
                >
                  {tenants.map((tenant) => (
                    <option key={tenant.id} value={tenant.id}>
                      {tenant.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-sm font-medium">
                  Plan
                </span>
                <select
                  value={planId}
                  onChange={(event) => setPlanId(event.target.value)}
                  className={control}
                >
                  {billing?.plans.map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.displayName} - {formatCurrencyFromPaisa(plan.priceInPaisa)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-sm font-medium">
                  Status
                </span>
                <select
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                  className={control}
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="PAST_DUE">PAST_DUE</option>
                  <option value="CANCELLED">CANCELLED</option>
                  <option value="EXPIRED">EXPIRED</option>
                </select>
              </label>
              {selectedPlan && (
                <p className="mt-3 text-xs text-slate-500">
                  Selected plan includes {formatCompact(selectedPlan.contactLimit)} contacts,{" "}
                  {formatCompact(selectedPlan.campaignLimit)} campaigns, and{" "}
                  {formatCompact(selectedPlan.aiCreditsPerMonth)} AI credits.
                </p>
              )}
            </fieldset>
          </form>
        </BillingDialog>
      )}
      {canManagePlans && requestToActivate && (
        <BillingDialog
          title="Activate requested plan"
          description={`${requestToActivate.tenant.name} · ${requestToActivate.requestedPlan?.requestedDisplayName ?? "Requested plan"}`}
          formId="activate-request-form"
          submitLabel={savingSubscription ? "Activating…" : "Activate plan"}
          busy={savingSubscription}
          error={dialogError}
          onClose={() => setRequestToActivate(null)}
        >
          <form id="activate-request-form" onSubmit={assignPlan}>
            <p className="text-sm leading-6 text-[var(--nx-muted)]">This replaces the workspace’s active subscription and applies the requested plan limits.</p>
          </form>
        </BillingDialog>
      )}
    </DashboardShell>
  );
}

function BillingSectionHeader({ title, description }: { title: string; description?: string }) {
  return (
    <header className="border-b border-[var(--nx-border)] px-4 py-4 sm:px-5">
      <h2 className="font-semibold text-[var(--nx-text)]">{title}</h2>
      {description && <p className="mt-1 text-sm text-[var(--nx-muted)]">{description}</p>}
    </header>
  );
}

function BillingDialog({ title, description, formId, submitLabel, busy, submitDisabled, error, onClose, children }: {
  title: string;
  description: string;
  formId: string;
  submitLabel: string;
  busy: boolean;
  submitDisabled?: boolean;
  error: string | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => { if (busy) event.preventDefault(); }}
      onClose={(event) => { if (!event.currentTarget.open) onClose(); }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-0 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55"
    >
      <header className="flex items-start justify-between gap-3 border-b border-[var(--nx-border)] p-4 sm:p-5">
        <div className="min-w-0">
          <h2 id={titleId} className="break-words text-lg font-semibold">{title}</h2>
          <p id={descriptionId} className="mt-1 break-words text-sm text-[var(--nx-muted)]">{description}</p>
        </div>
        <button type="button" aria-label="Close dialog" disabled={busy} onClick={() => dialog.current?.close()} className={`${secondaryButton} shrink-0 px-3`}>
          <X aria-hidden="true" className="size-4" />
        </button>
      </header>
      <div className="p-4 sm:p-5">
        {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
        {children}
      </div>
      <footer className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:px-5">
        <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className={secondaryButton}>Cancel</button>
        <button type="submit" form={formId} disabled={busy || submitDisabled} className={primaryButton}>{submitLabel}</button>
      </footer>
    </dialog>
  );
}

function NumberField({
  label,
  value,
  step = "1",
  onChange,
}: {
  label: string;
  value: string;
  step?: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-sm font-medium">
        {label}
      </span>
      <input
        type="number"
        min="0"
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={control}
      />
    </label>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center justify-between gap-2 rounded-lg border border-[var(--nx-border)] px-3 py-2">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-4 w-4 rounded border-slate-300 text-slate-900"
      />
    </label>
  );
}
