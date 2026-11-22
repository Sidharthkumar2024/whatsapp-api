"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Save } from "lucide-react";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { MessagingRateEstimates } from "../../../src/components/partner/MessagingRateEstimates";
import { api, ApiClientError } from "../../../src/lib/api";

type WholesaleLevel = "BASIC" | "FULL";
type WholesaleRate = {
  listPricePaise: number;
  chargedPaise: number;
  discountPercent: number;
  nextChargePaise: number;
  includedRemaining: number;
  prepaidRemaining: number;
};
type RetailPrice = {
  id: string;
  displayName: string | null;
  priceInPaisa: number;
  currency: "INR";
  isActive: boolean;
  updatedAt: string;
};
type Plan = {
  id: string;
  name: string;
  displayName: string;
  billingCycle: string;
  priceInPaisa: number;
  description: string;
  features: string[];
  wholesaleLevel: WholesaleLevel;
  retailPrice: RetailPrice | null;
};
type Catalog = {
  model: "RESELLER" | "WHITE_LABEL" | "REFERRAL" | "UNASSIGNED";
  tier: { name: string; feePaise: number; termMonths: number } | null;
  plans: Plan[];
  wholesale: Record<WholesaleLevel, WholesaleRate> | null;
  customerCheckout?: { onlineCheckoutEnabled: boolean; liveGatewayReady: boolean } | null;
};
type Draft = { displayName: string; price: string; isActive: boolean };

const endpoint = "/api/v1/partner/pricing-catalog";
const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const rupees = (paise: number) => money.format(paise / 100);
const levelLabels: Record<WholesaleLevel, string> = { BASIC: "Basic account", FULL: "Full account" };

function cycleLabel(cycle: string) {
  const value = cycle.trim().toLowerCase();
  if (value === "monthly") return "month";
  if (value === "annual" || value === "yearly") return "year";
  return null;
}

function draftFor(price: RetailPrice | null): Draft {
  return {
    displayName: price?.displayName ?? "",
    price: price ? (price.priceInPaisa / 100).toFixed(2) : "",
    isActive: price?.isActive ?? false,
  };
}

function quoteOnly(plan: Plan) {
  return plan.name === "ENTERPRISE" || plan.name === "CUSTOM";
}

function platformPrice(plan: Plan) {
  if (quoteOnly(plan)) return "Request a quote";
  if (plan.priceInPaisa === 0) return "Free";
  const cycle = cycleLabel(plan.billingCycle);
  return cycle ? `${rupees(plan.priceInPaisa)} / ${cycle}` : `${rupees(plan.priceInPaisa)} · ${plan.billingCycle}`;
}

