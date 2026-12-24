"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";

interface Label {
  id: string;
  name: string;
  color: string;
  description: string | null;
  parentId: string | null;
  usageCount: number;
}

const endpoint = "/api/v1/labels";
const swatches = ["#64748b", "#ef4444", "#f59e0b", "#10b981", "#3b82f6", "#8b5cf6", "#ec4899"];
const empty = { name: "", color: "#64748b", description: "", parentId: "" };
const button = "nx-workspace-button min-h-10";
const primary = button + " nx-workspace-button-primary";
const labelClass = "grid min-w-0 gap-1 text-sm font-medium text-[var(--nx-text)]";
const field = "nx-workspace-field min-h-11 w-full min-w-0 font-normal";

export default function LabelsSettingsPage() {
  const { user, access, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  if (loading || !user) return <PortalLoading />;
  const canManage = RolePermissions[user.role].includes(Permissions.TEAM_MANAGE) && (!access || access.permissions.includes(Permissions.TEAM_MANAGE));
  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Labels</h1>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">Group related chat labels under an optional parent label.</p>
        {canManage && <Link href="/settings/automation#automatic-labels" className="nx-workspace-button mt-3 min-h-10">Set up automatic labels</Link>}
      </header>
      {canManage
        ? <LabelsWorkspace key={user.tenantId + ":" + user.id} showBoard={features?.crm !== false} />
        : <p role="status" className="nx-surface p-4 text-sm text-[var(--nx-muted)]">Your role cannot manage workspace labels.</p>}
    </DashboardShell>
  );
}

