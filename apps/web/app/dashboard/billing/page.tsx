"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { CheckCircle2, CreditCard, Send, Sparkles } from "lucide-react";
import { CustomerInvoices } from "../../../src/components/CustomerInvoices";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { CustomerAddOns } from "../../../src/components/marketing/CustomerAddOns";
import {
  billingLabel,
  formatConnectedNumberLimit,
  formatCurrencyFromPaisa,
  isCustomPlan,
  type PublicPlan as Plan,
} from "../../../src/components/marketing/pricingCatalog";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError, tokenStore } from "../../../src/lib/api";
import { PRODUCT_NAME } from "../../../src/lib/brand";
import { isImpersonating } from "../../../src/lib/jwtDecode";
import { resellerPlanSupportHref } from "../../../src/lib/resellerPlanSupport";
import { useI18n } from "../../../src/i18n/I18nProvider";
import { periodSaving } from "../../../src/lib/planSavings";

const savingLabel = (period: string, percent: number) => percent > 0 ? `${period} · save ${percent}%` : period;

interface CurrentSubscription {
  id: string;
  status: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  plan: Plan;
}

interface TemplateDeliveryFees {
  enabled: boolean;
  feeInPaisa: number;
  deliveredCount: number;
  assessedInPaisa: number;
  settledInPaisa: number;
}

interface TenantBillingResponse {
  catalogSource?: "DIRECT" | "PARTNER";
  partnerCatalogMode?: "RESELLER";
  tenant: {
    id: string;
    name: string;
    messageQuotaPerMonth: number;
    contactLimit: number;
    agentLimit: number;
    campaignLimit: number;
  };
  currentSubscription: CurrentSubscription | null;
  previousSubscription?: CurrentSubscription | null;
  plans: Plan[];
  connectedNumbersUsed?: number;
  usage?: { contacts: number; agents: number; campaigns: number };
  templatesDeliveredThisMonth?: number;
  templateDeliveryFees?: TemplateDeliveryFees;
  planCheckoutOffers?: CheckoutOffer[];
  planCheckoutGateways?: CheckoutGateway[];
  pendingPlanCheckout?: PlanCheckout | null;
}

type CheckoutGateway = "RAZORPAY" | "SWIFTUPI";

const checkoutGatewayLabels: Record<CheckoutGateway, string> = {
  RAZORPAY: "Razorpay",
  SWIFTUPI: "SwiftUPI",
};

const checkoutGatewayHosts: Record<CheckoutGateway, readonly string[]> = {
  RAZORPAY: ["rzp.io", "pages.razorpay.com"],
  SWIFTUPI: ["app.swiftupi.com"],
};

interface CheckoutOffer {
  planId: string;
  subtotalInPaisa: number;
  taxInPaisa: number;
  amountInPaisa: number;
  currency: string;
  periodMonths: number;
  creditInPaisa?: number;
  planPriceInPaisa?: number;
}

interface PlanCheckout extends CheckoutOffer {
  id: string;
  planName: string;
  status: "CREATED" | "PENDING" | "PAID" | "REVIEW" | "EXPIRED";
  expiresAt: string;
  paymentUrl: string | null;
  gateway?: CheckoutGateway;
}

interface PlanRequestResult {
  status: "requested" | "already_active";
  requestedPlan: Plan;
  message: string;
}

interface PlanDowngradeResponse {
  scheduled: { targetPlanId: string; effectiveAt: string; planName: string } | null;
  eligiblePlanIds: string[];
}

const planDowngradeEndpoint = "/api/v1/billing/plan-downgrade";

function isUpgradeOffer(offer: CheckoutOffer): offer is CheckoutOffer & { creditInPaisa: number; planPriceInPaisa: number } {
  return typeof offer.creditInPaisa === "number" && typeof offer.planPriceInPaisa === "number";
}

function formatCompact(value: number) {
  return new Intl.NumberFormat("en-IN", { notation: "compact" }).format(value);
}

const exactPlanCurrency = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2,
});

type BillingPeriod = "month" | "quarter" | "year" | "lifetime";

function periodText(months: number) {
  return months >= 1200 ? "lifetime access" : months === 12 ? "one year" : months === 3 ? "three months" : "one month";
}

function formatPlanPrice(plan: Plan, resellerCatalog = false) {
  const price = resellerCatalog ? exactPlanCurrency.format(plan.priceInPaisa / 100) : formatCurrencyFromPaisa(plan.priceInPaisa);
  if (resellerCatalog && isCustomPlan(plan)) return plan.priceInPaisa > 0 ? `From ${price}` : "Custom quote";
  if (billingLabel(plan.billingCycle) === "lifetime") return `${price} once`;
  return plan.priceInPaisa === 0 ? price : `${price} / ${billingLabel(plan.billingCycle)}`;
}

function hasSupportedCycle(plan: Plan) {
  const cycle = billingLabel(plan.billingCycle);
  return plan.priceInPaisa === 0 || cycle === "month" || cycle === "quarter" || cycle === "year" || cycle === "lifetime";
}

const feeCurrency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const periodDateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", year: "numeric",
});

function planCheckoutNotice(checkout: PlanCheckout) {
  switch (checkout.status) {
    case "PAID": return "Payment confirmed. Your plan is active and its invoice is available below.";
    case "REVIEW": return "Your payment was received. Contact Support to confirm how it should be applied to your plan.";
    case "EXPIRED": return "Your checkout link expired. You can start a new checkout below.";
    default: return "Your checkout is waiting for payment confirmation.";
  }
}

