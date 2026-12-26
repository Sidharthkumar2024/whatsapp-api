"use client";

// One deal, with everything the team needs beside it: the WhatsApp chat (reply
// inside the 24-hour window), notes and stage changes, calls, follow-ups, the
// person, their company and their other deals.

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Check, MessageSquare, Pencil, Phone, Plus, Send } from "lucide-react";
import { CrmShell } from "../../../src/components/crm/CrmShell";
import { TaskComposer } from "../../../src/components/crm/TaskComposer";
import type { TeamTask } from "../../../src/components/crm/TaskDetail";
import { FollowUpComposer } from "../../../src/components/FollowUpComposer";
import { DealPanel, describeActivity, type DealDetails } from "../../../src/components/pipeline/DealPanel";
import { LOST_REASONS, inr, shortDate, type DealField, type Member, type Pipeline } from "../../../src/components/pipeline/types";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { paise, QUOTATION_STATUS, type QuotationStatus } from "../../../src/lib/quotation";
import { phoneLabel } from "../../../src/lib/contactIdentity";
import { modalProps } from "../../../src/lib/modalProps";
import { replyWindowOpen } from "../../../src/lib/replyWindow";

interface ChatMessage { id: string; direction: "INBOUND" | "OUTBOUND"; status: string; content: string; mediaType: string | null; createdAt: string }
interface DealContext {
  conversation: { id: string; channel: string; lastInboundAt: string | null; messages: ChatMessage[] } | null;
  calls: Array<{ id: string; direction: string; status: string; durationSeconds: number; aiSummary: string | null; startedAt: string | null; createdAt: string }>;
  tasks: Array<{ id: string; title: string; status: "PENDING" | "DONE"; dueAt: string; assignee: { id: string; name: string } | null }>;
  otherDeals: Array<{ id: string; title: string; value: number | null; stage: { name: string; color: string } | null }>;
}

const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const CHAT_REFRESH_MS = 20_000;

