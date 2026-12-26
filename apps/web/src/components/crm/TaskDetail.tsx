"use client";

// One team task with its notes. Everyone on the task can write here.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { api, ApiClientError } from "../../lib/api";
import { modalProps } from "../../lib/modalProps";

export interface TeamTask {
  id: string; title: string; description: string | null; assigneeId: string | null; assigneeName: string | null;
  status: "TODO" | "IN_PROGRESS" | "DONE"; priority: "LOW" | "MEDIUM" | "HIGH"; dueAt: string | null; workTypeId: string | null; workTypeName: string | null;
  contactId: string | null; contactName: string | null; conversationId: string | null; leadId: string | null; createdByName: string | null; createdAt: string;
}
interface Full extends TeamTask { comments: Array<{ id: string; body: string; authorName: string | null; createdAt: string }> }
const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function TaskDetail({ id, members, canManage, onClose, onChanged }: {
  id: string; members: Array<{ id: string; name: string }>; canManage: boolean; onClose: () => void; onChanged: () => void;
}) {
  const [task, setTask] = useState<Full | null>(null);
  const [comment, setComment] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setTask(await api.get<Full>(`/api/v1/agent-tasks/${encodeURIComponent(id)}`)); }
    catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to load the task."); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true); setErr(null);
    try { await action(); await load(); onChanged(); return true; }
    catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to save this change."); return false; }
    finally { setBusy(false); }
  }
  async function addComment(event: FormEvent) {
    event.preventDefault();
    if (await run(() => api.post(`/api/v1/agent-tasks/${id}/comments`, { body: comment.trim() }))) setComment("");
  }
  const select = "nx-workspace-field nx-workspace-select mt-2 min-h-11 w-full rounded-lg";
  const label = "block text-xs font-semibold text-[var(--nx-muted)]";
  return (
    <div {...modalProps("Task", onClose)} className="fixed inset-0 z-50 !m-0 flex justify-end bg-slate-950/40">
      <div className="flex h-full w-full max-w-lg flex-col border-s border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-[var(--nx-border)] p-4">
          <h2 className="min-w-0 break-words text-base font-semibold text-[var(--nx-text)]">{task?.title ?? "Task"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="nx-workspace-button size-10 shrink-0 px-0"><X size={16} aria-hidden="true" /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
          {!task ? !err && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading task…</p> : (
            <>
              {task.description && <p className="whitespace-pre-wrap break-words text-sm text-[var(--nx-text)]">{task.description}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={label}>Status
                  <select value={task.status} disabled={busy} onChange={(e) => void run(() => api.patch(`/api/v1/agent-tasks/${id}/status`, { status: e.target.value }))} className={select}>
                    <option value="TODO">To do</option><option value="IN_PROGRESS">In progress</option><option value="DONE">Done</option>
                  </select>
                </label>
                {canManage ? (
                  <label className={label}>Person
                    <select value={task.assigneeId ?? ""} disabled={busy} onChange={(e) => void run(() => api.patch(`/api/v1/agent-tasks/${id}`, { assigneeId: e.target.value || null }))} className={select}>
                      <option value="">Nobody yet</option>
                      {task.assigneeId && !members.some((m) => m.id === task.assigneeId) && <option value={task.assigneeId}>{task.assigneeName || "Team member"}</option>}
                      {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  </label>
                ) : <p className={label}>Person<span className="mt-2 block min-h-11 py-3 text-sm font-normal text-[var(--nx-text)]">{task.assigneeName ?? "Nobody yet"}</span></p>}
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {[["Kind of work", task.workTypeName], ["Due", task.dueAt ? time(task.dueAt) : null], ["Customer", task.contactName], ["Raised by", task.createdByName ?? "Automation"]].map(([name, value]) => (
                  <div key={name} className="min-w-0"><dt className="text-xs text-[var(--nx-muted)]">{name}</dt><dd className="break-words text-[var(--nx-text)]">{value || "—"}</dd></div>
                ))}
              </dl>
              <div className="flex flex-wrap gap-2">
                {task.conversationId && task.contactId && <a href={`/dashboard/inbox?contact=${task.contactId}`} className="nx-workspace-button min-h-10">Open chat</a>}
                {task.leadId && <Link href={`/deals/${task.leadId}`} className="nx-workspace-button min-h-10">Open deal</Link>}
              </div>
              <section aria-labelledby="task-notes">
                <h3 id="task-notes" className="text-sm font-semibold text-[var(--nx-text)]">Notes</h3>
                {task.comments.length === 0 && <p className="mt-2 text-sm text-[var(--nx-muted)]">No notes yet.</p>}
                <ol className="mt-3 space-y-3">
                  {task.comments.map((row) => (
                    <li key={row.id} className="rounded-xl bg-[var(--nx-surface-raised)] p-3 text-sm">
                      <p className="whitespace-pre-wrap break-words text-[var(--nx-text)]">{row.body}</p>
                      <p className="mt-1 text-xs text-[var(--nx-muted)]">{row.authorName ?? "Former member"} · {time(row.createdAt)}</p>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          )}
        </div>
        {task && (
          <form onSubmit={addComment} className="flex gap-2 border-t border-[var(--nx-border)] p-4">
            <input value={comment} maxLength={2000} onChange={(e) => setComment(e.target.value)} aria-label="Add a note" placeholder="Add a note" className="nx-workspace-field min-h-11 min-w-0 flex-1" />
            <button type="submit" disabled={busy || !comment.trim()} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4">Add</button>
          </form>
        )}
      </div>
    </div>
  );
}
