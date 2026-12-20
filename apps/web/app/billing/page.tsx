"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { ApiClientError } from "../../src/lib/api";
import { platformActorUiKey, showPlatformLink } from "../../src/lib/platformNavigation";
import { useScopedPlatformApi } from "../../src/hooks/useScopedPlatformApi";
import { PlanEntitlementsPanel } from "../../src/components/PlanEntitlementsPanel";

const billingTools = [
  { href: "/invoices", label: "Invoice records & template" },
  { href: "/plan-pricing", label: "Pricing defaults" },
  { href: "/payments", label: "Payment gateways" },
  { href: "/products", label: "Product add-ons" },
  { href: "/wallets", label: "Wallet transactions" },
  { href: "/recharge-requests", label: "Recharge requests" },
  { href: "/rates", label: "Platform wallet rates" },
  { href: "/currency-rates", label: "Currency rates" },
] as const;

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

type PublicCatalogPlan = Pick<Plan, "id" | "name" | "priceInPaisa" | "billingCycle">;
type CatalogStatus = "current" | "historical" | "unverified";

function verifiedPublicCatalog(plans: Plan[], catalog: PublicCatalogPlan[] | null): PublicCatalogPlan[] | null {
  if (!Array.isArray(catalog) || !catalog.length || catalog.some(offer => !offer || typeof offer.id !== "string" ||
    typeof offer.name !== "string" || !Number.isSafeInteger(offer.priceInPaisa) || typeof offer.billingCycle !== "string") ||
    new Set(catalog.map(plan => plan.id)).size !== catalog.length) return null;
  if (["SOLO", "GROWTH", "PRO", "PRO_PLUS"].some(name => catalog.filter(offer => offer.name === name && offer.billingCycle === "annual").length > 1)) return null;
  return catalog.every(offer => plans.some(plan => plan.id === offer.id && plan.name === offer.name &&
    plan.priceInPaisa === offer.priceInPaisa && plan.billingCycle === offer.billingCycle)) ? catalog : null;
}

function planCatalogStatus(plan: Plan, catalog: PublicCatalogPlan[] | null): CatalogStatus {
  if (!catalog) return "unverified";
  if (catalog.some(offer => offer.id === plan.id)) return "current";
  return ["SOLO", "GROWTH", "PRO", "PRO_PLUS"].includes(plan.name) && plan.billingCycle === "annual" &&
    catalog.some(offer => offer.name === plan.name && offer.billingCycle === plan.billingCycle)
    ? "historical" : "unverified";
}

function catalogStatusLabel(status: CatalogStatus) {
  return status === "current" ? "Current offer" : status === "historical" ? "Historical" : "Status unavailable";
}

function orderCatalogPlans(plans: Plan[], catalog: PublicCatalogPlan[] | null) {
  const rank = { current: 0, unverified: 1, historical: 2 };
  return [...plans].sort((a, b) => rank[planCatalogStatus(a, catalog)] - rank[planCatalogStatus(b, catalog)]);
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
  tenant: { id: string; name: string; status: string } | null;
  user: { id: string; name: string; email: string } | null;
  activationStatus?: "REQUESTED" | "ACTIVE" | "SUPERSEDED" | "UNAVAILABLE";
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
    maximumFractionDigits: 0,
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
  return <Suspense fallback={<p role="status" className="p-8 text-sm">Loading…</p>}><BillingRoute /></Suspense>;
}

function BillingRoute() {
  const params = useSearchParams();
  const auth = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });
  if (auth.loading || !auth.user) return <p role="status" className="p-8 text-sm">Loading…</p>;
  return <BillingWorkspace key={`${platformActorUiKey(auth.user, auth.access?.permissions)}:${params?.toString() ?? ""}`} auth={auth} requestedTenantId={params?.get("tenant")?.trim() || null} />;
}

