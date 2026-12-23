"use client";

// Partner support tickets — REAL backend integration.
//
// Replaces the Gemini localStorage mock with the real SupportTicket
// API (T-053). Each child-tenant raises tickets in their own portal;
// partners triage + reply here. Internal notes (partner-only) are
// supported via the same compose form.

import { useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { usePartnerTickets, type Status, type Priority } from "./usePartnerTickets";

type StatusFilter = "ALL" | Status;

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
      return "bg-[var(--nx-surface-raised)] text-[var(--nx-text)]";
    case "RESOLVED":
      return "bg-emerald-100 text-emerald-800";
    case "CLOSED":
      return "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]";
  }
}

function priorityColor(p: Priority): string {
  switch (p) {
    case "URGENT":
      return "bg-red-100 text-red-700";
    case "HIGH":
      return "bg-amber-100 text-amber-700";
    case "MEDIUM":
      return "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]";
    case "LOW":
      return "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]";
  }
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function PartnerTicketsPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });

  const { tickets, selectedId, selectTicket, detail, detailLoading, listErr, detailErr, busy, sending, accountChanged, reply, internal, refreshList, retryDetail, setReply, setInternal, handleSendReply, handleStatus, handlePriority } = usePartnerTickets(Boolean(user));
  const [filter, setFilter] = useState<StatusFilter>("ALL");
  const [priorityFilter, setPriorityFilter] = useState<"ALL" | Priority>("ALL");
  const [search, setSearch] = useState("");

  if (loading || !user) {
    return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>;
  }

  const filtered = tickets.filter(ticket => (filter === "ALL" || ticket.status === filter) && (priorityFilter === "ALL" || ticket.priority === priorityFilter) && `${ticket.subject} ${ticket.tenant.name}`.toLowerCase().includes(search.trim().toLowerCase()));

  const stats = {
    total: tickets.length,
    open: tickets.filter((t) => t.status === "NEW" || t.status === "OPEN").length,
    waiting: tickets.filter((t) => t.status === "PENDING_CUSTOMER").length,
    resolved: tickets.filter((t) => t.status === "RESOLVED").length,
  };

  if (accountChanged) return <PartnerShell user={user} signOut={signOut}><p role="alert" className="nx-status-danger rounded-lg border p-4 text-sm">The browser account changed. Reopen Support tickets before continuing.</p></PartnerShell>;

  return (
    <PartnerShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Support tickets
          </h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">
            Customer tenants raise tickets from their own dashboards. Use
            internal notes to coordinate with your team without the customer
            seeing them.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshList()}
          disabled={busy}
          className="rounded-md border border-[var(--nx-border)] px-3 py-1.5 text-sm font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)] disabled:opacity-50"
        >
          {busy ? "Refreshing…" : "Refresh"}
        </button>
      </header>

      {listErr && (
        <div role="alert" className="nx-status-danger mb-4 rounded-md border px-3 py-2 text-sm">
          {listErr}
        </div>
      )}

      {/* Stat cards */}
      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <StatCard label="Total" value={stats.total} accent="slate" />
        <StatCard
          label="New / open"
          value={stats.open}
          accent={stats.open > 0 ? "amber" : "slate"}
        />
        <StatCard label="Waiting" value={stats.waiting} accent="slate" />
        <StatCard label="Resolved" value={stats.resolved} accent="emerald" />
      </div>

      <section aria-label="Partner ticket filters" className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_auto]">
        <label className="grid gap-1 text-sm text-[var(--nx-text)]">Search tickets<input type="search" value={search} onChange={event => setSearch(event.target.value)} className="nx-workspace-field min-h-11 w-full" placeholder="Subject or customer workspace" /></label>
        <label className="grid gap-1 text-sm text-[var(--nx-text)]">Priority<select aria-label="Filter ticket priority" value={priorityFilter} onChange={event => setPriorityFilter(event.target.value as typeof priorityFilter)} className="nx-workspace-field nx-workspace-select min-h-11">{["ALL", "LOW", "MEDIUM", "HIGH", "URGENT"].map(value => <option key={value} value={value}>{value === "ALL" ? "All priorities" : value}</option>)}</select></label>
        <button type="button" disabled={!search && filter === "ALL" && priorityFilter === "ALL"} onClick={() => { setSearch(""); setFilter("ALL"); setPriorityFilter("ALL"); }} className="nx-workspace-button min-h-11 self-end px-3">Clear filters</button>
      </section>
      {/* Filter pills */}
      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        {(["ALL", "NEW", "OPEN", "PENDING_CUSTOMER", "RESOLVED", "CLOSED"] as const).map(
          (s) => (
            <button
              key={s}
              type="button"
              aria-pressed={filter === s}
              onClick={() => setFilter(s)}
              className={`rounded-full px-3 py-1 font-medium ${
                filter === s
                  ? "min-h-12 bg-[#0b8560] text-white"
                  : "bg-[var(--nx-surface-raised)] text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]"
              }`}
            >
              {s === "ALL" ? "All" : STATUS_LABEL[s]}
            </button>
          ),
        )}
      </div>

      {/* Master / detail layout */}
      <section className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <aside className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-sm">
          <div className="max-h-[34rem] overflow-y-auto divide-y divide-[var(--nx-border)]">
            {filtered.length === 0 && !busy && (
              <div className="px-4 py-10 text-center text-sm text-[var(--nx-muted)]">
                {tickets.length === 0
                  ? "No tickets yet."
                  : "No tickets match this filter."}
              </div>
            )}
            {filtered.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={selectedId === t.id}
                onClick={() => selectTicket(t.id)}
                className={`w-full px-3 py-3 text-left text-sm transition ${
                  selectedId === t.id
                    ? "bg-[var(--nx-live-soft)]"
                    : "hover:bg-[var(--nx-surface-raised)]"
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
                <h3 className="truncate font-medium text-[var(--nx-text)]">
                  {t.subject}
                </h3>
                <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--nx-muted)]">
                  <span className="truncate">{t.tenant.name}</span>
                  <span>{formatDateTime(t.updatedAt)}</span>
                </div>
              </button>
            ))}
          </div>
        </aside>

        <main className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-sm">
          {!detail && (
            <div className="p-10 text-center text-sm text-[var(--nx-muted)]">
              {detailErr ? <><p role="alert" className="nx-action-danger">{detailErr}</p><button type="button" className="nx-workspace-button mt-3 min-h-11 px-3" onClick={retryDetail}>Retry conversation</button></> : selectedId || detailLoading ? "Loading conversation…" : "Select a ticket to view the conversation."}
            </div>
          )}
          {detail && (
            <div className="flex h-full flex-col">
              {/* Header */}
              <div className="border-b border-[var(--nx-border)] px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-semibold text-[var(--nx-text)]">
                      {detail.subject}
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--nx-muted)]">
                      {detail.tenant.name} · Opened{" "}
                      {formatDateTime(detail.createdAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <select
                      aria-label="Ticket status" disabled={sending}
                      value={detail.status}
                      onChange={(e) => void handleStatus(e.target.value as Status)}
                      className="nx-workspace-field nx-workspace-select min-h-11 px-2 py-1 text-xs"
                    >
                      {(
                        [
                          "NEW",
                          "OPEN",
                          "PENDING_CUSTOMER",
                          "RESOLVED",
                          "CLOSED",
                        ] as const
                      ).map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Ticket priority" disabled={sending}
                      value={detail.priority}
                      onChange={(e) =>
                        void handlePriority(e.target.value as Priority)
                      }
                      className="nx-workspace-field nx-workspace-select min-h-11 px-2 py-1 text-xs"
                    >
                      {(["LOW", "MEDIUM", "HIGH", "URGENT"] as const).map(
                        (p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ),
                      )}
                    </select>
                  </div>
                </div>
              </div>

              {detailErr && (
                <div role="alert" className="nx-status-danger mx-4 mt-3 rounded-md border px-3 py-2 text-xs">
                  {detailErr}
                </div>
              )}

              {/* Timeline */}
              <div className="max-h-[28rem] flex-1 space-y-3 overflow-y-auto px-4 py-4">
                {detail.messages.map((m) => {
                  const isPartner = m.senderType === "PARTNER";
                  const isSystem = m.senderType === "SYSTEM";
                  return (
                    <div
                      key={m.id}
                      className={`flex ${isPartner ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[80%] rounded-lg border px-3 py-2 text-sm ${
                          m.internalNote
                            ? "border-amber-300 bg-amber-50 text-amber-900"
                            : isPartner
                              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                              : isSystem
                                ? "border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-text)]"
                                : "border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)]"
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-semibold uppercase tracking-wide">
                          <span>
                            {m.senderType}
                            {m.internalNote && (
                              <span className="ml-1 rounded bg-amber-200 px-1 text-amber-900">
                                internal
                              </span>
                            )}
                          </span>
                          <span className="font-normal text-[var(--nx-muted)]">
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

              <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3"><p className="text-xs text-[var(--nx-muted)]">{detail.status === "CLOSED" ? "Reopen this ticket to reply." : "Drafts stay with this ticket while you switch conversations."}</p><button type="button" className="nx-workspace-button min-h-11 px-3 text-xs" disabled={sending || detailLoading} onClick={retryDetail}>Refresh conversation</button></div>
              {/* Compose */}
              <form
                onSubmit={handleSendReply}
                className="border-t border-[var(--nx-border)] px-4 py-3"
              >
                <textarea
                  rows={3} aria-label="Ticket reply" maxLength={8000} disabled={sending || detail.status === "CLOSED"}
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  placeholder={
                    internal
                      ? "Internal note — visible only to your team"
                      : "Reply to customer…"
                  }
                  className={`w-full rounded-md border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
                    internal
                      ? "min-h-28 border-amber-300 bg-amber-50 focus:border-amber-500 focus:ring-amber-500"
                      : "min-h-28 border-[var(--nx-border)] focus:border-emerald-500 focus:ring-emerald-500"
                  }`}
                />
                <div className="mt-2 flex items-center justify-between">
                  <label className="flex items-center gap-2 text-xs text-[var(--nx-muted)]">
                    <input
                      type="checkbox"
                      disabled={sending || detail.status === "CLOSED"}
                      checked={internal}
                      onChange={(e) => setInternal(e.target.checked)}
                      className="min-h-12 rounded border-[var(--nx-border)]"
                    />
                    Internal note (team-only)
                  </label>
                  <button
                    type="submit"
                    disabled={sending || detail.status === "CLOSED" || !reply.trim() || reply.length > 8000}
                    className="min-h-12 rounded-md bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {sending
                      ? "Sending…"
                      : internal
                        ? "Add note"
                        : "Send reply"}
                  </button>
                </div>
              </form>
            </div>
          )}
        </main>
      </section>
    </PartnerShell>
  );
}

function StatCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent: "slate" | "emerald" | "amber";
}) {
  const accents = {
    slate: "border-[var(--nx-border)] bg-[var(--nx-surface)]",
    emerald: "border-emerald-200 bg-emerald-50",
    amber: "border-amber-200 bg-amber-50",
  } as const;
  const numColor = {
    slate: "text-[var(--nx-text)]",
    emerald: "text-emerald-800",
    amber: "text-amber-800",
  } as const;
  return (
    <div className={`rounded-lg border p-4 ${accents[accent]}`}>
      <div className="text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">
        {label}
      </div>
      <div className={`mt-1 font-mono text-2xl font-semibold ${numColor[accent]}`}>
        {value.toLocaleString()}
      </div>
    </div>
  );
}
