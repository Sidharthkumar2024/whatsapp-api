"use client";

// Settings → Automation. When an event fires and all conditions match, run the
// actions through the workspace's inbound WhatsApp automation runner.

import { FormEvent, useEffect, useRef, useState } from "react";
import type { WorkType } from "../../../src/components/crm/TaskComposer";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { FlaskConical, Pencil, Plus, Power, Tag, Trash2, X } from "lucide-react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";

type ActionType =
  | "ASSIGN_AGENT"
  | "ASSIGN_TEAM"
  | "ADD_LABEL"
  | "REMOVE_LABEL"
  | "SEND_MESSAGE"
  | "ADD_PRIVATE_NOTE"
  | "RESOLVE"
  | "SNOOZE"
  | "REOPEN"
  | "CREATE_TASK";
type Operator =
  | "EQUALS"
  | "NOT_EQUALS"
  | "CONTAINS"
  | "NOT_CONTAINS"
  | "IS_PRESENT"
  | "IS_NOT_PRESENT"
  | "GREATER_THAN"
  | "LESS_THAN";

interface Condition {
  field: string;
  operator: Operator;
  value: string;
}
interface Action {
  type: ActionType;
  value: string;
}
interface Rule {
  id: string;
  name: string;
  description: string | null;
  eventType: string;
  conditions: Condition[];
  actions: Action[];
  active: boolean;
}

interface LabelPreset {
  key: string;
  label: string;
  color: string;
  description: string;
  keywords: string[];
  ruleNames: string[];
}

const EVENTS = [
  "CONVERSATION_CREATED",
  "CONVERSATION_UPDATED",
  "MESSAGE_CREATED",
  "CONVERSATION_OPENED",
  "CONVERSATION_RESOLVED",
];
const OPERATORS: Operator[] = [
  "EQUALS",
  "NOT_EQUALS",
  "CONTAINS",
  "NOT_CONTAINS",
  "IS_PRESENT",
  "IS_NOT_PRESENT",
  "GREATER_THAN",
  "LESS_THAN",
];
const ACTION_TYPES: ActionType[] = [
  "ASSIGN_AGENT",
  "ASSIGN_TEAM",
  "ADD_LABEL",
  "REMOVE_LABEL",
  "SEND_MESSAGE",
  "ADD_PRIVATE_NOTE",
  "RESOLVE",
  "SNOOZE",
  "REOPEN",
  "CREATE_TASK",
];
const VALUELESS_OPS: Operator[] = ["IS_PRESENT", "IS_NOT_PRESENT"];
const VALUELESS_ACTIONS: ActionType[] = ["RESOLVE", "REOPEN"];

