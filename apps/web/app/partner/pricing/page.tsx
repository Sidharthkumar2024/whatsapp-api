"use client";

import Link from "next/link";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Save, Tag } from "lucide-react";
import { useAuth } from "../../../src/hooks/useAuth";
import { MessagingRateEstimates } from "../../../src/components/partner/MessagingRateEstimates";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";

type RetailPrice = { id: string; displayName?: string | null; priceInPaisa: number; currency: "INR"; isActive: boolean; updatedAt: string };
type Plan = {
  id: string; name: string; displayName: string; billingCycle: string; description: string; priceInPaisa: number;
  platformCatalogStatus?: "CURRENT" | "RETAINED";
  features: string[]; wholesaleLevel: "BASIC" | "FULL"; planWholesale?: Pick<WholesaleRate, "listPricePaise" | "chargedPaise" | "discountPercent"> | null; retailPrice: RetailPrice | null;
};
type WholesaleRate = { listPricePaise: number; chargedPaise: number; nextChargePaise: number; discountPercent: number; includedRemaining: number; prepaidRemaining: number };
type Catalog = {
  model: "RESELLER" | "WHITE_LABEL" | "REFERRAL" | "UNASSIGNED";
  partnerName: string; currency: "INR"; plans: Plan[];
  wholesale: Record<"BASIC" | "FULL", WholesaleRate> | null;
  customerCheckout?: { onlineCheckoutEnabled: boolean; liveGatewayReady: boolean };
};
type Draft = { displayName: string; price: string; isActive: boolean };
const cycleLabel = (cycle: string) => ["annual", "yearly"].includes(cycle.toLowerCase()) ? "year" : cycle.toLowerCase() === "monthly" ? "month" : cycle.toLowerCase() === "quarterly" ? "quarter" : cycle;
const money = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(paise / 100);
const draftFor = (price: RetailPrice | null): Draft => ({ displayName: price?.displayName ?? "", price: price ? (price.priceInPaisa / 100).toFixed(2) : "", isActive: price?.isActive ?? false });

