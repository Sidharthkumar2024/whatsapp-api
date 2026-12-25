"use client";

import { useEffect, useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { Link2, X } from "lucide-react";
import { api, ApiClientError } from "../../../src/lib/api";

type Order = { id: string; contactId: string | null; status: string; total: number; currency: string };
type Chat = { id: string; contact: { name: string }; wabaNumber: { label: string | null; displayPhoneNumber: string | null } | null };
type Binding = { id: string; orderId: string; providerOrderId: string; awb: string; conversationId: string };
const field = "nx-workspace-field min-h-11 w-full";
const button = "nx-workspace-button min-h-10";
const message = (error: unknown) => error instanceof ApiClientError ? error.message : "Unable to update shipment bindings. Try again.";
const reference = (id: string) => `#${id.slice(-6).toUpperCase()}`;

export function ShiprocketShipmentBindings({ integrationId }: { integrationId: string }) {
  const [open, setOpen] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [bindings, setBindings] = useState<Binding[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [orderId, setOrderId] = useState("");
  const [conversationId, setConversationId] = useState("");
  const [providerOrderId, setProviderOrderId] = useState("");
  const [awb, setAwb] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingChats, setLoadingChats] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const endpoint = `/api/v1/integrations/${encodeURIComponent(integrationId)}/shiprocket`;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true); setError(null); setNotice(null);
    void Promise.all([
      api.get<Order[]>("/api/v1/commerce/orders", { signal: controller.signal }),
      api.get<Binding[]>(`${endpoint}/shipments`, { signal: controller.signal }),
    ]).then(([nextOrders, nextBindings]) => {
      if (controller.signal.aborted) return;
      setOrders(nextOrders.filter(order => order.contactId && order.status !== "CANCELLED"));
      setBindings(nextBindings);
    }).catch(caught => { if (!controller.signal.aborted) setError(message(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint, open]);

  useEffect(() => {
    setChats([]); setConversationId("");
    if (!open || !orderId) { setLoadingChats(false); return; }
    const controller = new AbortController();
    setLoadingChats(true); setError(null);
    void api.get<Chat[]>(`${endpoint}/shipment-options?orderId=${encodeURIComponent(orderId)}`, { signal: controller.signal })
      .then(next => { if (!controller.signal.aborted) setChats(next); })
      .catch(caught => { if (!controller.signal.aborted) setError(message(caught)); })
      .finally(() => { if (!controller.signal.aborted) setLoadingChats(false); });
    return () => controller.abort();
  }, [endpoint, open, orderId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !orderId || !conversationId || !providerOrderId.trim() || !awb.trim()) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const saved = await api.post<Binding>(`${endpoint}/shipments`, { orderId, conversationId, providerOrderId: providerOrderId.trim(), awb: awb.trim() });
      setBindings(previous => [saved, ...previous.filter(binding => binding.id !== saved.id)]);
      setProviderOrderId(""); setAwb("");
      setNotice("Shipment linked. Verified future status updates can run your published chatbot after consent checks.");
    } catch (caught) { setError(message(caught)); }
    finally { setBusy(false); }
  }

  async function remove(id: string) {
    setBusy(true); setError(null); setNotice(null);
    try {
      await api.delete(`${endpoint}/shipments/${encodeURIComponent(id)}`);
      setBindings(previous => previous.filter(binding => binding.id !== id));
      setNotice("Shipment unlinked. Its received status history is preserved.");
    } catch (caught) { setError(message(caught)); }
    finally { setBusy(false); }
  }

  return <Dialog.Root open={open} onOpenChange={next => { if (!busy) setOpen(next); }}>
    <Dialog.Trigger asChild><button type="button" className={`${button} mt-3`}><Link2 size={16} aria-hidden="true" /> Link customer shipments</button></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55" />
      <Dialog.Content data-portal-appearance-overlay className="fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100%_-_1.5rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--nx-border)] p-5">
          <div><Dialog.Title className="text-lg font-semibold">Link customer shipments</Dialog.Title>
            <Dialog.Description className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">Match a Shiprocket shipment to an existing customer order. Updates will go only to the WhatsApp chat and number you select.</Dialog.Description></div>
          <Dialog.Close asChild><button type="button" aria-label="Close shipment bindings" disabled={busy} className={`${button} shrink-0`}><X size={18} aria-hidden="true" /></button></Dialog.Close>
        </div>
        <div className="min-h-0 overflow-y-auto p-5">
          {error && <p role="alert" className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-[var(--nx-text)]">{error}</p>}
          {notice && <p role="status" className="mb-4 rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] p-3 text-sm">{notice}</p>}
          {loading ? <p role="status">Loading orders and shipments…</p> : <>
            <form onSubmit={save} className="grid gap-4">
              <label className="grid gap-2 text-sm font-medium">Customer order
                <select required className={`${field} nx-workspace-select`} value={orderId} disabled={busy} onChange={event => setOrderId(event.target.value)}>
                  <option value="">Select an existing order</option>
                  {orders.map(order => <option key={order.id} value={order.id}>{reference(order.id)} · {(order.total / 100).toFixed(2)} {order.currency} · {order.status.toLowerCase()}</option>)}
                </select>
              </label>
              {!orders.length && <p className="text-sm text-[var(--nx-muted)]">Create an order with a customer in <Link href="/commerce/orders" className="underline">Commerce → Orders</Link> first.</p>}
              <label className="grid gap-2 text-sm font-medium">Customer WhatsApp chat
                <select required className={`${field} nx-workspace-select`} value={conversationId} disabled={busy || !orderId || loadingChats} onChange={event => setConversationId(event.target.value)}>
                  <option value="">{loadingChats ? "Loading accessible chats…" : "Select the customer's chat and number"}</option>
                  {chats.map(chat => <option key={chat.id} value={chat.id}>{chat.contact.name} · {chat.wabaNumber?.label || chat.wabaNumber?.displayPhoneNumber || "Primary number"}</option>)}
                </select>
              </label>
              {orderId && !loadingChats && !chats.length && <p className="text-sm text-[var(--nx-muted)]">No accessible WhatsApp chat is available for this order's customer. A chat on an active number is required.</p>}
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-2 text-sm font-medium">Shiprocket order reference<input required maxLength={180} value={providerOrderId} onChange={event => setProviderOrderId(event.target.value)} disabled={busy} className={field} placeholder="Your merchant order ID" /></label>
                <label className="grid gap-2 text-sm font-medium">Tracking number (AWB)<input required maxLength={180} value={awb} onChange={event => setAwb(event.target.value)} disabled={busy} className={field} placeholder="Exact shipment AWB" /></label>
              </div>
              <p className="text-xs leading-5 text-[var(--nx-muted)]">Import the Shiprocket starter pack, submit its status template for approval and publish the shipment chatbot. Linking a shipment does not publish drafts or send a message.</p>
              <button type="submit" disabled={busy || !orderId || !conversationId || !providerOrderId.trim() || !awb.trim()} className={`${button} nx-workspace-button-primary justify-self-start`}>{busy ? "Saving…" : "Link shipment"}</button>
            </form>
            <section aria-label="Linked shipments" className="mt-6 border-t border-[var(--nx-border)] pt-4">
              <h3 className="text-sm font-semibold">Linked shipments</h3>
              {bindings.length ? <ul className="mt-3 space-y-2">{bindings.map(binding => <li key={binding.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nx-border)] p-3">
                <div className="min-w-0 text-sm"><p className="break-all font-medium">{binding.awb}</p><p className="break-all text-xs text-[var(--nx-muted)]">{reference(binding.orderId)} · Store order {binding.providerOrderId}</p></div>
                <button type="button" disabled={busy} onClick={() => void remove(binding.id)} className={`${button} nx-action-danger`}>Unlink</button>
              </li>)}</ul> : <p className="mt-2 text-sm text-[var(--nx-muted)]">No shipments linked by hand. Orders from a connected Shopify or WooCommerce store are matched by order number on their own.</p>}
            </section>
          </>}
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