function BillingWorkspace({ auth, requestedTenantId }: { auth: ReturnType<typeof useAuth>; requestedTenantId: string | null }) {
  const { user, loading, signOut } = auth;
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const canManage = Boolean(user && (user.platformRole ?? "OWNER") === "OWNER");
  const [readReady, setReadReady] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const subscriptionPending = useRef(false), readVersion = useRef(0);
  const [billing, setBilling] = useState<BillingResponse | null>(null);
  const [publicCatalog, setPublicCatalog] = useState<PublicCatalogPlan[] | null>(null);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [tenantId, setTenantId] = useState("");
  const [planId, setPlanId] = useState("");
  const [status, setStatus] = useState("ACTIVE");
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planDraft, setPlanDraft] = useState<PlanDraft | null>(null);
  const [policyDirty, setPolicyDirty] = useState(false);
  const [requestedPlan, setRequestedPlan] = useState<string | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const [activatingRequestId, setActivatingRequestId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [requestFeedback, setRequestFeedback] = useState<{ id: string; message: string; failed?: boolean } | null>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const selection = useRef({ requestedPlan, editingPlanId, tenantId });
  useLayoutEffect(() => { selection.current = { requestedPlan, editingPlanId, tenantId }; }, [requestedPlan, editingPlanId, tenantId]);

  const loadBilling = useCallback(async (selectedTenantId?: string) => {
    if (!isCurrent()) return;
    const version = ++readVersion.current;
    setReadReady(false);
    setPublicCatalog(null);
    setErr(null);
    try {
      const [billingData, tenantData, catalogData] = await Promise.all([
        api.get<BillingResponse>("/api/v1/admin/billing"),
        api.get<Tenant[]>("/api/v1/tenants?limit=100"),
        api.get<PublicCatalogPlan[]>("/api/v1/pricing/plans").catch(() => null),
      ]);
      if (!isCurrent() || version !== readVersion.current) return;
      const selectedId = selectedTenantId || selection.current.tenantId || requestedTenantId;
      const availableTenants = tenantData.filter((tenant) => tenant.status !== "DELETED");
      if (selectedId && !availableTenants.some((tenant) => tenant.id === selectedId)) {
        const selected = await api.get<Tenant>(`/api/v1/tenants/${encodeURIComponent(selectedId)}`);
        if (!isCurrent() || version !== readVersion.current) return;
        if (!selected || selected.id !== selectedId || selected.status === "DELETED") {
          throw new ApiClientError("NOT_FOUND", 404, "The selected customer is unavailable. Reopen Billing from an existing customer.");
        }
        availableTenants.unshift(selected);
      }
      const verifiedCatalog = verifiedPublicCatalog(billingData.plans, catalogData);
      const selectedPlan = findPlanByRequest(orderCatalogPlans(billingData.plans, verifiedCatalog), selection.current.requestedPlan);
      setBilling(billingData);
      setPublicCatalog(verifiedCatalog);
      setTenants(availableTenants);
      setPlanId((current) => selectedPlan?.id || current || billingData.plans[0]?.id || "");
      setTenantId(selectedId || availableTenants[0]?.id || "");
      if (selectedPlan) {
        setEditingPlanId(selectedPlan.id);
        setPlanDraft(planToDraft(selectedPlan));
      } else if (!selection.current.editingPlanId && billingData.plans[0]) {
        setEditingPlanId(billingData.plans[0].id);
        setPlanDraft(planToDraft(billingData.plans[0]));
      }
      setReadReady(true);
    } catch (e) {
      if (isCurrent() && version === readVersion.current) setErr(e instanceof ApiClientError ? e.message : "Failed to load billing");
    }
  }, [api, isCurrent, requestedTenantId]);

  function startEditPlan(plan: Plan) {
    if (savingPlan || !isCurrent()) return;
    if (editingPlanId !== plan.id && policyDirty && !window.confirm("Discard unsaved channel policy changes before opening another plan?")) return;
    if (!isCurrent()) return;
    setEditingPlanId(plan.id);
    setPlanDraft(planToDraft(plan));
    setNotice(null);
    setErr(null);
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !readReady || !isCurrent() || savingPlan || !editingPlanId || !planDraft) return;
    setSavingPlan(true);
    setErr(null);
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
      if (!isCurrent()) return;
      setNotice(`${updated.displayName} updated. Public pricing will refresh from this catalog.`);
      setPlanDraft(planToDraft(updated));
      await loadBilling();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Failed to update plan");
    } finally {
      if (isCurrent()) setSavingPlan(false);
    }
  }

  async function assignPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !readReady || !isCurrent() || subscriptionPending.current || !tenantId || !planId) return;
    subscriptionPending.current = true; setAssigning(true);
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/admin/subscriptions", {
        tenantId,
        planId,
        status,
      });
      if (!isCurrent()) return;
      setNotice(
        status === "ACTIVE"
          ? "Subscription created and tenant limits updated."
          : "Subscription created.",
      );
      await loadBilling();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Failed to create subscription");
    } finally {
      subscriptionPending.current = false;
      if (isCurrent()) setAssigning(false);
    }
  }

  async function activatePlanRequest(request: PlanRequest) {
    if (!canManage || !readReady || !isCurrent() || subscriptionPending.current || !request.tenant ||
      (request.activationStatus && request.activationStatus !== "REQUESTED")) return;
    const requestedPlanId = request.requestedPlan?.requestedPlanId;
    if (!requestedPlanId) {
      setErr("This request is missing a requested plan id.");
      return;
    }
    subscriptionPending.current = true;
    setErr(null);
    setNotice(null);
    setRequestFeedback(null);
    setActivatingRequestId(request.id);
    try {
      await api.post("/api/v1/admin/subscriptions", {
        tenantId: request.tenant.id,
        planId: requestedPlanId,
        status: "ACTIVE",
        planRequestId: request.id,
      });
      if (!isCurrent()) return;
      setTenantId(request.tenant.id);
      setPlanId(requestedPlanId);
      setStatus("ACTIVE");
      setRequestFeedback({ id: request.id, message: "Requested plan is active." });
      setNotice(
        `${request.tenant.name} is now on ${
          request.requestedPlan?.requestedDisplayName ?? "the requested plan"
        }; tenant limits were updated from the plan catalog.`,
      );
      await loadBilling(request.tenant.id);
    } catch (e) {
      if (isCurrent()) {
        const message = e instanceof ApiClientError ? e.message : "Failed to activate plan request";
        setErr(message); setRequestFeedback({ id: request.id, message: `Activation failed: ${message}`, failed: true });
      }
    } finally {
      subscriptionPending.current = false;
      if (isCurrent()) setActivatingRequestId(null);
    }
  }

  useEffect(() => {
    setRequestedPlan(readRequestedPlanFromWindow());
  }, []);

  useEffect(() => { if (err || notice) feedback.current?.focus(); }, [err, notice]);

  useEffect(() => {
    if (!user) return;
    void loadBilling();
  }, [user, requestedPlan, loadBilling]);

  const planMap = useMemo(() => {
    return new Map((billing?.plans ?? []).map((plan) => [plan.id, plan]));
  }, [billing]);
  const orderedPlans = useMemo(() => orderCatalogPlans(billing?.plans ?? [], publicCatalog), [billing, publicCatalog]);
  const editingPlan = editingPlanId ? planMap.get(editingPlanId) : undefined;

  if (invalidated) return <p role="status" className="p-8 text-sm">The browser account changed. Reopen Billing to continue.</p>;
  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  const visibleBillingTools = billingTools.filter(({ href }) => showPlatformLink(user.platformRole, href));

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Plans & billing</h1>
        <p className="mt-1 text-sm text-slate-500">
          Manage software plans and subscriptions. Businesses with direct billing pay Meta for WhatsApp messages.
        </p>
        {canManage && <Link href="#assign-plan" className="nx-workspace-button mt-3 inline-flex min-h-11 items-center px-4">Assign plan</Link>}
      </header>

      {!canManage && <p role="status" className="nx-surface mb-4 p-3 text-sm">Your role can review billing. Plan changes, subscription assignment and activation require Owner access.</p>}
      {!readReady && err && <button type="button" className="nx-workspace-button mb-4 min-h-11 px-4" onClick={() => void loadBilling()}>Retry billing data</button>}

      {visibleBillingTools.length > 0 && <details className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
        <summary className="cursor-pointer text-sm font-semibold text-slate-900">
          Billing tools
        </summary>
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-3">
          {visibleBillingTools.map(({ href, label }) => (
            <li key={href}>
              <Link className="text-sm font-medium text-emerald-800 underline-offset-4 hover:underline" href={href}>
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </details>}

      {(err || notice) && <div ref={feedback} tabIndex={-1} role={err ? "alert" : "status"} className={`mb-4 rounded-md border p-3 text-sm ${err ? "border-red-200 bg-red-50 text-red-700" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>{err || notice}</div>}
      {requestedPlan && (
        <div className="mb-4 rounded-md border border-slate-200 bg-white p-3 text-sm text-slate-700">
          Requested public plan: <span className="font-semibold">{requestedPlan}</span>.
          Use the plan editor or assign it to a tenant from this page.
        </div>
      )}

      <section className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">MRR</div>
          <div className="mt-2 text-2xl font-semibold">
            {billing ? formatCurrencyFromPaisa(billing.metrics.activeMrrInPaisa) : "-"}
          </div>
          <p className="mt-1 text-xs text-slate-500">Monthly-normalized active subscriptions</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Direct MRR
          </div>
          <div className="mt-2 text-2xl font-semibold">
            {billing ? formatCurrencyFromPaisa(billing.metrics.directMrrInPaisa) : "-"}
          </div>
          <p className="mt-1 text-xs text-slate-500">Customers not attached to a partner</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Partner MRR
          </div>
          <div className="mt-2 text-2xl font-semibold">
            {billing ? formatCurrencyFromPaisa(billing.metrics.partnerMrrInPaisa) : "-"}
          </div>
          <p className="mt-1 text-xs text-slate-500">Revenue from reseller customers</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Active Subscriptions
          </div>
          <div className="mt-2 text-2xl font-semibold">
            {billing?.metrics.activeSubscriptions ?? "-"}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Partner Profit
          </div>
          <div className="mt-2 text-2xl font-semibold">
            {billing
              ? formatCurrencyFromPaisa(billing.metrics.partnerAgencyProfitInPaisa)
              : "-"}
          </div>
          <p className="mt-1 text-xs text-slate-500">{billing?.metrics.planCount ?? "-"} catalog plans</p>
        </div>
      </section>

      <section className="mb-6 overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <div className="text-sm font-semibold">Partner Plan Economics</div>
          <p className="mt-1 text-xs text-slate-500">
            Live reseller MRR and license distribution from active customer subscriptions.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-[760px] w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Partner</th>
                <th className="px-4 py-3">Customers</th>
                <th className="px-4 py-3">MRR</th>
                <th className="px-4 py-3">Agency Profit</th>
                <th className="px-4 py-3">Plan Mix</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {billing?.partnerSummaries.map((partner) => (
                <tr key={partner.partnerTenantId}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{partner.partnerName}</div>
                    <div className="text-xs text-slate-500">
                      {partner.partnerMarginEnabled
                        ? `${(partner.partnerMarginBps / 100).toFixed(1)}% margin enabled`
                        : "Margin disabled"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    <div>{partner.customerCount} customers</div>
                    <div className="text-xs text-slate-500">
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
                  <td className="px-4 py-3 text-slate-600">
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
              {billing?.partnerSummaries.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                    No active partner-owned customer subscriptions yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mb-6 overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">
          Recent Plan Requests
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Tenant</th>
              <th className="px-4 py-3">Requested Plan</th>
              <th className="px-4 py-3">Current Plan</th>
              <th className="px-4 py-3">Requested By</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {billing?.planRequests.map((request) => (
              <tr key={request.id}>
                <td className="px-4 py-3 font-medium">{request.tenant?.name ?? "Customer unavailable"}</td>
                <td className="px-4 py-3">
                  <div className="font-medium">
                    {request.requestedPlan?.requestedDisplayName ?? "-"}
                  </div>
                  {typeof request.requestedPlan?.priceInPaisa === "number" && (
                    <div className="text-xs text-slate-500">
                      {formatCurrencyFromPaisa(request.requestedPlan.priceInPaisa)}
                      /{request.requestedPlan.billingCycle ?? "monthly"}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-slate-600">
                  {request.currentPlan?.displayName ?? request.currentPlan?.planName ?? "None"}
                </td>
                <td className="px-4 py-3 text-slate-600">
                  <div>{request.user?.name ?? "Former account"}</div>
                  <div className="text-xs text-slate-500">{request.user?.email}</div>
                </td>
                <td className="px-4 py-3 text-slate-500">
                  {new Date(request.createdAt).toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => activatePlanRequest(request)}
                    disabled={
                      !canManage || !readReady || assigning ||
                      activatingRequestId !== null ||
                      !request.tenant || (request.activationStatus !== undefined && request.activationStatus !== "REQUESTED") ||
                      !request.requestedPlan?.requestedPlanId
                    }
                    className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {activatingRequestId === request.id ? "Activating..." : request.activationStatus === "ACTIVE" ? "Active" : request.activationStatus === "SUPERSEDED" ? "Superseded" : request.activationStatus === "UNAVAILABLE" ? "Unavailable" : "Activate"}
                  </button>
                  {requestFeedback?.id === request.id && <p role={requestFeedback.failed ? "alert" : "status"} className={`mt-2 text-xs ${requestFeedback.failed ? "text-red-700" : "text-emerald-700"}`}>{requestFeedback.message}</p>}
                </td>
              </tr>
            ))}
            {billing?.planRequests.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                  No plan requests yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="mb-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold">Plans</h2>
            <p className="mt-1 text-xs leading-5 text-slate-600">Current offers match the public customer catalog. Historical rows remain for existing subscriptions and checkout records.</p>
            {readReady && !publicCatalog && <p role="status" className="mt-1 text-xs leading-5 text-amber-800">Current offer status could not be verified. Reload Billing before relying on a catalog label.</p>}
          </div>
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Limits</th>
                <th className="px-4 py-3">Features</th>
                <th className="px-4 py-3">Subs</th>
                <th className="px-4 py-3 text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orderedPlans.map((plan) => (
                <tr key={plan.id}>
                  <td className="px-4 py-3">
                    <div className="font-medium">{plan.displayName}</div>
                    <div className="text-xs text-slate-500">{plan.name}</div>
                    <span className={`mt-1 inline-flex rounded-md border px-2 py-0.5 text-xs font-medium ${planCatalogStatus(plan, publicCatalog) === "current" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-600"}`}>{catalogStatusLabel(planCatalogStatus(plan, publicCatalog))}</span>
                  </td>
                  <td className="px-4 py-3">
                    {formatCurrencyFromPaisa(plan.priceInPaisa)}
                    <span className="text-slate-400">/{plan.billingCycle}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    <div>{formatCompact(plan.contactLimit)} contacts</div>
                    <div>{plan.agentLimit} agents</div>
                    <div>{formatCompact(plan.campaignLimit)} campaigns</div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    <div>{plan.creativeStudioEnabled ? "Creative Studio" : "No creative"}</div>
                    <div>{plan.chatbotEnabled ? "Chatbot" : "No chatbot"}</div>
                    <div>{plan.apiAccessEnabled ? "API access" : "No API access"}</div>
                  </td>
                  <td className="px-4 py-3">{plan._count?.subscriptions ?? 0}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={savingPlan}
                      onClick={() => startEditPlan(plan)}
                      className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
              {!billing && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-500">
                    Loading plans.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="space-y-6">
          {planDraft && (
            <form
              onSubmit={savePlan}
              className="rounded-lg border border-slate-200 bg-white p-4"
            >
              <fieldset disabled={savingPlan || !readReady || !canManage} className="min-w-0">
              <h2 className="text-sm font-semibold">Plan editor</h2>
              <p className="mt-1 text-xs text-slate-500">
                {editingPlan && planCatalogStatus(editingPlan, publicCatalog) === "historical"
                  ? "This historical row is retained for existing subscriptions and checkouts. Editing it does not make it a current public offer. "
                  : "Plan limits apply to subscriptions using this exact plan ID. Current offers also appear in the public customer catalog. "}
                Meta bills verified customer connections directly. The message field below is an optional safety cap.
              </p>
              <label className="mt-4 block text-sm">
                <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                  Plan Name
                </span>
                <input
                  value={planDraft.displayName}
                  onChange={(event) =>
                    setPlanDraft({ ...planDraft, displayName: event.target.value })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                />
              </label>
              <label className="mt-3 block text-sm">
                <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                  Public Description
                </span>
                <textarea
                  value={planDraft.description}
                  onChange={(event) =>
                    setPlanDraft({ ...planDraft, description: event.target.value })
                  }
                  rows={3}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                />
              </label>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <NumberField
                  label="Price (₹)"
                  value={planDraft.priceInRupees}
                  onChange={(value) =>
                    setPlanDraft({ ...planDraft, priceInRupees: value })
                  }
                />
                <label className="block text-sm">
                  <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                    Billing Cycle
                  </span>
                  <select
                    value={planDraft.billingCycle}
                    onChange={(event) =>
                      setPlanDraft({ ...planDraft, billingCycle: event.target.value })
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
                  >
                    <option value="monthly">monthly</option>
                    <option value="annual">annual</option>
                    <option value="custom">custom</option>
                  </select>
                </label>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3">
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
              <div className="mt-4 grid gap-2 text-sm">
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
              <button
                disabled={savingPlan}
                className="mt-4 w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {savingPlan ? "Saving..." : "Save Plan"}
              </button>
              </fieldset>
            </form>
          )}

          {editingPlanId && <PlanEntitlementsPanel key={editingPlanId} planId={editingPlanId} canManage={canManage} onDirtyChange={setPolicyDirty} />}

          <form
            id="assign-plan"
            onSubmit={assignPlan}
            className="scroll-mt-6 rounded-lg border border-slate-200 bg-white p-4"
          >
            <fieldset disabled={!canManage || !readReady || assigning || activatingRequestId !== null}>
            <h2 className="text-sm font-semibold">Assign Plan</h2>
            <p className="mt-1 text-xs text-slate-500">
              Create an active subscription and apply the plan limits to the tenant.
            </p>
            <label className="mt-4 block text-sm">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Tenant
              </span>
              <select
                value={tenantId}
                onChange={(event) => setTenantId(event.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              >
                {tenants.map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>
                    {tenant.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-3 block text-sm">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Plan
              </span>
              <select
                value={planId}
                onChange={(event) => setPlanId(event.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              >
                {orderedPlans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.displayName} - {formatCurrencyFromPaisa(plan.priceInPaisa)}/{plan.billingCycle} · {catalogStatusLabel(planCatalogStatus(plan, publicCatalog))}
                  </option>
                ))}
              </select>
            </label>
            <label className="mt-3 block text-sm">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Status
              </span>
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="PAST_DUE">PAST_DUE</option>
                <option value="CANCELLED">CANCELLED</option>
                <option value="EXPIRED">EXPIRED</option>
              </select>
            </label>
            <button
              disabled={!tenantId || !planId}
              className="mt-4 w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {assigning ? "Creating subscription…" : "Create Subscription"}
            </button>
            {planId && planMap.get(planId) && (
              <p className="mt-3 text-xs text-slate-500">
                Selected plan includes {formatCompact(planMap.get(planId)!.contactLimit)} contacts,{" "}
                {formatCompact(planMap.get(planId)!.campaignLimit)} campaigns, and{" "}
                {formatCompact(planMap.get(planId)!.aiCreditsPerMonth)} AI credits.
              </p>
            )}
            </fieldset>
          </form>
        </div>
      </section>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">
          Recent Subscriptions
        </div>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Tenant</th>
              <th className="px-4 py-3">Plan</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Period End</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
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
            {billing?.subscriptions.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-sm text-slate-500">
                  No subscriptions yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </span>
      <input
        type="number"
        min="0"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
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
    <label className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2">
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
