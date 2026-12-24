"use client";

// Commerce orders: manual entry, carts customers send from the WhatsApp catalog
// (ADR-074), and a status pipeline that can message the customer on each change.

import { phoneLabel } from "../../../src/lib/contactIdentity";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { Eye, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Permissions, RolePermissions, type Permission } from "@nexaflow/shared";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { ApiClientError } from "../../../src/lib/api";
import { useScopedPlatformApi } from "../../../src/hooks/useScopedPlatformApi";
import { platformActorUiKey } from "../../../src/lib/platformNavigation";
import { CommerceTabs } from "../CommerceTabs";
import { OrderDetailsDialog, ORDER_STATUS_LABELS as STATUS_LABEL, orderMoney as money, orderReference as ref, orderSource, type OrderSummary as Order } from "./OrderDetails";

interface Notification {
  sent: boolean;
  reason?: string;
  detail?: string;
}

interface Line {
  title: string;
  priceMajor: string;
  qty: string;
}

interface OrderContact {
  id: string;
  name: string;
  phoneNumber: string;
}

const STATUSES = ["PLACED", "CONFIRMED", "PAID", "PACKED", "SHIPPED", "DELIVERED", "CANCELLED"] as const;
// Mirrors the server's allowed moves so the picker only offers valid next steps.
const NEXT: Record<string, string[]> = {
  PLACED: ["CONFIRMED", "PAID", "CANCELLED"],
  CONFIRMED: ["PAID", "PACKED", "CANCELLED"],
  PAID: ["PACKED", "SHIPPED", "CANCELLED"],
  PACKED: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: [],
  CANCELLED: [],
};
const NOT_SENT: Record<string, string> = {
  no_contact: "this order has no contact",
  no_chat: "this customer has no WhatsApp chat yet",
  opted_out: "the customer has opted out",
  window_closed: "the customer hasn't messaged in the last 24 hours",
  no_message: "there is no message for this status",
  send_failed: "sending failed",
};
const field = "nx-workspace-field min-h-11 w-full";
const button = "nx-workspace-button min-h-10 px-4";
const label = "grid min-w-0 gap-1.5 text-sm font-medium text-[var(--nx-text)]";

export default function OrdersPage() {
  const auth = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  if (auth.loading || !auth.user) return <PortalLoading />;
  const { user, features, products, access, signOut } = auth;
  const can = (permission: Permission) => RolePermissions[user.role].includes(permission) && (!access || access.permissions.includes(permission));
  const canCommerce = products?.commerce !== false && can(Permissions.COMMERCE_MANAGE);
  return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    {canCommerce ? <OrdersWorkspace key={platformActorUiKey(user, access?.permissions)} canReadContacts={can(Permissions.CONTACT_READ)} /> : <p role="status" className="p-4 text-sm text-[var(--nx-muted)]">{products?.commerce === false ? "Commerce is not enabled for this workspace." : "Your role does not have permission to manage orders."}</p>}
  </DashboardShell>;
}

