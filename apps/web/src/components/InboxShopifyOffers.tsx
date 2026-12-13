"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type BrowserSessionSnapshot } from "../lib/api";
import { explicitCommercePost } from "../lib/inboxCommerce";

type Offer = { offerId: string; outcome: "PENDING" | "CONFIRMED" | "REJECTED" | "UNKNOWN"; code: string; discountType: "PERCENTAGE" | "FIXED_AMOUNT"; discountValue: number;
  currency: string; usageLimit: number; endsAt: string; domain: string; error?: string | null; shareOutcome?: string | null };
type Readiness = { canManage: boolean; stores: Array<{ id: string; name: string }>; integrationId: string | null; authorized: boolean; shopDomain?: string; shopCurrency?: string; offers: Offer[]; reason: string | null };
type Input = { requestId: string; integrationId: string; code: string; discountType: Offer["discountType"]; discountValue: number; usageLimit: number; endsAt: string };
type Preview = Input & { currency: string; domain: string; confirmationToken: string };
const button = "nx-workspace-button inline-flex min-h-11 items-center justify-center rounded-lg border px-3 py-2 text-sm disabled:opacity-60";
const field = "nx-workspace-field mt-1 block min-h-11 min-w-0 w-full rounded-lg px-3 py-2 text-sm";
const saving = (offer: Pick<Offer, "discountType" | "discountValue" | "currency">) => offer.discountType === "PERCENTAGE" ? `${offer.discountValue}%` : new Intl.NumberFormat("en", { style: "currency", currency: offer.currency }).format(offer.discountValue / 100);
const details = (offer: Pick<Offer, "discountType" | "discountValue" | "currency" | "code" | "endsAt" | "usageLimit" | "domain">) => `${saving(offer)} off all products with code ${offer.code}.\nShop: https://${offer.domain}/discount/${encodeURIComponent(offer.code)}\nValid until ${new Date(offer.endsAt).toISOString()}. One use per customer; ${offer.usageLimit} uses in total. Store terms apply.`;

