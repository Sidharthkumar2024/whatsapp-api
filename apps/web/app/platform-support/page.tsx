"use client";

// SuperAdmin cross-tenant support + escalation console — REAL backend
// (/api/v1/admin/support-tickets). Platform operators see EVERY tenant's
// tickets, reply as support, add internal notes, and escalate/resolve/close.

import { useCallback, useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { LifeBuoy, RefreshCw, Search } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { showPlatformLink } from "../../src/lib/platformNavigation";
import { useSupportThread } from "../dashboard/support/useSupportThread";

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
      return "bg-emerald-100 text-emerald-800";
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
  const [workspaceId, setWorkspaceId] = useState("");
  const [workspaceSearch, setWorkspaceSearch] = useState("");
  const [workspaces, setWorkspaces] = useState<Array<{ id: string; name: string }>>([]);
  const [workspaceError, setWorkspaceError] = useState(false);
  const [workspaceMore, setWorkspaceMore] = useState(false);
  const [workspaceRetry, setWorkspaceRetry] = useState(0);
  // Committed search term — only this (not every keystroke) drives a refetch.
  const [appliedSearch, setAppliedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [listErr, setListErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listRevision, setListRevision] = useState(0);
  const refreshList = useCallback(() => setListRevision((revision) => revision + 1), []);
  const hasFilters = Boolean(search || appliedSearch || workspaceId || workspaceSearch || statusFilter !== "ALL" || priorityFilter !== "ALL");

  function clearFilters() {
    setSearch(""); setWorkspaceId(""); setWorkspaceSearch("");
    setAppliedSearch("");
    setStatusFilter("ALL");
    setPriorityFilter("ALL");
    setPage(1);
  }

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();

    async function loadTickets() {
      setBusy(true);
      setListErr(null);
      try {
        const qs = new URLSearchParams();
        if (workspaceId) qs.set("tenantId", workspaceId);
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
  }, [user, statusFilter, priorityFilter, appliedSearch, workspaceId, page, listRevision]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setWorkspaceError(false);
      void api.get<{ items: Array<{ id: string; name: string }>; hasMore: boolean }>(`/api/v1/admin/support-tickets/workspaces?search=${encodeURIComponent(workspaceSearch.trim())}`, { signal: controller.signal })
        .then(data => { if (!controller.signal.aborted) { setWorkspaces(data.items); setWorkspaceMore(data.hasMore); } })
        .catch(() => { if (!controller.signal.aborted) setWorkspaceError(true); });
    }, 200);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [user, workspaceSearch, workspaceRetry]);

  if (loading || !user) {
    return <PortalLoading />;
  }
  const canManage = user.platformRole == null || ["OWNER", "OPERATIONS", "SUPPORT"].includes(user.platformRole);

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700"><LifeBuoy aria-hidden="true" className="size-5" /></span>
          <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">
            Support tickets
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Find a customer conversation, coordinate with your team, and follow it through to resolution.
          </p>
          </div>
        </div>
        <button
          type="button"
          onClick={refreshList}
          disabled={busy}
          className="nx-workspace-button min-h-10 gap-2 px-3 disabled:opacity-50"
        >
          <RefreshCw aria-hidden="true" className={`size-4 ${busy ? "animate-spin" : ""}`} />
          {busy ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      <div className="mb-4 flex flex-wrap gap-3">
        {supportTools.filter(({ href }) => showPlatformLink(user.platformRole, href)).map(({ href, label }) => (
          <Link key={href} href={href} className="nx-workspace-button min-h-9 px-3 text-sm">
            {label}
          </Link>
        ))}
      </div>

      {listErr && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <p>{listErr}</p>
          <button type="button" disabled={busy} onClick={refreshList} className="nx-workspace-button min-h-9 px-3">Retry tickets</button>
        </div>
      )}

      {/* Filters */}
      <section aria-label="Support workspace filter" className="mb-3 grid gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:grid-cols-2">
        <label className="grid gap-1 text-sm text-[var(--nx-text)]">Find workspace<input type="search" maxLength={120} className="nx-workspace-field min-h-10" value={workspaceSearch} onChange={event => setWorkspaceSearch(event.target.value)} placeholder="Search ticket-owning workspaces" /></label>
        <label className="grid gap-1 text-sm text-[var(--nx-text)]">Workspace<select aria-label="Filter support workspace" className="nx-workspace-field nx-workspace-select min-h-10" value={workspaceId} onChange={event => { setWorkspaceId(event.target.value); setPage(1); }}><option value="">All workspaces</option>{workspaceId && !workspaces.some(item => item.id === workspaceId) && <option value={workspaceId}>Selected workspace</option>}{workspaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {workspaceMore && <p className="text-xs text-[var(--nx-muted)]">Showing the first 100 workspaces. Narrow the name search to find another.</p>}
        {workspaceError && <p role="status" className="text-sm text-[var(--nx-muted)]">Workspace options could not load. Ticket filters remain available.<button type="button" className="nx-workspace-button ml-2 min-h-10 px-3" onClick={() => setWorkspaceRetry(value => value + 1)}>Retry workspaces</button></p>}
      </section>
      <section aria-label="Ticket filters" className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setAppliedSearch(search.trim());
          }}
          className="grid min-w-0 items-end gap-3 text-sm sm:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_auto_minmax(0,1fr)_minmax(0,1fr)_auto]"
        >
          <label className="min-w-0 font-medium text-slate-700" htmlFor="support-search">Search subject
          <span className="relative mt-1 block">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-3 size-4 text-slate-500" />
          <input
            id="support-search"
            type="search"
            value={search}
            maxLength={160}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search subject…"
            className="nx-workspace-field min-h-10 w-full min-w-0 pl-9 pr-3 text-sm"
          />
          </span>
          </label>
          <button
            type="submit"
            className="nx-workspace-button min-h-10 px-4"
          >
            Search
          </button>
          <label className="min-w-0 font-medium text-slate-700">Status
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as "ALL" | Status);
            setPage(1);
          }}
          className="nx-workspace-field mt-1 min-h-10 w-full text-sm"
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
          </label>
          <label className="min-w-0 font-medium text-slate-700">Priority
        <select
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value as "ALL" | Priority);
            setPage(1);
          }}
          className="nx-workspace-field mt-1 min-h-10 w-full text-sm"
        >
          <option value="ALL">All priorities</option>
          {(["LOW", "MEDIUM", "HIGH", "URGENT"] as const).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
          </label>
          <button type="button" onClick={clearFilters} disabled={!hasFilters} className="nx-workspace-button min-h-10 px-3 disabled:opacity-50">Clear filters</button>
        </form>
        <p role="status" className="mt-3 text-xs text-slate-500">
          {busy ? "Loading tickets…" : <>
          {total.toLocaleString()} ticket{total === 1 ? "" : "s"}
          {appliedSearch && <> matching “{appliedSearch}”</>}
          </>}
        </p>
      </section>

      {/* Master / detail layout */}
      <section className="grid min-w-0 gap-5 xl:grid-cols-[minmax(18rem,22rem)_minmax(0,1fr)]">
        <section aria-label="Support ticket list" aria-busy={busy} className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="max-h-[34rem] divide-y divide-slate-100 overflow-y-auto">
            {tickets.length === 0 && busy && <p className="px-4 py-10 text-center text-sm text-slate-500">Loading tickets…</p>}
            {tickets.length === 0 && !busy && !listErr && (
              <div className="px-4 py-10 text-center text-sm text-slate-500">
                {hasFilters ? "No tickets match these filters. Try a different subject, status or priority." : "No support tickets yet. New customer requests will appear here."}
              </div>
            )}
            {tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-label={`Open ticket: ${t.subject} — ${t.tenant.name}`}
                aria-pressed={selectedId === t.id}
                onClick={() => setSelectedId(t.id)}
                className={`w-full px-3 py-3 text-left text-sm transition ${
                  selectedId === t.id ? "bg-emerald-50 ring-1 ring-inset ring-emerald-200" : "hover:bg-slate-50"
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
          <nav aria-label="Ticket list pagination" className="flex items-center justify-between border-t border-slate-200 px-3 py-3 text-xs text-slate-600">
            <button
              type="button"
              disabled={page <= 1 || busy}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="nx-workspace-button min-h-9 px-3 disabled:opacity-40"
            >
              Previous
            </button>
            <span>
              Page {page} of {Math.max(1, totalPages)}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || busy}
              onClick={() => setPage((p) => p + 1)}
              className="nx-workspace-button min-h-9 px-3 disabled:opacity-40"
            >
              Next
            </button>
          </nav>
        </section>

        <section aria-label="Selected support ticket" className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          {/* A ticket change starts a fresh composer and conversation load. */}
          {selectedId ? (
            <TicketConversation
              key={selectedId}
              ticketId={selectedId}
              revision={listRevision}
              canManage={canManage}
              onUpdated={refreshList}
            />
          ) : (
            <div className="p-10 text-center text-sm text-slate-500">
              Select a ticket to view the conversation.
            </div>
          )}
        </section>
      </section>
    </DashboardShell>
  );
}

function TicketConversation({
  ticketId,
  revision,
  onUpdated,
  canManage,
}: {
  ticketId: string;
  revision: number;
  onUpdated: () => void;
  canManage: boolean;
}) {
  const path = `/api/v1/admin/support-tickets/${encodeURIComponent(ticketId)}`;
  const [threadRevision, setThreadRevision] = useState(0);
  const { detail, loadError, stream, rememberScroll } = useSupportThread<TicketDetail>(path, revision + threadRevision, "Failed to load ticket.");
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const [internal, setInternal] = useState(false);
  const [saving, setSaving] = useState<"reply" | "ticket" | null>(null);

  async function handleSendReply(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage || detail?.status === "CLOSED" || saving || !reply.trim()) return;
    setSaving("reply");
    setActionErr(null);
    setNotice(null);
    try {
      await api.post(`${path}/replies`, { content: reply, internalNote: internal });
      setReply("");
      setInternal(false);
      setNotice(internal ? "Internal note added. It is visible only to operators." : "Reply sent to the customer.");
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
    if (!canManage || saving) return;
    setSaving("ticket");
    setActionErr(null);
    setNotice(null);
    try {
      await api.patch(path, body);
      setNotice(body.status ? `Ticket marked ${STATUS_LABEL[body.status].toLowerCase()}.` : `Priority changed to ${body.priority?.toLowerCase()}.`);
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
      <div className="p-10 text-center text-sm text-slate-500" role={loadError ? "alert" : "status"}>
        <p>{loadError ?? "Loading ticket…"}</p>
        {loadError && <button type="button" onClick={() => setThreadRevision(value => value + 1)} className="nx-workspace-button mt-3 min-h-10 px-4">Retry conversation</button>}
      </div>
    );
  }

  const detailErr = actionErr ?? loadError;
  const sending = saving === "reply";
  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="border-b border-slate-200 px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="break-words text-base font-semibold text-slate-900">
              {detail.subject}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {detail.tenant.name} · Opened {formatDateTime(detail.createdAt)}
            </p>
            {detail.status !== "CLOSED" && <p className="mt-1 text-xs text-slate-500">Replies update automatically while this conversation is open.</p>}
          </div>
          <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
            <label className="w-full min-w-0 text-xs font-medium text-slate-600 sm:w-52">Status
            <select
              aria-label="Ticket status"
              value={detail.status}
              disabled={!canManage || saving !== null}
              onChange={(e) =>
                void patchTicket({ status: e.target.value as Status })
              }
              className="nx-workspace-field mt-1 min-h-10 w-full text-sm"
            >
              {(
                ["NEW", "OPEN", "PENDING_CUSTOMER", "RESOLVED", "CLOSED"] as const
              ).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            </label>
            <label className="w-full min-w-0 text-xs font-medium text-slate-600 sm:w-28">Priority
            <select
              aria-label="Ticket priority"
              value={detail.priority}
              disabled={!canManage || saving !== null}
              onChange={(e) =>
                void patchTicket({ priority: e.target.value as Priority })
              }
              className="nx-workspace-field mt-1 min-h-10 w-full text-sm"
            >
              {(["LOW", "MEDIUM", "HIGH", "URGENT"] as const).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            </label>
            {canManage && <button type="button" disabled={saving !== null} onClick={() => void patchTicket({ status: detail.status === "RESOLVED" || detail.status === "CLOSED" ? "OPEN" : "RESOLVED" })} className="nx-workspace-button min-h-10 px-3 text-sm">{detail.status === "RESOLVED" || detail.status === "CLOSED" ? "Reopen ticket" : "Resolve ticket"}</button>}
            <button type="button" disabled={saving !== null} onClick={() => setThreadRevision(value => value + 1)} aria-label="Refresh conversation" title="Refresh conversation" className="nx-workspace-button inline-flex size-10 items-center justify-center"><RefreshCw aria-hidden="true" className="size-4" /></button>
          </div>
        </div>
      </div>

      {detailErr && (
        <div role="alert" className="mx-4 mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {detailErr}
          {loadError && <button type="button" onClick={() => setThreadRevision(value => value + 1)} className="ml-2 underline">Retry conversation</button>}
        </div>
      )}
      {notice && <p role="status" className="mx-4 mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}

      <div ref={stream} onScroll={rememberScroll} role="log" aria-label="Ticket conversation" className="max-h-[28rem] flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {detail.messages.map((m) => {
          const isSupport = m.senderType === "PARTNER";
          const isSystem = m.senderType === "SYSTEM";
          return (
            <div
              key={m.id}
              className={`flex ${isSupport ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`min-w-0 max-w-[90%] rounded-lg border px-3 py-2 text-sm sm:max-w-[80%] ${
                  m.internalNote
                    ? "border-amber-300 bg-amber-50 text-amber-900"
                    : isSupport
                      ? "border-blue-200 bg-blue-50 text-blue-900"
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
                <p className="whitespace-pre-wrap break-words leading-relaxed">
                  {m.content}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {canManage ? <form
        onSubmit={handleSendReply}
        className="border-t border-slate-200 px-4 py-3"
      >
        <textarea
          aria-label={internal ? "Internal note" : "Reply to customer"}
          rows={3}
          maxLength={5000}
          value={reply}
          disabled={saving !== null || detail.status === "CLOSED"}
          onChange={(e) => setReply(e.target.value)}
          placeholder={
            internal
              ? "Internal note — visible only to operators"
              : "Reply to customer…"
          }
          className={`nx-workspace-field w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 disabled:opacity-60 ${
            internal
              ? "border-amber-300 bg-amber-50 focus:border-amber-500 focus:ring-amber-500"
              : "border-slate-300 focus:border-emerald-500 focus:ring-emerald-500"
          }`}
        />
        <p className="mt-1 text-xs text-slate-500">{detail.status === "CLOSED" ? "This ticket is closed. Reopen it to reply." : internal ? "Only platform operators can read this note." : "Your reply will be visible to the customer."} <span className="whitespace-nowrap">{reply.length.toLocaleString()} / 5,000</span></p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={internal}
              disabled={saving !== null || detail.status === "CLOSED"}
              onChange={(e) => setInternal(e.target.checked)}
              className="rounded border-slate-300"
            />
            Internal note (operators only)
          </label>
          <button
            type="submit"
            disabled={saving !== null || detail.status === "CLOSED" || !reply.trim()}
            className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4 disabled:opacity-50"
          >
            {sending ? "Sending…" : internal ? "Add note" : "Send reply"}
          </button>
        </div>
      </form> : <p className="border-t border-slate-200 px-4 py-4 text-sm text-slate-600">Read-only access. An Owner, Operations or Support operator can reply and update tickets.</p>}
    </div>
  );
}