export default function PartnerRetailPricingPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  const canManage = Boolean(user && (!user.partnerRole || user.partnerRole === "OWNER"));
  const accountKey = `${user?.tenantId}:${user?.id}`;
  const [catalogState, setCatalog] = useState<{ accountKey: string; data: Catalog } | null>(null);
  const catalog = catalogState?.accountKey === accountKey ? catalogState.data : null;
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setFetching(true);
    setError(null);
    try {
      const session = captureBrowserSession();
      const result = await api.get<Catalog>("/api/v1/partner/pricing-catalog", { signal });
      if (signal?.aborted || !browserSessionIsCurrent(session)) return;
      setCatalog({ accountKey, data: result });
      setDrafts(Object.fromEntries(result.plans.map((plan) => [plan.id, draftFor(plan.retailPrice)])));
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof ApiClientError ? cause.message : "Unable to load customer prices.");
    } finally {
      if (!signal?.aborted) setFetching(false);
    }
  }, [accountKey]);

  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [canManage, load]);

  async function save(plan: Plan) {
    if (!canManage || catalog?.model !== "WHITE_LABEL" || saving !== null || fetching) return;
    const draft = drafts[plan.id];
    if (!draft || !/^\d+(\.\d{1,2})?$/.test(draft.price)) {
      setError("Enter a price in rupees with up to two decimal places.");
      return;
    }
    const priceInPaisa = Math.round(Number(draft.price) * 100);
    if (!Number.isSafeInteger(priceInPaisa) || priceInPaisa > 1_000_000_000) {
      setError("The price must be between ₹0 and ₹1,00,00,000.");
      return;
    }
    setSaving(plan.id);
    setError(null);
    setNotice(null);
    const session = captureBrowserSession();
    try {
      const retailPrice = await api.put<RetailPrice>(`/api/v1/partner/retail-prices/${plan.id}`, {
        priceInPaisa, currency: "INR", isActive: draft.isActive,
        expectedUpdatedAt: plan.retailPrice?.updatedAt ?? null,
        ...(draft.displayName.trim() !== (plan.retailPrice?.displayName ?? "") ? { displayName: draft.displayName.trim() || null } : {}),
      });
      if (!browserSessionIsCurrent(session)) return;
      setCatalog((current) => current?.accountKey === accountKey ? { ...current, data: { ...current.data, plans: current.data.plans.map((row) => row.id === plan.id ? { ...row, retailPrice } : row) } } : current);
      setDrafts((current) => ({ ...current, [plan.id]: draftFor(retailPrice) }));
      setNotice(`${retailPrice.displayName ?? plan.displayName} customer price saved${retailPrice.isActive ? " and published" : " as a draft"}.`);
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "Unable to save this customer price.");
    } finally { setSaving(null); }
  }

  if (loading || !user) return <PortalLoading label="Loading customer pricing…" />;
  const reseller = catalog?.model === "RESELLER";
  const whiteLabel = catalog?.model === "WHITE_LABEL";
  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-7 flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">{reseller ? "Reseller pricing" : "Customer pricing"}</h1>
          <p className="mt-1 max-w-3xl text-sm text-[var(--nx-muted)]">{reseller ? "Offer Nexadly plans at the published customer prices. Your annual wholesale cost comes from your assigned reseller tier." : "Review platform plans, your wholesale costs and your published white-label customer prices. Your partner plan stays separate."}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/partner/plan" className="nx-workspace-button min-h-10 px-4">Partner plan</Link>
          {canManage && <button type="button" disabled={fetching || saving !== null} onClick={() => void load()} className="nx-workspace-button min-h-10 px-4"><RefreshCw className={`h-4 w-4 ${fetching ? "animate-spin" : ""}`} />Refresh</button>}
        </div>
      </div>

      {!canManage ? <div className="nx-surface p-6 text-sm text-[var(--nx-muted)]">Only the partner owner can manage customer prices.</div> : <>
        <div className="nx-surface mb-6 flex gap-3 p-5">
          <Tag className="mt-0.5 h-5 w-5 shrink-0 text-[var(--nx-brand)]" />
          <p className="text-sm leading-6 text-[var(--nx-muted)]">{reseller ? "Customer plan names, prices and features come from the published Nexadly catalog. Fund your partner wallet before purchasing extra paid customer accounts." : "Prices start unpublished. Publish a price and customer-facing name to make the offer available in your customers’ Billing. Online payment also requires your configured payment provider. Saved invoices and existing payment offers keep their original names and amounts."}</p>
        </div>
        {error && <div role="alert" className="mb-5 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">{error}</div>}
        {notice && <div role="status" className="mb-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-live-soft)] p-4 text-sm text-[var(--ag-green-strong)]">{notice}</div>}
        {fetching && !catalog && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading customer prices…</p>}
        {catalog?.wholesale && <section aria-labelledby="wholesale-heading" className="mb-6 space-y-3"><h2 id="wholesale-heading" className="text-lg font-semibold text-[var(--nx-text)]">Your wholesale rates</h2><p className="text-sm text-[var(--nx-muted)]">Included accounts are used first, then prepaid capacity, then your partner wallet. Larger plans show their own yearly cost below and always use the wallet.</p><div className="grid gap-4 sm:grid-cols-2">{(["BASIC", "FULL"] as const).map(level => { const rate = catalog.wholesale![level]; return <article className="nx-surface p-5" key={level}><h3 className="font-semibold text-[var(--nx-text)]">{level === "BASIC" ? "Basic account" : "Full account"}</h3><p className="mt-2 text-xl font-semibold text-[var(--nx-text)]">{money(rate.chargedPaise)} / year</p><p className="mt-2 text-sm text-[var(--nx-muted)]">Next account debit: {money(rate.nextChargePaise)}</p><p className="mt-1 text-sm text-[var(--nx-muted)]">{rate.includedRemaining} included · {rate.prepaidRemaining} prepaid available</p>{rate.discountPercent > 0 && <p className="mt-2 text-sm text-[var(--nx-muted)]">{rate.discountPercent}% configured discount from {money(rate.listPricePaise)}</p>}</article>; })}</div></section>}
        {catalog && <MessagingRateEstimates />}
        <div className="grid gap-5 xl:grid-cols-2">
          {catalog?.plans.map((plan) => {
            const draft = drafts[plan.id];
            if (!draft) return null;
            const name = `${plan.displayName} (${cycleLabel(plan.billingCycle)})`;
            const wholesale = plan.planWholesale ?? catalog.wholesale?.[plan.wholesaleLevel];
            if (reseller) {
                            const annualPrice = cycleLabel(plan.billingCycle) === "month" ? plan.priceInPaisa * 12 : cycleLabel(plan.billingCycle) === "quarter" ? plan.priceInPaisa * 4 : cycleLabel(plan.billingCycle) === "year" ? plan.priceInPaisa : null;
              return <article key={plan.id} className="nx-surface space-y-4 p-5 sm:p-6"><h2 className="text-lg font-semibold text-[var(--nx-text)]">{plan.displayName}</h2><p className="text-xl font-semibold text-[var(--nx-text)]">{["ENTERPRISE", "CUSTOM"].includes(plan.name) ? "Request a quote" : plan.priceInPaisa === 0 ? "Free" : `${money(plan.priceInPaisa)} / ${cycleLabel(plan.billingCycle)}`}</p><p className="text-sm text-[var(--nx-muted)]">{plan.description}</p><ul className="space-y-2 text-sm text-[var(--nx-muted)]">{plan.features.map(feature => <li key={feature}>{feature}</li>)}</ul>{annualPrice !== null && annualPrice > 0 && wholesale && <p className="text-sm text-[var(--nx-muted)]">Yearly listed price minus wholesale: {money(annualPrice - wholesale.chargedPaise)}. Taxes, provider fees and your operating costs are separate.</p>}<Link href="/partner/customers" className="nx-workspace-button min-h-10 px-4">Manage customer accounts</Link></article>;
            }
            if (!whiteLabel) return null;
            return <form key={plan.id} onSubmit={(event) => { event.preventDefault(); void save(plan); }} className="nx-surface min-w-0 space-y-5 p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div><h2 className="text-lg font-semibold text-[var(--nx-text)]">{plan.displayName}</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Billed per {cycleLabel(plan.billingCycle)}</p></div>
                <span className={`rounded-full px-3 py-1 text-xs font-medium ${plan.retailPrice?.isActive ? "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]" : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"}`}>{plan.retailPrice?.isActive ? "Published" : "Unpublished"}</span>
              </div>
              <p className="text-sm leading-6 text-[var(--nx-muted)]">{plan.description}</p>
              {wholesale && plan.priceInPaisa > 0 && <p className="text-sm font-medium text-[var(--nx-text)]">Your cost: {money(wholesale.chargedPaise)} / year</p>}
              {plan.platformCatalogStatus === "RETAINED" && <p className="rounded-lg border border-[var(--nx-border)] p-3 text-sm leading-6 text-[var(--nx-muted)]">Existing custom offer. Your saved customer price and its original plan terms are retained separately from the current platform catalog.</p>}
              <label className="block text-sm font-medium text-[var(--nx-text)]">Customer-facing name for {name}<input maxLength={80} autoComplete="off" placeholder={plan.displayName} value={draft.displayName} disabled={saving !== null || fetching} onChange={event => setDrafts(current => ({ ...current, [plan.id]: { ...draft, displayName: event.target.value } }))} className="nx-workspace-field mt-2 min-h-12 w-full" /></label>
              <label className="block text-sm font-medium text-[var(--nx-text)]">
                Retail price for {name}
                <div className="mt-2 flex items-center gap-3"><span aria-hidden="true" className="text-lg text-[var(--nx-muted)]">₹</span><input aria-label={`Retail price for ${name}`} inputMode="decimal" autoComplete="off" value={draft.price} disabled={saving !== null || fetching} onChange={(event) => setDrafts((current) => ({ ...current, [plan.id]: { ...draft, price: event.target.value } }))} className="nx-workspace-field min-h-10 w-full" required /></div>
              </label>
              <label className="flex min-h-10 cursor-pointer items-center gap-3 text-sm text-[var(--nx-text)]"><input type="checkbox" checked={draft.isActive} disabled={saving !== null || fetching} onChange={(event) => setDrafts((current) => ({ ...current, [plan.id]: { ...draft, isActive: event.target.checked } }))} className="h-5 w-5 accent-[var(--nx-live)]" />Publish {name}</label>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nx-border)] pt-4">
                <p className="text-xs text-[var(--nx-muted)]">{plan.features.slice(0, 2).join(" · ")}</p>
                <button type="submit" disabled={saving !== null || fetching} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4"><Save className="h-4 w-4" />{saving === plan.id ? "Saving…" : `Save ${plan.displayName} price`}</button>
              </div>
            </form>;
          })}
        </div>
        {catalog?.plans.length === 0 && <div className="nx-surface p-8 text-center text-sm text-[var(--nx-muted)]">No monthly or yearly customer plans are available yet. Contact the platform team to add a plan.</div>}
      </>}
    </PartnerShell>
  );
}
