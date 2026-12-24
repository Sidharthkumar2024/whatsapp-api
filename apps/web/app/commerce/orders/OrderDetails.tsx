"use client";

import { phoneLabel } from "../../../src/lib/contactIdentity";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { ApiClientError } from "../../../src/lib/api";
import { useScopedPlatformApi } from "../../../src/hooks/useScopedPlatformApi";

export interface OrderSummary {
  id: string; contactId: string | null; contactName?: string | null; status: string; currency: string;
  subtotal: number; total: number; itemCount: number; source: string;
  note: string | null; paymentRef: string | null;
  notifiedStatus: string | null; notifiedAt: string | null; createdAt: string;
}
interface OrderDetail extends OrderSummary {
  items: Array<{ id: string; productId: string | null; title: string; unitPrice: number; quantity: number }>;
}
interface Contact { id: string; name: string; phoneNumber: string; email?: string | null }
export const ORDER_STATUS_LABELS: Record<string, string> = {
  PLACED: "New", CONFIRMED: "Confirmed", PAID: "Paid", PACKED: "Packed", SHIPPED: "Shipped", DELIVERED: "Delivered", CANCELLED: "Cancelled",
};
export const orderReference = (id: string) => `#${id.slice(-6).toUpperCase()}`;
export const orderMoney = (minor: number, currency: string) => {
  try { return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(minor / 100); }
  catch { return `${(minor / 100).toFixed(2)} ${currency}`; }
};
const SOURCE_LABELS: Record<string, string> = { MANUAL: "Manual", WHATSAPP_CART: "WhatsApp cart", WHATSAPP: "WhatsApp", API: "API" };
export const orderSource = (source: string | null | undefined) => source ? SOURCE_LABELS[source] ?? source : "Not recorded";
const button = "nx-workspace-button min-h-10 px-4";

function keepDialogFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button,a[href],[tabindex]"))
    .filter(element => !element.matches(":disabled") && !element.hidden && element.tabIndex >= 0 && element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible");
  if (event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1)?.focus(); }
  else if (!event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0]?.focus(); }
}