function WholesalePricing({ catalog }: { catalog: Catalog }) {
  const rates = catalog.wholesale;
  if (!rates) return null;
  return (
    <section className="mb-8 space-y-4" aria-labelledby="wholesale-heading">
      <div>
        <h2 id="wholesale-heading" className="text-lg font-semibold text-[var(--nx-text)]">Your wholesale rates</h2>
        {catalog.tier ? <p className="mt-1 text-sm font-medium text-[var(--nx-text)]">{catalog.tier.name}</p> : null}
        <p className="mt-1 text-sm text-[var(--nx-muted)]">
          For each customer account, the system uses included accounts first, then prepaid bundles, then credits from your partner wallet.
        </p>
      </div>
      <dl className="grid gap-4 sm:grid-cols-2">
        {(["BASIC", "FULL"] as const).map((level) => {
          const rate = rates[level];
          return (
            <div key={level} className="nx-surface min-w-0 p-5">
              <dt className="text-sm font-semibold text-[var(--nx-text)]">{levelLabels[level]}</dt>
              <dd className="mt-2 text-2xl font-semibold text-[var(--nx-text)]">
                {rupees(rate.chargedPaise)} <span className="text-sm font-normal text-[var(--nx-muted)]">per account per year</span>
              </dd>
              {rate.discountPercent > 0 ? (
                <dd className="mt-1 text-sm text-[var(--nx-muted)]">{rate.discountPercent}% volume discount on {rupees(rate.listPricePaise)}</dd>
              ) : null}
              <dd className="mt-3 text-sm text-[var(--nx-muted)]">
                {rate.includedRemaining} included · {rate.prepaidRemaining} prepaid · {rupees(rate.nextChargePaise)} estimated next wallet debit
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

function ResellerPlan({ plan, wholesale }: { plan: Plan; wholesale: Catalog["wholesale"] }) {
  const rate = wholesale?.[plan.wholesaleLevel];
  const annual = cycleLabel(plan.billingCycle) === "year";
  const spread = annual && plan.priceInPaisa > 0 && !quoteOnly(plan) && rate
    ? plan.priceInPaisa - rate.chargedPaise
    : null;
  return (
    <article className="nx-surface min-w-0 p-5">
      <h3 className="text-lg font-semibold text-[var(--nx-text)]">{plan.displayName}</h3>
      <p className="mt-1 text-sm text-[var(--nx-muted)]">Nexa Flow plan · {levelLabels[plan.wholesaleLevel]}</p>
      <p className="mt-4 font-semibold text-[var(--nx-text)]">{platformPrice(plan)}</p>
      <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">{plan.description}</p>
      {spread !== null ? (
        <p className="mt-4 border-t border-[var(--nx-border)] pt-3 text-sm text-[var(--nx-text)]">
          {spread >= 0
            ? `${rupees(spread)} annual price spread before taxes and fees`
            : `The listed annual price is ${rupees(-spread)} below the annual wholesale rate`}
        </p>
      ) : null}
    </article>
  );
}

function WhiteLabelOffer({
  plan,
  draft,
  disabled,
  saving,
  onDraft,
  onSave,
}: {
  plan: Plan;
  draft: Draft;
  disabled: boolean;
  saving: boolean;
  onDraft: (draft: Draft) => void;
  onSave: () => void;
}) {
  const name = `${plan.displayName} (${cycleLabel(plan.billingCycle)})`;
  return (
    <form onSubmit={(event) => { event.preventDefault(); onSave(); }} className="nx-surface min-w-0 space-y-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-[var(--nx-text)]">{plan.displayName}</h3>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Nexa Flow catalog · {platformPrice(plan)} · {levelLabels[plan.wholesaleLevel]}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-medium ${plan.retailPrice?.isActive ? "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]" : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"}`}>
          {plan.retailPrice?.isActive ? "Published" : "Unpublished"}
        </span>
      </div>
      <p className="text-sm leading-6 text-[var(--nx-muted)]">{plan.description}</p>
      <label className="block text-sm font-medium text-[var(--nx-text)]">
        Customer-facing name for {name}
        <input
          maxLength={80}
          autoComplete="off"
          placeholder={plan.displayName}
          value={draft.displayName}
          disabled={disabled}
          onChange={(event) => onDraft({ ...draft, displayName: event.target.value })}
          className="nx-workspace-field mt-2 min-h-12 w-full"
        />
      </label>
      <label className="block text-sm font-medium text-[var(--nx-text)]">
        Retail price for {name}
        <span className="mt-2 flex items-center gap-3">
          <span aria-hidden="true" className="text-lg text-[var(--nx-muted)]">₹</span>
          <input
            aria-label={`Retail price for ${name}`}
            inputMode="decimal"
            autoComplete="off"
            value={draft.price}
            disabled={disabled}
            onChange={(event) => onDraft({ ...draft, price: event.target.value })}
            className="nx-workspace-field min-h-12 w-full"
            required
          />
        </span>
      </label>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-[var(--nx-text)]">
        <input type="checkbox" checked={draft.isActive} disabled={disabled} onChange={(event) => onDraft({ ...draft, isActive: event.target.checked })} className="h-5 w-5 accent-[var(--nx-live)]" />
        Publish {name}
      </label>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nx-border)] pt-4">
        <p className="text-xs text-[var(--nx-muted)]">{plan.features.slice(0, 2).join(" · ")}</p>
        <button type="submit" disabled={disabled} className="nx-workspace-button nx-workspace-button-primary min-h-12 px-4">
          <Save aria-hidden="true" className="h-4 w-4" />{saving ? "Saving…" : `Save ${plan.displayName} price`}
        </button>
      </div>
    </form>
  );
}

function CheckoutSetup({ checkout }: { checkout: Catalog["customerCheckout"] }) {
  return (
    <div className="nx-surface mb-5 flex flex-wrap items-center justify-between gap-4 p-5">
      <div>
        <p className="text-sm font-semibold text-[var(--nx-text)]">Online checkout</p>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">
          {checkout?.onlineCheckoutEnabled === false
            ? "Awaiting platform activation."
            : checkout?.liveGatewayReady
              ? "A live gateway is configured. Online checkout supports eligible paid annual plans."
              : "Set up a live merchant gateway to collect eligible annual payments."}
        </p>
      </div>
      <Link href="/partner/payment-gateways" className="nx-workspace-button min-h-12 px-4">Payment gateways</Link>
    </div>
  );
}

export default function PartnerRetailPricingPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  const canManage = Boolean(user && (!user.partnerRole || user.partnerRole === "OWNER"));
  const workspaceKey = user ? `${user.tenantId}:${user.id}` : null;
  const [catalogState, setCatalogState] = useState<{ workspaceKey: string; data: Catalog } | null>(null);
  const catalog = catalogState?.workspaceKey === workspaceKey ? catalogState?.data : null;
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!canManage || !workspaceKey) return;
    setFetching(true);
    setError(null);
    try {
      const result = await api.get<Catalog>(endpoint, { signal });
      if (signal?.aborted) return;
      setDrafts(Object.fromEntries(result.plans.map((plan) => [plan.id, draftFor(plan.retailPrice)])));
      setCatalogState({ workspaceKey, data: result });
    } catch (cause) {
      if (signal?.aborted) return;
      setError(cause instanceof ApiClientError ? cause.message : "Unable to load partner pricing.");
    } finally {
      if (!signal?.aborted) setFetching(false);
    }
  }, [canManage, workspaceKey]);

  useEffect(() => {
    const controller = new AbortController();
    setNotice(null);
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function save(plan: Plan) {
    const draft = drafts[plan.id];
    if (saving || fetching || catalog?.model !== "WHITE_LABEL") return;
    if (!draft || !/^\d+(\.\d{1,2})?$/.test(draft.price)) {
      setError("Enter a price in rupees with up to two decimal places.");
      return;
    }
    const priceInPaisa = Math.round(Number(draft.price) * 100);
    if (!Number.isSafeInteger(priceInPaisa) || priceInPaisa > 1_000_000_000) {
      setError("The price must be between ₹0 and ₹1,00,00,000.");
      return;
    }
    const displayName = draft.displayName.trim() || null;
    setSaving(plan.id);
    setError(null);
    setNotice(null);
    try {
      const retailPrice = await api.put<RetailPrice>(`/api/v1/partner/retail-prices/${plan.id}`, {
        priceInPaisa, currency: "INR", isActive: draft.isActive,
        expectedUpdatedAt: plan.retailPrice?.updatedAt ?? null,
        ...(displayName !== (plan.retailPrice?.displayName ?? null) ? { displayName } : {}),
      });
      setCatalogState((current) => current?.workspaceKey === workspaceKey ? {
        ...current,
        data: { ...current.data, plans: current.data.plans.map((row) => row.id === plan.id ? { ...row, retailPrice } : row) },
      } : current);
      setDrafts((current) => ({ ...current, [plan.id]: draftFor(retailPrice) }));
      setNotice(`${retailPrice.displayName ?? plan.displayName} customer price saved${retailPrice.isActive ? " and published" : " as a draft"}.`);
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "Unable to save this customer price.");
    } finally { setSaving(null); }
  }

  if (loading || !user) return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading customer pricing…</div>;
  const reseller = catalog?.model === "RESELLER";
  const whiteLabel = catalog?.model === "WHITE_LABEL";
  const heading = reseller ? "Reseller pricing" : "Customer pricing";
  const pricingSummary = reseller
    ? "Offer Nexa Flow plans at the published customer prices. Your annual wholesale cost comes from your assigned reseller tier."
    : "Review platform plans, wholesale costs, and prices published to your customers.";
  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-7 flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">{heading}</h1>
          <p className="mt-1 max-w-3xl text-sm text-[var(--nx-muted)]">{pricingSummary}</p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Link href="/partner/plan" className="nx-workspace-button min-h-12 px-4">Partner plan</Link>
            <button type="button" disabled={fetching || saving !== null} onClick={() => void load()} className="nx-workspace-button min-h-12 px-4">
              <RefreshCw aria-hidden="true" className={`h-4 w-4 ${fetching ? "animate-spin" : ""}`} />Refresh
            </button>
          </div>
        ) : null}
      </div>

      {!canManage ? <div className="nx-surface p-6 text-sm text-[var(--nx-muted)]">Only the partner owner can manage customer prices.</div> : (
        <>
          {error ? <div role="alert" className="mb-5 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">{error}</div> : null}
          {notice ? <div role="status" className="mb-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-live-soft)] p-4 text-sm text-[var(--ag-green-strong)]">{notice}</div> : null}
          {fetching && !catalog ? <p role="status" className="mb-4 text-sm text-[var(--nx-muted)]">Loading partner prices…</p> : null}
          {catalog ? (
            <>
              <WholesalePricing catalog={catalog} />
              {reseller ? (
                <section className="mb-8" aria-labelledby="reseller-catalog-heading">
                  <h2 id="reseller-catalog-heading" className="mb-2 text-lg font-semibold text-[var(--nx-text)]">Nexa Flow customer catalog</h2>
                  <p className="mb-4 text-sm text-[var(--nx-muted)]">Retail prices follow each listed billing cycle. The annual price spread is shown for plans with a comparable annual wholesale rate.</p>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {catalog.plans.map((plan) => <ResellerPlan key={plan.id} plan={plan} wholesale={catalog.wholesale} />)}
                  </div>
                </section>
              ) : whiteLabel ? (
                <section className="mb-8" aria-labelledby="white-label-catalog-heading">
                  <h2 id="white-label-catalog-heading" className="mb-2 text-lg font-semibold text-[var(--nx-text)]">White-label customer subscriptions</h2>
                  <p className="mb-4 max-w-3xl text-sm text-[var(--nx-muted)]">
                    Choose a customer-facing name and price for a platform plan. Publishing makes the offer visible in customer Billing under your brand. Features and billing cycles come from the platform plan. Existing payment offers and invoices keep their original amounts.
                  </p>
                  <CheckoutSetup checkout={catalog.customerCheckout} />
                  <div className="grid gap-5 xl:grid-cols-2">
                    {catalog.plans.map((plan) => {
                      if (!cycleLabel(plan.billingCycle)) return <ResellerPlan key={plan.id} plan={plan} wholesale={null} />;
                      const draft = drafts[plan.id];
                      if (!draft) return null;
                      return <WhiteLabelOffer
                        key={plan.id}
                        plan={plan}
                        draft={draft}
                        disabled={saving !== null || fetching}
                        saving={saving === plan.id}
                        onDraft={(next) => setDrafts((current) => ({ ...current, [plan.id]: next }))}
                        onSave={() => void save(plan)}
                      />;
                    })}
                  </div>
                </section>
              ) : (
                <div className="nx-surface mb-8 p-5 text-sm text-[var(--nx-muted)]">
                  Review your assigned tier in Partner plan for reseller or White-label pricing.
                </div>
              )}
              {(reseller || whiteLabel) && catalog.plans.length === 0 ? (
                <div className="nx-surface mb-8 p-6 text-sm text-[var(--nx-muted)]">No monthly or yearly plans are available yet.</div>
              ) : null}
            </>
          ) : null}
          <MessagingRateEstimates />
        </>
      )}
    </PartnerShell>
  );
}
