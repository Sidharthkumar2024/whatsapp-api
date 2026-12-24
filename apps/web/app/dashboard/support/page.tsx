"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { ArrowLeft, LifeBuoy, MessageCircle, RefreshCw, Search, Send } from "lucide-react";
import { Permissions } from "@nexaflow/shared";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";
import { CUSTOMER_ADD_ON_REQUEST_PARAM, CUSTOMER_ADD_ONS_ENDPOINT, type CustomerAddOn } from "../../../src/lib/customerAddOns";
import { resellerPlanSupportParam } from "../../../src/lib/resellerPlanSupport";
import { isWorkspaceNumberId, numberHealthReportParam } from "../../../src/lib/whatsappNumberSupport";
import { SupportGuides } from "./SupportGuides";
import { useSupportThread } from "./useSupportThread";

// Support workspace — a business raises help requests to its partner / the
// platform and follows the thread here. Backed by /api/v1/support-tickets
// (the customer end of the SupportTicket model; partner replies land in the
// same thread). Internal partner notes are filtered out server-side.

type Status = "NEW" | "OPEN" | "PENDING_CUSTOMER" | "RESOLVED" | "CLOSED";
type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

interface TicketRow {
  id: string;
  subject: string;
  status: Status;
  priority: Priority;
  lastRepliedAt: string | null;
  updatedAt: string;
  createdAt: string;
}
interface Message {
  id: string;
  senderType: "CUSTOMER" | "PARTNER" | "SYSTEM";
  content: string;
  createdAt: string;
}
interface TicketDetail {
  id: string;
  subject: string;
  status: Status;
  priority: Priority;
  createdAt: string;
  messages: Message[];
}

const STATUS_STYLE: Record<Status, string> = {
  NEW: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-200 dark:border-blue-900",
  OPEN: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-900",
  PENDING_CUSTOMER: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-900",
  RESOLVED: "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)] border-[var(--nx-border)]",
  CLOSED: "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)] border-[var(--nx-border)]",
};
const PRIORITY_STYLE: Record<Priority, string> = {
  LOW: "text-[var(--nx-muted)]",
  MEDIUM: "text-blue-700 dark:text-blue-200",
  HIGH: "text-amber-800 dark:text-amber-200",
  URGENT: "text-red-700 dark:text-red-200",
};
const STATUS_LABEL: Record<Status, string> = {
  NEW: "New",
  OPEN: "Open",
  PENDING_CUSTOMER: "Awaiting you",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};
const QUEUES = [
  { key: "all", label: "All tickets", statuses: null },
  { key: "active", label: "Active", statuses: ["NEW", "OPEN"] },
  { key: "awaiting", label: "Awaiting you", statuses: ["PENDING_CUSTOMER"] },
  { key: "resolved", label: "Resolved", statuses: ["RESOLVED"] },
  { key: "closed", label: "Closed", statuses: ["CLOSED"] },
] as const satisfies ReadonlyArray<{ key: string; label: string; statuses: readonly Status[] | null }>;
type QueueKey = (typeof QUEUES)[number]["key"];
const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
const alertStyle = "rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200";

function inQueue(status: Status, statuses: readonly Status[] | null) {
  return statuses === null || statuses.includes(status);
}

function when(s: string | null): string {
  if (!s) return "—";
  return new Date(s).toLocaleDateString("en-IN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function SupportPage() {
  const { user, access, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "WHITE_LABEL_ADMIN", "SUPER_ADMIN"],
  });
  if (loading || !user) return <PortalLoading label="Loading support…" />;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <TicketWorkspace key={`${user.tenantId}:${user.id}`} businessSupport={user.role === "BUSINESS_ADMIN"}
        canManage={!access || access.permissions.includes(Permissions.SUPPORT_TICKET_MANAGE)} />
    </DashboardShell>
  );
}

