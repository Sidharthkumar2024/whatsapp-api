"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { LifeBuoy, MessageCircle, Send } from "lucide-react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { CUSTOMER_ADD_ON_REQUEST_PARAM, CUSTOMER_ADD_ONS_ENDPOINT, type CustomerAddOn } from "../../../src/lib/customerAddOns";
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
  NEW: "bg-blue-50 text-blue-700 border-blue-200",
  OPEN: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PENDING_CUSTOMER: "bg-amber-50 text-amber-700 border-amber-200",
  RESOLVED: "bg-slate-100 text-slate-600 border-slate-200",
  CLOSED: "bg-slate-100 text-slate-500 border-slate-200",
};
const PRIORITY_STYLE: Record<Priority, string> = {
  LOW: "text-slate-500",
  MEDIUM: "text-blue-600",
  HIGH: "text-amber-600",
  URGENT: "text-red-600",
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
    if (!subject.trim() || !firstMessage.trim()) return;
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
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  const businessSupport = user.role === "BUSINESS_ADMIN";
  const contactDisabled = creating || sending;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Support</h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">
            {businessSupport
              ? "Find answers with Ask Nexa Flow, or message your support team and follow its replies here."
              : "Raise a help request and follow the conversation with your provider."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => startCompose()}
          disabled={contactDisabled}
          className="inline-flex min-h-11 flex-none items-center gap-2 rounded-lg bg-[#34571b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#274313] disabled:opacity-50"
        >
          <MessageCircle aria-hidden="true" className="h-4 w-4" /> {businessSupport ? "Talk to a person" : "New ticket"}
        </button>
      </div>

      {businessSupport && <SupportGuides onContact={startCompose} contactDisabled={contactDisabled} />}

      <div className="grid gap-5 lg:grid-cols-[340px,1fr]">
        {/* Ticket list */}
        <aside className="rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Your tickets {tickets.length > 0 && <span className="text-slate-400">· {tickets.length}</span>}
          </div>
          {listErr && <div className="m-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{listErr}</div>}
          {listLoading ? (
            <div className="px-4 py-6 text-sm text-slate-400">Loading…</div>
          ) : tickets.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <LifeBuoy className="mx-auto h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm text-slate-500">No tickets yet.</p>
              <button type="button" onClick={() => startCompose()} disabled={contactDisabled} className="mt-3 text-sm font-semibold text-emerald-700 hover:text-emerald-800 disabled:opacity-50">
                Open your first ticket →
              </button>
            </div>
          ) : (
            <ul className="max-h-[70vh] divide-y divide-slate-50 overflow-y-auto">
              {tickets.map((t) => (
                <li key={t.id}>
                  <button
                    onClick={() => openTicket(t.id)}
                    disabled={contactDisabled}
                    aria-current={selectedId === t.id ? "true" : undefined}
                    className={`w-full px-4 py-3 text-left hover:bg-slate-50 disabled:opacity-60 ${selectedId === t.id ? "bg-slate-50" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-slate-800">{t.subject}</span>
                      <span className={`flex-none rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[t.status]}`}>
                        {STATUS_LABEL[t.status]}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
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
        <section className="rounded-lg border border-slate-200 bg-white shadow-sm">
          {(err || loadError) && <div role="alert" className="m-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            <span>{err || loadError}</span>
            {loadError && <button type="button" onClick={() => setDetailRevision((value) => value + 1)} className="font-semibold underline">Retry conversation</button>}
          </div>}

          {composing ? (
            <form onSubmit={createTicket} className="p-5">
              <h2 className="text-base font-semibold text-slate-950">New support ticket</h2>
              {businessSupport && <p className="mt-1 text-sm text-slate-600">Your support team can reply in this ticket after you submit it.</p>}
              <label className="mt-4 block text-sm font-medium text-slate-700">
                Subject
                <input
                  ref={subjectInput}
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  required
                  maxLength={160}
                  placeholder="Brief summary of your issue"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-400"
                />
              </label>
              <label className="mt-4 block text-sm font-medium text-slate-700">
                Priority
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-400"
                >
                  <option value="LOW">Low</option>
                  <option value="MEDIUM">Medium</option>
                  <option value="HIGH">High</option>
                  <option value="URGENT">Urgent</option>
                </select>
              </label>
              <label className="mt-4 block text-sm font-medium text-slate-700">
                Message
                <textarea
                  value={firstMessage}
                  onChange={(e) => setFirstMessage(e.target.value)}
                  required
                  rows={6}
                  maxLength={5000}
                  placeholder="Describe what you need help with…"
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-400"
                />
              </label>
              <div className="mt-4 flex gap-2">
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {creating ? "Submitting…" : "Submit ticket"}
                </button>
                <button type="button" onClick={() => setComposing(false)} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                  Cancel
                </button>
              </div>
            </form>
          ) : !selectedId ? (
            <div className="flex h-full min-h-[320px] flex-col items-center justify-center px-6 py-16 text-center">
              <LifeBuoy className="h-9 w-9 text-slate-300" />
              <p className="mt-3 text-sm text-slate-500">Select a ticket to read the conversation, or open a new one.</p>
            </div>
          ) : !detail ? (
            !loadError && <div className="px-5 py-10 text-sm text-slate-400">Loading conversation…</div>
          ) : (
            <div className="flex h-full flex-col">
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-950">{detail.subject}</h2>
                  <p className="mt-1 text-xs text-slate-400">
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
                      <div className={`max-w-[80%] rounded-lg px-3.5 py-2.5 text-sm ${mine ? "bg-emerald-600 text-white" : "border border-slate-200 bg-slate-50 text-slate-800"}`}>
                        <div className={`mb-1 text-[11px] ${mine ? "text-emerald-100" : "text-slate-400"}`}>
                          {who} · {when(m.createdAt)}
                        </div>
                        <div className="whitespace-pre-wrap leading-relaxed">{m.content}</div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {detail.status === "CLOSED" ? (
                <div className="border-t border-slate-100 px-5 py-4 text-sm text-slate-400">This ticket is closed. Open a new ticket if you need more help.</div>
              ) : (
                <form onSubmit={sendReply} className="flex items-end gap-2 border-t border-slate-100 px-5 py-4">
                  <textarea
                    aria-label="Write a reply"
                    value={reply}
                    disabled={sending}
                    onChange={(e) => setReply(e.target.value)}
                    rows={2}
                    maxLength={5000}
                    placeholder="Write a reply…"
                    className="flex-1 resize-none rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-400"
                  />
                  <button
                    type="submit"
                    disabled={sending || !reply.trim()}
                    className="inline-flex flex-none items-center gap-2 rounded-md bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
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
