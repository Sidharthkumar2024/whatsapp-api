"use client";

// Commerce orders: manual entry, carts customers send from the WhatsApp catalog
// (ADR-074), and a status pipeline that can message the customer on each change.

import { Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";
import { CommerceTabs } from "../CommerceTabs";

interface Order {
  id: string;
  status: string;
  currency: string;
  subtotal: number;
  total: number;
  itemCount: number;
  source: string;
  notifiedStatus: string | null;
  createdAt: string;
}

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
const STATUS_LABEL: Record<string, string> = {
  PLACED: "New", CONFIRMED: "Confirmed", PAID: "Paid", PACKED: "Packed", SHIPPED: "Shipped", DELIVERED: "Delivered", CANCELLED: "Cancelled",
};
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
const button = "nx-workspace-button min-h-11 px-4";
const label = "grid min-w-0 gap-1.5 text-sm font-medium text-[var(--nx-text)]";
const ref = (id: string) => `#${id.slice(-6).toUpperCase()}`;
const money = (minor: number, currency: string) => `${(minor / 100).toFixed(2)} ${currency}`;

export default function OrdersPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [orders, setOrders] = useState<Order[]>([]);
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
  const [notify, setNotify] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const visibleOrders = orders.filter((order) => filter === "ALL" || order.status === filter);

  async function refresh() {
    try {
      setErr(null);
      setOrders(await api.get<Order[]>("/api/v1/commerce/orders"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load orders.");
    }
  }
  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  useEffect(() => {
    const query = contactQuery.trim();
    if (!user || !creating || contact || !query) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const matches = await api.get<OrderContact[]>(
          `/api/v1/contacts?limit=20&search=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        );
        if (!controller.signal.aborted) setContactResults(matches);
      } catch (error) {
        if (!controller.signal.aborted) {
          setContactSearchError(error instanceof ApiClientError ? error.message : "Unable to search contacts.");
        }
      } finally {
        if (!controller.signal.aborted) setSearchingContacts(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [contact, contactQuery, creating, user]);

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
    if (busy) return;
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
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/commerce/orders", {
        contactId: contact?.id,
        note: note.trim() || undefined,
        items,
      });
      resetForm();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create order.");
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(id: string, status: string) {
    if (busy) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const updated = await api.patch<Order & { notification?: Notification }>(`/api/v1/commerce/orders/${id}`, { status, notifyCustomer: notify });
      const n = updated.notification;
      setNotice(`Order ${ref(id)} is now ${STATUS_LABEL[status].toLowerCase()}.${n ? (n.sent ? " The customer was told on WhatsApp." : ` The customer wasn't messaged: ${NOT_SENT[n.reason ?? ""] ?? "unknown reason"}${n.detail ? ` (${n.detail})` : ""}.`) : ""}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update order.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (busy || !confirm("Delete this order?")) return;
    setBusy(true);
    setErr(null);
    try {
      await api.delete(`/api/v1/commerce/orders/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete order.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Orders</h1>
        {!creating && (
          <button
            onClick={() => setCreating(true)}
            type="button"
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
                <span className="min-w-0 break-words">Contact: {contact.name} · {contact.phoneNumber}</span>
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
                    disabled={busy}
                  />
                </label>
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
                          {match.name} · {match.phoneNumber}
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
              disabled={busy}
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

      <div className="nx-surface mb-3 flex flex-wrap items-end justify-between gap-4 border-[var(--nx-border)] p-4">
        <label className={`${label} w-full sm:w-48`}>
          Filter by status
          <select value={filter} onChange={(event) => setFilter(event.target.value)} className={`${field} nx-workspace-select`}>
            <option value="ALL">All orders ({orders.length})</option>
            {STATUSES.map((status) => <option key={status} value={status}>{STATUS_LABEL[status]} ({orders.filter((order) => order.status === status).length})</option>)}
          </select>
        </label>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-[var(--nx-text)]">
          <input type="checkbox" role="switch" className="peer sr-only" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
          <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] after:absolute after:start-0.5 after:top-0.5 after:size-[18px] after:rounded-full after:bg-[var(--nx-muted)] peer-checked:bg-emerald-700 peer-checked:after:start-5 peer-checked:after:bg-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2" />
          Message the customer on WhatsApp when I change a status
        </label>
      </div>
      <p className="mb-3 text-sm text-[var(--nx-muted)]">Carts customers send from your WhatsApp catalog appear here as new orders. Status messages require a WhatsApp message from the customer in the last 24 hours.</p>

      <div className="nx-surface min-w-0 border-[var(--nx-border)]">
        <table role="table" aria-label="Orders" className="block w-full text-sm xl:table">
          <thead className="hidden xl:table-header-group">
            <tr className="text-left text-sm text-[var(--nx-muted)]">
              <th scope="col" className="px-4 py-3 font-medium">Order</th>
              <th scope="col" className="px-4 py-3 font-medium">Items</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Total</th>
              <th scope="col" className="px-4 py-3 font-medium">Status</th>
              <th scope="col" className="px-4 py-3 font-medium">Created</th>
              <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block divide-y divide-[var(--nx-border)] xl:table-row-group">
            {visibleOrders.map((o) => (
              <tr role="row" key={o.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 p-4 xl:table-row xl:border-t xl:border-[var(--nx-border)] xl:p-0">
                <td role="cell" className="min-w-0 xl:px-4 xl:py-3">
                  <span className="font-semibold text-[var(--nx-text)]">{ref(o.id)}</span>
                  {o.source === "WHATSAPP_CART" && <span className="mt-1 block text-xs font-medium text-[var(--ag-green-strong)]">WhatsApp cart</span>}
                  {o.notifiedStatus && <span className="mt-1 block text-xs text-[var(--nx-muted)]">Customer told {STATUS_LABEL[o.notifiedStatus]?.toLowerCase() ?? o.notifiedStatus}</span>}
                </td>
                <td role="cell" className="row-start-2 text-[var(--nx-muted)] xl:px-4 xl:py-3">{o.itemCount}<span className="xl:hidden"> {o.itemCount === 1 ? "item" : "items"}</span></td>
                <td role="cell" className="col-start-2 row-start-1 text-right font-semibold tabular-nums text-[var(--nx-text)] xl:px-4 xl:py-3">
                  {money(o.total, o.currency)}
                </td>
                <td role="cell" className="row-start-3 min-w-0 xl:px-4 xl:py-3">
                  <select
                    aria-label={`Status for order ${ref(o.id)}`}
                    value={o.status}
                    disabled={busy}
                    onChange={(e) => setStatus(o.id, e.target.value)}
                    className={`${field} nx-workspace-select font-medium`}
                  >
                    {[o.status, ...(NEXT[o.status] ?? [])].map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABEL[s] ?? s}
                      </option>
                    ))}
                  </select>
                </td>
                <td role="cell" className="col-start-2 row-start-2 text-right text-sm text-[var(--nx-muted)] xl:px-4 xl:py-3 xl:text-left">
                  {new Date(o.createdAt).toLocaleDateString()}
                </td>
                <td role="cell" className="col-start-2 row-start-3 justify-self-end text-right xl:px-4 xl:py-3">
                  <button type="button" onClick={() => remove(o.id)} disabled={busy} className="nx-workspace-button nx-action-danger min-h-11">
                    <Trash2 size={16} aria-hidden="true" /> Delete
                  </button>
                </td>
              </tr>
            ))}
            {visibleOrders.length === 0 && (
              <tr role="row" className="block xl:table-row">
                <td role="cell" colSpan={6} className="block px-4 py-8 text-center text-sm text-[var(--nx-muted)] xl:table-cell">
                  {orders.length === 0 ? "No orders yet." : "No orders match this status."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