function LabelsWorkspace({ showBoard }: { showBoard: boolean }) {
  const [session] = useState(captureBrowserSession);
  const [items, setItems] = useState<Label[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(() => new URLSearchParams(window.location.search).get("new") === "1");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(() => ({ ...empty, parentId: new URLSearchParams(window.location.search).get("parent") ?? "" }));
  const operationLock = useRef(false);
  const sequence = useRef(0);
  const nameInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const request = ++sequence.current;
    try {
      const labels = await api.get<Label[]>(endpoint, { signal });
      if (request === sequence.current && !signal?.aborted && browserSessionIsCurrent(session)) setItems(labels);
    } catch (err) {
      if (request === sequence.current && !signal?.aborted && browserSessionIsCurrent(session)) {
        setError(err instanceof ApiClientError ? err.message : "Unable to load labels.");
      }
    }
  }, [session]);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    if (showForm) nameInput.current?.focus();
  }, [showForm, editingId]);

  const labels = items ?? [];
  const parentCandidates = labels.filter(item => !item.parentId && item.id !== editingId);
  const childrenOf = new Map<string, Label[]>();
  for (const item of labels) {
    if (!item.parentId) continue;
    const children = childrenOf.get(item.parentId) ?? [];
    children.push(item);
    childrenOf.set(item.parentId, children);
  }
  const roots = labels.filter(item => !item.parentId);
  const editingHasChildren = editingId !== null && childrenOf.has(editingId);
  const unavailableParent = !!form.parentId && !parentCandidates.some(label => label.id === form.parentId);

  function openForm(item?: Label, parentId = "") {
    setError(null);
    setNotice(null);
    setEditingId(item?.id ?? null);
    setForm(item
      ? { name: item.name, color: item.color, description: item.description ?? "", parentId: item.parentId ?? "" }
      : { ...empty, parentId });
    setShowForm(true);
  }

  function close() {
    setShowForm(false);
    setEditingId(null);
    setForm(empty);
    const url = new URL(window.location.href);
    if (url.searchParams.has("new")) {
      url.searchParams.delete("new");
      url.searchParams.delete("parent");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
  }

  async function mutate(request: () => Promise<unknown>, onSuccess: () => void, fallback: string) {
    if (operationLock.current || !browserSessionIsCurrent(session)) return;
    operationLock.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await request();
      if (!browserSessionIsCurrent(session)) return;
      onSuccess();
      await refresh();
    } catch (err) {
      if (browserSessionIsCurrent(session)) setError(err instanceof ApiClientError ? err.message : fallback);
    } finally {
      operationLock.current = false;
      if (browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (unavailableParent) return setError("Choose an available parent label or no parent.");
    const description = form.description.trim() || undefined;
    const content = { name: form.name.trim(), color: form.color.trim(), parentId: form.parentId || null };
    void mutate(
      () => editingId
        ? api.patch(endpoint + "/" + encodeURIComponent(editingId), { ...content, description: description ?? null })
        : api.post(endpoint, { ...content, description }),
      () => { close(); setNotice("Label saved."); },
      "Unable to save the label.",
    );
  }

  function remove(item: Label) {
    const confirmation = childrenOf.has(item.id)
      ? "Delete this label? Its sublabels become top-level labels, and chats keep their current tags."
      : "Delete this label? Chats keep their current tags.";
    if (!window.confirm(confirmation)) return;
    void mutate(() => api.delete(endpoint + "/" + encodeURIComponent(item.id)), () => {
      if (editingId === item.id) close();
      setNotice("Label deleted.");
    }, "Unable to delete the label.");
  }

  function renderLabel(item: Label, child = false) {
    return (
      <li key={item.id} className={"flex min-w-0 flex-wrap items-start justify-between gap-3 px-3 py-3 " +
        (child ? "border-l-2 border-[var(--nx-control-selected-border)] pl-5" : "")}>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-[var(--nx-text)]">
            <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} aria-hidden="true" />
            <span className="break-all">{item.name}</span>
          </p>
          {item.description && <p className="mt-1 break-words text-xs text-[var(--nx-muted)]">{item.description}</p>}
          <p className="mt-1 text-xs text-[var(--nx-muted)]">{item.usageCount} {item.usageCount === 1 ? "chat" : "chats"}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!child && <button type="button" disabled={busy} onClick={() => openForm(undefined, item.id)} className={button}
            aria-label={"Add sublabel under " + item.name}>Add sublabel</button>}
          <button type="button" disabled={busy} onClick={() => openForm(item)} className={button} aria-label={"Edit " + item.name}>Edit</button>
          <button type="button" disabled={busy} onClick={() => remove(item)} className={button + " nx-action-danger"} aria-label={"Delete " + item.name}>Delete</button>
        </div>
      </li>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {!showForm && <button type="button" onClick={() => openForm()} disabled={busy} className={primary}><Plus size={16} aria-hidden="true" /> Add label</button>}
        {showBoard && <Link href="/kanban" className={button}>Chats by label</Link>}
        <Link href="/settings/automation" className={button}>Inbox rules</Link>
      </div>
      {error && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--nx-border)] p-3 text-sm text-[var(--nx-text)]">
        <p>{error}</p>
        <button type="button" disabled={busy} className={button} onClick={() => { setError(null); void refresh(); }}>Refresh labels</button>
      </div>}
      {notice && <p role="status" className="text-sm text-[var(--nx-muted)]">{notice}</p>}
      {showForm && <form aria-label={editingId ? "Edit label" : "New label"} onSubmit={save}
        className="nx-surface max-w-xl space-y-4 rounded-xl border border-[var(--nx-border)] p-4 sm:p-5">
        <h2 className="font-semibold text-[var(--nx-text)]">{editingId ? "Edit label" : "New label"}</h2>
        <label className={labelClass}>Label name
          <input ref={nameInput} required maxLength={40} disabled={busy} value={form.name} className={field}
            onChange={event => setForm(current => ({ ...current, name: event.target.value }))} />
        </label>
        <label className={labelClass}>Parent label
          <select disabled={busy || editingHasChildren || items === null} className={field + " nx-workspace-select"} value={form.parentId}
            onChange={event => setForm(current => ({ ...current, parentId: event.target.value }))}>
            <option value="">No parent</option>
            {unavailableParent && <option value={form.parentId} disabled>{items ? "Parent unavailable" : "Loading parent…"}</option>}
            {parentCandidates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {editingHasChildren && <p className="text-xs text-[var(--nx-muted)]">Move this label’s sublabels before assigning it a parent.</p>}
        <fieldset>
          <legend className="text-sm font-medium text-[var(--nx-text)]">Color</legend>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {swatches.map(color => <button type="button" key={color} disabled={busy} onClick={() => setForm(current => ({ ...current, color }))}
              aria-label={color} aria-pressed={form.color === color} className="size-10 rounded-lg border-2 border-[var(--nx-border)] aria-pressed:border-[var(--nx-text)]"
              style={{ backgroundColor: color }} />)}
            <input aria-label="Custom label color" maxLength={9} disabled={busy} value={form.color}
              onChange={event => setForm(current => ({ ...current, color: event.target.value }))} className="nx-workspace-field min-h-11 w-28 font-mono" />
          </div>
        </fieldset>
        <label className={labelClass}>Description
          <input maxLength={200} disabled={busy} value={form.description} onChange={event => setForm(current => ({ ...current, description: event.target.value }))} className={field} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={busy || (!!form.parentId && items === null)} className={primary}>{busy ? "Saving…" : editingId ? "Save changes" : "Create label"}</button>
          <button type="button" onClick={close} disabled={busy} className={button}>Cancel</button>
        </div>
      </form>}
      <section className="nx-surface rounded-xl border border-[var(--nx-border)] p-3" aria-labelledby="workspace-labels-heading">
        <h2 id="workspace-labels-heading" className="px-3 py-2 font-semibold text-[var(--nx-text)]">Workspace labels</h2>
        {!items && !error && <p role="status" className="px-3 py-2 text-sm text-[var(--nx-muted)]">Loading labels…</p>}
        {items?.length === 0 && <p className="px-3 py-2 text-sm text-[var(--nx-muted)]">No labels yet.</p>}
        <div className="space-y-2">
          {roots.map(root => <ul key={root.id} aria-label={root.name + " label group"} className="divide-y divide-[var(--nx-border)] rounded-lg border border-[var(--nx-border)]">
            {renderLabel(root)}
            {childrenOf.get(root.id)?.map(item => renderLabel(item, true))}
          </ul>)}
        </div>
      </section>
    </div>
  );
}
