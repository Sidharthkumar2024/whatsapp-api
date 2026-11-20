"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError, API_BASE } from "../../../src/lib/api";

type Gateway = "RAZORPAY" | "STRIPE" | "SWIFTUPI";
type Saved = { id: string; gateway: Gateway; enabled: boolean; mode: "test" | "live"; keyHint: string; baseUrl: string | null; issuerName: string; taxBps: number };
export default function PartnerPaymentGatewaysPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  const owner = user?.partnerRole == null || user.partnerRole === "OWNER";
  const [rows, setRows] = useState<Saved[]>([]); const [gateway, setGateway] = useState<Gateway>("RAZORPAY");
  const [mode, setMode] = useState<"test" | "live">("test"); const [keyId, setKeyId] = useState("");
  const [apiSecret, setSecret] = useState(""); const [webhookSecret, setWebhook] = useState(""); const [baseUrl, setBase] = useState("https://app.swiftupi.com");
  const [issuerName, setIssuer] = useState(""); const [tax, setTax] = useState(""); const [enabled, setEnabled] = useState(false);
  const [autoChargeWholesale, setAutoChargeWholesale] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null); const [notice, setNotice] = useState<string | null>(null);
  async function reload() { try { setRows(await api.get<Saved[]>("/api/v1/partner-merchant-gateways")); } catch (e) { setError(e instanceof ApiClientError ? e.message : "Unable to load payment gateways."); } }
  useEffect(() => { if (user && owner) void reload(); }, [user, owner]);
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy) return;
    setError(null); setNotice(null);
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(tax) || Number(tax) > 100) { setError("Enter the applicable tax percentage, including 0 when no tax applies."); return; }
    setBusy(true);
    try {
      await api.put("/api/v1/partner-merchant-gateways", { gateway, mode, enabled, apiSecret, webhookSecret, issuerName, autoChargeWholesale, taxBps: Math.round(Number(tax) * 100), ...(gateway === "RAZORPAY" ? { keyId } : {}), ...(gateway === "SWIFTUPI" ? { baseUrl } : {}) });
      setSecret(""); setWebhook(""); setNotice("Gateway saved. New payments use these settings; existing payments retain their original merchant details."); await reload();
    } catch (e) { setError(e instanceof ApiClientError ? e.message : "Unable to save the gateway."); } finally { setBusy(false); }
  }
  async function disable(row: Saved) {
    if (busy) return; setBusy(true); setError(null); setNotice(null);
    try { await api.post(`/api/v1/partner-merchant-gateways/${row.id}/disable`, {}); setNotice("New payments are off. Existing payments can still be reconciled."); await reload(); }
    catch (e) { setError(e instanceof ApiClientError ? e.message : "Unable to turn off new payments."); } finally { setBusy(false); }
  }
  if (loading || !user) return <p className="p-8">Loading…</p>;
  return <PartnerShell user={user} signOut={signOut}>
    <header className="mb-6"><h1 className="text-2xl font-semibold">Payment gateways</h1><p className="mt-2 text-sm text-[var(--nx-muted)]">Collect customer subscription payments in your own merchant account. Your Nexa Flow account costs are paid separately.</p></header>
    {!owner ? <p>Only the partner owner can manage merchant payments.</p> : <>
      {error && <p role="alert" className="mb-4 nx-surface p-4 text-[var(--nx-text)]">{error}</p>}{notice && <p role="status" className="mb-4 nx-surface p-4">{notice}</p>}
      <div className="grid gap-6 xl:grid-cols-2"><form onSubmit={save} className="nx-surface space-y-4 p-5">
        <h2 className="text-lg font-semibold">Connect a merchant account</h2>
        <label className="block text-sm">Gateway<select className="nx-workspace-select mt-2 min-h-12 w-full" value={gateway} onChange={e => setGateway(e.target.value as Gateway)}><option value="RAZORPAY">Razorpay</option><option value="STRIPE">Stripe</option><option value="SWIFTUPI">SwiftUPI</option></select></label>
        <label className="block text-sm">Mode<select className="nx-workspace-select mt-2 min-h-12 w-full" value={mode} onChange={e => setMode(e.target.value as "test" | "live")}><option value="test">Test</option><option value="live">Live</option></select></label>
        {gateway === "RAZORPAY" && <label className="block text-sm">Key ID<input required className="nx-workspace-field mt-2 min-h-12 w-full" value={keyId} onChange={e => setKeyId(e.target.value)} autoComplete="off" /></label>}
        {gateway === "SWIFTUPI" && (
          <div>
            <label htmlFor="swiftupi-origin" className="block text-sm">SwiftUPI server address</label>
            <input id="swiftupi-origin" required type="url" aria-describedby="swiftupi-help"
              className="nx-workspace-field mt-2 min-h-12 w-full" value={baseUrl} onChange={e => setBase(e.target.value)} />
            <p id="swiftupi-help" className="mt-2 text-sm text-[var(--nx-muted)]">Use the SwiftUPI account that receives your customer payments and set it to collect the exact order amount.</p>
            <a href="https://swiftupi.com/docs" target="_blank" rel="noopener noreferrer"
              className="nx-workspace-button mt-2 min-h-11">Open SwiftUPI setup guide</a>
          </div>
        )}
        <label className="block text-sm">{gateway === "RAZORPAY" ? "Key secret" : "Secret API key"}<input required type="password" autoComplete="new-password" className="nx-workspace-field mt-2 min-h-12 w-full" value={apiSecret} onChange={e => setSecret(e.target.value)} /></label>
        <label className="block text-sm">Webhook signing secret<input required type="password" autoComplete="new-password" minLength={16} className="nx-workspace-field mt-2 min-h-12 w-full" value={webhookSecret} onChange={e => setWebhook(e.target.value)} /></label>
        <label className="block text-sm">Invoice issuer legal name<input required className="nx-workspace-field mt-2 min-h-12 w-full" value={issuerName} onChange={e => setIssuer(e.target.value)} /></label>
        <label className="block text-sm">Applicable tax (%)<input required inputMode="decimal" placeholder="Enter your applicable rate" className="nx-workspace-field mt-2 min-h-12 w-full" value={tax} onChange={e => setTax(e.target.value)} /></label>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />Allow new customer payments through this gateway after platform payment activation.</label>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={autoChargeWholesale} onChange={e => setAutoChargeWholesale(e.target.checked)} />After a confirmed customer payment, allow the current wholesale account fee to be paid from my partner wallet when included or prepaid accounts are exhausted.</label>
        <button disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-12 w-full">{busy ? "Saving…" : "Save gateway"}</button>
      </form><section className="space-y-4"><div className="nx-surface p-5"><h2 className="font-semibold">Connected merchant accounts</h2><p className="mt-2 text-sm text-[var(--nx-muted)]">Keys stay encrypted on the server. Test payments never activate a production subscription.</p>
        {!rows.length && <p className="mt-4 text-sm">No merchant account is configured.</p>}
        {rows.map(row => <article key={row.id} className="mt-4 rounded-xl border border-[var(--nx-border)] p-4"><h3 className="font-semibold">{row.gateway} · {row.mode}</h3><p className="mt-1 text-sm">{row.enabled ? "Enabled for new payments" : "New payments off"} · {row.issuerName}</p><p className="mt-2 text-sm text-[var(--nx-muted)]">{row.keyHint} · Tax {(row.taxBps / 100).toFixed(2)}%</p><p className="mt-3 text-xs font-medium">Webhook receiver</p><code className="mt-1 block break-all text-xs">{API_BASE}/api/v1/merchant-payment-hooks/{row.id}</code>{row.enabled && <button type="button" disabled={busy} className="nx-workspace-button mt-4 min-h-12" onClick={() => void disable(row)}>Turn off new {row.gateway} payments</button>}</article>)}
      </div><div className="nx-surface p-5"><h2 className="font-semibold">Before accepting a payment</h2><ol className="mt-3 list-decimal space-y-2 ps-5 text-sm text-[var(--nx-muted)]"><li>Confirm your merchant account, invoice details and tax treatment.</li><li>Save the matching webhook secret in your gateway dashboard.</li><li>Publish customer prices and verify a complete test payment.</li><li>Keep enough partner wallet balance or prepaid accounts for activation.</li></ol><Link href="/partner/pricing" className="nx-workspace-button mt-5 min-h-12">Manage customer prices</Link></div></section></div>
    </>}
  </PartnerShell>;
}
