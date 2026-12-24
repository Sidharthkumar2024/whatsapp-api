"use client";

import { useEffect, useRef, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import Link from "next/link";
import { ArrowLeft, CreditCard, ExternalLink, RefreshCw } from "lucide-react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";

type Checkout = {
  id: string;
  planId: string;
  gateway: string;
  status: "CREATED" | "PENDING" | "REVIEW" | "PAID" | "FAILED";
  amountInPaisa: number;
  paymentUrl: string | null;
  createdAt: string;
};
type Plan = { id: string; displayName: string; billingCycle: string; priceInPaisa: number; checkoutAvailable: boolean };
type Gateway = { id: string; gateway: string; taxBps: number };
type Catalog = { enabled: boolean; plans: Plan[]; gateways: Gateway[]; checkouts: Checkout[] };
type Purchase = { planId: string; credentialId: string; expectedAmountInPaisa: number; idempotencyKey: string };

const checkoutsPath = "/api/v1/partner-retail-checkouts";
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const money = (amount: number) => currency.format(amount / 100);
const gatewayNames: Record<string, string> = { RAZORPAY: "Razorpay", STRIPE: "Stripe", SWIFTUPI: "SwiftUPI" };
const openStatuses = new Set(["CREATED", "PENDING", "REVIEW"]);
const statusLabels: Record<Checkout["status"], string> = {
  CREATED: "Payment request created",
  PENDING: "Awaiting payment",
  REVIEW: "Payment received · Activation pending",
  PAID: "Paid",
  FAILED: "Payment closed",
};

function totalFor(plan: Plan, gateway: Gateway) {
  return plan.priceInPaisa + Math.round(plan.priceInPaisa * gateway.taxBps / 10_000);
}

function hostedPaymentUrl(row: Checkout) {
  if (row.status !== "PENDING" || !row.paymentUrl) return null;
  try {
    const url = new URL(row.paymentUrl);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port) return url.href;
  } catch {
    return null;
  }
  return null;
}

function paymentMessage(row: Checkout) {
  if (row.status === "PAID") return "Payment confirmed and plan activated.";
  if (row.status === "REVIEW") return "Payment received. Contact your provider about activation before paying again.";
  return "Payment status checked.";
}

function checkPayment(id: string, signal?: AbortSignal) {
  return api.post<Checkout>(`${checkoutsPath}/${encodeURIComponent(id)}/check-status`, {}, { signal });
}

function updateCheckout(catalog: Catalog, checkout: Checkout) {
  const known = catalog.checkouts.some(row => row.id === checkout.id);
  return {
    ...catalog,
    checkouts: known ? catalog.checkouts.map(row => row.id === checkout.id ? checkout : row) : [checkout, ...catalog.checkouts],
  };
}