export default function DealPage() {
  const id = useParams<{ id: string }>()?.id ?? "";
  const router = useRouter();
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] });
  const [deal, setDeal] = useState<DealDetails | null>(null);
  const [context, setContext] = useState<DealContext | null>(null);
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [fields, setFields] = useState<DealField[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [addingTask, setAddingTask] = useState(false);
  const [addingWork, setAddingWork] = useState(false);
  const [work, setWork] = useState<TeamTask[]>([]);
  const [quotes, setQuotes] = useState<Array<{ id: string; number: string; status: QuotationStatus; totalPaise: number }>>([]);
  const [lostFor, setLostFor] = useState<string | null>(null);
  const [lostReason, setLostReason] = useState("");
  const [note, setNote] = useState("");
  const [reply, setReply] = useState("");
  const thread = useRef<HTMLOListElement>(null);
  const signedIn = Boolean(user);
  const canManage = user?.role === "BUSINESS_ADMIN" || user?.role === "TEAM_LEAD";

  const loadDeal = useCallback(async () => {
    try { setDeal(await api.get<DealDetails>(`/api/v1/deals/${id}`)); }
    catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to load the deal."); }
  }, [id]);
  const loadContext = useCallback(async () => {
    try { setContext(await api.get<DealContext>(`/api/v1/deals/${id}/context`)); }
    catch { setContext((current) => current ?? { conversation: null, calls: [], tasks: [], otherDeals: [] }); }
  }, [id]);

  const loadWork = useCallback(async () => {
    const [tasks, quotations] = await Promise.all([
      api.get<TeamTask[]>(`/api/v1/agent-tasks?leadId=${encodeURIComponent(id)}`).catch(() => []),
      api.get<{ items: typeof quotes }>(`/api/v1/quotations?leadId=${encodeURIComponent(id)}`).then((r) => r.items).catch(() => []),
    ]);
    setWork(tasks); setQuotes(quotations);
  }, [id]);

  useEffect(() => {
    if (!signedIn) return;
    setErr(null);
    void loadWork();
    void loadDeal();
    void loadContext();
    const timer = setInterval(() => { if (!document.hidden) void loadContext(); }, CHAT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [signedIn, loadDeal, loadContext, loadWork]);
  useEffect(() => {
    if (!signedIn) return;
    api.get<Pipeline[]>("/api/v1/pipelines").then(setPipelines).catch(() => setPipelines([]));
    api.get<DealField[]>("/api/v1/pipelines/deal-fields").then(setFields).catch(() => setFields([]));
    if (canManage) api.get<{ members: Member[] }>("/api/v1/teams/members").then((r) => setMembers(r.members)).catch(() => setMembers([]));
  }, [signedIn, canManage]);

  const lastMessageId = context?.conversation?.messages.at(-1)?.id;
  useEffect(() => { if (thread.current) thread.current.scrollTop = thread.current.scrollHeight; }, [lastMessageId]);

  async function run(action: () => Promise<unknown>, failure: string) {
    setBusy(true); setErr(null);
    try { await action(); return true; }
    catch (e) { setErr(e instanceof ApiClientError ? e.message : failure); return false; }
    finally { setBusy(false); }
  }
  const stages = pipelines.find((p) => p.stages.some((s) => s.id === deal?.stageId))?.stages ?? [];
  function move(stageId: string, reason?: string) {
    if (stages.find((s) => s.id === stageId)?.kind === "LOST" && !reason) { setLostReason(""); setLostFor(stageId); return; }
    void run(async () => {
      await api.post(`/api/v1/deals/${id}/move`, { stageId, ...(reason ? { lostReason: reason } : {}) });
      setLostFor(null); await loadDeal();
    }, "Unable to move the deal.");
  }
  function addNote(event: FormEvent) {
    event.preventDefault();
    void run(async () => { await api.post(`/api/v1/deals/${id}/notes`, { note: note.trim() }); setNote(""); await loadDeal(); }, "Unable to add the note.");
  }
  function sendReply(event: FormEvent) {
    event.preventDefault();
    const conversation = context?.conversation;
    if (!conversation || !reply.trim() || busy) return;
    void run(async () => { await api.post(`/api/v1/conversations/${conversation.id}/messages`, { body: reply.trim() }); setReply(""); await loadContext(); }, "Unable to send the reply.");
  }
  const completeTask = (taskId: string) => void run(async () => { await api.post(`/api/v1/follow-up-tasks/${taskId}/complete`, {}); await loadContext(); }, "Unable to finish this follow-up.");

  if (loading || !user) return <PortalLoading />;
  const card = "nx-surface min-w-0 p-4";
  const heading = "text-sm font-semibold text-[var(--nx-text)]";
  const muted = "text-xs text-[var(--nx-muted)]";
  const conversation = context?.conversation ?? null;
  const inboxHref = deal ? `/dashboard/inbox?contact=${deal.contact.id}` : "/dashboard/inbox";
  const canReply = conversation && replyWindowOpen(conversation.channel, conversation.lastInboundAt);

  return (
    <CrmShell user={user} features={features} signOut={signOut}>
      <Link href="/pipelines" className="mb-3 inline-flex min-h-10 items-center gap-2 text-sm font-medium text-[var(--nx-muted)]"><ArrowLeft size={16} aria-hidden="true" /> Sales pipeline</Link>
      {err && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {!deal ? !err && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading deal…</p> : (
        <>
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-semibold tracking-tight text-[var(--nx-text)]">{deal.title}</h1>
              <p className="mt-1 text-sm text-[var(--nx-muted)]">
                <span className="font-semibold tabular-nums text-[var(--nx-text)]">{inr(deal.value)}</span> · {deal.contact.name}
                {deal.company && <> · <Link href={`/companies/${deal.company.id}`} className="underline underline-offset-2">{deal.company.name}</Link></>}
              </p>
            </div>
            <button type="button" onClick={() => setEditing(true)} className="nx-workspace-button min-h-10"><Pencil size={16} aria-hidden="true" /> Edit deal</button>
          </div>
          {stages.length > 0 && (
            <div role="group" aria-label="Deal stage" className="mb-5 flex gap-2 overflow-x-auto pb-1">
              {stages.map((stage) => {
                const current = stage.id === deal.stageId;
                return (
                  <button key={stage.id} type="button" disabled={busy || current} aria-current={current ? "step" : undefined} onClick={() => move(stage.id)}
                    className={`inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm ${current ? "border-[var(--nx-text)] bg-[var(--nx-text)] font-semibold text-[var(--nx-surface)]" : "border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]"}`}>
                    <span aria-hidden="true" className="size-2 rounded-full" style={{ background: stage.color }} />{stage.name}
                  </button>
                );
              })}
            </div>
          )}
          {deal.lostReason && <p className="mb-4 text-sm text-red-700">Lost: {deal.lostReason}</p>}

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <div className="grid min-w-0 gap-5">
              <section aria-labelledby="deal-chat" className={card}>
                <div className="flex items-center justify-between gap-3">
                  <h2 id="deal-chat" className={heading}>Chat</h2>
                  <a href={inboxHref} className="nx-workspace-button min-h-10"><MessageSquare size={16} aria-hidden="true" /> Open in inbox</a>
                </div>
                {!context ? <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading chat…</p> : !conversation ? (
                  <p className="mt-3 text-sm text-[var(--nx-muted)]">No chat with {deal.contact.name} that you can open.</p>
                ) : (
                  <>
                    <ol ref={thread} aria-label={`Latest messages with ${deal.contact.name}`} tabIndex={0} className="mt-3 flex max-h-96 flex-col gap-2 overflow-y-auto rounded-xl bg-[var(--nx-surface-raised)] p-3">
                      {conversation.messages.length === 0 && <li className="text-sm text-[var(--nx-muted)]">No messages yet.</li>}
                      {conversation.messages.map((message) => {
                        const mine = message.direction === "OUTBOUND";
                        return (
                          <li key={message.id} className={`max-w-[85%] rounded-xl border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)] ${mine ? "self-end bg-[var(--nx-brand-soft)]" : "self-start bg-[var(--nx-surface)]"}`}>
                            <span className="sr-only">{mine ? "Team: " : `${deal.contact.name}: `}</span>
                            <p className="whitespace-pre-wrap break-words">{message.content || (message.mediaType ? `Sent a ${message.mediaType}` : "Message")}</p>
                            <p className={`mt-1 ${muted}`}>{time(message.createdAt)}{message.status === "FAILED" ? " · not sent" : ""}</p>
                          </li>
                        );
                      })}
                    </ol>
                    {canReply ? (
                      <form onSubmit={sendReply} className="mt-3 flex items-end gap-2">
                        <label className="min-w-0 flex-1"><span className="sr-only">Reply to {deal.contact.name}</span>
                          <textarea rows={1} value={reply} maxLength={4000} onChange={(e) => setReply(e.target.value)} placeholder="Write a reply" className="nx-workspace-field block min-h-11 w-full resize-y" />
                        </label>
                        <button type="submit" disabled={busy || !reply.trim()} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4"><Send size={16} aria-hidden="true" /> Send</button>
                      </form>
                    ) : <p className="mt-3 text-sm text-[var(--nx-muted)]">The 24-hour WhatsApp reply window is closed. Open the inbox to send an approved template.</p>}
                  </>
                )}
              </section>

              <section aria-labelledby="deal-timeline" className={card}>
                <h2 id="deal-timeline" className={heading}>Notes and activity</h2>
                <form onSubmit={addNote} className="mt-3 flex gap-2">
                  <input value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} aria-label="Note" placeholder="Add a note for the team" className="nx-workspace-field min-h-11 min-w-0 flex-1" />
                  <button type="submit" disabled={busy || !note.trim()} className="nx-workspace-button min-h-11 px-4">Add</button>
                </form>
                <ol className="mt-4 space-y-3 border-s border-[var(--nx-border)] ps-4">
                  {deal.activities.map((activity) => (
                    <li key={activity.id} className="text-sm">
                      <p className="whitespace-pre-wrap break-words text-[var(--nx-text)]">{describeActivity(activity, deal)}</p>
                      <p className={muted}>{time(activity.createdAt)} · {activity.actorType === "user" ? (activity.actorUserId && deal.userNames[activity.actorUserId]) || "Team" : activity.actorType === "api" ? "API" : "Automation"}</p>
                    </li>
                  ))}
                </ol>
              </section>
            </div>

            <div className="grid min-w-0 gap-5">
              <section aria-labelledby="deal-tasks" className={card}>
                <div className="flex items-center justify-between gap-3">
                  <h2 id="deal-tasks" className={heading}>Follow-ups</h2>
                  <button type="button" onClick={() => setAddingTask(true)} className="nx-workspace-button min-h-10"><Plus size={16} aria-hidden="true" /> Add</button>
                </div>
                {context && context.tasks.length === 0 && <p className="mt-2 text-sm text-[var(--nx-muted)]">Nothing planned. Add the next step so nobody forgets it.</p>}
                <ul className="mt-2 divide-y divide-[var(--nx-border)]">
                  {context?.tasks.map((task) => {
                    const done = task.status === "DONE";
                    const late = !done && new Date(task.dueAt) < new Date();
                    return (
                      <li key={task.id} className="flex min-h-14 items-center gap-3 py-2">
                        <button type="button" disabled={busy || done} onClick={() => completeTask(task.id)} aria-label={done ? `${task.title} is done` : `Mark ${task.title} done`}
                          className={`grid size-10 shrink-0 place-items-center rounded-full border border-[var(--nx-border)] ${done ? "bg-emerald-600 text-white" : "text-transparent hover:text-[var(--nx-muted)]"}`}><Check size={18} aria-hidden="true" /></button>
                        <span className="min-w-0">
                          <span className={`block break-words text-sm ${done ? "text-[var(--nx-muted)] line-through" : "font-medium text-[var(--nx-text)]"}`}>{task.title}</span>
                          <span className={late ? "text-xs font-semibold text-red-700" : muted}>{late ? "Overdue · " : ""}{time(task.dueAt)}{task.assignee ? ` · ${task.assignee.name}` : ""}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>

              <section aria-labelledby="deal-quotes" className={card}>
                <div className="flex items-center justify-between gap-3">
                  <h2 id="deal-quotes" className={heading}>Quotations</h2>
                  <Link href={`/quotations/new?deal=${id}`} className="nx-workspace-button min-h-10"><Plus size={16} aria-hidden="true" /> New</Link>
                </div>
                {quotes.length === 0 && <p className="mt-2 text-sm text-[var(--nx-muted)]">No quotation for this deal yet.</p>}
                <ul className="mt-2 divide-y divide-[var(--nx-border)]">
                  {quotes.map((quote) => (
                    <li key={quote.id}><Link href={`/quotations/${quote.id}`} className="flex min-h-12 items-center justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0"><span className="block font-medium text-[var(--nx-text)]">{quote.number}</span><span className={muted}>{QUOTATION_STATUS[quote.status].label}</span></span>
                      <span className="shrink-0 tabular-nums text-[var(--nx-text)]">{paise(quote.totalPaise)}</span>
                    </Link></li>
                  ))}
                </ul>
              </section>

              <section aria-labelledby="deal-work" className={card}>
                <div className="flex items-center justify-between gap-3">
                  <h2 id="deal-work" className={heading}>Team tasks</h2>
                  <button type="button" onClick={() => setAddingWork(true)} className="nx-workspace-button min-h-10"><Plus size={16} aria-hidden="true" /> Add</button>
                </div>
                {work.length === 0 && <p className="mt-2 text-sm text-[var(--nx-muted)]">Need help from someone else? Give them a task here.</p>}
                <ul className="mt-2 divide-y divide-[var(--nx-border)]">
                  {work.map((task) => (
                    <li key={task.id}><Link href={`/agent-tasks?task=${task.id}`} className="block py-2.5 text-sm">
                      <span className="block break-words font-medium text-[var(--nx-text)]">{task.title}</span>
                      <span className={muted}>{task.status === "DONE" ? "Done" : task.status === "IN_PROGRESS" ? "In progress" : "To do"} · {task.assigneeName ?? "Nobody yet"}</span>
                    </Link></li>
                  ))}
                </ul>
              </section>

              <section aria-labelledby="deal-details" className={card}>
                <h2 id="deal-details" className={heading}>Details</h2>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  {([
                    ["Person", deal.contact.name], ["Phone", phoneLabel(deal.contact.phoneNumber)], ["Company", deal.company?.name],
                    ["Owner", deal.assignee?.name], ["Expected close", shortDate(deal.expectedCloseAt)], ["Tags", deal.dealTags.join(", ")],
                    ...fields.map((f): [string, string] => {
                      const value = deal.dealFields?.[f.key];
                      return [f.label, value == null ? "" : f.type === "DATE" ? shortDate(String(value)) : String(value)];
                    }),
                  ] as Array<[string, string | undefined]>).map(([label, value]) => (
                    <div key={label} className="min-w-0"><dt className={muted}>{label}</dt><dd className="break-words text-[var(--nx-text)]">{value || "—"}</dd></div>
                  ))}
                  {deal.description && <div className="col-span-2"><dt className={muted}>Notes</dt><dd className="whitespace-pre-wrap break-words text-[var(--nx-text)]">{deal.description}</dd></div>}
                </dl>
              </section>

              {context && context.calls.length > 0 && (
                <section aria-labelledby="deal-calls" className={card}>
                  <h2 id="deal-calls" className={heading}>Calls</h2>
                  <ul className="mt-2 divide-y divide-[var(--nx-border)]">
                    {context.calls.map((call) => (
                      <li key={call.id} className="flex gap-3 py-2.5 text-sm">
                        <Phone size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--nx-muted)]" />
                        <span className="min-w-0">
                          <span className="block text-[var(--nx-text)]">{call.direction === "INBOUND" ? "Incoming" : "Outgoing"} · {call.status.toLowerCase().replaceAll("_", " ")}{call.durationSeconds ? ` · ${Math.floor(call.durationSeconds / 60)}m ${call.durationSeconds % 60}s` : ""}</span>
                          <span className={muted}>{time(call.startedAt ?? call.createdAt)}</span>
                          {call.aiSummary && <span className="mt-1 block break-words text-[var(--nx-muted)]">{call.aiSummary}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {context && context.otherDeals.length > 0 && (
                <section aria-labelledby="deal-others" className={card}>
                  <h2 id="deal-others" className={heading}>Other deals with {deal.contact.name}</h2>
                  <ul className="mt-2 divide-y divide-[var(--nx-border)]">
                    {context.otherDeals.map((other) => (
                      <li key={other.id}><Link href={`/deals/${other.id}`} className="flex min-h-12 items-center justify-between gap-3 py-2 text-sm">
                        <span className="min-w-0 break-words font-medium text-[var(--nx-text)]">{other.title}</span>
                        <span className={`shrink-0 text-end ${muted}`}>{other.stage?.name} · {inr(other.value)}</span>
                      </Link></li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>

          {lostFor && (
            <div {...modalProps("Why was it lost?", () => setLostFor(null))} className="fixed inset-0 z-50 grid place-items-center bg-slate-950/40 p-4">
              <form onSubmit={(e) => { e.preventDefault(); move(lostFor, lostReason.trim()); }} className="w-full max-w-md rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-2xl">
                <h2 className="text-base font-semibold text-[var(--nx-text)]">Why was it lost?</h2>
                <div className="mt-3 flex flex-wrap gap-2">{LOST_REASONS.map((reason) => <button key={reason} type="button" aria-pressed={lostReason === reason} onClick={() => setLostReason(reason)} className="nx-filter-chip">{reason}</button>)}</div>
                <input value={lostReason} maxLength={200} onChange={(e) => setLostReason(e.target.value)} aria-label="Reason" placeholder="Reason" className="nx-workspace-field mt-3 min-h-11 w-full" />
                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" onClick={() => setLostFor(null)} className="nx-workspace-button min-h-10 px-4">Cancel</button>
                  <button type="submit" disabled={busy || !lostReason.trim()} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">Mark lost</button>
                </div>
              </form>
            </div>
          )}
          {editing && <DealPanel dealId={id} pipelines={pipelines} fields={fields} members={members} canAssign={canManage} fullPageLink={false}
            onClose={() => setEditing(false)} onChanged={() => { void loadDeal(); void loadContext(); }} onDeleted={() => router.push("/pipelines")} />}
          {addingWork && <TaskComposer leadId={id} about={deal.title} onClose={() => setAddingWork(false)} onCreated={() => { setAddingWork(false); void loadWork(); }} />}
          {addingTask && <FollowUpComposer leadId={id} contextLabel={deal.title} userRole={user.role} userName={user.name}
            onClose={() => setAddingTask(false)} onCreated={() => { setAddingTask(false); void loadContext(); }} />}
        </>
      )}
    </CrmShell>
  );
}