function hostedPlanPaymentUrl(checkout: PlanCheckout) {
  if (checkout.status !== "PENDING" || !checkout.paymentUrl) return null;
  try {
    const url = new URL(checkout.paymentUrl);
    const allowedHosts = checkoutGatewayHosts[checkout.gateway ?? "RAZORPAY"];
    return url.protocol === "https:" && allowedHosts?.includes(url.hostname) &&
      !url.port && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function subscriptionTerm(subscription: CurrentSubscription, directCatalog: boolean) {
  const end = new Date(subscription.currentPeriodEnd);
  const dateAvailable = Number.isFinite(end.getTime());
  const ended = dateAvailable && end.getTime() <= Date.now();
  const lifetime = billingLabel(subscription.plan.billingCycle) === "lifetime";
  const free = directCatalog && subscription.plan.name === "STARTER" && subscription.plan.priceInPaisa === 0;
  const active = subscription.status === "ACTIVE" && (free || !ended);
  const labels: Record<string, string> = {
    ACTIVE: active ? "Active" : "Period ended",
    PAST_DUE: "Past due",
    CANCELLED: "Cancelled",
    EXPIRED: "Expired",
  };
  return {
    active,
    label: labels[subscription.status] ?? subscription.status,
    periodLabel: ended ? "Period ended" : "Period ends",
    date: dateAvailable && !((free || lifetime) && active) ? end : null,
    free,
    lifetime,
  };
}

function readRequestedPlan() {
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

export default function DashboardBillingPage() {
  const { t } = useI18n();
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "WHITE_LABEL_ADMIN"],
  });
  const [billing, setBilling] = useState<TenantBillingResponse | null>(null);
  const [cycle, setCycle] = useState<BillingPeriod>("year");
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [requestedPlan, setRequestedPlan] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [billingLoading, setBillingLoading] = useState(true);
  const requestInFlight = useRef(false);
  const planReview = useRef<HTMLElement>(null);
  const [err, setErr] = useState<{ message?: string; fallback: "billing.loadFailed" | "billing.requestFailed" } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkout, setCheckout] = useState<PlanCheckout | null>(null);
  const [preferredGateway, setPreferredGateway] = useState<CheckoutGateway>("RAZORPAY");
  const checkoutKey = useRef<{ planId: string; amountInPaisa: number; gateway: CheckoutGateway; id: string } | null>(null);
  const [downgradeRead, setDowngradeRead] = useState<{ billing: TenantBillingResponse; data: PlanDowngradeResponse | null } | null>(null);
  const [downgradeRetry, setDowngradeRetry] = useState(0);
  const impersonating = isImpersonating(tokenStore.getAccess());
  const canManageDowngrades = Boolean(billing && billing.catalogSource !== "PARTNER" && user?.role === "BUSINESS_ADMIN" && !impersonating);

  useEffect(() => {
    if (!billing || !canManageDowngrades) return;
    const controller = new AbortController();
    void api.get<PlanDowngradeResponse>(planDowngradeEndpoint, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setDowngradeRead({ billing, data: Array.isArray(data?.eligiblePlanIds) ? data : null });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setDowngradeRead({ billing, data: null });
      });
    return () => controller.abort();
  }, [billing, canManageDowngrades, downgradeRetry]);

  const loadBilling = useCallback(async (preferredPlan: string | null) => {
    setErr(null);
    setBillingLoading(true);
    try {
      const data = await api.get<TenantBillingResponse>("/api/v1/billing");
      const plans = data.plans.filter(hasSupportedCycle);
      const preferred = findPlanByRequest(plans, preferredPlan);
      setBilling(data);
      if (data.pendingPlanCheckout) setCheckout(data.pendingPlanCheckout);
      const initial = preferred ?? data.currentSubscription?.plan;
      const preferredCycle = initial && initial.priceInPaisa > 0 ? billingLabel(initial.billingCycle) : null;
      const periods = ["year", "month", "quarter", "lifetime"] as const;
      const offered = (period: string | null) => plans.some(plan => plan.priceInPaisa > 0 && billingLabel(plan.billingCycle) === period);
      setCycle(periods.find(period => period === preferredCycle && offered(period)) ?? periods.find(offered) ?? "year");
      setSelectedPlanId(initial?.id ?? plans[0]?.id ?? "");
      return data.catalogSource !== "PARTNER";
    } catch (e) {
      setErr({ message: e instanceof ApiClientError ? e.message : undefined, fallback: "billing.loadFailed" });
      return false;
    } finally {
      setBillingLoading(false);
    }
  }, []);

  const checkCheckoutStatus = useCallback(async (id: string) => {
    if (requestInFlight.current || isImpersonating(tokenStore.getAccess())) return;
    requestInFlight.current = true;
    setRequesting(true);
    setErr(null);
    try {
      const data = await api.post<PlanCheckout>(`/api/v1/billing/plan-checkouts/${encodeURIComponent(id)}/check-status`, {});
      if (data.status === "PAID" || data.status === "EXPIRED") {
        checkoutKey.current = null;
        await loadBilling(data.planId);
      }
      setCheckout(data);
      setNotice(planCheckoutNotice(data));
    } catch (error) {
      setErr({ message: error instanceof ApiClientError ? error.message : undefined, fallback: "billing.requestFailed" });
    } finally {
      requestInFlight.current = false;
      setRequesting(false);
    }
  }, [loadBilling]);

  async function buyPlan(offer: CheckoutOffer, gateway: CheckoutGateway) {
    if (requestInFlight.current || isImpersonating(tokenStore.getAccess())) return;
    requestInFlight.current = true;
    setRequesting(true);
    setErr(null);
    setNotice(null);
    try {
      const key = checkoutKey.current && checkoutKey.current.planId === offer.planId &&
        checkoutKey.current.amountInPaisa === offer.amountInPaisa && checkoutKey.current.gateway === gateway
        ? checkoutKey.current
        : { planId: offer.planId, amountInPaisa: offer.amountInPaisa, gateway, id: window.crypto.randomUUID() };
      checkoutKey.current = key;
      const data = await api.post<PlanCheckout>("/api/v1/billing/plan-checkouts", {
        planId: offer.planId, expectedAmountInPaisa: offer.amountInPaisa, idempotencyKey: key.id,
        ...(billing?.planCheckoutGateways ? { gateway } : {}),
      });
      setCheckout(data);
      const paymentUrl = hostedPlanPaymentUrl(data);
      if (paymentUrl) {
        window.location.assign(paymentUrl);
        return;
      }
      if (data.status === "PENDING" && data.paymentUrl) {
        setErr({ message: "The checkout returned an invalid payment link. Check the payment status or contact Support.", fallback: "billing.requestFailed" });
        return;
      }
      if (data.status === "PAID" || data.status === "EXPIRED") {
        checkoutKey.current = null;
        await loadBilling(data.planId);
      }
      setNotice(planCheckoutNotice(data));
    } catch (error) {
      setErr({ message: error instanceof ApiClientError ? error.message : undefined, fallback: "billing.requestFailed" });
    } finally {
      requestInFlight.current = false;
      setRequesting(false);
    }
  }

  async function requestPlan(plan: Plan) {
    if (requestInFlight.current || plan.id === currentPlanId || resellerCatalog) return;
    requestInFlight.current = true;
    setErr(null);
    setNotice(null);
    setRequesting(true);
    try {
      const result = await api.post<PlanRequestResult>(
        "/api/v1/billing/plan-change-requests",
        { planId: plan.id },
      );
      setNotice(result.message);
      await loadBilling(result.requestedPlan.id);
    } catch (e) {
      setErr({ message: e instanceof ApiClientError ? e.message : undefined, fallback: "billing.requestFailed" });
    } finally {
      requestInFlight.current = false;
      setRequesting(false);
    }
  }

  async function updateDowngrade(plan: Plan | null) {
    if (!billing || !canManageDowngrades || requestInFlight.current || isImpersonating(tokenStore.getAccess())) return;
    requestInFlight.current = true;
    setRequesting(true);
    setErr(null);
    setNotice(null);
    try {
      const data = plan
        ? await api.put<PlanDowngradeResponse>(planDowngradeEndpoint, { planId: plan.id })
        : await api.delete<PlanDowngradeResponse>(planDowngradeEndpoint);
      setDowngradeRead({ billing, data });
      await loadBilling(plan?.id ?? selectedPlan?.id ?? null);
      setNotice(plan ? "Downgrade scheduled." : "Scheduled downgrade cancelled.");
    } catch (error) {
      setErr({ message: error instanceof ApiClientError ? error.message : undefined, fallback: "billing.requestFailed" });
    } finally {
      requestInFlight.current = false;
      setRequesting(false);
    }
  }

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    const plan = readRequestedPlan();
    setRequestedPlan(plan);
    const url = new URL(window.location.href);
    const checkoutId = url.searchParams.get("checkout");
    if (checkoutId) {
      url.searchParams.delete("checkout");
      for (const key of [...url.searchParams.keys()]) {
        if (key.startsWith("razorpay_")) url.searchParams.delete(key);
      }
      window.history.replaceState(null, "", url.toString());
    }
    void loadBilling(plan).then((directCheckout) => {
      if (directCheckout && checkoutId && /^c[a-z0-9]{24}$/.test(checkoutId)) void checkCheckoutStatus(checkoutId);
    });
  }, [checkCheckoutStatus, loadBilling, userId]);

  const visiblePlans = useMemo(() => (billing?.plans ?? []).filter(
    plan => plan.priceInPaisa === 0 || billingLabel(plan.billingCycle) === cycle,
  ), [billing?.plans, cycle]);
  const selectedPlan = visiblePlans.find(plan => plan.id === selectedPlanId) ?? visiblePlans[0] ?? null;
  const resellerCatalog = billing?.partnerCatalogMode === "RESELLER";
  const checkoutGateways = billing?.catalogSource === "PARTNER" || impersonating ? [] :
    billing?.planCheckoutGateways ?? (billing?.planCheckoutOffers?.length ? ["RAZORPAY"] as const : []);
  const selectedGateway = checkoutGateways.includes(preferredGateway) ? preferredGateway : checkoutGateways[0];
  const openCheckout = checkout && !impersonating && billing?.catalogSource !== "PARTNER" &&
    ["CREATED", "PENDING", "REVIEW"].includes(checkout.status) ? checkout : null;
  const openCheckoutUrl = openCheckout && hostedPlanPaymentUrl(openCheckout);
  const currentPlan = billing?.currentSubscription?.plan;
  const displayedSubscription = billing?.currentSubscription ?? billing?.previousSubscription;
  const term = displayedSubscription ? subscriptionTerm(displayedSubscription, billing?.catalogSource !== "PARTNER") : null;
  const currentPlanId = currentPlan?.id ?? null;
  const hasActivePaidPlan = Boolean(currentPlan && currentPlan.priceInPaisa > 0 && term?.active);
  const downgrade = canManageDowngrades && downgradeRead?.billing === billing ? downgradeRead?.data : undefined;
  const scheduledDowngrade = downgrade?.scheduled;
  const scheduledPlan = billing?.plans.find(plan => plan.id === scheduledDowngrade?.targetPlanId);
  const scheduledDate = scheduledDowngrade ? new Date(scheduledDowngrade.effectiveAt) : null;
  const renewalHeld = Boolean(scheduledDowngrade && hasActivePaidPlan);
  const checkingRenewal = canManageDowngrades && hasActivePaidPlan && downgrade === undefined;
  const checkoutOffers = selectedGateway ? (billing?.planCheckoutOffers ?? []).filter(
    offer => offer.planId !== currentPlanId || (!renewalHeld && !checkingRenewal),
  ) : [];
  const selectedOffer = checkoutOffers.find(offer => offer.planId === selectedPlan?.id);
  const canScheduleSelected = selectedPlan && downgrade?.eligiblePlanIds.includes(selectedPlan.id);
  const selectedIsScheduled = selectedPlan?.id === scheduledDowngrade?.targetPlanId && Boolean(scheduledDowngrade);
  const canScheduleChanges = !requesting && !billingLoading && !openCheckout;
  const planFromPricing = billing && findPlanByRequest(billing.plans.filter(hasSupportedCycle), requestedPlan);
  const connectedNumberLimit = currentPlan?.connectedNumberLimit;
  const connectedNumberUsage = billing?.connectedNumbersUsed;
  const connectedNumberSummary = connectedNumberUsage === undefined
    ? formatConnectedNumberLimit(connectedNumberLimit)
    : connectedNumberLimit == null
      ? `${connectedNumberUsage.toLocaleString("en-IN")} connected · ${formatConnectedNumberLimit(connectedNumberLimit)}`
      : `${connectedNumberUsage.toLocaleString("en-IN")} / ${formatConnectedNumberLimit(connectedNumberLimit)}`;

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">
            {t("billing.title")}
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">
            {t("billing.subtitle")}
          </p>
        </div>
        {billing && billing.catalogSource !== "PARTNER" && <a
          href="/pricing"
          className="nx-workspace-button min-h-10 px-4 font-semibold"
        >
          {t("billing.publicPricing")}
        </a>}
      </header>

      {err && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950 p-3 text-sm text-red-700 dark:text-red-300">
          {err.message || t(err.fallback)}
        </div>
      )}
      {notice && (
        <div role="status" className="mb-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950 p-3 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {billing?.catalogSource === "PARTNER" && (
        <section className="nx-surface mb-5 flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center" aria-label="Partner billing">
          {resellerCatalog ? (
            <div>
              <h2 className="font-semibold text-[var(--nx-text)]">Nexadly reseller plans</h2>
              <p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">These are Nexadly list prices. Ask your reseller to confirm your total, activate a plan or renew your workspace.</p>
            </div>
          ) : (
            <>
              <div><h2 className="font-semibold text-[var(--nx-text)]">Your partner’s customer plans</h2><p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">The prices below are published by your partner. Your partner manages account activation, renewals and payment options.</p></div>
              <a href="/billing/partner-payments" className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">Partner payment options</a>
            </>
          )}
        </section>
      )}
      {requestedPlan && billing && (
        <div className="mb-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm text-[var(--nx-text)]">
          {planFromPricing
            ? t("billing.selectedFromPricing", { plan: planFromPricing.displayName })
            : t("billing.planUnavailable")}
        </div>
      )}
      {openCheckout && (
        <section aria-label="Plan checkout" className="nx-surface mb-5 p-4 sm:p-5">
          <h2 className="font-semibold text-[var(--nx-text)]">{openCheckout.planName} checkout</h2>
          {openCheckout.gateway && <p className="mt-1 text-sm text-[var(--nx-muted)]">Payment via {checkoutGatewayLabels[openCheckout.gateway]}</p>}
          <p className="mt-1 text-sm text-[var(--nx-muted)]">
            {feeCurrency.format(openCheckout.amountInPaisa / 100)}. {planCheckoutNotice(openCheckout)}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {openCheckoutUrl && (
              <a href={openCheckoutUrl} className="nx-workspace-button nx-workspace-button-primary min-h-10">Continue payment</a>
            )}
            {openCheckout.status !== "REVIEW" && (
              <button type="button" className="nx-workspace-button min-h-10" disabled={requesting} onClick={() => void checkCheckoutStatus(openCheckout.id)}>
                Check payment status
              </button>
            )}
          </div>
        </section>
      )}
      {scheduledDowngrade && scheduledDate && (
        <section aria-label="Scheduled downgrade" className="nx-surface mb-5 flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-semibold text-[var(--nx-text)]">Scheduled downgrade to {scheduledDowngrade.planName}</h2>
            <p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">
              {scheduledPlan?.priceInPaisa === 0 ? "Free plan begins when your current term ends on " : "Paid checkout opens from "}
              <time dateTime={scheduledDowngrade.effectiveAt}>{periodDateFormat.format(scheduledDate)}</time>.
              {scheduledPlan?.priceInPaisa === 0 ? " Activation follows the Free plan limits." : " Confirm payment at the full plan price to start the new term."}
            </p>
          </div>
          <button type="button" className="nx-workspace-button min-h-10 shrink-0" disabled={!canScheduleChanges} onClick={() => void updateDowngrade(null)}>
            Cancel scheduled downgrade
          </button>
        </section>
      )}
      {canManageDowngrades && downgrade === null && hasActivePaidPlan && (
        <div className="nx-surface mb-5 flex flex-wrap items-center justify-between gap-3 p-4">
          <p role="status" className="text-sm text-[var(--nx-muted)]">Downgrade options are temporarily unavailable.</p>
          <button type="button" className="nx-workspace-button min-h-10" disabled={requesting} onClick={() => {
            setDowngradeRead(null);
            setDowngradeRetry(current => current + 1);
          }}>Retry downgrade options</button>
        </div>
      )}

      {!billing ? (
        billingLoading ? (
          <p role="status" className="p-5 text-sm text-[var(--nx-muted)]">{t("billing.loadingPlans")}</p>
        ) : (
          <button type="button" className="nx-workspace-button min-h-10" onClick={() => void loadBilling(requestedPlan)}>Retry</button>
        )
      ) : (
        <>
          <section className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
            <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-sm">
              <div className="flex items-start gap-4">
                <span className="inline-flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-slate-950 text-white">
                  <CreditCard className="h-5 w-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-[var(--nx-muted)]">
                    {billing.previousSubscription && !billing.currentSubscription ? "Previous subscription"
                      : term?.active ? t("billing.activeSubscription")
                      : "Subscription"}
                  </div>
                  <h2 className="mt-1 text-xl font-semibold text-[var(--nx-text)]">
                    {displayedSubscription?.plan.displayName ?? t("billing.noActivePlan")}
                  </h2>
                  <p className="mt-1 text-sm text-[var(--nx-muted)]">
                    {term?.date ? <>{term.periodLabel} <time dateTime={term.date.toISOString()}>{periodDateFormat.format(term.date)}</time>{term.active && daysLeft(term.date)}</>
                      : term?.free ? "Free plan"
                      : term?.lifetime ? "Paid once. No renewal."
                      : term ? "Period end date unavailable."
                      : t("billing.noPlanHint")}
                  </p>
                </div>
                {term && (
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${term.active
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                    : "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300"}`}>
                    {term.label}
                  </span>
                )}
              </div>
              {term && !term.free && user.role === "BUSINESS_ADMIN" && (
                <a
                  href={resellerCatalog && displayedSubscription && billing.plans.some(plan => plan.id === displayedSubscription.plan.id)
                    ? resellerPlanSupportHref(displayedSubscription.plan.id) : "/dashboard/support"}
                  className="nx-workspace-button mt-4 min-h-10"
                >
                  {resellerCatalog ? "Ask reseller about renewal" : "Ask about renewal"}
                </a>
              )}

              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <QuotaCard
                  label="Templates delivered this month (UTC)"
                  value={billing.templatesDeliveredThisMonth?.toLocaleString("en-IN") ?? "—"}
                />
                {currentPlan && (
                  <QuotaCard
                    label={t("billing.quotaNumbers")}
                    value={connectedNumberSummary}
                  />
                )}
              </div>
              <h3 className="mt-5 text-sm font-semibold text-[var(--nx-text)]">Included in your plan</h3>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <QuotaCard label={t("billing.quotaContacts")} limit={billing.tenant.contactLimit} used={billing.usage?.contacts} />
                <QuotaCard label={t("billing.quotaAgents")} limit={billing.tenant.agentLimit} used={billing.usage?.agents} />
                <QuotaCard label={t("billing.quotaCampaigns")} limit={billing.tenant.campaignLimit} used={billing.usage?.campaigns} />
              </div>
            </div>

            <section
              id="billing-plan-review"
              ref={planReview}
              aria-labelledby="billing-plan-review-heading"
              tabIndex={-1}
              className="scroll-mt-24 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--nx-control-selected-border)]"
            >
              <div className="flex items-center gap-3">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                  <Sparkles className="h-5 w-5" />
                </span>
                <div>
                  <h2 id="billing-plan-review-heading" className="text-base font-semibold text-[var(--nx-text)]">
                    {t("billing.selectedPlan")}
                  </h2>
                  <p className="text-sm text-[var(--nx-muted)]">
                    {resellerCatalog ? "Review the plan before contacting your reseller."
                      : selectedOffer ? "Review the total and payment provider before continuing."
                      : canScheduleSelected ? "Review the change before scheduling it."
                        : t("billing.selectedPlanHint")}
                  </p>
                </div>
              </div>
              {selectedPlan ? (
                <div className="mt-5">
                  <div className="text-2xl font-semibold text-[var(--nx-text)]">
                    {selectedPlan.displayName}
                  </div>
                  <div className="mt-1 text-sm text-[var(--nx-muted)]">
                    {formatPlanPrice(selectedPlan, resellerCatalog)}
                  </div>
                  {selectedPlan.priceInPaisa > 0 && <p className="mt-1 text-xs text-[var(--nx-muted)]">Before applicable GST</p>}
                  <dl className="mt-3 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <dt className="text-[var(--nx-muted)]">{t("billing.quotaNumbers")}</dt>
                    <dd className="font-semibold text-[var(--nx-text)]">{formatConnectedNumberLimit(selectedPlan.connectedNumberLimit)}</dd>
                  </dl>
                  {selectedOffer && isUpgradeOffer(selectedOffer) && <UpgradeOfferBreakdown offer={selectedOffer} supersedesDowngrade={Boolean(scheduledDowngrade)} />}
                  {selectedOffer && !isUpgradeOffer(selectedOffer) && (
                    <p className="mt-3 text-sm text-[var(--nx-muted)]">
                      Pay {feeCurrency.format(selectedOffer.amountInPaisa / 100)} once for {periodText(selectedOffer.periodMonths)}.
                      {selectedOffer.taxInPaisa > 0 && ` Includes ${feeCurrency.format(selectedOffer.taxInPaisa / 100)} tax.`}
                    </p>
                  )}
                  {!selectedOffer && !canScheduleSelected && !selectedIsScheduled && selectedPlan.priceInPaisa > 0 && billing.catalogSource !== "PARTNER" && (
                    <p className="mt-3 text-sm text-[var(--nx-muted)]">
                      {currentPlanId === selectedPlan.id
                        ? renewalHeld ? "Cancel the scheduled downgrade before renewing your current plan."
                          : checkingRenewal ? "Checking renewal availability…"
                            : "Online renewal is currently unavailable for this plan. Contact Support about renewal."
                        : hasActivePaidPlan
                          ? "You can request a plan change for review while your paid plan is active."
                          : "Online payment is currently unavailable for this plan. You can request it for review."}
                    </p>
                  )}
                  {selectedOffer && selectedGateway && (
                    <p className="mt-2 text-sm text-[var(--nx-muted)]">Payment via {checkoutGatewayLabels[selectedGateway]}</p>
                  )}
                  {!selectedOffer && canScheduleSelected && !selectedIsScheduled && (
                    <div className="mt-3 space-y-1 text-sm leading-6 text-[var(--nx-muted)]">
                      <p>
                        Your current plan runs until the end of this term{term?.date ? <> on <time dateTime={term.date.toISOString()}>{periodDateFormat.format(term.date)}</time></> : null}.
                        {selectedPlan.priceInPaisa === 0
                          ? " Your workspace moves to Free at expiry if it fits the plan limits."
                          : " At expiry you can start the new term by paying the full plan price at checkout."}
                      </p>
                      <p>Scheduling does not charge you or issue a refund.</p>
                    </div>
                  )}
                  {resellerCatalog ? (
                    <a
                      href={resellerPlanSupportHref(selectedPlan.id)}
                      className="nx-workspace-button nx-workspace-button-primary mt-5 min-h-10 w-full gap-2 px-4 font-semibold"
                    >
                      <Send aria-hidden="true" className="h-4 w-4" />
                      Contact reseller about this plan
                    </a>
                  ) : <button
                    type="button"
                    onClick={() => {
                      if (selectedOffer && selectedGateway) void buyPlan(selectedOffer, selectedGateway);
                      else if (canScheduleSelected) void updateDowngrade(selectedPlan);
                      else void requestPlan(selectedPlan);
                    }}
                    disabled={requesting || (selectedOffer ? Boolean(openCheckout)
                      : selectedIsScheduled || currentPlanId === selectedPlan.id || (Boolean(canScheduleSelected) && !canScheduleChanges))}
                    className="nx-workspace-button nx-workspace-button-primary mt-5 min-h-10 w-full gap-2 px-4 font-semibold"
                  >
                    {selectedOffer ? <CreditCard className="h-4 w-4" /> : <Send className="h-4 w-4" />}
                    {requesting
                      ? selectedOffer ? "Opening checkout…" : t("billing.sending")
                      : selectedOffer
                        ? "Continue to payment"
                      : selectedIsScheduled
                        ? "Downgrade scheduled"
                      : canScheduleSelected
                        ? "Schedule downgrade"
                      : currentPlanId === selectedPlan.id
                        ? t("billing.current")
                        : t("billing.requestThis")}
                  </button>}
                </div>
              ) : (
                <div className="mt-5 text-sm text-[var(--nx-muted)]">{billing.plans.length ? "Choose another billing period to see its plans." : "No plans are published yet. Ask your account manager about a change."}</div>
              )}
            </section>
          </section>

          <div className="mb-4 mt-6 flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-lg font-semibold">Plans</h2>
            <div className="flex flex-wrap items-end gap-3">
              {checkoutGateways.length > 1 && visiblePlans.some(plan => checkoutOffers.some(offer => offer.planId === plan.id)) && (
                <div className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">
                  <label htmlFor="plan-payment-provider">Payment provider</label>
                  <select
                    id="plan-payment-provider"
                    className="nx-workspace-select min-h-10"
                    disabled={requesting || Boolean(openCheckout)}
                    value={selectedGateway}
                    onChange={(event) => {
                      const gateway = checkoutGateways.find(option => option === event.target.value);
                      if (gateway) setPreferredGateway(gateway);
                    }}
                  >
                    {checkoutGateways.map(gateway => (
                      <option key={gateway} value={gateway}>{checkoutGatewayLabels[gateway]}</option>
                    ))}
                  </select>
                </div>
              )}
              {billing.plans.some(plan => plan.priceInPaisa > 0) && <div role="group" aria-label="Billing period" className="flex flex-wrap gap-2">
                {(["month", "quarter", "year", ...(billing.plans.some(plan => billingLabel(plan.billingCycle) === "lifetime") ? ["lifetime" as const] : [])] as const).map(period => (
                  <button type="button" key={period} disabled={requesting} aria-pressed={cycle === period} onClick={() => setCycle(period)}
                    className={`nx-workspace-button min-h-11 px-4 ${cycle === period ? "nx-workspace-button-primary" : ""}`}>
                    {period === "lifetime" ? "Lifetime offer" : period === "month" ? "Monthly" : period === "quarter" ? savingLabel("Quarterly", periodSaving(billing.plans, "quarterly")) : savingLabel("Yearly", periodSaving(billing.plans, "annual"))}
                  </button>
                ))}
              </div>}
            </div>
          </div>
          {!visiblePlans.some(plan => plan.priceInPaisa > 0) &&
            <p className="mb-4 text-sm text-[var(--nx-muted)]">No paid {billing.plans.some(plan => plan.priceInPaisa > 0) ? `${cycle === "month" ? "monthly" : cycle === "quarter" ? "quarterly" : cycle === "lifetime" ? "lifetime" : "yearly"} ` : ""}plans are available.</p>}
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Available plans">
            {visiblePlans.map((plan) => {
              const isCurrent = currentPlanId === plan.id;
              const isRenewal = isCurrent && hasActivePaidPlan;
              const isSelected = selectedPlan?.id === plan.id;
              const offer = checkoutOffers.find(option => option.planId === plan.id);
              const isScheduled = scheduledDowngrade?.targetPlanId === plan.id;
              const canSchedule = downgrade?.eligiblePlanIds.includes(plan.id);
              const checkoutDetailsId = `plan-${plan.id}-checkout`;
              return (
                <article
                  key={plan.id}
                  className={`rounded-lg border bg-[var(--nx-surface)] p-5 shadow-sm transition ${
                    isSelected ? "border-[var(--nx-control-selected-border)] ring-2 ring-[var(--nx-control-selected)]" : "border-[var(--nx-border)]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-[var(--nx-text)]">
                        {plan.displayName}
                      </h2>
                    </div>
                    {isCurrent && (
                      <span className="rounded-full bg-emerald-50 dark:bg-emerald-950 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        {t("billing.current")}
                      </span>
                    )}
                  </div>
                  <div className="mt-4 text-2xl font-semibold text-[var(--nx-text)]">
                    {formatPlanPrice(plan, resellerCatalog)}
                  </div>
                  {plan.priceInPaisa > 0 && <p className="mt-1 text-xs text-[var(--nx-muted)]">Before applicable GST</p>}
                  <p className="mt-3 min-h-[3rem] text-sm leading-6 text-[var(--nx-muted)]">
                    {plan.description ?? "Managed by the platform billing catalog."}
                  </p>
                  {offer && selectedGateway ? (
                    <>
                      <div id={checkoutDetailsId} className="mt-3 space-y-1 text-sm text-[var(--nx-muted)]">
                        {isUpgradeOffer(offer) ? <UpgradeOfferBreakdown offer={offer} supersedesDowngrade={Boolean(scheduledDowngrade)} /> : <p>
                          Pay {feeCurrency.format(offer.amountInPaisa / 100)} via {checkoutGatewayLabels[selectedGateway]}.
                          {offer.taxInPaisa > 0 && ` Includes ${feeCurrency.format(offer.taxInPaisa / 100)} tax.`}
                        </p>}
                        {isUpgradeOffer(offer) && <p>Payment via {checkoutGatewayLabels[selectedGateway]}.</p>}
                        {isRenewal && <p>Renews your current plan for {periodText(offer.periodMonths)} after this term ends.</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => void buyPlan(offer, selectedGateway)}
                        disabled={requesting || Boolean(openCheckout)}
                        aria-describedby={checkoutDetailsId}
                        className="nx-workspace-button nx-workspace-button-primary mt-5 min-h-10 w-full px-4 font-semibold"
                      >
                        {isUpgradeOffer(offer) ? "Upgrade Now" : "Buy Now"}
                      </button>
                    </>
                  ) : (
                    <div>
                      {isRenewal && renewalHeld && <p className="mt-3 text-sm text-[var(--nx-muted)]">Cancel the scheduled downgrade before renewing.</p>}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPlanId(plan.id);
                          planReview.current?.focus();
                        }}
                        disabled={requesting || isScheduled}
                        aria-controls="billing-plan-review"
                        className={`nx-workspace-button mt-5 min-h-11 w-full px-4 font-semibold ${isSelected ? "nx-workspace-button-primary" : ""}`}
                      >
                        {isScheduled ? "Downgrade scheduled" : canSchedule ? "Review downgrade" : isSelected ? "Selected" : "Review plan"}
                      </button>
                    </div>
                  )}
                  <ul className="mt-5 space-y-2 text-sm text-[var(--nx-muted)]">
                    {plan.features.slice(0, 6).map((feature) => (
                      <li key={feature} className="flex gap-2">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none text-emerald-600" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
          </section>
        </>
      )}
      {user.role === "BUSINESS_ADMIN" && <CustomerAddOns inBilling canPurchaseBlueTick={billing?.catalogSource === "DIRECT" && !impersonating} />}
      {billing?.templateDeliveryFees && (billing.templateDeliveryFees.enabled || billing.templateDeliveryFees.deliveredCount > 0) && (
        <TemplateDeliveryFeeSummary fees={billing.templateDeliveryFees} />
      )}
      <section aria-labelledby="billing-history-heading" className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-sm">
        <div>
          <h2 id="billing-history-heading" className="text-base font-semibold text-[var(--nx-text)]">Payment history</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">View Nexadly wallet transactions.</p>
        </div>
        <a href="/dashboard/wallet" className="nx-workspace-button min-h-10 rounded-xl px-4">
          View payment history
        </a>
      </section>
      {user.role === "BUSINESS_ADMIN" && (
        <div className="mt-4">
          <CustomerInvoices key={`${user.id}:${user.tenantId}`} />
        </div>
      )}
    </DashboardShell>
  );
}

function UpgradeOfferBreakdown({ offer, supersedesDowngrade }: {
  offer: CheckoutOffer & { creditInPaisa: number; planPriceInPaisa: number };
  supersedesDowngrade: boolean;
}) {
  const rows = [
    { label: "Plan price", amount: feeCurrency.format(offer.planPriceInPaisa / 100) },
    { label: "Unused plan credit", amount: feeCurrency.format(offer.creditInPaisa > 0 ? -offer.creditInPaisa / 100 : 0) },
    { label: "Net subtotal", amount: feeCurrency.format(offer.subtotalInPaisa / 100) },
    { label: "Tax", amount: feeCurrency.format(offer.taxInPaisa / 100) },
    { label: "Total today", amount: feeCurrency.format(offer.amountInPaisa / 100) },
  ];
  return (
    <div className="mt-3 space-y-2 text-sm text-[var(--nx-muted)]">
      <dl aria-label="Upgrade price breakdown" className="space-y-1">
        {rows.map(({ label, amount }) => (
          <div key={label} className={`flex flex-wrap justify-between gap-x-2 ${label === "Total today" ? "border-t border-[var(--nx-border)] pt-2 font-semibold text-[var(--nx-text)]" : ""}`}>
            <dt>{label}</dt>
            <dd>{amount}</dd>
          </div>
        ))}
      </dl>
      <p>Your new {offer.periodMonths === 12 ? "yearly" : "monthly"} term starts after payment is confirmed.</p>
      {supersedesDowngrade && <p>Confirming this upgrade replaces your scheduled downgrade.</p>}
    </div>
  );
}

function TemplateDeliveryFeeSummary({ fees }: { fees: TemplateDeliveryFees }) {
  const totals = [
    { label: "Eligible templates delivered", value: fees.deliveredCount.toLocaleString("en-IN") },
    { label: "Fees assessed", value: feeCurrency.format(fees.assessedInPaisa / 100) },
    { label: "Fees settled", value: feeCurrency.format(fees.settledInPaisa / 100) },
  ];

  return (
    <section aria-labelledby="template-delivery-fees-heading" className="mt-6 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 id="template-delivery-fees-heading" className="text-base font-semibold text-[var(--nx-text)]">Template delivery fees</h2>
          <p className="mt-1 text-sm font-medium text-[var(--nx-text)]">
            {fees.enabled
              ? `${feeCurrency.format(fees.feeInPaisa / 100)} per eligible delivered template`
              : "New template delivery fees are paused"}
          </p>
          <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">
            {PRODUCT_NAME} records a fee after delivery of eligible marketing, utility, and authentication templates.
            Chatbot messages and failed sends are excluded. Meta messaging charges are separate.
          </p>
        </div>
      </div>
      <dl className="mt-4 grid gap-3 sm:grid-cols-3">
        {totals.map(({ label, value }) => (
          <div key={label} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
            <dt className="text-xs font-medium text-[var(--nx-muted)]">{label}</dt>
            <dd className="mt-1 text-lg font-semibold text-[var(--nx-text)]">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function daysLeft(end: Date): string {
  const days = Math.ceil((end.getTime() - Date.now()) / 86_400_000);
  return days > 0 && days <= 30 ? ` (${days} ${days === 1 ? "day" : "days"} left)` : "";
}

/** A plain value, or a limit with how much of it is used. */
function QuotaCard({ label, value, limit, used }: { label: string; value?: string; limit?: number; used?: number }) {
  const unlimited = limit !== undefined && limit <= 0;
  const share = limit && used !== undefined && !unlimited ? Math.min(100, Math.round((used / limit) * 100)) : null;
  const shown = value ?? (unlimited ? "Unlimited" : formatCompact(limit ?? 0));
  const tight = share !== null && share >= 80;
  return (
    <div className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3">
      <div className="text-xs font-semibold text-[var(--nx-muted)]">{label}</div>
      <div className="mt-1 text-lg font-semibold text-[var(--nx-text)]">{shown}</div>
      {used !== undefined && <p className="mt-1 text-xs text-[var(--nx-muted)]">{used.toLocaleString("en-IN")} used</p>}
      {share !== null && <>
        <div role="progressbar" aria-label={`${label} used`} aria-valuenow={share} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--nx-border)]">
          <div className={`h-full rounded-full ${tight ? "bg-amber-500" : "bg-[var(--ag-green-strong)]"}`} style={{ width: `${share}%` }} />
        </div>
        {tight && <p className="mt-1.5 text-xs font-medium text-amber-800 dark:text-amber-300">{share >= 100 ? "Limit reached. Upgrade to add more." : "Almost at your limit."}</p>}
      </>}
    </div>
  );
}
