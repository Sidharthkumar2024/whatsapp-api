"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
type Checkout = { id: string; planId: string; gateway: string; status: string; amountInPaisa: number; paymentUrl: string | null; createdAt: string };
type Catalog = { enabled: boolean; plans: Array<{ id: string; displayName: string; billingCycle: string; priceInPaisa: number; checkoutAvailable: boolean }>; gateways: Array<{ id: string; gateway: string; taxBps: number }>; checkouts: Checkout[] };
const money = (amount: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(amount / 100);
export default function PartnerPaymentsPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [data, setData] = useState<Catalog | null>(null); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [gatewayId, setGateway] = useState(""); const [notice, setNotice] = useState<string | null>(null);
  async function reload() { try { const result = await api.get<Catalog>("/api/v1/partner-retail-checkouts"); setData(result); setGateway(current => result.gateways.some(row => row.id === current) ? current : result.gateways[0]?.id ?? ""); } catch (e) { setError(e instanceof ApiClientError ? e.message : "Unable to load payment options."); } }
  useEffect(() => { if (user) void reload(); }, [user]);
  async function buy(plan: Catalog["plans"][number]) {
    const gateway = data?.gateways.find(row => row.id === gatewayId); if (busy || !gateway) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const row = await api.post<Checkout>("/api/v1/partner-retail-checkouts", { planId: plan.id, credentialId: gateway.id, expectedAmountInPaisa: plan.priceInPaisa + Math.round(plan.priceInPaisa * gateway.taxBps / 10000), idempotencyKey: crypto.randomUUID() });
      await reload(); if (row.paymentUrl) window.location.assign(row.paymentUrl); else setNotice("Payment request saved. Check its status below before paying again.");
    } catch (e) { setError(e instanceof ApiClientError ? e.message : "Unable to create the payment. Check payment history before trying again."); await reload(); } finally { setBusy(false); }
  }
  async function check(row: Checkout) {
    if (busy) return; setBusy(true); setError(null); setNotice(null);
    try { const updated = await api.post<Checkout>(`/api/v1/partner-retail-checkouts/${row.id}/check-status`, {}); setNotice(updated.status === "PAID" ? "Payment confirmed and plan activated." : updated.status === "REVIEW" ? "Payment confirmed. Your provider needs to complete account activation; please contact them before paying again." : "Payment status checked."); await reload(); }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Unable to check the payment."); } finally { setBusy(false); }
  }
  if (loading || !user) return <p className="p-8">Loading…</p>;
  const gateway = data?.gateways.find(row => row.id === gatewayId);
  const unresolvedPayment = data?.checkouts.some(row => ["CREATED", "PENDING", "REVIEW"].includes(row.status)) ?? false;
  return <DashboardShell user={user} signOut={signOut}><div className="mx-auto max-w-5xl space-y-6"><header><h1 className="text-2xl font-semibold">Provider payment options</h1><p className="mt-2 text-sm text-[var(--nx-muted)]">These prices and payments belong to your service provider. Meta message charges remain separate.</p></header>
    <Link href="/dashboard/billing" className="nx-workspace-button min-h-12">Back to Billing</Link>
    {error && <p role="alert" className="nx-surface p-4 text-[var(--nx-text)]">{error}</p>}{notice && <p role="status" className="nx-surface p-4">{notice}</p>}
    {data && <>{!data.enabled && <p className="nx-surface p-4 text-sm">Your provider is preparing online payments. Contact them to activate or renew your plan.</p>}
      <label className="block max-w-md text-sm">Payment gateway<select className="nx-workspace-select mt-2 min-h-12 w-full" value={gatewayId} onChange={e => setGateway(e.target.value)}><option value="">Select a gateway</option>{data.gateways.map(row => <option key={row.id} value={row.id}>{row.gateway}</option>)}</select></label>
      {unresolvedPayment && <p className="nx-surface p-4 text-sm">Check your existing payment in the history below before starting another purchase.</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{data.plans.map(plan => <article key={plan.id} className="nx-surface p-5"><h2 className="text-lg font-semibold">{plan.displayName}</h2><p className="mt-3 text-xl font-semibold">{money(plan.priceInPaisa)} <span className="text-xs font-normal text-[var(--nx-muted)]">/ {plan.billingCycle}</span></p>{gateway && <p className="mt-2 text-sm">Total {money(plan.priceInPaisa + Math.round(plan.priceInPaisa * gateway.taxBps / 10000))}, including applicable tax</p>}{!plan.checkoutAvailable && <p className="mt-3 text-xs text-[var(--nx-muted)]">Contact your provider for a plan change. Current annual plans renew during their final 30 days.</p>}<button onClick={() => void buy(plan)} disabled={busy || !data.enabled || !gatewayId || !plan.checkoutAvailable || unresolvedPayment} className="nx-workspace-button nx-workspace-button-primary mt-5 min-h-12 w-full">Buy now</button></article>)}</div>
      {!data.plans.length && <p className="text-sm">Your provider has not published customer prices yet.</p>}
      <section className="nx-surface p-5"><h2 className="text-lg font-semibold">Payment history</h2>{!data.checkouts.length && <p className="mt-3 text-sm text-[var(--nx-muted)]">No provider payments yet.</p>}{data.checkouts.map(row => <article key={row.id} className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nx-border)] pt-4"><div><p className="font-medium">{money(row.amountInPaisa)} · {row.gateway}</p><p className="text-sm text-[var(--nx-muted)]">{row.status === "REVIEW" ? "Payment received · Activation pending" : row.status} · {new Date(row.createdAt).toLocaleDateString()}</p></div><div className="flex gap-2">{row.paymentUrl && <a href={row.paymentUrl} className="nx-workspace-button min-h-12">Continue payment</a>}{row.status !== "PAID" && <button disabled={busy} className="nx-workspace-button min-h-12" onClick={() => void check(row)}>Check status</button>}</div></article>)}</section>
      <Link href="/dashboard/wallet" className="nx-workspace-button min-h-12">View invoices</Link>
    </>}
  </div></DashboardShell>;
}
