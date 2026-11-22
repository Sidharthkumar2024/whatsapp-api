"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { LifeBuoy, Mail, MessageCircle, Send } from "lucide-react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { PLATFORM_SUPPORT_EMAIL } from "../../../src/lib/brand";
import { isPlatformSessionOrigin } from "../../../src/lib/platformOrigins";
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
  _count: { messages: number };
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

function when(s: string | null): string {
  if (!s) return "—";
  return new Date(s).toLocaleDateString("en-IN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function SupportPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "WHITE_LABEL_ADMIN", "SUPER_ADMIN"],
  });
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [listErr, setListErr] = useState<string | null>(null);
  const [listLoading, setListLoading] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailRevision, setDetailRevision] = useState(0);
  const [composing, setComposing] = useState(false);
  const detailRequest = useRef(0);
  const subjectInput = useRef<HTMLInputElement | null>(null);
  const path = user && selectedId ? `/api/v1/support-tickets/${encodeURIComponent(selectedId)}` : null;
  const { detail, loadError, stream, rememberScroll } = useSupportThread<TicketDetail>(path, detailRevision, "Unable to open ticket.");

  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // new-ticket form
  const [subject, setSubject] = useState("");
  const [priority, setPriority] = useState<Priority>("MEDIUM");
  const [firstMessage, setFirstMessage] = useState("");
  const [creating, setCreating] = useState(false);

  async function loadTickets(selectFirst = false) {
    setListLoading(true);
    try {
      const rows = await api.get<TicketRow[]>("/api/v1/support-tickets");
      setTickets(rows);
      setListErr(null);
      if (selectFirst && rows.length > 0 && detailRequest.current === 0) void openTicket(rows[0].id);
    } catch (e) {
      setListErr(e instanceof ApiClientError ? e.message : "Unable to load tickets.");
    } finally {
      setListLoading(false);
    }
  }

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const businessAdmin = user.role === "BUSINESS_ADMIN";
    const reportNumber = businessAdmin ? params.get(numberHealthReportParam) : null;
    const addOnKey = businessAdmin ? params.get(CUSTOMER_ADD_ON_REQUEST_PARAM) : null;
    const resellerPlanId = businessAdmin ? params.get(resellerPlanSupportParam) : null;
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
  }, [user]);

  useEffect(() => {
    if (composing) subjectInput.current?.focus();
  }, [composing]);

  function openTicket(id: string) {
    ++detailRequest.current;
    setComposing(false);
    setSelectedId(id);
    if (selectedId !== id) setReply("");
    setErr(null);
    setDetailRevision((value) => value + 1);
  }

  async function sendReply(e: FormEvent) {
    e.preventDefault();
    if (!path || sending || !reply.trim()) return;
    setSending(true);
    setErr(null);
    try {
      await api.post(`${path}/replies`, { content: reply.trim() });
      setReply("");
      setDetailRevision((value) => value + 1);
      void loadTickets();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to send reply.");
    } finally {
      setSending(false);
    }
  }

  async function createTicket(e: FormEvent) {
    e.preventDefault();
    if (creating || !subject.trim() || !firstMessage.trim()) return;
    setCreating(true);
    setErr(null);
    try {
      const t = await api.post<{ id: string }>("/api/v1/support-tickets", {
        subject: subject.trim(),
        initialMessage: firstMessage.trim(),
        priority,
      });
      setSubject("");
      setFirstMessage("");
      setPriority("MEDIUM");
      await loadTickets();
      openTicket(t.id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create ticket.");
    } finally {
      setCreating(false);
    }
  }

  function startCompose(question?: string, draftSubject?: string) {
    if (creating || sending) return;
    ++detailRequest.current;
    setComposing(true);
    setSelectedId(null);
    setErr(null);
    if (draftSubject) setSubject((current) => current.trim() ? current : draftSubject);
    if (question) setFirstMessage((current) => current.trim() ? current : question);
    if (composing) subjectInput.current?.focus();
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading...</div>;
  }

  const businessSupport = user.role === "BUSINESS_ADMIN";
  const contactDisabled = creating || sending;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Support</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">
            {businessSupport
              ? "Find answers with Ask Nexa Flow, or message your support team and follow its replies here."
              : "Raise a help request and follow the conversation with your provider."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {businessSupport && isPlatformSessionOrigin() && (
            <a href={`mailto:${PLATFORM_SUPPORT_EMAIL}`} className="nx-workspace-button min-h-11">
              <Mail aria-hidden="true" className="h-4 w-4" /> Email Nexadly support
            </a>
          )}
          <button
            type="button"
            onClick={() => startCompose()}
            disabled={contactDisabled}
            className="nx-workspace-button nx-workspace-button-primary min-h-11 shrink-0"
          >
            <MessageCircle aria-hidden="true" className="h-4 w-4" /> {businessSupport ? "Talk to a person" : "New ticket"}
          </button>
        </div>
      </div>

      {businessSupport && <SupportGuides onContact={startCompose} contactDisabled={contactDisabled} />}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(16rem,22rem)_minmax(0,1fr)]">
        {/* Ticket list */}
        <aside aria-labelledby="support-tickets-heading" className="nx-surface min-w-0">
          <h2 id="support-tickets-heading" className="border-b border-[var(--nx-border)] px-4 py-3 text-sm font-semibold text-[var(--nx-text)]">
            Your tickets {tickets.length > 0 && <span className="text-[var(--nx-muted)]">· {tickets.length}</span>}
          </h2>
          {listErr && <div role="alert" className="m-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-200">{listErr}</div>}
          {listLoading ? (
            <div className="px-4 py-6 text-sm text-[var(--nx-muted)]">Loading…</div>
          ) : tickets.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <LifeBuoy className="mx-auto h-8 w-8 text-[var(--nx-muted)]" />
              <p className="mt-3 text-sm text-[var(--nx-muted)]">No tickets yet.</p>
              <button type="button" onClick={() => startCompose()} disabled={contactDisabled} className="nx-workspace-button mt-3 min-h-11">
                Open your first ticket →
              </button>
            </div>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-[var(--nx-border)] overflow-y-auto">
              {tickets.map((t) => (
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
                      <span>{t._count.messages} msg</span>
                      <span>·</span>
                      <span>{when(t.lastRepliedAt ?? t.updatedAt)}</span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        {/* Detail / compose */}
        <section className="nx-surface min-w-0">
          {(err || loadError) && <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            <span>{err || loadError}</span>
            {loadError && <button type="button" onClick={() => setDetailRevision((value) => value + 1)} className="nx-workspace-button min-h-11">Retry conversation</button>}
          </div>}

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
                  className="nx-workspace-field mt-2 min-h-11 w-full py-2.5"
                />
              </label>
              <label className="mt-4 block text-sm font-medium text-[var(--nx-text)]">
                Priority
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                  className="nx-workspace-field nx-workspace-select mt-2 min-h-11 w-full"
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
                  className="nx-workspace-field mt-2 min-h-11 w-full py-2.5"
                />
              </label>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={creating}
                  className="nx-workspace-button nx-workspace-button-primary min-h-11"
                >
                  {creating ? "Submitting…" : "Submit ticket"}
                </button>
                <button type="button" disabled={creating} onClick={() => setComposing(false)} className="nx-workspace-button min-h-11">
                  Cancel
                </button>
              </div>
            </form>
          ) : !selectedId ? (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center px-6 py-16 text-center">
              <LifeBuoy className="h-9 w-9 text-[var(--nx-muted)]" />
              <p className="mt-3 text-sm text-[var(--nx-muted)]">Select a ticket to read the conversation, or open a new one.</p>
            </div>
          ) : !detail ? (
            !loadError && <div className="px-5 py-10 text-sm text-[var(--nx-muted)]">Loading conversation…</div>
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
              ) : (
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
                    className="nx-workspace-button nx-workspace-button-primary min-h-11 shrink-0"
                  >
                    <Send className="h-4 w-4" /> {sending ? "Sending…" : "Send"}
                  </button>
                </form>
              )}
            </div>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}