function TicketWorkspace({ businessSupport, canManage }: { businessSupport: boolean; canManage: boolean }) {
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [listErr, setListErr] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const latestList = useRef(0);
  const [search, setSearch] = useState("");
  const [queue, setQueue] = useState<QueueKey>("all");
  const [priorityFilter, setPriorityFilter] = useState<Priority | "ALL">("ALL");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailRevision, setDetailRevision] = useState(0);
  const [composing, setComposing] = useState(false);
  const [mobileDetail, setMobileDetail] = useState(false);
  const detailRequest = useRef(0);
  const submitting = useRef(false);
  const subjectInput = useRef<HTMLInputElement | null>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const threadSection = useRef<HTMLElement | null>(null);
  const returnFocus = useRef(false);
  const path = selectedId ? `/api/v1/support-tickets/${encodeURIComponent(selectedId)}` : null;
  const { detail, loadError, stream, rememberScroll } = useSupportThread<TicketDetail>(path, detailRevision, "Unable to open ticket.");

  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // new-ticket form
  const [subject, setSubject] = useState("");
  const [priority, setPriority] = useState<Priority>("MEDIUM");
  const [firstMessage, setFirstMessage] = useState("");
  const [creating, setCreating] = useState(false);

  async function loadTickets(selectFirst = false) {
    const requestId = ++latestList.current;
    const session = captureBrowserSession();
    setListLoading(true);
    try {
      const rows = await api.get<TicketRow[]>("/api/v1/support-tickets", { cache: "no-store" });
      if (!browserSessionIsCurrent(session) || requestId !== latestList.current) return;
      setTickets(rows);
      setListErr(null);
      if (selectFirst && rows.length > 0 && detailRequest.current === 0 && window.matchMedia("(min-width: 1024px)").matches) {
        openTicket(rows[0].id, false);
      }
    } catch (e) {
      if (browserSessionIsCurrent(session) && requestId === latestList.current) {
        setListErr(e instanceof ApiClientError ? e.message : "Unable to load tickets.");
      }
    } finally {
      if (browserSessionIsCurrent(session) && requestId === latestList.current) setListLoading(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reportNumber = businessSupport && canManage ? params.get(numberHealthReportParam) : null;
    const addOnKey = businessSupport && canManage ? params.get(CUSTOMER_ADD_ON_REQUEST_PARAM) : null;
    const resellerPlanId = businessSupport && canManage ? params.get(resellerPlanSupportParam) : null;
    if (addOnKey === "blue-tick" && reportNumber === null) {
      window.location.replace("/dashboard/billing/blue-tick");
      return;
    }
    if (addOnKey !== null && reportNumber === null) {
      void loadTickets();
      const controller = new AbortController();
      const unavailable = "This add-on is unavailable. Check Billing for current options.";
      void api.get<CustomerAddOn[]>(CUSTOMER_ADD_ONS_ENDPOINT, { auth: false, signal: controller.signal })
        .then((addOns) => {
          if (controller.signal.aborted || detailRequest.current !== 0) return;
          const addOn = addOns.find(({ key }) => key === addOnKey);
          if (!addOn) {
            setErr(unavailable);
            return;
          }
          startCompose(
            `Please review my request for ${addOn.name}. Please confirm availability and the total including any applicable GST.`,
            `Add-on request: ${addOn.name}`,
          );
        })
        .catch(() => {
          if (!controller.signal.aborted && detailRequest.current === 0) setErr(unavailable);
        });
      return () => controller.abort();
    }
    if (resellerPlanId !== null && reportNumber === null) {
      void loadTickets();
      const controller = new AbortController();
      const unavailable = "This plan is unavailable for a reseller request. Review the catalog in Billing.";
      void api.get<{ partnerCatalogMode?: "RESELLER"; plans: Array<{ id: string; displayName: string }> }>("/api/v1/billing", {
        signal: controller.signal,
      }).then(({ partnerCatalogMode, plans }) => {
        if (controller.signal.aborted || detailRequest.current !== 0) return;
        const plan = partnerCatalogMode === "RESELLER" ? plans.find(({ id }) => id === resellerPlanId) : null;
        if (!plan) {
          setErr(unavailable);
          return;
        }
        startCompose(
          `I’m interested in ${plan.displayName} for this workspace. Please confirm the total and help me activate or renew the plan.`,
          `Plan request: ${plan.displayName}`.slice(0, 160),
        );
      }).catch(() => {
        if (!controller.signal.aborted && detailRequest.current === 0) setErr(unavailable);
      });
      return () => controller.abort();
    }
    if (reportNumber === null) {
      void loadTickets(true);
      return;
    }

    // Leave existing tickets in the list while resolving the new report draft.
    void loadTickets();
    const unavailable = "This WhatsApp number is unavailable for a support report.";
    if (!isWorkspaceNumberId(reportNumber)) {
      setErr(unavailable);
      return;
    }

    const controller = new AbortController();
    void api.get<Array<{ id: string }>>("/api/v1/whatsapp/numbers", { signal: controller.signal }).then((numbers) => {
      if (controller.signal.aborted || detailRequest.current !== 0) return;
      if (!numbers.some(({ id }) => id === reportNumber)) {
        setErr(unavailable);
        return;
      }
      startCompose(`WhatsApp number reference: ${reportNumber}\n\n`, "WhatsApp number health");
    }).catch(() => {
      if (!controller.signal.aborted && detailRequest.current === 0) setErr(unavailable);
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessSupport, canManage]);

  useEffect(() => {
    if (mobileDetail && composing) subjectInput.current?.focus();
    else if (mobileDetail && selectedId) threadSection.current?.focus();
    else if (!mobileDetail && returnFocus.current) searchInput.current?.focus();
    returnFocus.current = false;
  }, [composing, mobileDetail, selectedId]);

  function openTicket(id: string, reveal = true) {
    ++detailRequest.current;
    setComposing(false);
    setSelectedId(id);
    if (selectedId !== id) setReply("");
    setErr(null);
    setNotice(null);
    setDetailRevision((value) => value + 1);
    if (reveal) setMobileDetail(true);
  }

  async function sendReply(e: FormEvent) {
    e.preventDefault();
    if (!canManage || !path || submitting.current || !reply.trim()) return;
    const session = captureBrowserSession();
    submitting.current = true;
    setSending(true);
    setErr(null);
    setNotice(null);
    try {
      await api.post(`${path}/replies`, { content: reply.trim() });
      if (!browserSessionIsCurrent(session)) return;
      setReply("");
      setNotice("Reply sent.");
      setDetailRevision((value) => value + 1);
      void loadTickets();
    } catch (e) {
      if (browserSessionIsCurrent(session)) setErr(e instanceof ApiClientError ? e.message : "Unable to send reply.");
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  async function createTicket(e: FormEvent) {
    e.preventDefault();
    if (!canManage || submitting.current || !subject.trim() || !firstMessage.trim()) return;
    const session = captureBrowserSession();
    submitting.current = true;
    setCreating(true);
    setErr(null);
    setNotice(null);
    try {
      const t = await api.post<{ id: string }>("/api/v1/support-tickets", {
        subject: subject.trim(),
        initialMessage: firstMessage.trim(),
        priority,
      });
      if (!browserSessionIsCurrent(session)) return;
      setSubject("");
      setFirstMessage("");
      setPriority("MEDIUM");
      await loadTickets();
      if (browserSessionIsCurrent(session)) {
        openTicket(t.id);
        setNotice("Ticket submitted.");
      }
    } catch (e) {
      if (browserSessionIsCurrent(session)) setErr(e instanceof ApiClientError ? e.message : "Unable to create ticket.");
    } finally {
      submitting.current = false;
      setCreating(false);
    }
  }

  function startCompose(question?: string, draftSubject?: string) {
    if (!canManage || submitting.current) return;
    ++detailRequest.current;
    setComposing(true);
    setMobileDetail(true);
    setSelectedId(null);
    setErr(null);
    setNotice(null);
    if (draftSubject) setSubject((current) => current.trim() ? current : draftSubject);
    if (question) setFirstMessage((current) => current.trim() ? current : question);
    if (composing) subjectInput.current?.focus();
  }

  function showTicketList() {
    returnFocus.current = true;
    setMobileDetail(false);
  }

  const contactDisabled = creating || sending;
  const normalizedSearch = search.trim().toLowerCase();
  const matchingTickets = tickets.filter(ticket =>
    (priorityFilter === "ALL" || ticket.priority === priorityFilter) &&
    (ticket.subject.toLowerCase().includes(normalizedSearch) || ticket.id.toLowerCase().includes(normalizedSearch)),
  );
  const selectedQueue = QUEUES.find(item => item.key === queue) ?? QUEUES[0];
  const visibleTickets = matchingTickets.filter(ticket => inQueue(ticket.status, selectedQueue.statuses));
  const filtered = queue !== "all" || priorityFilter !== "ALL" || Boolean(normalizedSearch);

  function clearFilters() {
    setSearch("");
    setQueue("all");
    setPriorityFilter("ALL");
  }

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Support</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">
            {businessSupport
              ? "Find answers with Ask Nexadly, or message your support team and follow its replies here."
              : "Raise a help request and follow the conversation with your provider."}
          </p>
        </div>
        {canManage && <button
          type="button"
          onClick={() => startCompose()}
          disabled={contactDisabled}
          className="nx-workspace-button nx-workspace-button-primary min-h-10 shrink-0"
        >
          <MessageCircle aria-hidden="true" className="h-4 w-4" /> New ticket
        </button>}
      </div>

      {businessSupport && canManage && <SupportGuides onContact={startCompose} contactDisabled={contactDisabled} />}

      {err && !selectedId && !composing && <p role="alert" className={`mb-4 ${alertStyle}`}>{err}</p>}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
        <aside aria-labelledby="support-tickets-heading" aria-busy={listLoading} className={`nx-surface min-w-0 ${mobileDetail ? "hidden lg:block" : ""}`}>
          <div className="space-y-3 border-b border-[var(--nx-border)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="support-tickets-heading" className="text-base font-semibold text-[var(--nx-text)]">Your tickets</h2>
              <button type="button" onClick={() => void loadTickets()} disabled={listLoading || contactDisabled}
                className="nx-workspace-button min-h-10">
                <RefreshCw aria-hidden="true" className={`size-4 ${listLoading ? "motion-safe:animate-spin" : ""}`} />
                {listLoading ? "Refreshing…" : "Refresh tickets"}
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
              <label className="relative block min-w-0">
                <span className="sr-only">Search tickets</span>
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--nx-muted)]" />
                <input ref={searchInput} type="search" value={search} onChange={event => setSearch(event.target.value)}
                  placeholder="Search tickets" className="nx-workspace-field min-h-11 w-full min-w-0 pl-9" />
              </label>
              <select aria-label="Filter tickets by priority" value={priorityFilter} onChange={event => setPriorityFilter(event.target.value as Priority | "ALL")}
                className="nx-workspace-field nx-workspace-select min-h-11 w-full min-w-0">
                <option value="ALL">Any priority</option>
                {PRIORITIES.map(option => <option key={option} value={option}>{option[0]}{option.slice(1).toLowerCase()}</option>)}
              </select>
            </div>
            <div role="group" aria-label="Ticket status" className="flex flex-wrap gap-2">
              {QUEUES.map(item => (
                <button type="button" key={item.key} aria-pressed={queue === item.key} onClick={() => setQueue(item.key)}
                  className={`nx-workspace-button min-h-10 px-3 text-xs ${queue === item.key ? "nx-workspace-button-primary" : ""}`}>
                  {item.label}{(!listLoading || tickets.length > 0) && !listErr && <span className="tabular-nums"> {matchingTickets.filter(ticket => inQueue(ticket.status, item.statuses)).length}</span>}
                </button>
              ))}
            </div>
          </div>
          {listErr && <div role="alert" className={`m-3 flex flex-wrap items-center justify-between gap-2 ${alertStyle}`}>
            <span>{listErr}</span>
            <button type="button" onClick={() => void loadTickets()} disabled={listLoading || contactDisabled}
              className="nx-workspace-button min-h-10">Retry loading tickets</button>
          </div>}
          {listLoading && tickets.length === 0 ? (
            <p role="status" className="px-4 py-6 text-sm text-[var(--nx-muted)]">Loading tickets…</p>
          ) : listErr && tickets.length === 0 ? null : tickets.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <LifeBuoy aria-hidden="true" className="mx-auto h-8 w-8 text-[var(--nx-muted)]" />
              <p className="mt-3 text-sm text-[var(--nx-muted)]">No tickets yet.</p>
              {canManage && <button type="button" onClick={() => startCompose()} disabled={contactDisabled} className="nx-workspace-button mt-3 min-h-10">
                Open your first ticket
              </button>}
            </div>
          ) : visibleTickets.length === 0 ? (
            <div className="space-y-2 p-4 text-sm text-[var(--nx-muted)]">
              <p role="status">No tickets match these filters.</p>
              {filtered && <button type="button" className="nx-workspace-button min-h-10" onClick={clearFilters}>Clear filters</button>}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--nx-border)] lg:max-h-[64vh] lg:overflow-y-auto">
              {visibleTickets.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    onClick={() => openTicket(t.id)}
                    disabled={contactDisabled}
                    aria-current={selectedId === t.id ? "true" : undefined}
                    className={`w-full px-4 py-3 text-left hover:bg-[var(--nx-surface-raised)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-60 ${selectedId === t.id ? "bg-[var(--nx-control-selected)]" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-[var(--nx-text)]">{t.subject}</span>
                      <span className={`flex-none rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[t.status]}`}>
                        {STATUS_LABEL[t.status]}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--nx-muted)]">
                      <span className={`font-medium ${PRIORITY_STYLE[t.priority]}`}>{t.priority.toLowerCase()}</span>
                      <span>·</span>
                      <span>{when(t.lastRepliedAt ?? t.updatedAt)}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section aria-label="Ticket workspace" tabIndex={-1} ref={threadSection}
          className={`nx-surface min-w-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)] ${mobileDetail ? "" : "hidden lg:block"}`}>
          {mobileDetail && <div className="border-b border-[var(--nx-border)] p-3 lg:hidden">
            <button type="button" className="nx-workspace-button min-h-10" onClick={showTicketList} disabled={contactDisabled}>
              <ArrowLeft aria-hidden="true" className="size-4" /> Back to tickets
            </button>
          </div>}
          {((err && (selectedId || composing)) || loadError) && <div role="alert" className={`m-4 flex flex-wrap items-center justify-between gap-2 ${alertStyle}`}>
            <span>{err || loadError}</span>
            {loadError && <button type="button" onClick={() => setDetailRevision((value) => value + 1)} className="nx-workspace-button min-h-10">Retry conversation</button>}
          </div>}
          {notice && <p role="status" className="border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-5 py-3 text-sm text-[var(--nx-text)]">{notice}</p>}

          {composing ? (
            <form onSubmit={createTicket} className="p-5">
              <h2 className="text-base font-semibold text-[var(--nx-text)]">New support ticket</h2>
              {businessSupport && <p className="mt-1 text-sm text-[var(--nx-muted)]">Your support team can reply in this ticket after you submit it.</p>}
              <label className="mt-4 block text-sm font-medium text-[var(--nx-text)]">
                Subject
                <input
                  ref={subjectInput}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required
                  maxLength={160}
                  placeholder="Brief summary of your issue"
                  className="nx-workspace-field mt-2 min-h-10 w-full py-2.5"
                />
              </label>
              <label className="mt-4 block text-sm font-medium text-[var(--nx-text)]">
                Priority
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                  className="nx-workspace-field nx-workspace-select mt-2 min-h-10 w-full"
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="URGENT">Urgent</option>
                </select>
              </label>
              <label className="mt-4 block text-sm font-medium text-[var(--nx-text)]">
                Message
                <textarea
                  value={firstMessage}
                  onChange={(e) => setFirstMessage(e.target.value)}
                  required
                  rows={6}
                  maxLength={5000}
                  placeholder="Describe what you need help with…"
                  className="nx-workspace-field mt-2 min-h-10 w-full py-2.5"
                />
              </label>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={creating}
                  className="nx-workspace-button nx-workspace-button-primary min-h-10"
                >
                  {creating ? "Submitting…" : "Submit ticket"}
                </button>
                <button type="button" disabled={creating} onClick={() => { setComposing(false); showTicketList(); }} className="nx-workspace-button min-h-10">
                  Cancel
                </button>
              </div>
            </form>
          ) : !selectedId ? (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center px-6 py-16 text-center">
              <LifeBuoy className="h-9 w-9 text-[var(--nx-muted)]" />
              <p className="mt-3 text-sm text-[var(--nx-muted)]">{canManage ? "Select a ticket to read the conversation, or open a new one." : "Select a ticket to read the conversation."}</p>
            </div>
          ) : !detail ? (
            !loadError && <p role="status" className="px-5 py-10 text-sm text-[var(--nx-muted)]">Loading conversation…</p>
          ) : (
            <div className="flex h-full flex-col">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--nx-border)] px-5 py-4">
                <div className="min-w-0">
                  <h2 className="[overflow-wrap:anywhere] text-base font-semibold text-[var(--nx-text)]">{detail.subject}</h2>
                  <p className="mt-1 text-xs text-[var(--nx-muted)]">
                    Opened {when(detail.createdAt)} · <span className={`font-medium ${PRIORITY_STYLE[detail.priority]}`}>{detail.priority.toLowerCase()} priority</span>
                  </p>
                  {detail.status !== "CLOSED" && <p className="mt-1 text-xs text-[var(--nx-muted)]">Replies appear automatically while this conversation is open.</p>}
                </div>
                <span className={`flex-none rounded-full border px-2.5 py-1 text-[11px] font-medium ${STATUS_STYLE[detail.status]}`}>
                  {STATUS_LABEL[detail.status]}
                </span>
              </div>

              <div ref={stream} onScroll={rememberScroll} role="log" aria-label="Support conversation" className="max-h-[50vh] flex-1 space-y-4 overflow-y-auto px-5 py-5">
                {detail.messages.map((m) => {
                  const mine = m.senderType === "CUSTOMER";
                  const who = m.senderType === "CUSTOMER" ? "You" : m.senderType === "SYSTEM" ? "System" : "Support";
                  return (
                    <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[85%] rounded-lg px-3.5 py-2.5 text-sm ${mine ? "bg-[#126749] text-white" : "border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-text)]"}`}>
                        <div className={`mb-1 text-[11px] ${mine ? "text-emerald-100" : "text-[var(--nx-muted)]"}`}>
                          {who} · {when(m.createdAt)}
                        </div>
                        <div className="whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed">{m.content}</div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {detail.status === "CLOSED" ? (
                <div className="border-t border-[var(--nx-border)] px-5 py-4 text-sm text-[var(--nx-muted)]">This ticket is closed. Open a new ticket if you need more help.</div>
              ) : canManage ? (
                <form onSubmit={sendReply} className="flex items-end gap-2 border-t border-[var(--nx-border)] px-5 py-4">
                  <textarea
                    aria-label="Write a reply"
                    value={reply}
                    disabled={sending}
                    onChange={(e) => setReply(e.target.value)}
                    rows={2}
                    maxLength={5000}
                    placeholder="Write a reply…"
                    className="nx-workspace-field min-h-11 min-w-0 flex-1 resize-none py-2.5"
                  />
                  <button
                    type="submit"
                    disabled={sending || !reply.trim()}
                    className="nx-workspace-button nx-workspace-button-primary min-h-10 shrink-0"
                  >
                    <Send aria-hidden="true" className="h-4 w-4" /> {sending ? "Sending…" : "Send"}
                  </button>
                </form>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