export function OrderDetailsDialog({ orderId, canReadContacts, close }: { orderId: string; canReadContacts: boolean; close: () => void }) {
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const dialog = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [contact, setContact] = useState<Contact | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [contactState, setContactState] = useState<"loading" | "ready" | "unavailable">("ready");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    const controller = new AbortController();
    const current = () => !controller.signal.aborted && isCurrent();
    setDetail(null); setContact(null); setError(null); setContactState("ready");
    void (async () => {
      try {
        const order = await api.get<OrderDetail>(`/api/v1/commerce/orders/${encodeURIComponent(orderId)}`, { signal: controller.signal });
        if (!current()) return;
        setDetail(order);
        if (order.contactId && canReadContacts) {
          setContactState("loading");
          try {
            const result = await api.get<Contact>(`/api/v1/contacts/${encodeURIComponent(order.contactId)}`, { signal: controller.signal });
            if (!current()) return;
            if (result.id === order.contactId) { setContact(result); setContactState("ready"); }
            else setContactState("unavailable");
          } catch { if (current()) setContactState("unavailable"); }
        }
      } catch (cause) { if (current()) setError(cause instanceof ApiClientError ? cause.message : "Order details could not load."); }
    })();
    return () => controller.abort();
  }, [api, isCurrent, orderId, canReadContacts, attempt]);
  if (invalidated) return null;
  return <dialog ref={dialog} onClose={close} onKeyDown={keepDialogFocus} aria-labelledby="order-details-heading" className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-[var(--nx-text)] backdrop:bg-black/50 sm:p-6">
    <header className="mb-5 flex items-start justify-between gap-3"><div><h2 id="order-details-heading" className="text-lg font-semibold">Order {orderReference(orderId)}</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Saved order details</p></div><button type="button" autoFocus aria-label="Close order details" className={`${button} px-3`} onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></button></header>
    {!detail && !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading order details…</p>}
    {error && <div className="space-y-3"><p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm">{error}</p><button type="button" className={button} onClick={() => setAttempt(value => value + 1)}>Retry order details</button></div>}
    {detail && <div className="space-y-5">
      <dl className="grid gap-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-[var(--nx-muted)]">Order status</dt><dd className="mt-1 font-semibold">{ORDER_STATUS_LABELS[detail.status] ?? detail.status}</dd></div>
        <div><dt className="text-xs text-[var(--nx-muted)]">Source</dt><dd className="mt-1">{orderSource(detail.source)}</dd></div>
        <div><dt className="text-xs text-[var(--nx-muted)]">Created</dt><dd className="mt-1"><time dateTime={detail.createdAt}>{new Date(detail.createdAt).toLocaleString()}</time></dd></div>
      </dl>
      <section aria-labelledby="order-contact-heading"><h3 id="order-contact-heading" className="text-sm font-semibold">Contact</h3>
        {!detail.contactId ? <p className="mt-2 text-sm text-[var(--nx-muted)]">No contact linked.</p> : <div className="mt-2 space-y-1 break-words text-sm">
          {contact && <><p className="font-medium">{contact.name}</p><p>{phoneLabel(contact.phoneNumber)}</p>{contact.email && <p>{contact.email}</p>}</>}
          {!contact && <p className="break-all text-xs text-[var(--nx-muted)]">Contact ID: {detail.contactId}</p>}
          {contactState === "loading" && <p role="status" className="text-[var(--nx-muted)]">Loading contact details…</p>}
          {contactState === "unavailable" && <p role="status" className="text-[var(--nx-muted)]">Contact details could not load. The saved order remains available.</p>}
          {!canReadContacts && <p className="text-[var(--nx-muted)]">Contact details require contact-read access.</p>}
        </div>}
      </section>
      <section aria-labelledby="order-items-heading"><h3 id="order-items-heading" className="mb-2 text-sm font-semibold">Line items</h3><div role="region" tabIndex={0} aria-label="Order line items" className="overflow-x-auto rounded-xl border border-[var(--nx-border)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--nx-brand)]"><table className="w-full min-w-[30rem] text-left text-sm"><thead className="bg-[var(--nx-surface-raised)] text-xs text-[var(--nx-muted)]"><tr><th scope="col" className="p-3">Item</th><th scope="col" className="p-3 text-right">Unit price</th><th scope="col" className="p-3 text-right">Quantity</th><th scope="col" className="p-3 text-right">Line total</th></tr></thead><tbody className="divide-y divide-[var(--nx-border)]">{detail.items.map(item => <tr key={item.id}><th scope="row" className="max-w-xs break-words p-3 font-medium">{item.title}</th><td className="whitespace-nowrap p-3 text-right tabular-nums">{orderMoney(item.unitPrice, detail.currency)}</td><td className="p-3 text-right tabular-nums">{item.quantity}</td><td className="whitespace-nowrap p-3 text-right tabular-nums">{orderMoney(item.unitPrice * item.quantity, detail.currency)}</td></tr>)}</tbody></table></div></section>
      <dl className="ml-auto grid max-w-sm grid-cols-2 gap-2 text-sm"><dt className="text-[var(--nx-muted)]">Subtotal</dt><dd className="text-right tabular-nums">{orderMoney(detail.subtotal, detail.currency)}</dd><dt className="font-semibold">Total</dt><dd className="text-right font-semibold tabular-nums">{orderMoney(detail.total, detail.currency)}</dd></dl>
      <dl className="grid gap-4 border-t border-[var(--nx-border)] pt-4 text-sm sm:grid-cols-2"><div><dt className="text-xs text-[var(--nx-muted)]">Order note</dt><dd className="mt-1 whitespace-pre-wrap break-words">{detail.note || "No note saved."}</dd></div><div><dt className="text-xs text-[var(--nx-muted)]">Saved payment reference</dt><dd className="mt-1 break-all">{detail.paymentRef || "Not recorded"}</dd></div><div className="sm:col-span-2"><dt className="text-xs text-[var(--nx-muted)]">Last customer status message</dt><dd className="mt-1">{detail.notifiedStatus ? `${ORDER_STATUS_LABELS[detail.notifiedStatus] ?? detail.notifiedStatus}${detail.notifiedAt ? ` · ${new Date(detail.notifiedAt).toLocaleString()}` : ""}` : "No status notification recorded."}</dd></div></dl>
      <p className="text-xs leading-5 text-[var(--nx-muted)]">Viewing details does not change the order or message the customer.</p>
    </div>}
    <footer className="mt-5 flex justify-end"><button type="button" className={button} onClick={() => dialog.current?.close()}>Close details</button></footer>
  </dialog>;
}
