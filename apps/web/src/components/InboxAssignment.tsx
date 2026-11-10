"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api } from "../lib/api";

type Assignee = { id: string; name: string };
type TeamMember = Assignee & { status: string };

export function InboxAssignment({ conversationId, assignee, onSaved }: {
  conversationId: string;
  assignee: Assignee | null;
  onSaved: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [members, setMembers] = useState<Assignee[] | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const assignedId = assignee?.id ?? "";
  const selectedId = choice ?? assignedId;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoadingError(null);
    void api.get<{ members: TeamMember[] }>("/api/v1/teams/members", { signal: controller.signal })
      .then(({ members }) => {
        if (!controller.signal.aborted) setMembers(members.filter(({ status }) => status === "ACTIVE"));
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadingError("Could not load the team. Close and reopen to retry.");
      });
    return () => controller.abort();
  }, [open]);

  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !members || loadingError || selectedId === assignedId) return;
    setSaving(true);
    setSaveError(null);
    try {
      await api.post(`/api/v1/conversations/${conversationId}/assign`, { agentId: selectedId || null });
      await onSaved();
      setChoice(null);
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : "Could not update the assignment.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)} className="border-b border-[#e9edef] p-4 text-xs dark:border-[#2a3942]">
      <summary className="cursor-pointer font-semibold">Chat assignment</summary>
      {loadingError ? <p role="alert" className="mt-3 text-red-600 dark:text-red-300">{loadingError}</p> : members ? (
        <form onSubmit={(event) => void assign(event)} className="mt-3 space-y-2">
          <label className="block space-y-1">
            <span>Assigned team member</span>
            <select value={selectedId} onChange={(event) => setChoice(event.target.value)} disabled={saving} className="w-full rounded-md border border-[#e9edef] bg-transparent p-2 dark:border-[#2a3942]">
              <option value="">Unassigned</option>
              {assignee && !members.some(({ id }) => id === assignedId) && <option value={assignedId} disabled>{assignee.name} (current)</option>}
              {members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
            </select>
          </label>
          {saveError && <p role="alert" className="text-red-600 dark:text-red-300">{saveError}</p>}
          <button type="submit" disabled={saving || selectedId === assignedId} className="rounded-md border border-[#e9edef] px-3 py-1.5 font-medium disabled:opacity-50 dark:border-[#2a3942]">
            {saving ? "Saving…" : "Save assignment"}
          </button>
        </form>
      ) : open ? <p role="status" className="mt-3">Loading team members…</p> : null}
    </details>
  );
}
