"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ShoppingBag, X } from "lucide-react";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession, type BrowserSessionSnapshot } from "../lib/api";
import { explicitCommercePost, type CommerceProduct, type CommerceSendResult, type InboxCommerceData } from "../lib/inboxCommerce";
import { INBOX_ACTION_BUTTON } from "../lib/inboxStyles";
import { InboxShopifyOffers } from "./InboxShopifyOffers";

type Draft = { requestId: string; kind: "CATALOG" | "PRODUCT" | "COLLECTION"; product: CommerceProduct; products?: CommerceProduct[]; catalogId: string; body: string; footer?: string; result?: CommerceSendResult; uncertain?: boolean; error?: string };
type Opened = { key: string; conversationId: string; contactName: string; session: BrowserSessionSnapshot };
const button = "nx-workspace-button inline-flex min-h-11 items-center justify-center rounded-lg border px-3 py-2 text-sm disabled:opacity-60";
const field = "nx-workspace-field block min-h-11 min-w-0 w-full rounded-lg px-3 py-2 text-sm";
const message = (error: unknown) => error instanceof Error ? error.message : "Catalog could not load. Try again.";

export function InboxCommercePicker({ scopeKey, conversationId, contactName, ready, windowExpired, onSent, onInsert }: {
  scopeKey: string; conversationId: string | null; contactName: string; ready: boolean; windowExpired: boolean; onSent: (conversationId: string) => void; onInsert: (conversationId: string, text: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const request = useRef<AbortController | null>(null);
  const locks = useRef(new Set<string>());
  const current = useRef({ scopeKey, conversationId, ready, windowExpired });
  useLayoutEffect(() => { current.current = { scopeKey, conversationId, ready, windowExpired }; }, [scopeKey, conversationId, ready, windowExpired]);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [tab, setTab] = useState<"catalog" | "offers">("catalog");
  const [data, setData] = useState<InboxCommerceData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [collection, setCollection] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false);
  const draft = opened ? drafts[opened.key] : undefined;
  const currentKey = conversationId ? `${scopeKey}:${conversationId}` : null;
  const live = (context: Opened) => current.current.ready && `${current.current.scopeKey}:${current.current.conversationId}` === context.key && browserSessionIsCurrent(context.session);
  const update = (key: string, patch: Partial<Draft>) => setDrafts(previous => previous[key] ? { ...previous, [key]: { ...previous[key], ...patch } } : previous);

  function close() {
    if (opened && locks.current.has(opened.key)) return;
    request.current?.abort(); dialog.current?.close(); setOpened(null); trigger.current?.focus();
  }
  useEffect(() => {
    if (opened && (opened.key !== currentKey || !ready)) { request.current?.abort(); dialog.current?.close(); setOpened(null); }
  }, [currentKey, opened, ready]);
  useEffect(() => {
    const changed = () => { if (opened && !browserSessionIsCurrent(opened.session)) { request.current?.abort(); dialog.current?.close(); setOpened(null); } };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, changed); window.addEventListener("storage", changed);
    return () => { window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, changed); window.removeEventListener("storage", changed); };
  }, [opened]);
  useEffect(() => { if (opened && !dialog.current?.open) dialog.current?.showModal(); }, [opened]);
  useEffect(() => () => request.current?.abort(), []);

  async function load(context: Opened, catalogId?: string, after?: string) {
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    setLoading(true); setError(null);
    if (!after) { setData(null); setSearch(""); setCollection([]); }
    try {
      const query = new URLSearchParams({ ...(catalogId ? { catalogId } : {}), ...(after ? { after } : {}) });
      const result = await api.get<InboxCommerceData>(`/api/v1/conversations/${encodeURIComponent(context.conversationId)}/commerce${query.size ? `?${query}` : ""}`, { signal: controller.signal });
      if (controller.signal.aborted || !live(context)) return;
      setData(previous => after && previous?.catalogId === result.catalogId ? { ...result, products: [...new Map([...previous.products, ...result.products].map(product => [product.id, product])).values()] } : result);
    } catch (caught) { if (!controller.signal.aborted && live(context)) setError(message(caught)); }
    finally { if (!controller.signal.aborted && live(context)) setLoading(false); }
  }
  function open() {
    if (!ready || !conversationId || !currentKey) return;
    const context = { key: currentKey, conversationId, contactName, session: captureBrowserSession() };
    setOpened(context); setTab("catalog"); setData(null); setError(null); setBusy(false);
    void load(context);
  }
  function review(kind: Draft["kind"], product: CommerceProduct, products?: CommerceProduct[]) {
    if (!opened || !data?.catalogId || !product.available || windowExpired || draft?.uncertain) return;
    setDrafts(previous => ({ ...previous, [opened.key]: { requestId: crypto.randomUUID(), kind, product, products, catalogId: data.catalogId!, body: kind === "CATALOG" ? "Browse our catalog and tell us what you like." : "Here are the product details." } }));
  }
  async function send() {
    if (!opened || !draft || draft.uncertain || draft.result || !draft.body.trim() || locks.current.has(opened.key) || !live(opened) || current.current.windowExpired) return;
    const context = opened; locks.current.add(context.key); setBusy(true); update(context.key, { error: undefined });
    try {
      const result = await explicitCommercePost<CommerceSendResult>(`/api/v1/conversations/${encodeURIComponent(context.conversationId)}/commerce/send`, {
        requestId: draft.requestId, kind: draft.kind, catalogId: draft.catalogId, productId: draft.product.id, body: draft.body.trim(), footer: draft.footer?.trim() || undefined,
        ...(draft.kind === "COLLECTION" ? { productIds: draft.products?.map(product => product.id) } : {}),
      }, context.session);
      update(context.key, { result, uncertain: result.outcome === "UNCONFIRMED" }); onSent(context.conversationId);
    } catch (caught) {
      const rejected = caught instanceof ApiClientError && [400, 403, 404, 409, 422].includes(caught.status);
      update(context.key, { error: message(caught), uncertain: !rejected });
    } finally { locks.current.delete(context.key); if (live(context)) setBusy(false); }
  }
  async function check() {
    if (!opened || !draft || busy || !live(opened)) return;
    setBusy(true); update(opened.key, { error: undefined });
    try {
      const result = await api.get<CommerceSendResult>(`/api/v1/conversations/${encodeURIComponent(opened.conversationId)}/commerce/sends/${draft.requestId}`);
      if (live(opened)) { update(opened.key, { result, uncertain: result.outcome === "UNCONFIRMED" }); onSent(opened.conversationId); }
    } catch (caught) { if (live(opened)) update(opened.key, { error: message(caught) }); }
    finally { if (live(opened)) setBusy(false); }
  }
  function clearDraft() { if (!opened || busy || draft?.uncertain) return; setDrafts(previous => { const next = { ...previous }; delete next[opened.key]; return next; }); }
  const matches = data?.products.filter(product => (!inStockOnly || (product.inStock ?? product.available)) && `${product.title} ${product.retailerId}`.toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  const featured = data?.products.find(product => product.available);
  const chosen = data?.products.filter(product => collection.includes(product.id) && product.available) ?? [];

  return <>
    <button ref={trigger} type="button" onClick={open} disabled={!ready} className={INBOX_ACTION_BUTTON}><ShoppingBag aria-hidden="true" className="size-3.5" />Catalog &amp; offers</button>
    <dialog ref={dialog} aria-labelledby={heading} onCancel={event => { event.preventDefault(); close(); }} className="nx-surface m-auto max-h-[88dvh] w-[min(44rem,94vw)] max-w-none overflow-y-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-[var(--nx-text)] shadow-xl backdrop:bg-black/45">
      {opened && <>
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 id={heading} className="text-lg font-semibold">Catalog &amp; offers</h2><p className="mt-1 break-words text-sm text-[var(--nx-muted)]">For {opened.contactName} in this WhatsApp conversation.</p></div><button type="button" aria-label="Close catalog and offers" disabled={busy} className={button} onClick={close}><X aria-hidden="true" className="size-4" /></button></div>
        <div className="my-4 flex gap-2" role="tablist" aria-label="Conversation commerce"><button type="button" role="tab" aria-selected={tab === "catalog"} disabled={busy} onClick={() => setTab("catalog")} className={button}>Catalog</button><button type="button" role="tab" aria-selected={tab === "offers"} disabled={busy} onClick={() => setTab("offers")} className={button}>Offers</button></div>
        {windowExpired && <p role="status" className="nx-status-warning mb-3 rounded-lg border p-3 text-sm">The WhatsApp reply window expired. Browse products or prepare an offer, then wait for a customer reply before sharing.</p>}
        {tab === "offers" ? <InboxShopifyOffers conversationId={opened.conversationId} session={opened.session} live={() => live(opened)} windowExpired={windowExpired} onSent={onSent} onInsert={(id, text) => { onInsert(id, text); close(); }} /> : <div className="space-y-4" role="tabpanel" aria-label="Catalog">
          {error && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm">{error}</p>}
          {loading && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading connected catalog…</p>}
          {!draft && <>
            <div className="flex flex-wrap items-end gap-2">{data && data.catalogs.length > 0 && <label className="min-w-0 flex-1 text-sm font-medium">Connected catalog<select className={`${field} mt-1`} value={data.catalogId ?? ""} disabled={loading} onChange={event => void load(opened, event.target.value)}>{data.catalogs.map(catalog => <option key={catalog.id} value={catalog.id}>{catalog.name}</option>)}</select></label>}<button type="button" disabled={loading} className={button} onClick={() => void load(opened, data?.catalogId ?? undefined)}>Reload catalog</button></div>
            {data?.unavailableReason && <p role="status" className="text-sm text-[var(--nx-muted)]">{data.unavailableReason}</p>}
            {data && data.catalogs.length > 0 && <>
              <label className="block text-sm font-medium">Search products<input type="search" value={search} className={`${field} mt-1`} onChange={event => setSearch(event.target.value)} placeholder="Name or product code" /></label>
              <p className="text-xs text-[var(--nx-muted)]">Search covers loaded products from the connected Meta catalog. Load more to browse the next page.</p>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={inStockOnly} onChange={event => setInStockOnly(event.target.checked)} />In stock only</label>
              <button type="button" className={`${button} nx-workspace-button-primary w-full`} disabled={!featured || windowExpired || loading} onClick={() => featured && review("CATALOG", featured)}>Review full catalog</button>
              <button type="button" className={`${button} w-full`} disabled={!chosen.length || windowExpired || loading} onClick={() => chosen[0] && review("COLLECTION", chosen[0], chosen)}>Review collection ({chosen.length}/30)</button>
              <ul className="space-y-2" aria-label="Catalog products">{matches.map(product => <li key={product.id} className="flex min-w-0 gap-3 rounded-lg border border-[var(--nx-border)] p-3"><input type="checkbox" aria-label={`Select product ${product.title} for collection`} checked={collection.includes(product.id)} disabled={!product.available || windowExpired || !collection.includes(product.id) && collection.length >= 30} onChange={event => setCollection(previous => event.target.checked ? [...previous, product.id] : previous.filter(id => id !== product.id))} />{product.imageUrl && <img src={product.imageUrl} referrerPolicy="no-referrer" alt="" className="size-14 shrink-0 rounded-md object-cover" />}<div className="min-w-0 flex-1"><p className="break-words font-medium">{product.title}</p><p className="break-words text-xs text-[var(--nx-muted)]">{product.retailerId}{product.priceLabel ? ` · ${product.priceLabel}` : " · Price in catalog"}</p>{!product.available && <p className="text-xs text-[var(--nx-muted)]">Unavailable for sending</p>}<div className="mt-2 flex flex-wrap gap-2"><button type="button" className={button} disabled={!product.available || windowExpired} onClick={() => review("PRODUCT", product)} aria-label={`Review product ${product.title}`}>Review product</button><button type="button" className={button} disabled={!product.available || windowExpired} onClick={() => { onInsert(opened.conversationId, [product.title, product.priceLabel, `Product code: ${product.retailerId}`, product.description].filter(Boolean).join("\n")); close(); }} aria-label={`Insert product ${product.title} in reply`}>Insert in reply</button></div></div></li>)}</ul>
              {!loading && matches.length === 0 && <p role="status" className="text-sm text-[var(--nx-muted)]">{search ? "No loaded products match this search." : "No products were returned by Meta."}</p>}
              {data.nextCursor && <button type="button" className={button} disabled={loading} onClick={() => void load(opened, data.catalogId ?? undefined, data.nextCursor!)}>Load more products</button>}
            </>}
            <a href="/commerce?tab=catalog" target="_blank" rel="noopener noreferrer" className={`${button} inline-flex`}>Open Commerce setup</a>
          </>}
          {draft && <section className="space-y-3 rounded-lg border border-[var(--nx-border)] p-3" aria-label="Review catalog send"><h3 className="font-semibold">{draft.kind === "CATALOG" ? "Full catalog" : draft.kind === "COLLECTION" ? "Selected products" : draft.product.title}</h3><p className="text-sm text-[var(--nx-muted)]">{draft.kind === "CATALOG" ? `Includes the connected catalog; thumbnail: ${draft.product.title}.` : draft.kind === "COLLECTION" ? draft.products?.map(product => product.title).join(", ") : `Product code: ${draft.product.retailerId}.`}</p><label className="block text-sm font-medium">Catalog message<textarea rows={3} className={`${field} mt-1`} maxLength={1024} value={draft.body} disabled={busy || Boolean(draft.result) || draft.uncertain} onChange={event => update(opened.key, { body: event.target.value })} /></label><label className="block text-sm font-medium">Catalog footer (optional)<input className={`${field} mt-1`} maxLength={60} value={draft.footer ?? ""} disabled={busy || Boolean(draft.result) || draft.uncertain} onChange={event => update(opened.key, { footer: event.target.value })} /></label>
            {draft.error && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm">{draft.error}</p>}
            {draft.result?.outcome === "CONFIRMED" && <p role="status" className="text-sm">Sent to WhatsApp. Delivery and read receipts appear in the conversation.</p>}
            {draft.result?.outcome === "REJECTED" && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm">{draft.result.error}</p>}
            {draft.uncertain && <p role="status" className="nx-status-warning rounded-lg border p-3 text-sm">This send is unconfirmed. Check the recorded send and conversation before starting another message. It will not be resent automatically.</p>}
            <div className="flex flex-wrap gap-2">{draft.uncertain && <button type="button" className={button} disabled={busy} onClick={() => void check()}>Check recorded send</button>}{!draft.uncertain && <button type="button" className={button} disabled={busy} onClick={clearDraft}>{draft.result ? "Browse products" : "Back to products"}</button>}{!draft.result && !draft.uncertain && <button type="button" className={`${button} nx-workspace-button-primary`} disabled={busy || windowExpired || !draft.body.trim()} onClick={() => void send()}>{busy ? "Sending…" : draft.kind === "CATALOG" ? "Send full catalog" : draft.kind === "COLLECTION" ? "Send product collection" : "Send product"}</button>}</div>
          </section>}
        </div>}
      </>}
    </dialog>
  </>;
}
