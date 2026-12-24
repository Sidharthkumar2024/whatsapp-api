"use client";

import { plainWords } from "../../src/lib/utils";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, type ReactNode, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, Minus } from "lucide-react";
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
  return status === "current" ? "Current offer" : status === "historical" ? "Not on sale" : "Status unavailable";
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
  return <Suspense fallback={<PortalLoading />}><BillingRoute /></Suspense>;
}

function BillingRoute() {
  const params = useSearchParams();
  const auth = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });
  if (auth.loading || !auth.user) return <PortalLoading />;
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
  const [cycle, setCycle] = useState("all");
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
    if (editingPlanId === plan.id) return;
    const edited = editingPlanId ? planMap.get(editingPlanId) : undefined;
    const unsaved = policyDirty || Boolean(edited && planDraft && JSON.stringify(planToDraft(edited)) !== JSON.stringify(planDraft));
    if (unsaved && !window.confirm("Discard unsaved changes to this plan before opening another one?")) return;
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
    return <PortalLoading />;
  }

  const visibleBillingTools = billingTools.filter(({ href }) => showPlatformLink(user.platformRole, href));
  const currentPlans = orderedPlans.filter((plan) => planCatalogStatus(plan, publicCatalog) !== "historical");
  const historicalPlans = orderedPlans.filter((plan) => planCatalogStatus(plan, publicCatalog) === "historical");
  const cycles = [...new Set(currentPlans.map((plan) => plan.billingCycle))];
  const shownPlans = currentPlans.filter((plan) => cycle === "all" || plan.billingCycle === cycle);
  const pendingRequests = (billing?.planRequests ?? []).filter((request) => !request.activationStatus || request.activationStatus === "REQUESTED").length;
  const draftDirty = Boolean(editingPlan && planDraft && JSON.stringify(planToDraft(editingPlan)) !== JSON.stringify(planDraft));
  const metrics: Array<[string, string, string]> = [
    ["Monthly revenue", billing ? formatCurrencyFromPaisa(billing.metrics.activeMrrInPaisa) : "–", "All active subscriptions"],
    ["Direct customers", billing ? formatCurrencyFromPaisa(billing.metrics.directMrrInPaisa) : "–", "Per month"],
    ["Through partners", billing ? formatCurrencyFromPaisa(billing.metrics.partnerMrrInPaisa) : "–", "Per month"],
    ["Partner margin", billing ? formatCurrencyFromPaisa(billing.metrics.partnerAgencyProfitInPaisa) : "–", "Kept by partners"],
    ["Active subscriptions", billing ? String(billing.metrics.activeSubscriptions) : "–", `${billing?.metrics.planCount ?? "–"} plans in the catalog`],
  ];
  const planCard = (plan: Plan) => {
    const status = planCatalogStatus(plan, publicCatalog);
    const open = editingPlanId === plan.id;
    return (
      <li key={plan.id} className={`flex flex-col rounded-2xl border bg-[var(--nx-surface)] p-5 ${open ? "border-[var(--ag-green-strong)] shadow-[0_0_0_1px_var(--ag-green-strong)]" : "border-[var(--nx-border)]"}`}>
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-semibold text-[var(--nx-text)]">{plan.displayName}</h3>
          <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${status === "current" ? "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]" : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"}`}>{catalogStatusLabel(status)}</span>
        </div>
        <p className="mt-3 text-3xl font-semibold tracking-tight tabular-nums text-[var(--nx-text)]">{formatCurrencyFromPaisa(plan.priceInPaisa)}<span className="ms-1 text-sm font-normal text-[var(--nx-muted)]">{cycleLabel(plan.billingCycle)}</span></p>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">{plan._count?.subscriptions ?? 0} {plan._count?.subscriptions === 1 ? "subscription" : "subscriptions"}</p>
        <PlanFacts plan={plan} />
        <button type="button" disabled={savingPlan} aria-label={`Edit ${plan.displayName} ${plan.billingCycle}`} aria-pressed={open} onClick={() => { startEditPlan(plan); requestAnimationFrame(() => document.getElementById("plan-editor")?.scrollIntoView({ block: "start" })); }} className="nx-workspace-button mt-5 min-h-10 w-full px-4">{open ? "Editing below" : "Edit plan"}</button>
      </li>
    );
  };

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Plans & billing</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">Prices, limits and subscriptions for the software. Customers pay Meta directly for WhatsApp messages.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/pricing" target="_blank" rel="noopener noreferrer" className="nx-workspace-button min-h-10 px-4">View public pricing</a>
          {canManage && <Link href="#assign-plan" className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">Assign plan</Link>}
        </div>
      </header>

      {!canManage && <p role="status" className="nx-surface mb-4 p-3 text-sm">Your role can review billing. Plan changes, subscription assignment and activation require Owner access.</p>}
      {(err || notice) && <div ref={feedback} tabIndex={-1} role={err ? "alert" : "status"} className={`mb-4 rounded-xl border p-3 text-sm ${err ? "border-[var(--nx-danger-border)] bg-[var(--nx-danger-surface)] text-[var(--nx-danger-text)]" : "border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] text-[var(--nx-text)]"}`}>{err || notice}</div>}
      {!readReady && err && <button type="button" className="nx-workspace-button mb-4 min-h-10 px-4" onClick={() => void loadBilling()}>Retry billing data</button>}
      {requestedPlan && <p className="nx-surface mb-4 p-3 text-sm">Requested public plan: <span className="font-semibold">{requestedPlan}</span>. Edit it below or assign it to a customer.</p>}

      <dl className="nx-surface mb-8 grid grid-cols-2 overflow-hidden md:grid-cols-3 xl:grid-cols-5">
        {metrics.map(([label, value, hint]) => (
          <div key={label} className="border-b border-e border-[var(--nx-border)] p-4 sm:p-5">
            <dt className="text-sm text-[var(--nx-muted)]">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-[var(--nx-text)]">{value}</dd>
            <dd className="mt-0.5 text-xs text-[var(--nx-muted)]">{hint}</dd>
          </div>
        ))}
      </dl>

      {billing && billing.planRequests.length > 0 && (
        <BillingSection title="Plan requests" detail={pendingRequests ? `${pendingRequests} waiting for you. Activating applies the plan and its limits at once.` : "Every request has been handled."}>
          <table className="w-full min-w-[760px] text-sm">
            <thead><tr>{["Customer", "Wants", "Has now", "Asked by", "Date", "Action"].map((name) => <th key={name} className={headCell}>{name}</th>)}</tr></thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {billing.planRequests.map((request) => (
                <tr key={request.id}>
                  <td className={`${cell} font-medium`}>{request.tenant?.name ?? "Customer unavailable"}</td>
                  <td className={cell}>
                    <div className="font-medium">{request.requestedPlan?.requestedDisplayName ?? "–"}</div>
                    {typeof request.requestedPlan?.priceInPaisa === "number" && <div className="text-xs text-[var(--nx-muted)]">{formatCurrencyFromPaisa(request.requestedPlan.priceInPaisa)} {cycleLabel(request.requestedPlan.billingCycle ?? "monthly")}</div>}
                  </td>
                  <td className={cell}>{request.currentPlan?.displayName ?? request.currentPlan?.planName ?? "None"}</td>
                  <td className={cell}><div>{request.user?.name ?? "Former account"}</div><div className="text-xs text-[var(--nx-muted)]">{request.user?.email}</div></td>
                  <td className={`${cell} text-[var(--nx-muted)]`}>{new Date(request.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</td>
                  <td className={cell}>
                    <button type="button" onClick={() => activatePlanRequest(request)}
                      disabled={!canManage || !readReady || assigning || activatingRequestId !== null || !request.tenant || (request.activationStatus !== undefined && request.activationStatus !== "REQUESTED") || !request.requestedPlan?.requestedPlanId}
                      className="nx-workspace-button nx-workspace-button-primary min-h-8 rounded-lg px-3 text-xs">
                      {activatingRequestId === request.id ? "Activating..." : request.activationStatus === "ACTIVE" ? "Active" : request.activationStatus === "SUPERSEDED" ? "Superseded" : request.activationStatus === "UNAVAILABLE" ? "Unavailable" : "Activate"}
                    </button>
                    {requestFeedback?.id === request.id && <p role={requestFeedback.failed ? "alert" : "status"} className={`mt-2 text-xs ${requestFeedback.failed ? "text-[var(--nx-danger-text)]" : "text-[var(--ag-green-strong)]"}`}>{requestFeedback.message}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </BillingSection>
      )}

      <section aria-labelledby="plans-heading" className="mb-8">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="plans-heading" className="text-lg font-semibold text-[var(--nx-text)]">Plans</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">Current offers are what customers see on the pricing page.</p>
          </div>
          {cycles.length > 1 && (
            <div role="group" aria-label="Billing cycle" className="nx-workspace-tabs max-w-full">
              {["all", ...cycles].map((value) => <button key={value} type="button" aria-pressed={cycle === value} onClick={() => setCycle(value)} className="nx-workspace-tab min-h-10 px-3">{value === "all" ? "All" : plainWords(value)}</button>)}
            </div>
          )}
        </div>
        {readReady && !publicCatalog && <p role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Current offer status could not be verified. Reload Billing before relying on a catalog label.</p>}
        {!billing && !err && <p role="status" className="nx-surface p-6 text-sm text-[var(--nx-muted)]">Loading plans…</p>}
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{shownPlans.map(planCard)}</ul>
        {historicalPlans.length > 0 && (
          <details className="mt-4">
            <summary className="cursor-pointer text-sm font-medium text-[var(--nx-text)]">Older plans still in use ({historicalPlans.length})</summary>
            <p className="mt-2 text-sm text-[var(--nx-muted)]">New customers cannot buy these. They stay for existing subscriptions and payment records.</p>
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{historicalPlans.map(planCard)}</ul>
          </details>
        )}
      </section>

      {planDraft && editingPlan && (
        <section id="plan-editor" aria-labelledby="plan-editor-heading" className="mb-8 scroll-mt-20 space-y-6">
          <form onSubmit={savePlan} className="nx-surface overflow-hidden">
            <fieldset disabled={savingPlan || !readReady || !canManage} className="min-w-0">
              <div className="grid lg:grid-cols-[minmax(0,1fr)_320px]">
                <div className="space-y-8 p-5 sm:p-6">
                  <div>
                    <h2 id="plan-editor-heading" className="text-lg font-semibold text-[var(--nx-text)]">Edit {editingPlan.displayName}</h2>
                    <p className="mt-1 text-sm text-[var(--nx-muted)]">
                      {planCatalogStatus(editingPlan, publicCatalog) === "historical" ? "This older plan is kept for existing subscriptions. Editing it does not put it back on sale." : "Saving updates the public pricing page too."}
                      {" "}{editingPlan._count?.subscriptions ? `${editingPlan._count.subscriptions} existing ${editingPlan._count.subscriptions === 1 ? "subscription uses" : "subscriptions use"} this plan.` : ""}
                    </p>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Plan name"><input required value={planDraft.displayName} onChange={(event) => setPlanDraft({ ...planDraft, displayName: event.target.value })} className={input} /></Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Price (₹)"><input type="number" min="0" step="0.01" value={planDraft.priceInRupees} onChange={(event) => setPlanDraft({ ...planDraft, priceInRupees: event.target.value })} className={input} /></Field>
                      <Field label="Billed"><select value={planDraft.billingCycle} onChange={(event) => setPlanDraft({ ...planDraft, billingCycle: event.target.value })} className={input}><option value="monthly">Monthly</option><option value="annual">Annual</option><option value="custom">Custom</option></select></Field>
                    </div>
                    <div className="sm:col-span-2"><Field label="Description on the pricing page"><textarea rows={2} value={planDraft.description} onChange={(event) => setPlanDraft({ ...planDraft, description: event.target.value })} className={`${input} py-2`} /></Field></div>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--nx-text)]">Limits</h3>
                    <div className="mt-3 grid grid-cols-2 gap-4 md:grid-cols-3">
                      {LIMITS.map(([key, label, hint]) => (
                        <Field key={key} label={label} hint={hint}><input type="number" min="0" value={planDraft[key]} placeholder={key === "connectedNumberLimit" ? "No limit" : undefined} onChange={(event) => setPlanDraft({ ...planDraft, [key]: event.target.value })} className={input} /></Field>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--nx-text)]">Included tools</h3>
                    <div className="mt-2 divide-y divide-[var(--nx-border)]">
                      {TOOLS.map(([key, label, hint]) => (
                        <label key={key} className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-2">
                          <span><span className="block text-sm font-medium text-[var(--nx-text)]">{label}</span><span className="block text-xs text-[var(--nx-muted)]">{hint}</span></span>
                          <input type="checkbox" role="switch" checked={planDraft[key]} onChange={(event) => setPlanDraft({ ...planDraft, [key]: event.target.checked })} className="peer sr-only" />
                          <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full bg-[var(--nx-border-strong)] transition-colors after:absolute after:start-0.5 after:top-0.5 after:size-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-[#126641] peer-checked:after:translate-x-5 rtl:peer-checked:after:-translate-x-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--nx-focus-ring)] peer-disabled:opacity-50" />
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
                <aside aria-label="Plan preview" className="border-t border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-5 sm:p-6 lg:border-s lg:border-t-0">
                  <p className="text-sm font-medium text-[var(--nx-muted)]">Preview</p>
                  <div className="mt-3 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5">
                    <p className="font-semibold text-[var(--nx-text)]">{planDraft.displayName || "Plan name"}</p>
                    <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums text-[var(--nx-text)]">{formatCurrencyFromPaisa(Math.max(0, Math.round(Number(planDraft.priceInRupees || 0) * 100)))}<span className="ms-1 text-sm font-normal text-[var(--nx-muted)]">{cycleLabel(planDraft.billingCycle)}</span></p>
                    {planDraft.billingCycle === "annual" && <p className="mt-1 text-xs text-[var(--nx-muted)]">{formatCurrencyFromPaisa(Math.round(Number(planDraft.priceInRupees || 0) * 100 / 12))} a month</p>}
                    {planDraft.description && <p className="mt-3 text-sm text-[var(--nx-muted)]">{planDraft.description}</p>}
                    <PlanFacts plan={draftToFacts(planDraft)} />
                  </div>
                  <div className="mt-4 flex flex-col gap-2">
                    <button disabled={savingPlan || !draftDirty} className="nx-workspace-button nx-workspace-button-primary min-h-10 w-full px-4 disabled:opacity-50">{savingPlan ? "Saving..." : "Save Plan"}</button>
                    {draftDirty && <button type="button" onClick={() => setPlanDraft(planToDraft(editingPlan))} className="nx-workspace-button min-h-10 w-full px-4">Undo changes</button>}
                    <p role="status" className="text-xs text-[var(--nx-muted)]">{draftDirty ? "You have unsaved changes." : "Everything is saved."}</p>
                  </div>
                </aside>
              </div>
            </fieldset>
          </form>
          <PlanEntitlementsPanel key={editingPlan.id} planId={editingPlan.id} canManage={canManage} onDirtyChange={setPolicyDirty} />
        </section>
      )}

      <form id="assign-plan" onSubmit={assignPlan} className="nx-surface mb-8 scroll-mt-20 p-5 sm:p-6">
        <fieldset disabled={!canManage || !readReady || assigning || activatingRequestId !== null} className="min-w-0">
          <h2 className="text-lg font-semibold text-[var(--nx-text)]">Assign Plan</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Starts a subscription for a customer and applies the plan’s limits.</p>
          <div className="mt-4 grid items-end gap-4 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_minmax(0,.7fr)_auto]">
            <Field label="Tenant"><select value={tenantId} onChange={(event) => setTenantId(event.target.value)} className={input}>{tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}</select></Field>
            <Field label="Plan"><select value={planId} onChange={(event) => setPlanId(event.target.value)} className={input}>{orderedPlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.displayName} - {formatCurrencyFromPaisa(plan.priceInPaisa)}/{plan.billingCycle} · {catalogStatusLabel(planCatalogStatus(plan, publicCatalog))}</option>)}</select></Field>
            <Field label="Status"><select value={status} onChange={(event) => setStatus(event.target.value)} className={input}><option value="ACTIVE">Active</option><option value="PAST_DUE">Past due</option><option value="CANCELLED">Cancelled</option><option value="EXPIRED">Expired</option></select></Field>
            <button disabled={!tenantId || !planId} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">{assigning ? "Creating subscription…" : "Create Subscription"}</button>
          </div>
        </fieldset>
      </form>

      <BillingSection title="Subscriptions" detail="The most recent subscriptions and when each one ends.">
        <table className="w-full min-w-[560px] text-sm">
          <thead><tr>{["Customer", "Plan", "Status", "Ends"].map((name) => <th key={name} className={headCell}>{name}</th>)}</tr></thead>
          <tbody className="divide-y divide-[var(--nx-border)]">
            {billing?.subscriptions.map((subscription) => {
              const days = Math.ceil((new Date(subscription.currentPeriodEnd).getTime() - Date.now()) / 86_400_000);
              const ending = subscription.status === "ACTIVE" && days <= 7;
              return (
                <tr key={subscription.id}>
                  <td className={cell}><Link href={`/tenants/${encodeURIComponent(subscription.tenant.id)}`} className="font-medium hover:underline">{subscription.tenant.name}</Link>{subscription.tenant.parentTenant && <div className="text-xs text-[var(--nx-muted)]">{subscription.tenant.parentTenant.name}</div>}</td>
                  <td className={cell}>{subscription.plan.displayName}</td>
                  <td className={cell}><span className={`rounded-md px-2 py-0.5 text-xs font-medium ${subscription.status === "ACTIVE" ? "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]" : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"}`}>{plainWords(subscription.status)}</span></td>
                  <td className={cell}>{new Date(subscription.currentPeriodEnd).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}{ending && <span className="ms-2 text-xs font-medium text-amber-700">{days < 0 ? "Overdue" : days === 0 ? "Today" : `${days} ${days === 1 ? "day" : "days"} left`}</span>}</td>
                </tr>
              );
            })}
            {billing?.subscriptions.length === 0 && <tr><td colSpan={4} className="px-4 py-10 text-center text-sm text-[var(--nx-muted)]">No subscriptions yet.</td></tr>}
          </tbody>
        </table>
      </BillingSection>

      <BillingSection title="Partner revenue" detail="Monthly revenue and margin from customers who belong to a partner.">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr>{["Partner", "Customers", "Per month", "Partner margin", "Plans"].map((name) => <th key={name} className={headCell}>{name}</th>)}</tr></thead>
          <tbody className="divide-y divide-[var(--nx-border)]">
            {billing?.partnerSummaries.map((partner) => (
              <tr key={partner.partnerTenantId}>
                <td className={`${cell} font-medium`}>{partner.partnerName}</td>
                <td className={cell}>{partner.customerCount}<div className="text-xs text-[var(--nx-muted)]">{partner.activeSubscriptions} active subscriptions</div></td>
                <td className={`${cell} tabular-nums`}>{formatCurrencyFromPaisa(partner.baseMrrInPaisa)}</td>
                <td className={`${cell} tabular-nums`}>{formatCurrencyFromPaisa(partner.agencyProfitInPaisa)}<div className="text-xs text-[var(--nx-muted)]">{partner.partnerMarginEnabled ? `${(partner.partnerMarginBps / 100).toFixed(1)}%` : "Margin off"}</div></td>
                <td className={cell}>{partner.planBreakdown.map((plan) => `${plan.name}: ${plan.count}`).join(", ")}</td>
              </tr>
            ))}
            {billing?.partnerSummaries.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-sm text-[var(--nx-muted)]">No partner customers have an active subscription yet.</td></tr>}
          </tbody>
        </table>
      </BillingSection>

      {visibleBillingTools.length > 0 && (
        <nav aria-label="Billing tools">
          <h2 className="mb-3 text-lg font-semibold text-[var(--nx-text)]">Related settings</h2>
          <ul className="flex flex-wrap gap-2">{visibleBillingTools.map(({ href, label }) => <li key={href}><Link className="nx-workspace-button min-h-10 px-4" href={href}>{label}</Link></li>)}</ul>
        </nav>
      )}
    </DashboardShell>
  );
}

const input = "nx-workspace-field block min-h-10 w-full rounded-xl px-3 text-sm";
const headCell = "whitespace-nowrap px-4 py-3 text-start text-xs font-medium text-[var(--nx-muted)]";
const cell = "px-4 py-3 align-top text-[var(--nx-text)]";
const LIMITS = [
  ["contactLimit", "Contacts", ""], ["agentLimit", "Team members", ""], ["campaignLimit", "Campaigns", ""], ["aiCreditsPerMonth", "AI credits", "Each month"],
  ["connectedNumberLimit", "WhatsApp numbers", "Leave empty for no limit"], ["messageQuota", "Message safety cap", "Meta still bills the customer directly"],
] as const;
const TOOLS = [
  ["chatbotEnabled", "Chatbots and automation", "Flow builder, triggers and automatic replies"], ["creativeStudioEnabled", "AI Creative Studio", "Copy, images and campaign ideas"],
  ["adsIntegrationEnabled", "Ads", "Click-to-WhatsApp ads and lead forms"], ["apiAccessEnabled", "API access", "API keys and webhooks"],
] as const;

function cycleLabel(value: string) {
  return value === "monthly" ? "a month" : value === "annual" ? "a year" : "custom term";
}

type Facts = Pick<Plan, "contactLimit" | "agentLimit" | "campaignLimit" | "aiCreditsPerMonth" | "chatbotEnabled" | "adsIntegrationEnabled" | "creativeStudioEnabled" | "apiAccessEnabled">;

function draftToFacts(draft: PlanDraft): Facts {
  return { ...draft, contactLimit: parsePositiveInt(draft.contactLimit, 1), agentLimit: parsePositiveInt(draft.agentLimit, 1), campaignLimit: parsePositiveInt(draft.campaignLimit, 1), aiCreditsPerMonth: parsePositiveInt(draft.aiCreditsPerMonth, 0) };
}

function PlanFacts({ plan }: { plan: Facts }) {
  const limits = [[plan.contactLimit, "contacts"], [plan.agentLimit, "team members"], [plan.campaignLimit, "campaigns"], [plan.aiCreditsPerMonth, "AI credits"]] as const;
  return (
    <>
      <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-[var(--nx-border)] pt-4 text-sm">
        {limits.map(([value, label]) => <div key={label} className="flex flex-col"><dt className="order-2 text-xs text-[var(--nx-muted)]">{label}</dt><dd className="font-semibold tabular-nums text-[var(--nx-text)]">{formatCompact(value)}</dd></div>)}
      </dl>
      <ul className="mt-4 flex-1 space-y-1.5 text-sm">
        {TOOLS.map(([key, label]) => (
          <li key={key} className={`flex items-center gap-2 ${plan[key] ? "text-[var(--nx-text)]" : "text-[var(--nx-muted)]"}`}>
            {plan[key] ? <Check aria-hidden="true" className="size-4 shrink-0 text-[var(--ag-green-strong)]" /> : <Minus aria-hidden="true" className="size-4 shrink-0" />}
            {label}{!plan[key] && <span className="sr-only"> not included</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

function BillingSection({ title, detail, children }: { title: string; detail: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="nx-surface mb-8 overflow-hidden">
      <div className="border-b border-[var(--nx-border)] px-4 py-4 sm:px-5"><h2 className="text-lg font-semibold text-[var(--nx-text)]">{title}</h2><p className="mt-0.5 text-sm text-[var(--nx-muted)]">{detail}</p></div>
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block text-sm"><span className="mb-1.5 block font-medium text-[var(--nx-text)]">{label}</span>{children}{hint && <span aria-hidden="true" className="mt-1 block text-xs text-[var(--nx-muted)]">{hint}</span>}</label>;
}