function OrdersWorkspace({ canReadContacts }: { canReadContacts: boolean }) {
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const [orders, setOrders] = useState<Order[]>([]);
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [listError, setListError] = useState<string | null>(null);
  const listRequest = useRef<AbortController | null>(null);
  const mutating = useRef(false);
  const [err, setErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [note, setNote] = useState("");
  const [contact, setContact] = useState<OrderContact | null>(null);
  const [contactQuery, setContactQuery] = useState("");
  const [contactResults, setContactResults] = useState<OrderContact[]>([]);
  const [contactSearchError, setContactSearchError] = useState<string | null>(null);
  const [searchingContacts, setSearchingContacts] = useState(false);
  const [lines, setLines] = useState<Line[]>([{ title: "", priceMajor: "", qty: "1" }]);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<string>("ALL");
  const [source, setSource] = useState("ALL");
  const [query, setQuery] = useState("");
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [notify, setNotify] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const sources = [...new Set(orders.map(order => order.source || "UNRECORDED"))];
  const visibleOrders = orders.filter(order => (filter === "ALL" || order.status === filter) && (source === "ALL" || (order.source || "UNRECORDED") === source) &&
    [order.id, ref(order.id), order.contactId, order.contactName, order.note, order.paymentRef, orderSource(order.source)].some(value => value?.toLowerCase().includes(query.trim().toLowerCase())));

  const refresh = useCallback(async () => {
    listRequest.current?.abort();
    const controller = new AbortController(); listRequest.current = controller;
    setListState("loading"); setListError(null);
    try {
      const rows = await api.get<Order[]>("/api/v1/commerce/orders", { signal: controller.signal });
      if (!controller.signal.aborted && isCurrent()) { setOrders(rows); setListState("ready"); }
    } catch (e) {
      if (!controller.signal.aborted && isCurrent()) { setListError(e instanceof ApiClientError ? e.message : "Unable to load orders."); setListState("error"); }
    }
  }, [api, isCurrent]);
  useEffect(() => {
    void refresh();
    return () => listRequest.current?.abort();
  }, [refresh]);

  useEffect(() => {
    const query = contactQuery.trim();
    if (!canReadContacts || !creating || contact || !query) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const matches = await api.get<OrderContact[]>(
          `/api/v1/contacts?limit=20&search=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted && isCurrent()) setContactResults(matches);
      } catch (error) {
        if (!controller.signal.aborted && isCurrent()) {
          setContactSearchError(error instanceof ApiClientError ? error.message : "Unable to search contacts.");
        }
      } finally {
        if (!controller.signal.aborted && isCurrent()) setSearchingContacts(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [api, isCurrent, contact, contactQuery, creating, canReadContacts]);

  function setContactSearch(query: string) {
    setContactQuery(query);
    setContactResults([]);
    setContactSearchError(null);
    setSearchingContacts(Boolean(query.trim()));
  }

  function setLine(i: number, patch: Partial<Line>) {
    setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));
  }
  function addLine() {
    setLines((prev) => [...prev, { title: "", priceMajor: "", qty: "1" }]);
  }
  function removeLine(i: number) {
    setLines((prev) => (prev.length === 1 ? prev : prev.filter((_, idx) => idx !== i)));
  }
  function resetForm() {
    setNote("");
    setContact(null);
    setContactSearch("");
    setLines([{ title: "", priceMajor: "", qty: "1" }]);
    setCreating(false);
  }

  async function createOrder() {
    if (mutating.current || listState !== "ready" || !isCurrent()) return;
    if (!contact && contactQuery.trim()) {
      setErr("Choose a contact from the results or clear the search to continue.");
      return;
    }
    const items = lines
      .filter((l) => l.title.trim())
      .map((l) => ({
        title: l.title.trim(),
        unitPrice: Math.round(Number(l.priceMajor || 0) * 100),
        quantity: Math.max(1, Math.floor(Number(l.qty || 1))),
      }));
    if (items.length === 0) {
      setErr("Add at least one line item with a title.");
      return;
    }
    mutating.current = true; setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/commerce/orders", {
        contactId: contact?.id,
        note: note.trim() || undefined,
        items,
      });
      if (!isCurrent()) return;
      resetForm();
      await refresh();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to create order.");
    } finally {
      mutating.current = false; if (isCurrent()) setBusy(false);
    }
  }

  async function setStatus(id: string, status: string) {
    if (mutating.current || listState !== "ready" || !isCurrent()) return;
    mutating.current = true; setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const updated = await api.patch<Order & { notification?: Notification }>(`/api/v1/commerce/orders/${encodeURIComponent(id)}`, { status, notifyCustomer: notify });
      if (!isCurrent()) return;
      const n = updated.notification;
      setNotice(`Order ${ref(id)} is now ${STATUS_LABEL[status].toLowerCase()}.${n ? (n.sent ? " The customer was told on WhatsApp." : ` The customer wasn't messaged: ${NOT_SENT[n.reason ?? ""] ?? "unknown reason"}${n.detail ? ` (${n.detail})` : ""}.`) : ""}`);
      await refresh();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to update order.");
    } finally {
      mutating.current = false; if (isCurrent()) setBusy(false);
    }
  }

  async function remove(id: string) {
    if (mutating.current || listState !== "ready" || !isCurrent() || !confirm("Delete this order?")) return;
    mutating.current = true; setBusy(true);
    setErr(null);
    try {
      await api.delete(`/api/v1/commerce/orders/${encodeURIComponent(id)}`);
      if (!isCurrent()) return;
      await refresh();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to delete order.");
    } finally {
      mutating.current = false; if (isCurrent()) setBusy(false);
    }
  }

  if (invalidated) return <p role="status" className="nx-surface p-4 text-sm text-[var(--nx-muted)]">The browser account changed. Reopen Orders to load the current workspace.</p>;

  return (
    <>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Orders</h1>
        {!creating && (
          <button
            onClick={() => setCreating(true)}
            type="button"
            disabled={busy || listState !== "ready"}
            className={`${button} nx-workspace-button-primary`}
          >
            <Plus size={17} aria-hidden="true" />
            New order
          </button>
        )}
      </header>

      <CommerceTabs current="orders" />

      {err && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">{err}</div>
      )}
      {notice && <div role="status" className="mb-4 rounded-lg border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] p-3 text-sm text-[var(--nx-text)]">{notice}</div>}

      {creating && (
        <form aria-labelledby="new-order-heading" className="nx-surface mb-6 border-[var(--nx-border)] p-4 sm:p-6" onSubmit={(event) => { event.preventDefault(); void createOrder(); }}>
          <h2 id="new-order-heading" className="mb-4 text-lg font-semibold text-[var(--nx-text)]">New order</h2>
          <div className="mb-3">
            {contact ? (
              <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--nx-text)]">
                <span className="min-w-0 break-words">Contact: {contact.name} · {phoneLabel(contact.phoneNumber)}</span>
                <button
                  type="button"
                  className={button}
                  disabled={busy}
                  onClick={() => {
                    setContact(null);
                    setContactSearch("");
                  }}
                >
                  Remove contact
                </button>
              </div>
            ) : (
              <>
                <label className={label}>
                  Contact (optional)
                  <input
                    value={contactQuery}
                    maxLength={80}
                    onChange={(event) => setContactSearch(event.target.value)}
                    placeholder="Search by name, phone or email"
                    className={field}
                    disabled={busy || !canReadContacts}
                  />
                </label>
                {!canReadContacts && <p className="mt-1 text-xs text-[var(--nx-muted)]">Linking a contact requires contact-read access. You can create an order without a linked contact.</p>}
                {contactSearchError && <p className="mt-1 text-sm text-red-700 dark:text-red-300" role="alert">{contactSearchError}</p>}
                {searchingContacts && <p className="mt-1 text-sm text-[var(--nx-muted)]" role="status">Searching contacts…</p>}
                {!searchingContacts && !contactSearchError && contactQuery.trim() && contactResults.length === 0 && (
                  <p className="mt-1 text-sm text-[var(--nx-muted)]" role="status">No matching contacts.</p>
                )}
                {contactResults.length > 0 && (
                  <ul className="mt-2 max-h-40 divide-y divide-[var(--nx-border)] overflow-auto rounded-lg border border-[var(--nx-border)]">
                    {contactResults.map((match) => (
                      <li key={match.id}>
                        <button
                          type="button"
                          className="min-h-11 w-full break-words px-3 py-2 text-left text-sm text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]"
                          onClick={() => {
                            setContact(match);
                            setContactSearch("");
                          }}
                        >
                          {match.name} · {phoneLabel(match.phoneNumber)}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
          <div className="space-y-3">
            {lines.map((l, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                <label className={`${label} col-span-3 sm:col-span-1`}>
                  Item title
                  <input value={l.title} onChange={(e) => setLine(i, { title: e.target.value })} placeholder="Item title" maxLength={200} disabled={busy} className={field} />
                </label>
                <label className={label}>
                  Unit price
                  <input value={l.priceMajor} onChange={(e) => setLine(i, { priceMajor: e.target.value })} placeholder="Unit price" type="number" inputMode="decimal" min={0} step="0.01" disabled={busy} className={field} />
                </label>
                <label className={label}>
                  Quantity
                  <input value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} placeholder="Qty" type="number" inputMode="numeric" min={1} max={999} step={1} disabled={busy} className={field} />
                </label>
                <button
                  type="button"
                  onClick={() => removeLine(i)}
                  disabled={busy || lines.length === 1}
                  className="nx-workspace-button nx-action-danger size-11"
                  aria-label={`Remove line ${i + 1}`}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
          <button type="button" onClick={addLine} disabled={busy || lines.length >= 100} className={`mt-3 ${button}`}>
            <Plus size={16} aria-hidden="true" /> Add line
          </button>
          <label className={`mt-4 ${label}`}>
            Order note (optional)
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Order note (optional)" maxLength={1000} disabled={busy} className={field} />
          </label>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={busy || listState !== "ready"}
              className={`${button} nx-workspace-button-primary`}
            >
              {busy ? "Creating…" : "Create order"}
            </button>
            <button type="button" onClick={resetForm} disabled={busy} className={button}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <section aria-label="Order filters" className="nx-surface mb-4 space-y-4 p-4 sm:p-5">
        <div className="grid items-end gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_11rem_11rem_auto]">
          <label className={label}>Search orders
            <span className="relative"><Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 text-[var(--nx-muted)]" /><input type="search" className={`${field} pl-9`} placeholder="Search order, customer or note" value={query} onChange={event => setQuery(event.target.value)} /></span>
          </label>
          <label className={label}>Filter by status
            <select value={filter} onChange={event => setFilter(event.target.value)} className={`${field} nx-workspace-select`}>
              <option value="ALL">All orders ({orders.length})</option>
              {STATUSES.map(status => <option key={status} value={status}>{STATUS_LABEL[status]} ({orders.filter(order => order.status === status).length})</option>)}
            </select>
          </label>
          <label className={label}>Filter by source
            <select value={source} onChange={event => setSource(event.target.value)} className={`${field} nx-workspace-select`}>
              <option value="ALL">All sources</option>
              {source !== "ALL" && !sources.includes(source) && <option value={source}>{source === "UNRECORDED" ? "Not recorded" : orderSource(source)} (0)</option>}
              {sources.map(value => <option key={value} value={value}>{value === "UNRECORDED" ? "Not recorded" : orderSource(value)}</option>)}
            </select>
          </label>
          <button type="button" className={button} disabled={busy || listState === "loading"} onClick={() => void refresh()}><RefreshCw size={16} aria-hidden="true" />{listState === "loading" ? "Loading orders…" : "Refresh orders"}</button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nx-border)] pt-3">
          <p role="status" className="text-sm text-[var(--nx-muted)]">{listState === "ready" ? `${visibleOrders.length} of ${orders.length} orders` : listState === "error" ? "Order list could not refresh." : "Loading saved orders…"}</p>
          {(query || filter !== "ALL" || source !== "ALL") && <button type="button" className={button} onClick={() => { setQuery(""); setFilter("ALL"); setSource("ALL"); }}>Clear filters</button>}
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-[var(--nx-text)]">
          <input type="checkbox" role="switch" className="peer sr-only" checked={notify} disabled={busy} onChange={event => setNotify(event.target.checked)} />
          <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] after:absolute after:start-0.5 after:top-0.5 after:size-[18px] after:rounded-full after:bg-[var(--nx-muted)] peer-checked:bg-emerald-700 peer-checked:after:start-5 peer-checked:after:bg-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2" />
          Message the customer on WhatsApp when I change a status
        </label>
      </section>
      <p id="orders-table-help" className="mb-4 text-sm leading-6 text-[var(--nx-muted)]">WhatsApp catalog carts and saved manual orders appear here. Search covers the loaded order reference, customer name, source, note and payment reference. Status changes do not take a payment or create a shipment. Status messages require a WhatsApp message from the customer in the last 24 hours.</p>
      {listError && <div className="nx-status-danger mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"><p role="alert" className="text-sm">{listError} Saved orders have not been deleted; refresh to try again.</p><button type="button" className={button} onClick={() => void refresh()}>Retry orders</button></div>}
      <div className="nx-surface min-w-0 overflow-hidden">
        <div role="region" aria-label="Orders table" aria-describedby="orders-table-help" tabIndex={0} className="relative overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--nx-brand)]">
          <table aria-label="Orders" aria-busy={listState === "loading"} className="w-full min-w-[56rem] text-left text-sm">
            <caption className="sr-only">Saved workspace orders</caption>
            <thead className="border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-xs uppercase tracking-wide text-[var(--nx-muted)]"><tr>
              {["Order", "Contact", "Source", "Items", "Total", "Order status", "Created", "Actions"].map(heading => <th key={heading} scope="col" className="px-3 py-3 font-semibold">{heading}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {visibleOrders.map(order => <tr key={order.id} className="align-top">
                <td className="min-w-28 max-w-56 px-3 py-4"><span className="font-semibold text-[var(--nx-text)]">{ref(order.id)}</span>{order.note && <p className="mt-1 line-clamp-2 break-words text-xs leading-5 text-[var(--nx-muted)]">{order.note}</p>}{order.notifiedStatus && <p className="mt-1 text-xs text-[var(--nx-muted)]">Customer told {STATUS_LABEL[order.notifiedStatus]?.toLowerCase() ?? order.notifiedStatus}</p>}</td>
                <td className="max-w-48 px-3 py-4 text-[var(--nx-muted)]">{order.contactName ? <span className="block break-words font-medium text-[var(--nx-text)]">{order.contactName}</span> : order.contactId ? <><span className="block text-xs">Linked contact</span><span className="mt-1 block break-all font-mono text-xs text-[var(--nx-text)]">{order.contactId}</span></> : "No contact linked"}</td>
                <td className="min-w-24 px-3 py-4 text-[var(--nx-text)]">{orderSource(order.source)}</td>
                <td className="px-3 py-4 tabular-nums text-[var(--nx-muted)]">{order.itemCount}</td>
                <td className="whitespace-nowrap px-3 py-4 font-semibold tabular-nums text-[var(--nx-text)]">{money(order.total, order.currency)}</td>
                <td className="min-w-40 px-3 py-4"><select aria-label={`Status for order ${ref(order.id)}`} value={order.status} disabled={busy || listState !== "ready"} onChange={event => void setStatus(order.id, event.target.value)} className={`${field} nx-workspace-select font-medium`}>{[order.status, ...(NEXT[order.status] ?? [])].map(status => <option key={status} value={status}>{STATUS_LABEL[status] ?? status}</option>)}</select></td>
                <td className="min-w-28 px-3 py-4 text-xs leading-5 text-[var(--nx-muted)]"><time dateTime={order.createdAt}>{new Date(order.createdAt).toLocaleDateString()}<span className="block">{new Date(order.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span></time></td>
                <td className="px-3 py-4"><div className="flex gap-2"><button type="button" aria-label={`View order ${ref(order.id)}`} onClick={() => setDetailsId(order.id)} disabled={busy || listState !== "ready"} className={button}><Eye size={16} aria-hidden="true" />View</button><button type="button" onClick={() => void remove(order.id)} disabled={busy || listState !== "ready"} className="nx-workspace-button nx-action-danger min-h-10 px-3"><Trash2 size={16} aria-hidden="true" />Delete</button></div></td>
              </tr>)}
              {!visibleOrders.length && <tr><td colSpan={8} className="px-3 py-10 text-center text-sm text-[var(--nx-muted)]">{listState === "loading" ? "Loading saved orders…" : listState === "error" ? "Order list unavailable. Retry the request above." : !orders.length ? "No orders yet." : query || source !== "ALL" ? "No orders match these filters." : "No orders match this status."}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {detailsId && <OrderDetailsDialog key={detailsId} orderId={detailsId} canReadContacts={canReadContacts} close={() => setDetailsId(null)} />}
    </>
  );
}