function humanize(t: string): string {
  return t
    .toLowerCase()
    .split("_")
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

const EMPTY = {
  name: "",
  description: "",
  eventType: "CONVERSATION_CREATED",
  conditions: [] as Condition[],
  actions: [{ type: "ASSIGN_TEAM" as ActionType, value: "" }] as Action[],
  active: true,
};

export default function AutomationPage() {
  const { user, access, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [workTypes, setWorkTypes] = useState<WorkType[]>([]);
  const [items, setItems] = useState<Rule[]>([]);
  const [labelPresets, setLabelPresets] = useState<LabelPreset[]>([]);
  const [presetsUnavailable, setPresetsUnavailable] = useState(false);
  const [presetBusy, setPresetBusy] = useState<string | null>(null);
  const [presetFeedback, setPresetFeedback] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const ruleDialog = useRef<HTMLDialogElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const [deleting, setDeleting] = useState<Rule | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const canManageRules = Boolean(user && RolePermissions[user.role].includes(Permissions.TEAM_MANAGE) &&
    (!access || access.permissions.includes(Permissions.TEAM_MANAGE)));

  async function refresh() {
    try {
      setErr(null);
      const [rules, presets] = await Promise.allSettled([
        api.get<Rule[]>("/api/v1/automation-rules"),
        api.get<LabelPreset[]>("/api/v1/automation-rules/label-presets"),
        api.get<WorkType[]>("/api/v1/crm/work-types").then(setWorkTypes).catch(() => undefined),
      ]);
      if (rules.status === "rejected") throw rules.reason;
      setItems(rules.value);
      setLabelPresets(presets.status === "fulfilled" ? presets.value : []);
      setPresetsUnavailable(presets.status === "rejected");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load rules.");
    }
  }

  useEffect(() => {
    if (!canManageRules) return;
    void refresh();
    if (new URLSearchParams(window.location.search).get("new") === "1") setShowForm(true);
  }, [canManageRules]);

  async function addLabelPreset(preset: LabelPreset) {
    setErr(null);
    setPresetFeedback(null);
    setPresetBusy(preset.key);
    try {
      const result = await api.post<{ createdRules: number; rules: Array<{ active: boolean }> }>(
        `/api/v1/automation-rules/label-presets/${encodeURIComponent(preset.key)}`, {},
      );
      setPresetFeedback(result.createdRules
        ? `${preset.label} is ready for future incoming WhatsApp messages. You can edit or pause its rules below.`
        : `Existing ${preset.label} rules were kept. ${result.rules.some((rule) => !rule.active) ? "A rule is paused; use its switch below to enable it." : "No duplicate rules were added."}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to add automatic labels.");
    } finally {
      setPresetBusy(null);
    }
  }

  useEffect(() => {
    const dialog = ruleDialog.current;
    if (showForm && dialog && !dialog.open) {
      dialog.showModal();
      nameInput.current?.focus();
    } else if (!showForm && dialog?.open) dialog.close();
  }, [showForm]);

  useEffect(() => {
    const dialog = deleteDialog.current;
    if (deleting && dialog && !dialog.open) dialog.showModal();
    else if (!deleting && dialog?.open) dialog.close();
  }, [deleting]);

  function reset() {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY);
  }

  function startEdit(r: Rule) {
    setEditingId(r.id);
    setForm({
      name: r.name,
      description: r.description ?? "",
      eventType: r.eventType,
      conditions: r.conditions,
      actions: r.actions.length ? r.actions : EMPTY.actions,
      active: r.active,
    });
    setShowForm(true);
  }

  // condition + action row helpers
  function setCond(i: number, patch: Partial<Condition>) {
    setForm((f) => ({ ...f, conditions: f.conditions.map((c, idx) => (idx === i ? { ...c, ...patch } : c)) }));
  }
  function addCond() {
    setForm((f) => ({ ...f, conditions: [...f.conditions, { field: "", operator: "EQUALS", value: "" }] }));
  }
  function removeCond(i: number) {
    setForm((f) => ({ ...f, conditions: f.conditions.filter((_, idx) => idx !== i) }));
  }
  function setAct(i: number, patch: Partial<Action>) {
    setForm((f) => ({ ...f, actions: f.actions.map((a, idx) => (idx === i ? { ...a, ...patch } : a)) }));
  }
  function addAct() {
    setForm((f) => ({ ...f, actions: [...f.actions, { type: "SEND_MESSAGE", value: "" }] }));
  }
  function removeAct(i: number) {
    setForm((f) => ({ ...f, actions: f.actions.filter((_, idx) => idx !== i) }));
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const conditions = form.conditions
        .filter((c) => c.field.trim())
        .map((c) => ({
          field: c.field.trim(),
          operator: c.operator,
          value: VALUELESS_OPS.includes(c.operator) ? "" : c.value.trim(),
        }));
      const actions = form.actions.map((a) => ({
        type: a.type,
        value: VALUELESS_ACTIONS.includes(a.type) ? "" : a.value.trim(),
      }));
      const payload = {
        name: form.name,
        description: form.description || undefined,
        eventType: form.eventType,
        conditions,
        actions,
        active: form.active,
      };
      if (editingId) {
        await api.patch(`/api/v1/automation-rules/${editingId}`, payload);
      } else {
        await api.post("/api/v1/automation-rules", payload);
      }
      reset();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the rule.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(r: Rule) {
    try {
      await api.patch(`/api/v1/automation-rules/${r.id}`, { active: !r.active });
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update the rule.");
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      await api.delete(`/api/v1/automation-rules/${id}`);
      setDeleting(null);
      await refresh();
    } catch (e) {
      setDeleteError(e instanceof ApiClientError ? e.message : "Unable to delete the rule.");
    } finally {
      setBusy(false);
    }
  }

  async function testAgainst(r: Rule) {
    const conversationId = prompt(`Dry-run "${r.name}" against which conversation ID?`)?.trim();
    if (!conversationId) return;
    try {
      const res = await api.post<{
        matched: boolean;
        applied: Action[];
        messaging: Action[];
        notes: Action[];
        snooze: Action[];
        skipped: Action[];
      }>(`/api/v1/automation-rules/${r.id}/test`, { conversationId, apply: false });
      if (!res.matched) {
        alert("Conditions did not match this conversation — no actions would run.");
        return;
      }
      const applied =
        res.applied.map((a) => humanize(a.type) + (a.value ? `: ${a.value}` : "")).join(", ") || "none";
      const sends = res.messaging.map((a) => a.value).filter(Boolean);
      const notes = res.notes.map((a) => a.value).filter(Boolean);
      const snoozeHrs = res.snooze.map((a) => a.value).filter(Boolean);
      const skipped = res.skipped.map((a) => humanize(a.type)).join(", ");
      alert(
        `Matched.\nWould apply: ${applied}.` +
          (sends.length ? `\nWould send ${sends.length} message(s): ${sends.join(" | ")}.` : "") +
          (notes.length ? `\nWould add ${notes.length} private note(s).` : "") +
          (snoozeHrs.length ? `\nWould snooze ${snoozeHrs[snoozeHrs.length - 1]}h.` : "") +
          (skipped ? `\nDeferred: ${skipped}.` : ""),
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to test the rule.");
    }
  }

  if (loading || !user) return <PortalLoading />;
  if (!canManageRules) return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Inbox rules</h1>
      <p className="mt-2 text-sm text-slate-600">Your role cannot manage Inbox rules.</p>
    </DashboardShell>
  );

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Inbox rules</h1>
          <p className="max-w-2xl text-sm text-[var(--nx-muted)]">
            Run actions automatically when an event fires and your conditions match.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { setErr(null); setShowForm(true); }}
          className="nx-workspace-button nx-workspace-button-primary min-h-10"
        >
          <Plus aria-hidden="true" size={16} /> New rule
        </button>
      </header>

      {labelPresets.length > 0 && (
        <section id="automatic-labels" aria-labelledby="automatic-labels-heading" className="mb-6 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
          <h2 id="automatic-labels-heading" className="flex items-center gap-2 text-base font-semibold text-[var(--nx-text)]"><Tag aria-hidden="true" size={17} /> Automatic labels</h2>
          <p className="mt-1 max-w-3xl text-sm text-[var(--nx-muted)]">Organize new enquiries, pricing questions, orders and support requests as messages arrive. These editable rules label chats; they do not send replies or change existing conversations.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {labelPresets.map((preset) => {
              const saved = items.filter((rule) => preset.ruleNames.includes(rule.name));
              return (
                <article key={preset.key} className="flex flex-col rounded-xl border border-[var(--nx-border)] p-3">
                  <h3 className="text-sm font-semibold text-[var(--nx-text)]">{preset.label}</h3>
                  <p className="mt-1 flex-1 text-xs leading-5 text-[var(--nx-muted)]">{preset.description}</p>
                  <p className="mt-2 text-xs text-[var(--nx-muted)]">{saved.length ? `${saved.filter((rule) => rule.active).length} of ${preset.ruleNames.length} rules enabled` : "Not installed"}</p>
                  <button type="button" disabled={presetBusy !== null} aria-busy={presetBusy === preset.key} onClick={() => void addLabelPreset(preset)} className="nx-workspace-button mt-2 min-h-10 justify-center text-sm">
                    {presetBusy === preset.key ? "Adding…" : saved.length === preset.ruleNames.length ? "Verify preset" : "Add auto-label"}
                  </button>
                </article>
              );
            })}
          </div>
          {presetFeedback && <p role="status" className="mt-3 text-sm text-[var(--nx-text)]">{presetFeedback}</p>}
        </section>
      )}
      {presetsUnavailable && <p role="status" className="mb-4 text-sm text-[var(--nx-muted)]">Automatic label presets are temporarily unavailable. Your saved Inbox rules remain available below.</p>}

      {err && !showForm && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      <dialog ref={ruleDialog} aria-labelledby="rule-dialog-title" onCancel={event => { event.preventDefault(); if (!busy) reset(); }}
        className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-3xl overflow-y-auto border-l border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55 sm:p-6">
        <form onSubmit={submit} className="flex min-h-full flex-col gap-6">
          <header className="flex items-center justify-between gap-3 border-b border-[var(--nx-border)] pb-4">
            <h2 id="rule-dialog-title" className="text-lg font-semibold">{editingId ? "Edit rule" : "New rule"}</h2>
            <button type="button" disabled={busy} onClick={reset} aria-label="Close rule editor" className="nx-workspace-button size-11 rounded-xl px-0"><X size={16} aria-hidden="true" /></button>
          </header>
          {err && <p role="alert" className="nx-action-danger text-sm">{err}</p>}
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label htmlFor="inbox-rule-name" className="mb-2 block text-sm font-medium text-[var(--nx-text)]">Name</label>
              <input
                id="inbox-rule-name"
                ref={nameInput}
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Auto-assign new chats"
                className="nx-workspace-field min-h-10 w-full min-w-0 rounded-xl"
              />
            </div>
            <div>
              <label htmlFor="inbox-rule-event" className="mb-2 block text-sm font-medium text-[var(--nx-text)]">When (event)</label>
              <select
                id="inbox-rule-event"
                value={form.eventType}
                onChange={(e) => setForm((f) => ({ ...f, eventType: e.target.value }))}
                className="nx-workspace-field nx-workspace-select min-h-10 w-full min-w-0 rounded-xl"
              >
                {EVENTS.map((ev) => (
                  <option key={ev} value={ev}>
                    {humanize(ev)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="inbox-rule-description" className="mb-2 block text-sm font-medium text-[var(--nx-text)]">Description</label>
            <input
              id="inbox-rule-description"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Optional"
              className="nx-workspace-field min-h-10 w-full min-w-0 rounded-xl"
            />
          </div>

          {/* conditions */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-sm font-medium text-[var(--nx-text)]">Conditions (all must match)</label>
              <button type="button" onClick={addCond} className="nx-workspace-button nx-action-positive min-h-10 rounded-xl">
                + Add condition
              </button>
            </div>
            {form.conditions.length === 0 && (
              <p className="text-xs text-[var(--nx-muted)]">No conditions — runs on every {humanize(form.eventType).toLowerCase()}.</p>
            )}
            <div className="space-y-2">
              {form.conditions.map((c, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-center">
                  <input
                    value={c.field}
                    onChange={(e) => setCond(i, { field: e.target.value })}
                    placeholder="Field (e.g. priority)"
                    className="nx-workspace-field min-h-10 w-full min-w-0 rounded-xl"
                  />
                  <select
                    value={c.operator}
                    onChange={(e) => setCond(i, { operator: e.target.value as Operator })}
                    className="nx-workspace-field nx-workspace-select min-h-10 w-full min-w-0 rounded-xl"
                  >
                    {OPERATORS.map((o) => (
                      <option key={o} value={o}>
                        {humanize(o)}
                      </option>
                    ))}
                  </select>
                  {!VALUELESS_OPS.includes(c.operator) && (
                    <input
                      value={c.value}
                      onChange={(e) => setCond(i, { value: e.target.value })}
                      placeholder="Value"
                      className="nx-workspace-field min-h-10 w-full min-w-0 rounded-xl"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => removeCond(i)}
                    className="nx-workspace-button nx-action-danger min-h-10 shrink-0 rounded-xl"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* actions */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-sm font-medium text-[var(--nx-text)]">Then run</label>
              <button type="button" onClick={addAct} className="nx-workspace-button nx-action-positive min-h-10 rounded-xl">
                + Add action
              </button>
            </div>
            <div className="space-y-2">
              {form.actions.map((a, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-center">
                  <span className="w-5 text-right text-xs text-[var(--nx-muted)]">{i + 1}.</span>
                  <select
                    value={a.type}
                    onChange={(e) => setAct(i, { type: e.target.value as ActionType, ...((e.target.value === "CREATE_TASK") !== (a.type === "CREATE_TASK") ? { value: "" } : {}) })}
                    className="nx-workspace-field nx-workspace-select min-h-10 w-full min-w-0 rounded-xl"
                  >
                    {ACTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {humanize(t)}
                      </option>
                    ))}
                  </select>
                  {a.type === "CREATE_TASK" ? (
                    <select
                      required
                      aria-label="Kind of work"
                      value={a.value}
                      onChange={(e) => setAct(i, { value: e.target.value })}
                      className="nx-workspace-field nx-workspace-select min-h-10 w-full min-w-0 rounded-xl"
                    >
                      <option value="">Choose the kind of work</option>
                      {workTypes.map((row) => <option key={row.id} value={row.id}>{row.name}{row.team ? ` · ${row.team.name}` : ""}</option>)}
                    </select>
                  ) : !VALUELESS_ACTIONS.includes(a.type) && (
                    <input
                      value={a.value}
                      onChange={(e) => setAct(i, { value: e.target.value })}
                      placeholder="Value"
                      className="nx-workspace-field min-h-10 w-full min-w-0 rounded-xl"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => removeAct(i)}
                    disabled={form.actions.length === 1}
                    className="nx-workspace-button nx-action-danger min-h-10 shrink-0 rounded-xl disabled:opacity-40"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <label className="flex min-h-10 items-center gap-3 text-sm font-medium text-[var(--nx-text)]">
            <input
              type="checkbox"
              className="size-6 shrink-0 accent-emerald-700"
              checked={form.active}
              onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
            />
            Active
          </label>

          <footer className="mt-auto flex justify-end gap-2 border-t border-[var(--nx-border)] pt-4">
          <button type="button" disabled={busy} onClick={reset} className="nx-workspace-button min-h-10 rounded-xl">Cancel</button>
          <button
            type="submit"
            disabled={busy}
            className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl"
          >
            {busy ? "Saving…" : editingId ? "Update rule" : "Create rule"}
          </button>
          </footer>
        </form>
      </dialog>
      <dialog ref={deleteDialog} aria-labelledby="delete-rule-title" onCancel={event => { event.preventDefault(); if (!busy) setDeleting(null); }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55">
        <h2 id="delete-rule-title" className="text-lg font-semibold">Delete rule?</h2>
        <p className="mt-2 break-words text-sm text-[var(--nx-muted)]">{deleting?.name}</p>
        {deleteError && <p role="alert" className="nx-action-danger mt-2 text-sm">{deleteError}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={() => setDeleting(null)} className="nx-workspace-button rounded-xl">Cancel</button>
          <button type="button" disabled={busy} onClick={() => { if (deleting) void remove(deleting.id); }} className="nx-workspace-button nx-action-danger rounded-xl"><Trash2 size={14} aria-hidden="true" /> Delete rule</button>
        </div>
      </dialog>

      <div className="space-y-3">
        {items.map((r) => (
          <div key={r.id} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-medium text-[var(--nx-text)]">{r.name}</h3>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${
                      r.active ? "bg-emerald-100 text-emerald-700" : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"
                    }`}
                  >
                    {r.active ? "Active" : "Off"}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-[var(--nx-muted)]">
                  When <span className="font-medium">{humanize(r.eventType)}</span>
                  {r.conditions.length > 0 && ` · ${r.conditions.length} condition${r.conditions.length > 1 ? "s" : ""}`}
                </p>
                {r.description && <p className="text-sm text-[var(--nx-muted)]">{r.description}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button onClick={() => toggleActive(r)} className={`nx-workspace-button rounded-lg px-3 ${r.active ? "nx-rule-action-warning" : "nx-action-positive"}`}>
                  <Power size={14} aria-hidden="true" /> {r.active ? "Disable" : "Enable"}
                </button>
                <button onClick={() => testAgainst(r)} className="nx-workspace-button nx-action-info rounded-lg px-3">
                  <FlaskConical size={14} aria-hidden="true" /> Test
                </button>
                <button onClick={() => startEdit(r)} className="nx-workspace-button nx-rule-action-edit rounded-lg px-3">
                  <Pencil size={14} aria-hidden="true" /> Edit
                </button>
                <button onClick={() => { setDeleteError(null); setDeleting(r); }} className="nx-workspace-button nx-action-danger rounded-lg px-3">
                  <Trash2 size={14} aria-hidden="true" /> Delete
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {r.actions.map((a, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--nx-surface-raised)] px-2.5 py-1 text-xs text-[var(--nx-text)]"
                >
                  <span className="font-medium">{humanize(a.type)}</span>
                  {a.value && <span className="text-[var(--nx-muted)]">· {a.value}</span>}
                </span>
              ))}
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="rounded-lg border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface)] p-8 text-center text-sm text-[var(--nx-muted)]">
            No automation rules yet. Create one to react to conversation events automatically.
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
