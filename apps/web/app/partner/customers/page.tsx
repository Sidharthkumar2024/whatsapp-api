"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Copy,
  Download,
  KeyRound,
  MessageCircle,
  PauseCircle,
  Plus,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { CustomerWhatsAppConnectionDialog } from "../../../src/components/CustomerWhatsAppConnectionDialog";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";
import {
  SupportAccessDialog,
  type SupportAccessCustomer,
} from "../../../src/components/SupportAccessDialog";

interface PlanOption {
  id: string;
  name: string;
  displayName: string;
  description?: string | null;
  messageQuota: number;
  contactLimit: number;
  agentLimit: number;
  aiCreditsPerMonth: number;
  campaignLimit: number;
  features: string[];
}

interface CustomerTenant {
  id: string;
  name: string;
  status: string;
  createdAt: string;
  loginUrl: string;
  partnerActivationDueAt?: string | null;
  partnerActivationSuspendedAt?: string | null;
  primaryAdmin?: {
    id: string;
    email: string;
    name: string;
    status: string;
    emailVerified: string | null;
    lastLoginAt: string | null;
  } | null;
  messageQuotaPerMonth: number;
  contactLimit: number;
  agentLimit: number;
  aiCreditsPerMonth: number;
  campaignLimit: number;
  _count: { users: number; contacts: number; campaigns: number };
  subscriptions?: Array<{
    id: string;
    status: string;
    isTrial?: boolean;
    trialEndsAt?: string | null;
    currentPeriodEnd: string;
    plan: {
      id: string;
      name: string;
      displayName: string;
    };
  }>;
}

interface AdminResetResult {
  customerName: string;
  admin: {
    id: string;
    email: string;
    name: string;
    status: string;
    emailVerified: string | null;
    lastLoginAt: string | null;
  };
  loginUrl: string;
  temporaryPassword: string;
}

interface CustomerProvisionResult {
  tenant: { name: string };
  admin: { email: string };
  loginUrl: string;
}

interface AccountReview {
  planName: string;
  terms: {
    subscriptionId: string;
    planId: string;
    currentPeriodEnd: string;
    level: "BASIC" | "FULL";
    chargedPaise: number;
    funding: "INCLUDED" | "PREPAID" | "WALLET" | "NO_CHARGE";
  };
}

const blankCustomerForm = {
  name: "",
  adminEmail: "",
  adminName: "",
  adminPassword: "",
  planId: "",
  industry: "",
  seedStarterPack: true,
};

function formatMoney(paise: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(paise / 100);
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("en-IN").format(value);
}

