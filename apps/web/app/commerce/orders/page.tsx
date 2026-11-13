"use client";

// Commerce orders: manual entry, carts customers send from the WhatsApp catalog
// (ADR-074), and a status pipeline that can message the customer on each change.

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
const STATUS_STYLES: Record<string, string> = {
  PLACED: "bg-blue-50 text-blue-700",
  CONFIRMED: "bg-indigo-50 text-indigo-700",
  PAID: "bg-emerald-50 text-emerald-700",
  PACKED: "bg-amber-50 text-amber-800",
  SHIPPED: "bg-violet-50 text-violet-700 dark:text-violet-300",
  DELIVERED: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-red-50 text-red-700",
};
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
    setNotice(null);
    try {
      const updated = await api.patch<Order & { notification?: Notification }>(`/api/v1/commerce/orders/${id}`, { status, notifyCustomer: notify });
      const n = updated.notification;
      setNotice(`Order ${ref(id)} is now ${STATUS_LABEL[status].toLowerCase()}.${n ? (n.sent ? " The customer was told on WhatsApp." : ` The customer wasn't messaged: ${NOT_SENT[n.reason ?? ""] ?? "unknown reason"}${n.detail ? ` (${n.detail})` : ""}.`) : ""}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update order.");
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this order?")) return;
    try {
      await api.delete(`/api/v1/commerce/orders/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete order.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Orders</h1>
        </div>
        {!creating && (
          <button
            onClick={() => setCreating(true)}
            className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            New order
          </button>
        )}
      </header>

      <CommerceTabs current="orders" />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}
      {notice && <div role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}

      {creating && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="mb-3 font-medium text-slate-900">New order</h2>
          <div className="mb-3">
            {contact ? (
              <div className="flex items-center gap-3 text-sm">
                <span>Contact: {contact.name} · {contact.phoneNumber}</span>
                <button
                  type="button"
                  className="text-emerald-700 underline"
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
                <label className="block text-sm text-slate-700">
                  Contact (optional)
                  <input
                    value={contactQuery}
                    maxLength={80}
                    onChange={(event) => setContactSearch(event.target.value)}
                    placeholder="Search by name, phone or email"
                    className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                </label>
                {contactSearchError && <p className="mt-1 text-sm text-red-700" role="alert">{contactSearchError}</p>}
                {searchingContacts && <p className="mt-1 text-sm text-slate-500" role="status">Searching contacts…</p>}
                {!searchingContacts && !contactSearchError && contactQuery.trim() && contactResults.length === 0 && (
                  <p className="mt-1 text-sm text-slate-500" role="status">No matching contacts.</p>
                )}
                {contactResults.length > 0 && (
                  <ul className="mt-1 max-h-40 overflow-auto rounded-md border border-slate-200">
                    {contactResults.map((match) => (
                      <li key={match.id}>
                        <button
                          type="button"
                          className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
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
          <div className="space-y-2">
            {lines.map((l, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_0.6fr_auto]">
                <input
                  value={l.title}
                  onChange={(e) => setLine(i, { title: e.target.value })}
                  placeholder="Item title"
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={l.priceMajor}
                  onChange={(e) => setLine(i, { priceMajor: e.target.value })}
                  placeholder="Unit price"
                  inputMode="decimal"
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={l.qty}
                  onChange={(e) => setLine(i, { qty: e.target.value })}
                  placeholder="Qty"
                  inputMode="numeric"
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  onClick={() => removeLine(i)}
                  className="rounded-md px-2 text-sm text-slate-400 hover:text-red-600"
                  title="Remove line"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
          <button onClick={addLine} className="mt-2 text-xs font-medium text-slate-600 hover:underline">
            + Add line
          </button>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Order note (optional)"
            className="mt-3 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="mt-4 flex items-center gap-2">
            <button
              onClick={createOrder}
              disabled={busy}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              Create order
            </button>
            <button onClick={resetForm} className="text-sm text-slate-500 hover:underline">
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filter orders by status" className="flex flex-wrap gap-1.5">
          {["ALL", ...STATUSES].map((s) => {
            const count = s === "ALL" ? orders.length : orders.filter((o) => o.status === s).length;
            return (
              <button key={s} type="button" aria-pressed={filter === s} onClick={() => setFilter(s)}
                className="nx-workspace-button min-h-9 gap-2 rounded-xl px-2.5 text-xs">
                {s === "ALL" ? "All" : STATUS_LABEL[s]}
                <span className={`rounded-full px-1.5 py-0.5 font-semibold tabular-nums ${STATUS_STYLES[s] ?? "bg-slate-100 text-slate-700"}`}>{count}</span>
              </button>
            );
          })}
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
          Message the customer on WhatsApp when I change a status
        </label>
      </div>
      <p className="mb-3 text-xs text-slate-500">Carts customers send from your WhatsApp catalog appear here as new orders. Status messages go out only if the customer messaged you in the last 24 hours.</p>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-wide text-slate-400">
              <th className="px-4 py-2 font-medium">Order</th>
              <th className="px-4 py-2 font-medium">Items</th>
              <th className="px-4 py-2 text-right font-medium">Total</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Created</th>
              <th className="px-4 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {orders.filter((o) => filter === "ALL" || o.status === filter).map((o) => (
              <tr key={o.id} className="border-t border-slate-100">
                <td className="px-4 py-2">
                  <span className="font-mono text-xs text-slate-600">{ref(o.id)}</span>
                  {o.source === "WHATSAPP_CART" && <span className="ml-2 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700">WhatsApp cart</span>}
                  {o.notifiedStatus && <span className="block text-[11px] text-slate-500">Customer told: {STATUS_LABEL[o.notifiedStatus]?.toLowerCase() ?? o.notifiedStatus}</span>}
                </td>
                <td className="px-4 py-2 text-slate-600">{o.itemCount}</td>
                <td className="px-4 py-2 text-right tabular-nums text-slate-900">
                  {money(o.total, o.currency)}
                </td>
                <td className="px-4 py-2">
                  <select
                    aria-label={`Status for order ${ref(o.id)}`}
                    value={o.status}
                    onChange={(e) => setStatus(o.id, e.target.value)}
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      STATUS_STYLES[o.status] ?? "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {[o.status, ...(NEXT[o.status] ?? [])].map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABEL[s] ?? s}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-2 text-xs text-slate-400">
                  {new Date(o.createdAt).toLocaleDateString()}
                </td>
                <td className="px-4 py-2 text-right">
                  <button onClick={() => remove(o.id)} className="text-xs text-red-600 hover:underline">
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {orders.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-400">
                  No orders yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
