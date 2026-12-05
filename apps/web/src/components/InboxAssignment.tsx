"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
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
  const [attempt, setAttempt] = useState(0);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const assignedId = assignee?.id ?? "";
  const selectedId = choice ?? assignedId;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void api.get<{ members: TeamMember[] }>("/api/v1/teams/members", { signal: controller.signal })
      .then(({ members }) => {
        if (!controller.signal.aborted) setMembers(members.filter(({ status }) => status === "ACTIVE"));
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadingError("Could not load team members.");
      });
    return () => controller.abort();
  }, [open, attempt]);

  function retryMembers() {
    setLoadingError(null);
    setMembers(null);
    setAttempt(current => current + 1);
  }

  async function assign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !members || loadingError || selectedId === assignedId || (selectedId && !members.some(member => member.id === selectedId))) return;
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
    <details onToggle={(event) => {
      const expanded = event.currentTarget.open;
      if (expanded) retryMembers();
      setOpen(expanded);
    }} className="group border-b border-[var(--nx-border)] px-4 py-2 text-xs">
      <summary className="nx-home-disclosure justify-between !px-0">Chat assignment<ChevronDown aria-hidden="true" className="nx-home-chevron group-open:rotate-180" /></summary>
      {loadingError ? <div className="space-y-2 pb-3">
        <p role="alert" className="text-[var(--nx-danger-text)]">{loadingError}</p>
        <button type="button" onClick={retryMembers} className="nx-workspace-button min-h-10">Retry</button>
      </div> : members ? (
        <form onSubmit={(event) => void assign(event)} className="mt-3 space-y-2">
          <label className="block space-y-1">
            <span className="font-semibold text-[var(--nx-muted)]">Assigned team member</span>
            <select aria-label="Assigned team member" value={selectedId} onChange={(event) => { setChoice(event.target.value); setSaveError(null); }} disabled={saving} className="nx-workspace-field !min-h-11 w-full truncate">
              <option value="">Unassigned</option>
              {assignee && !members.some(({ id }) => id === assignedId) && <option value={assignedId} disabled>{assignee.name} (current)</option>}
              {members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
            </select>
          </label>
          {members.length === 0 && <p className="text-[var(--nx-muted)]">No active team members are available.</p>}
          {saveError && <p role="alert" className="text-[var(--nx-danger-text)]">{saveError}</p>}
          <button type="submit" disabled={saving || selectedId === assignedId || Boolean(selectedId && !members.some(member => member.id === selectedId))} className="nx-workspace-button min-h-10">
            {saving ? "Saving…" : "Save assignment"}
          </button>
        </form>
      ) : open ? <p role="status" className="mt-3">Loading team members…</p> : null}
    </details>
  );
}
