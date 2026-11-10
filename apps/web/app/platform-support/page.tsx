"use client";

// SuperAdmin cross-tenant support + escalation console — REAL backend
// (/api/v1/admin/support-tickets). Platform operators see EVERY tenant's
// tickets, reply as support, add internal notes, and escalate/resolve/close.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { showPlatformLink } from "../../src/lib/platformNavigation";

const supportTools = [
  { href: "/number-migrations", label: "Number migrations" },
  { href: "/platform-monitor", label: "Platform monitor" },
];

type Status = "NEW" | "OPEN" | "PENDING_CUSTOMER" | "RESOLVED" | "CLOSED";
type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
type SenderType = "CUSTOMER" | "PARTNER" | "SYSTEM";

interface TicketSummary {
  id: string;
  subject: string;
  status: Status;
  priority: Priority;
  createdAt: string;
  updatedAt: string;
  lastRepliedAt: string | null;
  resolvedAt: string | null;
  tenant: { id: string; name: string };
  _count: { messages: number };
}

interface TicketMessage {
  id: string;
  senderType: SenderType;
  senderUserId: string | null;
  content: string;
  internalNote: boolean;
  createdAt: string;
}

interface TicketDetail extends TicketSummary {
  messages: TicketMessage[];
}

interface Paginated {
  items: TicketSummary[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

const STATUS_LABEL: Record<Status, string> = {
  NEW: "New",
  OPEN: "Open",
  PENDING_CUSTOMER: "Waiting on customer",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

function statusColor(s: Status): string {
  switch (s) {
    case "NEW":
      return "bg-indigo-100 text-indigo-800";
    case "OPEN":
      return "bg-amber-100 text-amber-800";
    case "PENDING_CUSTOMER":
      return "bg-slate-200 text-slate-700";
    case "RESOLVED":
      return "bg-emerald-100 text-emerald-800";
    case "CLOSED":
      return "bg-slate-100 text-slate-500";
  }
}

function priorityColor(p: Priority): string {
  switch (p) {
    case "URGENT":
      return "bg-red-100 text-red-700";
    case "HIGH":
      return "bg-amber-100 text-amber-700";
    case "MEDIUM":
      return "bg-slate-100 text-slate-600";
    case "LOW":
      return "bg-slate-50 text-slate-500";
  }
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function PlatformSupportPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });

  const [tickets, setTickets] = useState<TicketSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"ALL" | Status>("ALL");
  const [priorityFilter, setPriorityFilter] = useState<"ALL" | Priority>("ALL");
  const [search, setSearch] = useState("");
  // Committed search term — only this (not every keystroke) drives a refetch.
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [listErr, setListErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listRevision, setListRevision] = useState(0);
  const refreshList = useCallback(() => setListRevision((revision) => revision + 1), []);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();

    async function loadTickets() {
      setBusy(true);
      setListErr(null);
      try {
        const qs = new URLSearchParams();
        if (statusFilter !== "ALL") qs.set("status", statusFilter);
        if (priorityFilter !== "ALL") qs.set("priority", priorityFilter);
        if (appliedSearch.trim()) qs.set("search", appliedSearch.trim());
        qs.set("page", String(page));
        qs.set("limit", "50");
        const data = await api.get<Paginated>(
          `/api/v1/admin/support-tickets?${qs.toString()}`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        setTickets(data.items);
        setTotalPages(data.pagination.totalPages);
        setTotal(data.pagination.total);
        setSelectedId((current) =>
          data.items.some((ticket) => ticket.id === current)
            ? current
            : data.items[0]?.id ?? null,
        );
      } catch (e) {
        if (controller.signal.aborted) return;
        setListErr(
          e instanceof ApiClientError
            ? `Failed to load tickets: ${e.message}`
            : "Failed to load tickets.",
        );
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }

    void loadTickets();
    return () => controller.abort();
  }, [user, statusFilter, priorityFilter, appliedSearch, page, listRevision]);

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Support &amp; escalation console
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Every tenant&apos;s support tickets in one place. Reply as platform
            support, add internal notes, and escalate or resolve.
          </p>
        </div>
        <button
          type="button"
          onClick={refreshList}
          disabled={busy}
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
        >
          {busy ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      <div className="mb-4 flex flex-wrap gap-3">
        {supportTools.filter(({ href }) => showPlatformLink(user.platformRole, href)).map(({ href, label }) => (
          <Link key={href} href={href} className="rounded-md border border-slate-200 px-3 py-1.5 text-sm font-medium text-emerald-800 hover:bg-emerald-50">
            {label}
          </Link>
        ))}
      </div>

      {listErr && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {listErr}
        </div>
      )}

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setAppliedSearch(search.trim());
          }}
          className="flex items-center gap-2"
        >
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search subject…"
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
          />
          <button
            type="submit"
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Search
          </button>
        </form>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as "ALL" | Status);
            setPage(1);
          }}
          className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        >
          <option value="ALL">All statuses</option>
          {(["NEW", "OPEN", "PENDING_CUSTOMER", "RESOLVED", "CLOSED"] as const).map(
            (s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ),
          )}
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value as "ALL" | Priority);
            setPage(1);
          }}
          className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        >
          <option value="ALL">All priorities</option>
          {(["LOW", "MEDIUM", "HIGH", "URGENT"] as const).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <span className="ml-auto text-xs text-slate-500">
          {total.toLocaleString()} ticket{total === 1 ? "" : "s"}
        </span>
      </div>

      {/* Master / detail layout */}
      <section className="grid gap-4 lg:grid-cols-[380px_1fr]">
        <aside className="rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="max-h-[34rem] divide-y divide-slate-100 overflow-y-auto">
            {tickets.length === 0 && !busy && (
              <div className="px-4 py-10 text-center text-sm text-slate-500">
                No tickets match these filters.
              </div>
            )}
            {tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={`w-full px-3 py-3 text-left text-sm transition ${
                  selectedId === t.id ? "bg-indigo-50" : "hover:bg-slate-50"
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${priorityColor(t.priority)}`}
                  >
                    {t.priority}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusColor(t.status)}`}
                  >
                    {STATUS_LABEL[t.status]}
                  </span>
                </div>
                <h3 className="truncate font-medium text-slate-900">{t.subject}</h3>
                <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="truncate">{t.tenant.name}</span>
                  <span>{formatDateTime(t.updatedAt)}</span>
                </div>
              </button>
            ))}
          </div>
          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-xs text-slate-600">
            <button
              type="button"
              disabled={page <= 1 || busy}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
            >
              Prev
            </button>
            <span>
              Page {page} of {Math.max(1, totalPages)}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || busy}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-300 px-2 py-1 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </aside>

        <main className="rounded-lg border border-slate-200 bg-white shadow-sm">
          {/* A ticket change starts a fresh composer and conversation load. */}
          {selectedId ? (
            <TicketConversation
              key={selectedId}
              ticketId={selectedId}
              revision={listRevision}
              onUpdated={refreshList}
            />
          ) : (
            <div className="p-10 text-center text-sm text-slate-500">
              Select a ticket to view the conversation.
            </div>
          )}
        </main>
      </section>
    </DashboardShell>
  );
}

function TicketConversation({
  ticketId,
  revision,
  onUpdated,
}: {
  ticketId: string;
  revision: number;
  onUpdated: () => void;
}) {
  const path = `/api/v1/admin/support-tickets/${ticketId}`;
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);
  const [saving, setSaving] = useState<"reply" | "ticket" | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api.get<TicketDetail>(path, { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      setDetail(data);
      setLoadErr(null);
    }).catch((e) => {
      if (controller.signal.aborted) return;
      setLoadErr(
        e instanceof ApiClientError
          ? `Failed to load ticket: ${e.message}`
          : "Failed to load ticket.",
      );
    });
    return () => controller.abort();
  }, [path, revision]);

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !reply.trim()) return;
    setSaving("reply");
    setActionErr(null);
    try {
      await api.post(`${path}/replies`, { content: reply, internalNote: internal });
      setReply("");
      setInternal(false);
      onUpdated();
    } catch (e) {
      setActionErr(
        e instanceof ApiClientError
          ? `Failed to send reply: ${e.message}`
          : "Failed to send reply.",
      );
    } finally {
      setSaving(null);
    }
  }

  async function patchTicket(body: { status?: Status; priority?: Priority }) {
    if (saving) return;
    setSaving("ticket");
    setActionErr(null);
    try {
      await api.patch(path, body);
      onUpdated();
    } catch (e) {
      setActionErr(
        e instanceof ApiClientError
          ? `Failed to update ticket: ${e.message}`
          : "Failed to update ticket.",
      );
    } finally {
      setSaving(null);
    }
  }

  if (!detail) {
    return (
      <div className="p-10 text-center text-sm text-slate-500">
        {loadErr ?? "Loading ticket…"}
      </div>
    );
  }

  const detailErr = actionErr ?? loadErr;
  const sending = saving === "reply";
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-slate-900">
              {detail.subject}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {detail.tenant.name} · Opened {formatDateTime(detail.createdAt)}
            </p>
          </div>
          <div className="flex flex-wrap gap-1">
            <select
              value={detail.status}
              disabled={saving !== null}
              onChange={(e) =>
                void patchTicket({ status: e.target.value as Status })
              }
              className="rounded-md border border-slate-300 px-2 py-1 text-xs"
            >
              {(
                ["NEW", "OPEN", "PENDING_CUSTOMER", "RESOLVED", "CLOSED"] as const
              ).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            <select
              value={detail.priority}
              disabled={saving !== null}
              onChange={(e) =>
                void patchTicket({ priority: e.target.value as Priority })
              }
              className="rounded-md border border-slate-300 px-2 py-1 text-xs"
            >
              {(["LOW", "MEDIUM", "HIGH", "URGENT"] as const).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {detailErr && (
        <div className="mx-4 mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {detailErr}
        </div>
      )}

      <div className="max-h-[28rem] flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {detail.messages.map((m) => {
          const isSupport = m.senderType === "PARTNER";
          const isSystem = m.senderType === "SYSTEM";
          return (
            <div
              key={m.id}
              className={`flex ${isSupport ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[80%] rounded-lg border px-3 py-2 text-sm ${
                  m.internalNote
                    ? "border-amber-300 bg-amber-50 text-amber-900"
                    : isSupport
                      ? "border-indigo-200 bg-indigo-50 text-indigo-900"
                      : isSystem
                        ? "border-slate-200 bg-slate-50 text-slate-700"
                        : "border-slate-200 bg-white text-slate-800"
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-semibold uppercase tracking-wide">
                  <span>
                    {isSupport ? "SUPPORT" : m.senderType}
                    {m.internalNote && (
                      <span className="ml-1 rounded bg-amber-200 px-1 text-amber-900">
                        internal
                      </span>
                    )}
                  </span>
                  <span className="font-normal text-slate-500">
                    {formatDateTime(m.createdAt)}
                  </span>
                </div>
                <p className="whitespace-pre-wrap leading-relaxed">
                  {m.content}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      <form
        onSubmit={handleSendReply}
        className="border-t border-slate-200 px-4 py-3"
      >
        <textarea
          rows={3}
          value={reply}
          disabled={sending}
          onChange={(e) => setReply(e.target.value)}
          placeholder={
            internal
              ? "Internal note — visible only to operators"
              : "Reply to customer…"
          }
          className={`w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
            internal
              ? "border-amber-300 bg-amber-50 focus:border-amber-500 focus:ring-amber-500"
              : "border-slate-300 focus:border-indigo-500 focus:ring-indigo-500"
          }`}
        />
        <div className="mt-2 flex items-center justify-between">
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={internal}
              disabled={sending}
              onChange={(e) => setInternal(e.target.checked)}
              className="rounded border-slate-300"
            />
            Internal note (operators only)
          </label>
          <button
            type="submit"
            disabled={saving !== null || !reply.trim()}
            className="rounded-md bg-indigo-600 px-4 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            {sending ? "Sending…" : internal ? "Add note" : "Send reply"}
          </button>
        </div>
      </form>
    </div>
  );
}
