"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Save, Tag } from "lucide-react";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { MessagingRateEstimates } from "../../../src/components/partner/MessagingRateEstimates";
import { api, ApiClientError } from "../../../src/lib/api";

type RetailPrice = { id: string; priceInPaisa: number; currency: "INR"; isActive: boolean; updatedAt: string };
type Plan = {
  id: string; displayName: string; billingCycle: string; description: string;
  features: string[]; retailPrice: RetailPrice | null;
};
type Catalog = { partnerName: string; currency: "INR"; plans: Plan[] };
type Draft = { price: string; isActive: boolean };
const cycleLabel = (cycle: string) => cycle.toLowerCase() === "monthly" ? "month" : "year";

export default function PartnerRetailPricingPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  const canManage = Boolean(user && (!user.partnerRole || user.partnerRole === "OWNER"));
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [retailUnavailable, setRetailUnavailable] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    setFetching(true);
    setError(null);
    try {
      const result = await api.get<Catalog>("/api/v1/partner/retail-prices", { signal });
      if (signal?.aborted) return;
      setRetailUnavailable(false);
      setCatalog(result);
      setDrafts(Object.fromEntries(result.plans.map((plan) => [plan.id, {
        price: plan.retailPrice ? (plan.retailPrice.priceInPaisa / 100).toFixed(2) : "",
        isActive: plan.retailPrice?.isActive ?? false,
      }])));
    } catch (cause) {
      if (signal?.aborted) return;
      if (cause instanceof ApiClientError && cause.status === 403) {
        setRetailUnavailable(true);
        setCatalog(null);
        setDrafts({});
      } else {
        setError(cause instanceof ApiClientError ? cause.message : "Unable to load customer prices.");
      }
    } finally {
      if (!signal?.aborted) setFetching(false);
    }
  }, []);

  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [canManage, load]);

  async function save(plan: Plan) {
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
    try {
      const retailPrice = await api.put<RetailPrice>(`/api/v1/partner/retail-prices/${plan.id}`, {
        priceInPaisa, currency: "INR", isActive: draft.isActive,
        expectedUpdatedAt: plan.retailPrice?.updatedAt ?? null,
      });
      setCatalog((current) => current && ({ ...current, plans: current.plans.map((row) => row.id === plan.id ? { ...row, retailPrice } : row) }));
      setDrafts((current) => ({ ...current, [plan.id]: { price: (retailPrice.priceInPaisa / 100).toFixed(2), isActive: retailPrice.isActive } }));
      setNotice(`${plan.displayName} customer price saved${retailPrice.isActive ? " and published" : " as a draft"}.`);
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "Unable to save this customer price.");
    } finally { setSaving(null); }
  }

  if (loading || !user) return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading customer pricing…</div>;
  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-7 flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">{retailUnavailable ? "Messaging rates" : "Customer pricing"}</h1>
          <p className="mt-1 max-w-3xl text-sm text-[var(--nx-muted)]">
            {retailUnavailable ? "Compare estimated WhatsApp template charges by recipient country." : "Manage your white-label subscription prices and review WhatsApp messaging estimates."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && <Link href="/partner/plan" className="nx-workspace-button min-h-12 px-4">Partner plan</Link>}
          {canManage && !retailUnavailable && <button type="button" disabled={fetching || saving !== null} onClick={() => void load()} className="nx-workspace-button min-h-12 px-4"><RefreshCw aria-hidden="true" className={`h-4 w-4 ${fetching ? "animate-spin" : ""}`} />Refresh</button>}
        </div>
      </div>

      {canManage && <MessagingRateEstimates />}
      {!canManage ? <div className="nx-surface p-6 text-sm text-[var(--nx-muted)]">Only the partner owner can manage customer prices.</div> : retailUnavailable ? (
        <div className="nx-surface p-5 text-sm text-[var(--nx-muted)]">An active white-label plan includes customer subscription price editing. Review your tier in Partner plan.</div>
      ) : <>
        <h2 className="mb-3 text-lg font-semibold text-[var(--nx-text)]">Customer subscriptions</h2>
        <div className="nx-surface mb-6 flex gap-3 p-5">
          <Tag className="mt-0.5 h-5 w-5 shrink-0 text-[var(--nx-brand)]" />
          <p className="text-sm leading-6 text-[var(--nx-muted)]">Prices start unpublished. Publish a price to make it available in your customers’ Billing. Online payment also requires your configured payment provider. Saved invoices and existing payment offers keep their original amounts.</p>
        </div>
        {error && <div role="alert" className="mb-5 rounded-xl border border-red-500/20 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">{error}</div>}
        {notice && <div role="status" className="mb-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-live-soft)] p-4 text-sm text-[var(--ag-green-strong)]">{notice}</div>}
        {fetching && !catalog && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading customer prices…</p>}
        <div className="grid gap-5 xl:grid-cols-2">
          {catalog?.plans.map((plan) => {
            const draft = drafts[plan.id];
            if (!draft) return null;
            const name = `${plan.displayName} (${cycleLabel(plan.billingCycle)})`;
            return <form key={plan.id} onSubmit={(event) => { event.preventDefault(); void save(plan); }} className="nx-surface min-w-0 space-y-5 p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div><h3 className="text-lg font-semibold text-[var(--nx-text)]">{plan.displayName}</h3><p className="mt-1 text-sm text-[var(--nx-muted)]">Billed per {cycleLabel(plan.billingCycle)}</p></div>
                <span className={`rounded-full px-3 py-1 text-xs font-medium ${plan.retailPrice?.isActive ? "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]" : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"}`}>{plan.retailPrice?.isActive ? "Published" : "Unpublished"}</span>
              </div>
              <p className="text-sm leading-6 text-[var(--nx-muted)]">{plan.description}</p>
              <label className="block text-sm font-medium text-[var(--nx-text)]">
                Retail price for {name}
                <div className="mt-2 flex items-center gap-3"><span aria-hidden="true" className="text-lg text-[var(--nx-muted)]">₹</span><input aria-label={`Retail price for ${name}`} inputMode="decimal" autoComplete="off" value={draft.price} disabled={saving !== null || fetching} onChange={(event) => setDrafts((current) => ({ ...current, [plan.id]: { ...draft, price: event.target.value } }))} className="nx-workspace-field min-h-12 w-full" required /></div>
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-[var(--nx-text)]"><input type="checkbox" checked={draft.isActive} disabled={saving !== null || fetching} onChange={(event) => setDrafts((current) => ({ ...current, [plan.id]: { ...draft, isActive: event.target.checked } }))} className="h-5 w-5 accent-[var(--nx-live)]" />Publish {name}</label>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nx-border)] pt-4">
                <p className="text-xs text-[var(--nx-muted)]">{plan.features.slice(0, 2).join(" · ")}</p>
                <button type="submit" disabled={saving !== null || fetching} className="nx-workspace-button nx-workspace-button-primary min-h-12 px-4"><Save className="h-4 w-4" />{saving === plan.id ? "Saving…" : `Save ${plan.displayName} price`}</button>
              </div>
            </form>;
          })}
        </div>
        {catalog?.plans.length === 0 && <div className="nx-surface p-8 text-center text-sm text-[var(--nx-muted)]">No monthly or yearly customer plans are available yet. Contact the platform team to add a plan.</div>}
      </>}
    </PartnerShell>
  );
}