export default function PartnerPaymentsPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [preferredGateway, setPreferredGateway] = useState("");
  const purchase = useRef<Purchase | null>(null);
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const { signal } = controller;
    const session = captureBrowserSession();
    const isCurrent = () => !signal.aborted && browserSessionIsCurrent(session);

    async function load() {
      try {
        const data = await api.get<Catalog>(checkoutsPath, { signal });
        if (!isCurrent()) return;
        setCatalog(data);

        const url = new URL(window.location.href);
        const id = url.searchParams.get("checkout");
        if (!id) return;
        url.searchParams.delete("checkout");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
        if (!/^c[a-z0-9]{24}$/.test(id)) return;

        const row = data.checkouts.find(checkout => checkout.id === id);
        if (!row) return;
        if (row.status === "PAID") {
          setNotice(paymentMessage(row));
          return;
        }
        if (row.status !== "PENDING" && row.status !== "REVIEW") return;

        setBusy(true);
        const updated = await checkPayment(row.id, signal);
        if (!isCurrent()) return;
        setCatalog(current => current ? updateCheckout(current, updated) : current);
        setNotice(paymentMessage(updated));
      } catch (cause) {
        if (!isCurrent()) return;
        setError(cause instanceof ApiClientError ? cause.message : "Unable to load your provider’s payment options.");
      } finally {
        if (isCurrent()) setBusy(false);
      }
    }

    void load();
    return () => controller.abort();
  }, [retry, userId]);

  const gateway = catalog?.gateways.find(row => row.id === preferredGateway) ?? catalog?.gateways[0];
  const unresolved = catalog?.checkouts.some(row => openStatuses.has(row.status)) ?? false;

  async function buy(plan: Plan) {
    if (busy || !gateway || !catalog?.enabled || unresolved || !plan.checkoutAvailable) return;
    const session = captureBrowserSession();
    const expectedAmountInPaisa = totalFor(plan, gateway);
    const previous = purchase.current;
    const request = previous?.planId === plan.id && previous.credentialId === gateway.id && previous.expectedAmountInPaisa === expectedAmountInPaisa
      ? previous : { planId: plan.id, credentialId: gateway.id, expectedAmountInPaisa, idempotencyKey: crypto.randomUUID() };
    purchase.current = request;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const row = await api.post<Checkout>(checkoutsPath, request);
      if (!browserSessionIsCurrent(session)) return;
      purchase.current = null;
      setCatalog(current => current ? updateCheckout(current, row) : current);
      const url = hostedPaymentUrl(row);
      if (url) window.location.assign(url);
      else setNotice(row.status === "CREATED" ? "Payment request saved. Check its status below." : paymentMessage(row));
    } catch (cause) {
      if (!browserSessionIsCurrent(session)) return;
      setError(cause instanceof ApiClientError ? cause.message : "Unable to confirm this payment request. Check payment history before trying again.");
      try {
        const current = await api.get<Catalog>(checkoutsPath);
        if (browserSessionIsCurrent(session)) setCatalog(current);
      } catch {
        // Keep the same request key for the next attempt.
      }
    } finally {
      if (browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  async function check(row: Checkout) {
    if (busy) return;
    const session = captureBrowserSession();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await checkPayment(row.id);
      if (!browserSessionIsCurrent(session)) return;
      setCatalog(current => current ? updateCheckout(current, updated) : current);
      setNotice(paymentMessage(updated));
    } catch (cause) {
      if (browserSessionIsCurrent(session)) setError(cause instanceof ApiClientError ? cause.message : "Unable to check the payment.");
    } finally {
      if (browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  if (loading || !user) return <PortalLoading />;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Provider payment options</h1>
            <p className="mt-1 max-w-xl text-sm leading-6 text-[var(--nx-muted)]">Pay your service provider for your subscription. Meta bills for WhatsApp messaging separately.</p>
          </div>
          <Link href="/dashboard/billing" className="nx-workspace-button min-h-10">
            <ArrowLeft aria-hidden="true" size={16} /> Back to Billing
          </Link>
        </header>

        {error && <div className="nx-surface flex flex-wrap items-center justify-between gap-3 p-4">
          <p role="alert" className="text-sm">{error}</p>
          {!catalog && <button type="button" className="nx-workspace-button min-h-10" onClick={() => { setError(null); setRetry(attempt => attempt + 1); }}>Reload payment options</button>}
        </div>}
        {notice && <p role="status" className="nx-surface p-4 text-sm">{notice}</p>}
        {!catalog && !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading payment options…</p>}

        {catalog && <>
          {(!catalog.enabled || !gateway) && <p className="nx-surface p-4 text-sm">Online payments are currently unavailable. Contact your service provider to activate or renew your plan.</p>}

          <section aria-labelledby="provider-plans" className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 id="provider-plans" className="text-lg font-semibold">Subscription plans</h2>
              {catalog.enabled && gateway && <div className="min-w-40">
                <label htmlFor="provider-gateway" className="block text-sm font-medium">Payment gateway</label>
                <select id="provider-gateway" className="nx-workspace-select mt-1 min-h-12 w-full" value={gateway.id} disabled={busy || unresolved} onChange={event => setPreferredGateway(event.target.value)}>
                  {catalog.gateways.map(row => <option key={row.id} value={row.id}>{gatewayNames[row.gateway] ?? row.gateway}</option>)}
                </select>
              </div>}
            </div>
            {unresolved && <p className="text-sm text-[var(--nx-muted)]">Check the existing payment in your history before starting another purchase.</p>}
            {!catalog.plans.length && <p className="nx-surface p-4 text-sm">Your provider has not published subscription prices yet.</p>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {catalog.plans.map(plan => (
                <article key={plan.id} className="nx-surface flex flex-col p-4 sm:p-5">
                  <h3 className="font-semibold">{plan.displayName}</h3>
                  <p className="mt-2 text-xl font-semibold">{money(plan.priceInPaisa)} <span className="text-xs font-normal text-[var(--nx-muted)]">/ {plan.billingCycle}</span></p>
                  {gateway && <p className="mt-2 text-sm">Total {money(totalFor(plan, gateway))}, including applicable tax</p>}
                  {!plan.checkoutAvailable && <p className="mt-2 text-sm text-[var(--nx-muted)]">Contact your provider for a plan change. Annual plans can renew during their final 30 days.</p>}
                  <button type="button" onClick={() => void buy(plan)} disabled={busy || !catalog.enabled || !gateway || !plan.checkoutAvailable || unresolved}
                    className="nx-workspace-button nx-workspace-button-primary mt-4 min-h-10 w-full">
                    <CreditCard aria-hidden="true" size={16} /> Buy now
                  </button>
                </article>
              ))}
            </div>
          </section>

          <section className="nx-surface p-4 sm:p-5" aria-labelledby="provider-history">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="provider-history" className="text-lg font-semibold">Payment history</h2>
              <Link href="/dashboard/wallet" className="nx-workspace-button min-h-10">View invoices</Link>
            </div>
            {!catalog.checkouts.length && <p className="mt-3 text-sm text-[var(--nx-muted)]">No provider payments yet.</p>}
            {catalog.checkouts.map(row => {
              const url = hostedPaymentUrl(row);
              return <article key={row.id} className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nx-border)] pt-4">
                <div>
                  <p className="font-medium">{money(row.amountInPaisa)} · {gatewayNames[row.gateway] ?? row.gateway}</p>
                  <p className="text-sm text-[var(--nx-muted)]">{statusLabels[row.status] ?? row.status} · {new Date(row.createdAt).toLocaleDateString("en-IN")}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {url && <a href={url} className="nx-workspace-button min-h-10">Continue payment <ExternalLink aria-hidden="true" size={15} /></a>}
                  {row.status !== "PAID" && <button type="button" disabled={busy} className="nx-workspace-button min-h-10" onClick={() => void check(row)}>
                    <RefreshCw aria-hidden="true" size={15} /> Check status
                  </button>}
                </div>
              </article>;
            })}
          </section>
        </>}
      </div>
    </DashboardShell>
  );
}