export function InboxShopifyOffers({ conversationId, session, live, windowExpired, onSent, onInsert }: {
  conversationId: string; session: BrowserSessionSnapshot; live: () => boolean; windowExpired: boolean;
  onSent: (conversationId: string) => void; onInsert?: (conversationId: string, text: string) => void;
}) {
  const context = useRef({ live, onSent, onInsert, windowExpired });
  useLayoutEffect(() => { context.current = { live, onSent, onInsert, windowExpired }; }, [live, onSent, onInsert, windowExpired]);
  const request = useRef<AbortController | null>(null);
  const lock = useRef(false);
  const [data, setData] = useState<Readiness | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [authorization, setAuthorization] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<Offer["discountType"]>("PERCENTAGE");
  const [value, setValue] = useState("10");
  const [days, setDays] = useState("1");
  const [uses, setUses] = useState("1");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selected, setSelected] = useState<Offer | null>(null);
  const [shareState, setShareState] = useState<{ offerId: string; outcome: string } | null>(null);
  const base = `/api/v1/conversations/${encodeURIComponent(conversationId)}/commerce/offers`;
  const load = useCallback(async (integrationId?: string) => {
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    setLoading(true); setError(null); setAuthorization(null);
    try {
      const result = await api.get<Readiness>(`/api/v1/conversations/${encodeURIComponent(conversationId)}/commerce/offers${integrationId ? `?integrationId=${encodeURIComponent(integrationId)}` : ""}`, { signal: controller.signal });
      if (!controller.signal.aborted && context.current.live()) setData(result);
    } catch (caught) { if (!controller.signal.aborted && context.current.live()) setError(caught instanceof Error ? caught.message : "Store offers could not load."); }
    finally { if (!controller.signal.aborted && context.current.live()) setLoading(false); }
  }, [conversationId]);
  useEffect(() => { void load(); return () => request.current?.abort(); }, [load]);
  async function perform(work: () => Promise<void>) {
    if (lock.current || !context.current.live()) return;
    lock.current = true; setBusy(true); setError(null); setNotice(null);
    try { await work(); } catch (caught) { if (context.current.live()) setError(caught instanceof Error ? caught.message : "Shopify did not confirm this operation."); }
    finally { lock.current = false; if (context.current.live()) setBusy(false); }
  }
  async function authorize() {
    if (!data?.integrationId) return;
    await perform(async () => {
      const result = await explicitCommercePost<{ authorizationUrl: string }>("/api/v1/integrations/oauth/start", { provider: "SHOPIFY", purpose: "DISCOUNTS", integrationId: data.integrationId }, session);
      const url = new URL(result.authorizationUrl);
      if (url.protocol !== "https:" || url.hostname !== data.shopDomain || url.pathname !== "/admin/oauth/authorize") throw new Error("Shopify did not return the expected store authorization page.");
      if (context.current.live()) setAuthorization(url.href);
    });
  }
  async function review() {
    if (!data?.canManage || !data.integrationId || !data.authorized) return;
    await perform(async () => {
      const clean = value.trim();
      const valid = discountType === "PERCENTAGE" ? /^\d+$/.test(clean) : /^\d+(\.\d{1,2})?$/.test(clean);
      if (!valid) throw new Error(discountType === "PERCENTAGE" ? "Enter a whole percentage from 1 to 90." : "Enter a positive amount with at most two decimal places.");
      const input: Input = { requestId: crypto.randomUUID(), integrationId: data.integrationId!, code: code.trim() || `NF${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        discountType, discountValue: discountType === "PERCENTAGE" ? Number(clean) : Math.round(Number(clean) * 100), usageLimit: Number(uses), endsAt: new Date(Date.now() + Number(days) * 86400000).toISOString() };
      const result = await explicitCommercePost<Preview>(`${base}/preview`, input, session);
      if (context.current.live()) { setPreview(result); setSelected(null); setCode(result.code); }
    });
  }
  async function create() {
    if (!preview) return;
    await perform(async () => {
      const result = await explicitCommercePost<Offer>(base, { requestId: preview.requestId, integrationId: preview.integrationId, code: preview.code,
        discountType: preview.discountType, discountValue: preview.discountValue, usageLimit: preview.usageLimit, endsAt: preview.endsAt, confirmationToken: preview.confirmationToken, confirmed: true }, session);
      if (context.current.live()) { setSelected(result); setPreview(null); await load(preview.integrationId); }
    });
  }
  async function check(offer: Offer, insert = false) {
    await perform(async () => {
      const verified = await explicitCommercePost<Offer>(`${base}/${encodeURIComponent(offer.offerId)}/check`, {}, session);
      if (context.current.live()) {
        setSelected(verified); setPreview(null);
        if (insert) { context.current.onInsert?.(conversationId, details(verified)); setNotice("Offer inserted into the reply draft."); }
      }
    });
  }
  async function share() {
    if (!selected || selected.outcome !== "CONFIRMED" || windowExpired || selected.shareOutcome === "UNKNOWN") return;
    await perform(async () => {
      setShareState({ offerId: selected.offerId, outcome: "PENDING" });
      const result = await explicitCommercePost<{ outcome: string }>(`${base}/${encodeURIComponent(selected.offerId)}/share`, { requestId: crypto.randomUUID() }, session);
      if (context.current.live()) { setShareState({ offerId: selected.offerId, outcome: result.outcome }); context.current.onSent(conversationId); }
    });
  }
  const fixedSupported = !data?.shopCurrency || new Intl.NumberFormat("en", { style: "currency", currency: data.shopCurrency }).resolvedOptions().maximumFractionDigits === 2;
  return <div role="tabpanel" aria-label="Offers" className="space-y-4">
    {error && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm">{error}</p>}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {loading && <p role="status" className="text-sm text-[var(--nx-muted)]">Checking connected store offers…</p>}
    <div className="flex flex-wrap items-end gap-2">{data && data.stores.length > 0 && <label className="min-w-0 flex-1 text-sm font-medium">Offer store<select className={field} value={data.integrationId ?? ""} disabled={busy || loading} onChange={event => { setPreview(null); setSelected(null); void load(event.target.value); }}>{data.stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>}<button className={button} type="button" disabled={busy || loading} onClick={() => void load(data?.integrationId ?? undefined)}>Reload offers</button></div>
    {data?.reason && <p role="status" className="text-sm text-[var(--nx-muted)]">{data.reason}</p>}
    {data?.canManage && data.integrationId && !data.authorized && <section className="space-y-3 rounded-lg border border-[var(--nx-border)] p-3"><h3 className="font-semibold">Authorize Shopify discounts</h3><p className="text-sm text-[var(--nx-muted)]">This adds permission to create and read discounts for {data.shopDomain}. Review the requested access in Shopify. Then return here and reload offers.</p><button type="button" className={button} disabled={busy} onClick={() => void authorize()}>Prepare discount authorization</button>{authorization && <a href={authorization} target="_blank" rel="noopener noreferrer" className={`${button} nx-workspace-button-primary`}>Authorize in Shopify</a>}</section>}
    {data?.canManage && data.authorized && !preview && !selected && <section className="space-y-3 rounded-lg border border-[var(--nx-border)] p-3" aria-label="Create store discount"><h3 className="font-semibold">Create discount</h3><label className="block text-sm font-medium">Discount type<select className={field} value={discountType} disabled={busy} onChange={event => setDiscountType(event.target.value as Offer["discountType"])}><option value="PERCENTAGE">Percentage</option><option value="FIXED_AMOUNT" disabled={!fixedSupported}>Fixed amount{data.shopCurrency ? ` (${data.shopCurrency})` : ""}</option></select></label>{!fixedSupported && <p className="text-sm text-[var(--nx-muted)]">Fixed discounts currently support currencies with two decimal places. This store uses {data.shopCurrency}.</p>}{discountType === "PERCENTAGE" && <div className="flex flex-wrap gap-2" aria-label="Percentage presets">{[5, 10, 15, 20, 25, 30].map(preset => <button type="button" className={button} key={preset} aria-pressed={value === String(preset)} onClick={() => setValue(String(preset))}>{preset}%</button>)}</div>}<label className="block text-sm font-medium">{discountType === "PERCENTAGE" ? "Discount percentage" : `Discount amount (${data.shopCurrency})`}<input className={field} inputMode="decimal" value={value} maxLength={12} onChange={event => setValue(event.target.value)} /></label><label className="block text-sm font-medium">Discount code (optional)<input className={field} value={code} maxLength={30} onChange={event => setCode(event.target.value.toUpperCase())} placeholder="Generate a code when blank" /></label><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium">Offer duration<select className={field} value={days} onChange={event => setDays(event.target.value)}><option value="1">24 hours</option><option value="3">3 days</option><option value="7">7 days</option><option value="30">30 days</option></select></label><label className="text-sm font-medium">Total usage limit<input className={field} type="number" min={1} max={100} value={uses} onChange={event => setUses(event.target.value)} /></label></div><p className="text-xs text-[var(--nx-muted)]">Applies to all products and all customers, once per customer, within the total usage limit. Store eligibility and checkout rules apply.</p><button type="button" className={`${button} nx-workspace-button-primary`} disabled={busy} onClick={() => void review()}>Review discount</button></section>}
    {preview && <section className="space-y-3 rounded-lg border border-[var(--nx-border)] p-3" aria-label="Review discount"><h3 className="font-semibold">{saving(preview)} off · {preview.code}</h3><p className="whitespace-pre-wrap break-words text-sm">{details(preview)}</p><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={() => setPreview(null)}>Edit discount</button><button type="button" className={`${button} nx-workspace-button-primary`} disabled={busy} onClick={() => void create()}>{busy ? "Creating…" : "Create discount in Shopify"}</button></div></section>}
    {selected && <section className="space-y-3 rounded-lg border border-[var(--nx-border)] p-3" aria-label="Saved offer"><h3 className="font-semibold">{saving(selected)} off · {selected.code}</h3><p className="whitespace-pre-wrap break-words text-sm">{details(selected)}</p>{selected.error && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm">{selected.error}</p>}{selected.outcome !== "CONFIRMED" && <p role="status" className="text-sm text-[var(--nx-muted)]">Shopify creation: {selected.outcome.toLowerCase()}. Check the offer before sharing; creation will not be retried automatically.</p>}{shareState?.offerId === selected.offerId && <p role="status" className="text-sm">{shareState.outcome === "CONFIRMED" ? "Offer sent to WhatsApp. Check the conversation for delivery updates." : shareState.outcome === "REJECTED" ? "Offer sharing stopped before contacting WhatsApp. Reload Offers to check the store connection and permissions." : "Offer sharing is unconfirmed. Check the conversation before sending another reply."}</p>}<div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={busy} onClick={() => void check(selected)}>Check Shopify offer</button>{selected.outcome === "CONFIRMED" && <><button type="button" className={button} disabled={busy || windowExpired} onClick={() => void check(selected, true)}>Insert offer in reply</button><button type="button" className={`${button} nx-workspace-button-primary`} disabled={busy || windowExpired || selected.shareOutcome === "UNKNOWN" || shareState?.offerId === selected.offerId} onClick={() => void share()}>Share offer in chat</button></>}<button type="button" className={button} disabled={busy} onClick={() => setSelected(null)}>Back to offers</button></div></section>}
    {data?.offers.length ? <section aria-label="Recent store offers" className="space-y-2"><h3 className="font-semibold">Recent offers</h3>{data.offers.map(offer => <button type="button" key={offer.offerId} className={`${button} w-full justify-start break-words text-left`} disabled={busy} onClick={() => { setSelected(offer); setPreview(null); }}>{offer.code} · {saving(offer)} off · {offer.outcome.toLowerCase()}</button>)}</section> : null}
    <a href="/integrations/shopify" target="_blank" rel="noopener noreferrer" className={button}>Open Shopify setup</a>
  </div>;
}