function usagePercent(used: number, limit: number) {
  if (!limit) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

function usageTone(percent: number) {
  if (percent >= 90) return "bg-red-500";
  if (percent >= 70) return "bg-amber-500";
  return "bg-emerald-500";
}

function statusBadgeClass(status: string) {
  if (status === "ACTIVE") {
    return "bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-300";
  }
  if (status === "SUSPENDED") {
    return "bg-amber-500/10 text-amber-700 ring-amber-500/20 dark:text-amber-300";
  }
  return "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)] ring-[var(--nx-border)]";
}

function maxUsagePercent(customer: CustomerTenant) {
  return Math.max(
    usagePercent(customer._count.contacts, customer.contactLimit),
    usagePercent(customer._count.users, customer.agentLimit),
    usagePercent(customer._count.campaigns, customer.campaignLimit),
  );
}

function needsAdminAttention(customer: CustomerTenant) {
  return (
    !customer.primaryAdmin ||
    !customer.primaryAdmin.emailVerified ||
    !customer.primaryAdmin.lastLoginAt
  );
}

function csvValue(value: string | number | null | undefined) {
  const raw = value === null || value === undefined ? "" : String(value);
  return `"${raw.replace(/"/g, '""')}"`;
}

function formatDateTime(value?: string | null) {
  if (!value) return "Never";
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function PartnerCustomersPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });
  const canManagePortfolio = Boolean(user && user.partnerRole !== "STAFF");
  const canManageFinance = Boolean(user && (!user.partnerRole || user.partnerRole === "OWNER"));
  const [customers, setCustomers] = useState<CustomerTenant[]>([]);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(blankCustomerForm);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [planFilter, setPlanFilter] = useState("ALL");
  const [usageFilter, setUsageFilter] = useState("ALL");
  const [adminHealthFilter, setAdminHealthFilter] = useState("ALL");
  const [customersLoading, setCustomersLoading] = useState(false);
  const [chargingCustomerId, setChargingCustomerId] = useState<string | null>(null);
  const [changingPlanCustomerId, setChangingPlanCustomerId] = useState<
    string | null
  >(null);
  const [changingStatusCustomerId, setChangingStatusCustomerId] = useState<
    string | null
  >(null);
  const [resettingAdminCustomerId, setResettingAdminCustomerId] = useState<
    string | null
  >(null);
  const [copiedAdminCustomerId, setCopiedAdminCustomerId] = useState<
    string | null
  >(null);
  const [adminResetResult, setAdminResetResult] =
    useState<AdminResetResult | null>(null);
  const [createdCustomer, setCreatedCustomer] = useState<CustomerProvisionResult | null>(null);
  const [whatsAppCustomer, setWhatsAppCustomer] = useState<Pick<CustomerTenant, "id" | "name"> | null>(null);
  const [supportCustomer, setSupportCustomer] =
    useState<SupportAccessCustomer | null>(null);

  const refresh = useCallback(async (nextSearch: string) => {
    setCustomersLoading(true);
    try {
      const params = new URLSearchParams({ limit: "50" });
      const normalizedSearch = nextSearch.trim();
      if (normalizedSearch) params.set("search", normalizedSearch);
      const res = await api.get<CustomerTenant[]>(
        `/api/v1/partner/customers?${params.toString()}`,
      );
      setCustomers(res);
      setErr(null);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to load");
    } finally {
      setCustomersLoading(false);
    }
  }, []);

  const loadPlans = useCallback(async () => {
    try {
      const res = await api.get<PlanOption[]>("/api/v1/partner/plans");
      setPlans(res);
      setForm((current) => ({
        ...current,
        planId: current.planId || res[0]?.id || "",
      }));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to load plans");
    }
  }, []);

  useEffect(() => {
    if (canManagePortfolio) {
      void refresh("");
      void loadPlans();
    }
  }, [canManagePortfolio, loadPlans, refresh]);

  async function createCustomer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setCreatedCustomer(null);
    try {
      const created = await api.post<CustomerProvisionResult>("/api/v1/partner/customers", {
        ...form,
        planId: form.planId || undefined,
        industry: form.industry.trim() || undefined,
      });
      setCreatedCustomer(created);
      setShowForm(false);
      setForm({ ...blankCustomerForm, planId: plans[0]?.id || "" });
      await refresh(search);
    } catch (ex) {
      setErr(ex instanceof ApiClientError ? ex.message : "Create failed");
    } finally {
      setBusy(false);
    }
  }

  async function changeCustomerPlan(customerId: string, planId: string) {
    if (!planId) return;
    setChangingPlanCustomerId(customerId);
    try {
      const updated = await api.patch<CustomerTenant>(
        `/api/v1/partner/customers/${customerId}/plan`,
        { planId },
      );
      setCustomers((current) =>
        current.map((customer) =>
          customer.id === customerId
            ? {
                ...customer,
                ...updated,
                primaryAdmin: updated.primaryAdmin ?? customer.primaryAdmin,
              }
            : customer,
        ),
      );
      setErr(null);
    } catch (ex) {
      setErr(ex instanceof ApiClientError ? ex.message : "Plan change failed");
    } finally {
      setChangingPlanCustomerId(null);
    }
  }

  async function chargeCustomerAccount(customer: CustomerTenant, action: "activate" | "renew") {
    if (!canManageFinance || chargingCustomerId) return;
    const verb = action === "activate" ? "Activate" : "Renew";
    const complete = action === "activate" ? "Activated" : "Renewed";
    const endpoint = `/api/v1/partner/customers/${customer.id}/${action}`;
    const session = captureBrowserSession();
    setErr(null);
    setNotice(null);
    setChargingCustomerId(customer.id);
    try {
      const { planName, terms } = await api.get<AccountReview>(endpoint);
      if (!browserSessionIsCurrent(session)) return;
      const funding = {
        INCLUDED: "Uses one included account.",
        PREPAID: "Uses one prepaid bundle account.",
        WALLET: "Paid from your partner wallet.",
        NO_CHARGE: "No account charge is due.",
      }[terms.funding];
      const payment = `${funding} Partner wallet charge ${formatMoney(terms.chargedPaise)}.`;
      if (!window.confirm(`${verb} ${customer.name} on ${planName} (${terms.level.toLowerCase()}) for one year?\n\n${payment}`)) return;
      if (!browserSessionIsCurrent(session)) return;
      await api.post(endpoint, { expectedQuote: terms });
      if (!browserSessionIsCurrent(session)) return;
      setNotice(`${complete} ${customer.name}. ${payment}`);
      await refresh(search);
    } catch (error) {
      if (browserSessionIsCurrent(session)) setErr(error instanceof ApiClientError ? error.message : `Unable to ${action} this customer.`);
    } finally {
      setChargingCustomerId(null);
    }
  }

  async function changeCustomerStatus(
    customer: CustomerTenant,
    status: "ACTIVE" | "SUSPENDED",
  ) {
    if (customer.status === status) return;
    const isSuspending = status === "SUSPENDED";
    const confirmed = window.confirm(
      isSuspending
        ? `Suspend ${customer.name}? Their users will lose access to the customer account.`
        : `Reactivate ${customer.name}? Their users will regain access to the customer account.`,
    );
    if (!confirmed) return;

    setChangingStatusCustomerId(customer.id);
    try {
      const updated = await api.patch<CustomerTenant>(
        `/api/v1/partner/customers/${customer.id}/status`,
        { status },
      );
      setCustomers((current) =>
        current.map((item) =>
          item.id === customer.id
            ? {
                ...item,
                ...updated,
                primaryAdmin: updated.primaryAdmin ?? item.primaryAdmin,
              }
            : item,
        ),
      );
      setErr(null);
    } catch (ex) {
      setErr(
        ex instanceof ApiClientError ? ex.message : "Status change failed",
      );
    } finally {
      setChangingStatusCustomerId(null);
    }
  }

  async function resetCustomerAdminAccess(customer: CustomerTenant) {
    const confirmed = window.confirm(
      `Reset the primary admin password for ${customer.name}? A new temporary password will be shown once.`,
    );
    if (!confirmed) return;

    setResettingAdminCustomerId(customer.id);
    try {
      const reset = await api.post<Omit<AdminResetResult, "customerName">>(
        `/api/v1/partner/customers/${customer.id}/admin-reset`,
        {},
      );
      setAdminResetResult({ ...reset, customerName: customer.name });
      setCustomers((current) =>
        current.map((item) =>
          item.id === customer.id
            ? {
                ...item,
                primaryAdmin: {
                  id: reset.admin.id,
                  email: reset.admin.email,
                  name: reset.admin.name,
                  status: reset.admin.status,
                  emailVerified: reset.admin.emailVerified,
                  lastLoginAt: reset.admin.lastLoginAt,
                },
              }
            : item,
        ),
      );
      setErr(null);
    } catch (ex) {
      setErr(ex instanceof ApiClientError ? ex.message : "Admin reset failed");
    } finally {
      setResettingAdminCustomerId(null);
    }
  }

  async function copyAdminDetails(customer: CustomerTenant) {
    if (!customer.primaryAdmin || !customer.loginUrl) return;
    const text = [
      `Customer: ${customer.name}`,
      `Admin: ${customer.primaryAdmin.name}`,
      `Email: ${customer.primaryAdmin.email}`,
      `Login: ${customer.loginUrl}`,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      setCopiedAdminCustomerId(customer.id);
      window.setTimeout(() => {
        setCopiedAdminCustomerId((current) =>
          current === customer.id ? null : current,
        );
      }, 1800);
      setErr(null);
    } catch {
      setErr("Could not copy admin details. Please copy the email manually.");
    }
  }

  function exportFilteredCustomers() {
    const headers = [
      "Customer",
      "Status",
      "Admin name",
      "Admin email",
      "Admin status",
      "Admin verified",
      "Admin last login",
      "Plan",
      "Renewal date",
      "Contacts used",
      "Contact limit",
      "Agents used",
      "Agent limit",
      "Campaigns used",
      "Campaign limit",
      "Max usage %",
      "Created date",
    ];
    const rows = filteredCustomers.map((customer) => {
      const subscription = customer.subscriptions?.[0];
      return [
        customer.name,
        customer.status,
        customer.primaryAdmin?.name ?? "",
        customer.primaryAdmin?.email ?? "",
        customer.primaryAdmin?.status ?? "",
        customer.primaryAdmin?.emailVerified ? "Yes" : "No",
        customer.primaryAdmin?.lastLoginAt
          ? new Date(customer.primaryAdmin.lastLoginAt).toISOString()
          : "",
        subscription?.plan.displayName ?? "No plan",
        subscription?.currentPeriodEnd
          ? new Date(subscription.currentPeriodEnd).toISOString().slice(0, 10)
          : "",
        customer._count.contacts,
        customer.contactLimit,
        customer._count.users,
        customer.agentLimit,
        customer._count.campaigns,
        customer.campaignLimit,
        maxUsagePercent(customer),
        new Date(customer.createdAt).toISOString().slice(0, 10),
      ];
    });
    const csv = [headers, ...rows]
      .map((row) => row.map((value) => csvValue(value)).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `partner-customers-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  const selectedPlan = plans.find((plan) => plan.id === form.planId);
  const statusOptions = useMemo(
    () =>
      Array.from(new Set(customers.map((customer) => customer.status))).sort(),
    [customers],
  );
  const filteredCustomers = customers.filter((customer) => {
    const activePlanId = customer.subscriptions?.[0]?.plan.id ?? "NO_PLAN";
    const matchesStatus =
      statusFilter === "ALL" || customer.status === statusFilter;
    const matchesPlan = planFilter === "ALL" || activePlanId === planFilter;
    const maxUsage = maxUsagePercent(customer);
    const matchesUsage =
      usageFilter === "ALL" ||
      (usageFilter === "AT_RISK" && maxUsage >= 70) ||
      (usageFilter === "OVER_LIMIT" && maxUsage >= 100);
    const matchesAdminHealth =
      adminHealthFilter === "ALL" ||
      (adminHealthFilter === "ATTENTION" && needsAdminAttention(customer)) ||
      (adminHealthFilter === "NO_ADMIN" && !customer.primaryAdmin) ||
      (adminHealthFilter === "UNVERIFIED" &&
        !!customer.primaryAdmin &&
        !customer.primaryAdmin.emailVerified) ||
      (adminHealthFilter === "NEVER_LOGIN" &&
        !!customer.primaryAdmin &&
        !customer.primaryAdmin.lastLoginAt);
    return matchesStatus && matchesPlan && matchesUsage && matchesAdminHealth;
  });
  const portfolioSummary = useMemo(() => {
    const activeCustomers = customers.filter(
      (customer) => customer.status === "ACTIVE",
    ).length;
    const awaitingActivation = customers.filter(
      (customer) => customer.subscriptions?.[0]?.isTrial || customer.partnerActivationSuspendedAt,
    ).length;
    const quotaRiskCustomers = customers.filter((customer) => {
      const contactPercent = usagePercent(
        customer._count.contacts,
        customer.contactLimit,
      );
      const agentPercent = usagePercent(
        customer._count.users,
        customer.agentLimit,
      );
      const campaignPercent = usagePercent(
        customer._count.campaigns,
        customer.campaignLimit,
      );
      return Math.max(contactPercent, agentPercent, campaignPercent) >= 70;
    }).length;
    const unplannedCustomers = customers.filter(
      (customer) => !customer.subscriptions?.[0],
    ).length;
    const adminAttentionCustomers =
      customers.filter(needsAdminAttention).length;
    return {
      totalCustomers: customers.length,
      activeCustomers,
      awaitingActivation,
      quotaRiskCustomers,
      unplannedCustomers,
      adminAttentionCustomers,
    };
  }, [customers]);

  if (loading || !user) {
    return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>;
  }
  if (!canManagePortfolio) {
    return (
      <PartnerShell user={user} signOut={signOut}>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Customers</h1>
        <p className="mt-2 text-sm text-[var(--nx-muted)]">Ask a partner owner or admin to manage customer accounts.</p>
      </PartnerShell>
    );
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-7 flex flex-col gap-5 2xl:flex-row 2xl:items-center 2xl:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Customers</h1>
          <p className="text-sm text-[var(--nx-muted)]">
            Business accounts under your agency, provisioned from the live plan
            catalog.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form
            className="flex w-full min-w-0 items-center gap-2 sm:w-auto"
            onSubmit={(event) => {
              event.preventDefault();
              void refresh(search);
            }}
          >
            <input
              className="nx-workspace-field min-h-12 w-full min-w-0 sm:w-64"
              type="search"
              aria-label="Search customer or admin"
              placeholder="Search customer or admin"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <button
              type="submit"
              disabled={customersLoading}
              className="nx-workspace-button min-h-12 px-4"
            >
              <Search className="h-4 w-4" />
              Search
            </button>
          </form>
          <button
            type="button"
            onClick={() => void refresh(search)}
            disabled={customersLoading}
            className="nx-workspace-button min-h-12 px-4"
          >
            <RefreshCw
              className={`h-4 w-4 ${customersLoading ? "animate-spin" : ""}`}
            />
            {customersLoading ? "Refreshing…" : "Refresh"}
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            aria-expanded={showForm}
            aria-controls="partner-customer-create"
            className="nx-workspace-button nx-workspace-button-primary min-h-12 px-4"
          >
            <Plus className="h-4 w-4" />
            Add customer
          </button>
        </div>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <SummaryCard
          label="Total customers"
          value={formatNumber(portfolioSummary.totalCustomers)}
          detail={`${formatNumber(portfolioSummary.activeCustomers)} active`}
        />
        <SummaryCard
          label="Awaiting activation"
          value={formatNumber(portfolioSummary.awaitingActivation)}
          detail="Trials and accounts paused for unpaid activation"
        />
        <SummaryCard
          label="Quota risk"
          value={formatNumber(portfolioSummary.quotaRiskCustomers)}
          detail="At or above 70% of a key limit"
        />
        <SummaryCard
          label="Admin attention"
          value={formatNumber(portfolioSummary.adminAttentionCustomers)}
          detail="No admin, unverified, or never logged in"
        />
        <SummaryCard
          label="No plan"
          value={formatNumber(portfolioSummary.unplannedCustomers)}
          detail="Customers using manual defaults"
        />
      </div>

      {err && <div role="alert" className="mb-4 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">{err}</div>}
      {notice && <p role="status" className="nx-surface mb-4 p-4 text-sm">{notice}</p>}

      {createdCustomer && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-4">
          <div role="status">
            <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">Created {createdCustomer.tenant.name}</p>
            <p className="mt-1 text-sm text-emerald-800 dark:text-emerald-200">Share the sign-in link and the temporary password securely with {createdCustomer.admin.email}.</p>
            <a className="mt-2 inline-flex text-sm font-semibold text-emerald-800 dark:text-emerald-200 underline" href={createdCustomer.loginUrl} target="_blank" rel="noopener noreferrer">
              Customer sign-in <ArrowUpRight className="ml-1 h-4 w-4" />
            </a>
          </div>
          <button type="button" className="text-sm font-medium text-emerald-800 dark:text-emerald-200 underline" onClick={() => setCreatedCustomer(null)}>
            Dismiss
          </button>
        </div>
      )}

      {adminResetResult && (
        <div className="mb-4 rounded-lg border border-amber-500/20 bg-amber-500/10 p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <p className="text-sm font-semibold text-amber-800 dark:text-amber-200">
                Temporary admin password generated
              </p>
              <p className="mt-1 text-sm text-amber-800 dark:text-amber-200">
                {adminResetResult.admin.name} ({adminResetResult.admin.email})
                can sign in to {adminResetResult.customerName}. Show this
                password once and ask them to change it immediately.
              </p>
              <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                <div className="rounded-md bg-[var(--nx-surface)] px-3 py-2">
                  <p className="text-xs font-medium uppercase text-[var(--nx-muted)]">
                    Login
                  </p>
                  <p className="mt-1 break-all font-mono text-[var(--nx-text)]">
                    {adminResetResult.loginUrl}
                  </p>
                </div>
                <div className="rounded-md bg-[var(--nx-surface)] px-3 py-2">
                  <p className="text-xs font-medium uppercase text-[var(--nx-muted)]">
                    Temporary password
                  </p>
                  <p className="mt-1 font-mono text-[var(--nx-text)]">
                    {adminResetResult.temporaryPassword}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() =>
                  void navigator.clipboard.writeText(
                    `${adminResetResult.loginUrl}\n${adminResetResult.admin.email}\n${adminResetResult.temporaryPassword}`,
                  )
                }
                className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy access
              </button>
              <button
                type="button"
                onClick={() => setAdminResetResult(null)}
                className="nx-workspace-button min-h-11 px-4"
              >
                <X className="h-3.5 w-3.5" />
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <form
          onSubmit={createCustomer}
          id="partner-customer-create"
          className="nx-surface mb-6 space-y-5 p-5 sm:p-6"
        >
          <div>
            <h2 className="text-lg font-semibold text-[var(--nx-text)]">Add a customer</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">Set up the business, primary admin and plan limits. Partner account funding is reviewed before activation or renewal. White-label customer charges use the partner’s published pricing.</p>
            {canManageFinance && <Link href="/partner/plan" className="nx-workspace-button mt-3 inline-flex min-h-11 px-3 text-xs">View wholesale rates and account capacity</Link>}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="text-sm font-medium text-[var(--nx-muted)]">
              Business name
              <input
                className="nx-workspace-field mt-2 min-h-12 w-full"
                placeholder="Cutz & Bangs"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </label>
            <label className="text-sm font-medium text-[var(--nx-muted)]">
              Industry pack
              <input
                className="nx-workspace-field mt-2 min-h-12 w-full"
                placeholder="salon, clinic, real estate..."
                value={form.industry}
                onChange={(e) => setForm({ ...form, industry: e.target.value })}
              />
            </label>
            <label className="text-sm font-medium text-[var(--nx-muted)]">
              Admin name
              <input
                className="nx-workspace-field mt-2 min-h-12 w-full"
                placeholder="Account owner"
                value={form.adminName}
                onChange={(e) =>
                  setForm({ ...form, adminName: e.target.value })
                }
                required
              />
            </label>
            <label className="text-sm font-medium text-[var(--nx-muted)]">
              Admin email
              <input
                className="nx-workspace-field mt-2 min-h-12 w-full"
                type="email"
                placeholder="owner@example.com"
                value={form.adminEmail}
                onChange={(e) =>
                  setForm({ ...form, adminEmail: e.target.value })
                }
                required
              />
            </label>
            <label className="text-sm font-medium text-[var(--nx-muted)]">
              Temporary password
              <input
                className="nx-workspace-field mt-2 min-h-12 w-full"
                type="password"
                placeholder="Minimum 8 characters"
                value={form.adminPassword}
                onChange={(e) =>
                  setForm({ ...form, adminPassword: e.target.value })
                }
                required
                minLength={8}
              />
            </label>
            <label className="text-sm font-medium text-[var(--nx-muted)]">
              Plan
              <select
                className="nx-workspace-field mt-2 min-h-12 w-full"
                value={form.planId}
                onChange={(e) => setForm({ ...form, planId: e.target.value })}
              >
                <option value="">No plan — manual defaults</option>
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.displayName}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
            {selectedPlan ? (
              <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
                <div>
                  <p className="text-sm font-semibold text-[var(--nx-text)]">
                    {selectedPlan.displayName}
                  </p>
                  <p className="mt-1 text-sm text-[var(--nx-muted)]">
                    {selectedPlan.description ||
                      "Limits and features are managed by SuperAdmin."}
                  </p>
                  <div className="mt-3 grid gap-2 text-xs text-[var(--nx-muted)] sm:grid-cols-2">
                    {selectedPlan.features.slice(0, 6).map((feature) => (
                      <span
                        key={feature}
                        className="rounded-md bg-[var(--nx-surface)] px-2 py-1"
                      >
                        {feature}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="rounded-lg bg-[var(--nx-surface)] p-3 text-sm">
                  <dl className="mt-3 space-y-1 text-xs text-[var(--nx-muted)]">
                    <div className="flex justify-between gap-3">
                      <dt>Contacts</dt>
                      <dd>{formatNumber(selectedPlan.contactLimit)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt>WhatsApp usage</dt>
                      <dd>Wallet/rate based</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt>Agents</dt>
                      <dd>{formatNumber(selectedPlan.agentLimit)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt>Campaigns</dt>
                      <dd>{formatNumber(selectedPlan.campaignLimit)}</dd>
                    </div>
                  </dl>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[var(--nx-muted)]">
                No plan selected. The customer will use the partner default
                limits.
              </p>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm text-[var(--nx-muted)]">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-[var(--nx-border-strong)] text-[var(--nx-brand)] focus:ring-indigo-500"
              checked={form.seedStarterPack}
              onChange={(e) =>
                setForm({ ...form, seedStarterPack: e.target.checked })
              }
            />
            Seed starter templates, first campaign, and demo chatbot flow
          </label>

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={busy}
              className="nx-workspace-button nx-workspace-button-primary min-h-12 px-4"
            >
              <Plus className="h-4 w-4" />
              {busy ? "Creating…" : "Create customer"}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="nx-workspace-button min-h-12 px-4"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="nx-surface mb-4 space-y-4 p-4 sm:p-5">
        <p role="status" className="text-sm text-[var(--nx-muted)]">
          {customersLoading ? "Refreshing customer accounts… " : ""}Showing {formatNumber(filteredCustomers.length)} of{" "}
          {formatNumber(customers.length)} customers
        </p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <select
            className="nx-workspace-field min-h-12 w-full"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            aria-label="Filter customers by status"
          >
            <option value="ALL">All statuses</option>
            {statusOptions.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
          <select
            className="nx-workspace-field min-h-12 w-full"
            value={planFilter}
            onChange={(event) => setPlanFilter(event.target.value)}
            aria-label="Filter customers by plan"
          >
            <option value="ALL">All plans</option>
            <option value="NO_PLAN">No plan</option>
            {plans.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.displayName}
              </option>
            ))}
          </select>
          <select
            className="nx-workspace-field min-h-12 w-full"
            value={usageFilter}
            onChange={(event) => setUsageFilter(event.target.value)}
            aria-label="Filter customers by quota usage"
          >
            <option value="ALL">All usage</option>
            <option value="AT_RISK">At risk (70%+)</option>
            <option value="OVER_LIMIT">Over limit (100%+)</option>
          </select>
          <select
            className="nx-workspace-field min-h-12 w-full"
            value={adminHealthFilter}
            onChange={(event) => setAdminHealthFilter(event.target.value)}
            aria-label="Filter customers by admin health"
          >
            <option value="ALL">All admins</option>
            <option value="ATTENTION">Needs attention</option>
            <option value="NO_ADMIN">No admin</option>
            <option value="UNVERIFIED">Admin unverified</option>
            <option value="NEVER_LOGIN">Admin never logged in</option>
          </select>
          <button
            type="button"
            onClick={exportFilteredCustomers}
            disabled={filteredCustomers.length === 0}
            className="nx-workspace-button min-h-12 px-4"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="nx-surface overflow-x-auto">
        <table className="block w-full text-sm xl:table">
          <thead className="hidden bg-[var(--nx-surface-raised)] text-left text-xs font-semibold tracking-wide text-[var(--nx-muted)] xl:table-header-group">
            <tr>
              <th className="block min-w-0 align-top xl:table-cell xl:px-5 xl:py-5">Name</th>
              <th className="block min-w-0 align-top xl:table-cell xl:px-5 xl:py-5">Admin</th>
              <th className="block min-w-0 align-top xl:table-cell xl:px-5 xl:py-5">Plan</th>
              <th className="block min-w-0 align-top xl:table-cell xl:px-5 xl:py-5">Usage</th>
              <th className="block min-w-0 align-top xl:table-cell xl:px-5 xl:py-5">Status</th>
            </tr>
          </thead>
          <tbody className="grid gap-4 p-4 xl:table-row-group xl:p-0">
            {filteredCustomers.map((c) => {
              const activeSubscription = c.subscriptions?.[0];
              const contactPercent = usagePercent(
                c._count.contacts,
                c.contactLimit,
              );
              const agentPercent = usagePercent(c._count.users, c.agentLimit);
              const campaignPercent = usagePercent(
                c._count.campaigns,
                c.campaignLimit,
              );
              return (
                <tr key={c.id} className="grid min-w-0 gap-4 rounded-xl border border-[var(--nx-border)] p-4 sm:grid-cols-2 xl:table-row xl:border-x-0 xl:border-b-0 xl:p-0">
                  <td className="block min-w-0 align-top xl:table-cell xl:px-5 xl:py-5">
                    <span className="mb-2 block text-xs font-semibold text-[var(--nx-muted)] xl:hidden">Customer</span>
                    <p className="font-medium text-[var(--nx-text)]">{c.name}</p>
                    <p className="mt-1 text-xs text-[var(--nx-muted)]">
                      Created{" "}
                      {new Date(c.createdAt).toLocaleDateString("en-IN")}
                    </p>
                  </td>
                  <td className="block min-w-0 align-top xl:table-cell xl:px-5 xl:py-5">
                    <span className="mb-2 block text-xs font-semibold text-[var(--nx-muted)] xl:hidden">Admin</span>
                    {c.primaryAdmin ? (
                      <div className="min-w-0 space-y-3 xl:min-w-44">
                        <div>
                          <p className="font-medium text-[var(--nx-text)]">
                            {c.primaryAdmin.name}
                          </p>
                          <a
                            href={`mailto:${c.primaryAdmin.email}`}
                            className="break-all text-xs text-[var(--nx-brand)] hover:text-[var(--nx-brand-strong)]"
                          >
                            {c.primaryAdmin.email}
                          </a>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${statusBadgeClass(
                              c.primaryAdmin.status,
                            )}`}
                          >
                            {c.primaryAdmin.status}
                          </span>
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${
                              c.primaryAdmin.emailVerified
                                ? "bg-emerald-500/10 text-emerald-700 ring-emerald-500/20 dark:text-emerald-300"
                                : "bg-amber-500/10 text-amber-700 ring-amber-500/20 dark:text-amber-300"
                            }`}
                          >
                            {c.primaryAdmin.emailVerified
                              ? "Verified"
                              : "Unverified"}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--nx-muted)]">
                          Last login:{" "}
                          {formatDateTime(c.primaryAdmin.lastLoginAt)}
                        </p>
                        <button
                          type="button"
                          onClick={() => void copyAdminDetails(c)}
                          className="nx-workspace-button min-h-11 px-3 text-xs"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          {copiedAdminCustomerId === c.id
                            ? "Copied"
                            : "Copy admin details"}
                        </button>
                      </div>
                    ) : (
                      <span className="inline-flex rounded-full bg-red-500/10 px-2 py-1 text-xs font-medium text-red-700 ring-1 ring-red-500/20 dark:text-red-300">
                        No admin
                      </span>
                    )}
                  </td>
                  <td className="block min-w-0 align-top xl:table-cell xl:px-5 xl:py-5">
                    <span className="mb-2 block text-xs font-semibold text-[var(--nx-muted)] xl:hidden">Plan</span>
                    <div className="space-y-2">
                      {activeSubscription ? (
                        <div>
                          <p className="font-medium text-[var(--nx-text)]">
                            {activeSubscription.plan.displayName}
                            {activeSubscription.isTrial && (
                              <span className="ms-2 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">Trial</span>
                            )}
                          </p>
                          <p className="text-xs text-[var(--nx-muted)]">
                            {activeSubscription.isTrial ? "Trial ends " : "Renews "}
                            {new Date(
                              activeSubscription.isTrial && activeSubscription.trialEndsAt
                                ? activeSubscription.trialEndsAt
                                : activeSubscription.currentPeriodEnd,
                            ).toLocaleDateString("en-IN")}
                          </p>
                          {c.partnerActivationDueAt && <p className="mt-1 text-xs text-amber-800 dark:text-amber-200">{c.partnerActivationSuspendedAt ? "Paused: unpaid activation deadline passed." : `Activation due ${formatDateTime(c.partnerActivationDueAt)}`}</p>}
                          {canManageFinance && <button
                            type="button"
                            disabled={Boolean(chargingCustomerId)}
                            onClick={() => void chargeCustomerAccount(c, activeSubscription.isTrial ? "activate" : "renew")}
                            className="nx-workspace-button mt-2 min-h-11 w-full px-3 text-xs"
                          >
                            {chargingCustomerId === c.id ? "Reviewing…" : activeSubscription.isTrial ? "Review activation" : "Review renewal"}
                          </button>}
                        </div>
                      ) : (
                        <span className="inline-flex rounded-full bg-[var(--nx-surface-raised)] px-2 py-1 text-xs text-[var(--nx-muted)]">
                          No plan
                        </span>
                      )}
                      <select
                        className="nx-workspace-field min-h-12 w-full min-w-0 text-sm disabled:opacity-50"
                        value={activeSubscription?.plan.id ?? ""}
                        disabled={
                          plans.length === 0 || changingPlanCustomerId === c.id
                        }
                        onChange={(e) =>
                          void changeCustomerPlan(c.id, e.target.value)
                        }
                        aria-label={`Change plan for ${c.name}`}
                      >
                        <option value="" disabled>
                          Select plan
                        </option>
                        {plans.map((plan) => (
                          <option key={plan.id} value={plan.id}>
                            {plan.displayName}
                          </option>
                        ))}
                      </select>
                      {changingPlanCustomerId === c.id && (
                        <p className="text-xs text-[var(--nx-brand)]">
                          Applying plan…
                        </p>
                      )}
                    </div>
                  </td>
                  <td className="block min-w-0 align-top xl:table-cell xl:px-5 xl:py-5">
                    <span className="mb-2 block text-xs font-semibold text-[var(--nx-muted)] xl:hidden">Usage</span>
                    <div className="min-w-0 space-y-3 xl:min-w-36">
                      <UsageBar
                        label="Contacts"
                        used={c._count.contacts}
                        limit={c.contactLimit}
                        percent={contactPercent}
                      />
                      <UsageBar
                        label="Agents"
                        used={c._count.users}
                        limit={c.agentLimit}
                        percent={agentPercent}
                      />
                      <UsageBar
                        label="Campaigns"
                        used={c._count.campaigns}
                        limit={c.campaignLimit}
                        percent={campaignPercent}
                      />
                    </div>
                  </td>
                  <td className="block min-w-0 align-top xl:table-cell xl:px-5 xl:py-5">
                    <span className="mb-2 block text-xs font-semibold text-[var(--nx-muted)] xl:hidden">Account actions</span>
                    <div className="space-y-2">
                      <span
                        className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ring-1 ${statusBadgeClass(
                          c.status,
                        )}`}
                      >
                        {c.status}
                      </span>
                      {c.status === "ACTIVE" || c.status === "SUSPENDED" ? (
                        <div className="space-y-1.5">
                          <button
                            type="button"
                            disabled={c.status !== "ACTIVE" || !c.primaryAdmin}
                            onClick={() =>
                              setSupportCustomer({
                                id: c.id,
                                name: c.name,
                                adminEmail: c.primaryAdmin?.email,
                              })
                            }
                            className="nx-workspace-button nx-workspace-button-primary min-h-11 w-full px-3 text-xs"
                            title={
                              c.status !== "ACTIVE"
                                ? "Reactivate this customer before opening the account."
                                : !c.primaryAdmin
                                  ? "Create a business admin before opening the account."
                                  : "Enter the one-time PIN supplied by this customer."
                            }
                          >
                            <ArrowUpRight className="h-3.5 w-3.5" />
                            Open account
                          </button>
                          <button type="button" onClick={() => setWhatsAppCustomer({ id: c.id, name: c.name })} className="nx-workspace-button min-h-11 w-full px-3 text-xs">
                            <MessageCircle aria-hidden="true" className="h-3.5 w-3.5" />
                            WhatsApp connection
                          </button>
                          <button
                            type="button"
                            disabled={changingStatusCustomerId === c.id}
                            onClick={() =>
                              void changeCustomerStatus(
                                c,
                                c.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE",
                              )
                            }
                            className="nx-workspace-button min-h-11 w-full px-3 text-xs"
                          >
                            {c.status === "ACTIVE" ? (
                              <PauseCircle className="h-3.5 w-3.5" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                            {changingStatusCustomerId === c.id
                              ? "Updating…"
                              : c.status === "ACTIVE"
                                ? "Suspend"
                                : "Reactivate"}
                          </button>
                          <button
                            type="button"
                            disabled={resettingAdminCustomerId === c.id}
                            onClick={() => void resetCustomerAdminAccess(c)}
                            className="nx-workspace-button min-h-11 w-full px-3 text-xs"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            {resettingAdminCustomerId === c.id
                              ? "Resetting…"
                              : "Reset admin pwd"}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
            {filteredCustomers.length === 0 && (
              <tr>
                <td
                  colSpan={5}
                  className="block px-4 py-12 text-center text-[var(--nx-muted)] xl:table-cell"
                >
                  <p className="font-medium text-[var(--nx-text)]">{customersLoading ? "Loading customer accounts…" : customers.length === 0 ? "No customers yet" : "No matching customers"}</p>
                  <p className="mt-2 text-sm">{customers.length === 0 ? "Add your first customer to start managing their account here." : "Try another status, plan, usage or admin filter."}</p>
                  {!customersLoading && customers.length === 0 && <button type="button" onClick={() => setShowForm(true)} className="nx-workspace-button nx-workspace-button-primary mt-5 min-h-12 px-4">Add customer</button>}
                  {!customersLoading && customers.length > 0 && <button type="button" onClick={() => { setStatusFilter("ALL"); setPlanFilter("ALL"); setUsageFilter("ALL"); setAdminHealthFilter("ALL"); }} className="nx-workspace-button mt-5 min-h-12 px-4">Clear filters</button>}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {whatsAppCustomer && (
        <CustomerWhatsAppConnectionDialog
          key={whatsAppCustomer.id}
          name={whatsAppCustomer.name}
          endpoint={`/api/v1/partner/customers/${encodeURIComponent(whatsAppCustomer.id)}/whatsapp-connection`}
          onClose={() => setWhatsAppCustomer(null)}
        />
      )}
      <SupportAccessDialog
        customer={supportCustomer}
        onClose={() => setSupportCustomer(null)}
      />
    </PartnerShell>
  );
}

function SummaryCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="nx-surface min-w-0 p-5">
      <p className="text-xs font-medium uppercase text-[var(--nx-muted)]">{label}</p>
      <p className="mt-3 break-words text-3xl font-semibold tracking-tight text-[var(--nx-text)]">{value}</p>
      <p className="mt-1 text-xs text-[var(--nx-muted)]">{detail}</p>
    </div>
  );
}

function UsageBar({
  label,
  used,
  limit,
  percent,
}: {
  label: string;
  used: number;
  limit: number;
  percent: number;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3 text-xs">
        <span className="font-medium text-[var(--nx-muted)]">{label}</span>
        <span className="text-[var(--nx-muted)]">
          {formatNumber(used)} / {formatNumber(limit)}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--nx-surface-raised)]">
        <div
          className={`h-full rounded-full ${usageTone(percent)}`}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
