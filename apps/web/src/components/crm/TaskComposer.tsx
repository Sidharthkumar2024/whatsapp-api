"use client";

// Turn a chat or a deal into work for the right person. The kind of work
// decides who gets it, so whoever raises it need not know.
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiClientError } from "../../lib/api";
import { modalProps } from "../../lib/modalProps";

export interface WorkType { id: string; name: string; teamId: string | null; team: { id: string; name: string } | null; autoAssign: boolean; dueHours: number | null }

export function TaskComposer({ conversationId, leadId, about, onClose, onCreated }: {
  conversationId?: string; leadId?: string; about: string; onClose: () => void; onCreated: (task: { id: string; assigneeName: string | null }) => void;
}) {
  const [types, setTypes] = useState<WorkType[] | null>(null);
  const [workTypeId, setWorkTypeId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState("MEDIUM");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<WorkType[]>("/api/v1/crm/work-types")
      .then((rows) => { setTypes(rows); setWorkTypeId(rows[0]?.id ?? ""); })
      .catch((e) => { setTypes([]); setErr(e instanceof ApiClientError ? e.message : "Unable to load the kinds of work."); });
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setErr(null);
    try {
      onCreated(await api.post("/api/v1/agent-tasks", { title: title.trim(), description: description.trim() || undefined, priority, workTypeId, conversationId, leadId }));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create the task.");
      setBusy(false);
    }
  }
  const type = types?.find((row) => row.id === workTypeId);
  const label = "block text-xs font-semibold text-[var(--nx-muted)]";
  const input = "nx-workspace-field mt-2 min-h-11 w-full rounded-lg";
  return (
    <div {...modalProps("New task", onClose)} className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/40 p-4">
      <form onSubmit={submit} className="w-full max-w-lg rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-2xl">
        <h2 className="text-base font-semibold text-[var(--nx-text)]">New task</h2>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">About {about}</p>
        {err && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className={label}>Kind of work
            <select required value={workTypeId} disabled={!types} onChange={(e) => setWorkTypeId(e.target.value)} className={`${input} nx-workspace-select`}>
              {!types && <option value="">Loading…</option>}
              {types?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </label>
          <label className={label}>Priority
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className={`${input} nx-workspace-select`}><option value="LOW">Low</option><option value="MEDIUM">Medium</option><option value="HIGH">High</option></select>
          </label>
          <label className={`${label} sm:col-span-2`}>What needs doing<input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Payment page shows an error" className={input} /></label>
          <label className={`${label} sm:col-span-2`}>Details<textarea rows={4} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What the customer said, and what they expected" className={input} /></label>
        </div>
        {type && <p className="mt-3 text-sm text-[var(--nx-muted)]">{type.autoAssign ? `Goes to the least busy person in ${type.team?.name ?? "the team"}.` : `Waits in ${type.team?.name ?? "the team"}'s list until someone is named.`}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="nx-workspace-button min-h-10 px-4">Cancel</button>
          <button type="submit" disabled={busy || !title.trim() || !workTypeId} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">{busy ? "Creating…" : "Create task"}</button>
        </div>
      </form>
    </div>
  );
}
