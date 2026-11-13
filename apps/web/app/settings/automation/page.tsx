"use client";

// Settings → Automation. When an event fires and all conditions match, run the
// actions. (Rule evaluation against live events is a later slice.)

import { FormEvent, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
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
  | "REOPEN";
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
  const [items, setItems] = useState<Rule[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const nameInput = useRef<HTMLInputElement>(null);
  const canManageRules = Boolean(user && RolePermissions[user.role].includes(Permissions.TEAM_MANAGE) &&
    (!access || access.permissions.includes(Permissions.TEAM_MANAGE)));

  async function refresh() {
    try {
      setErr(null);
      setItems(await api.get<Rule[]>("/api/v1/automation-rules"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load rules.");
    }
  }

  useEffect(() => {
    if (!canManageRules) return;
    void refresh();
    if (new URLSearchParams(window.location.search).get("new") === "1") setShowForm(true);
  }, [canManageRules]);

  useEffect(() => { if (showForm) nameInput.current?.focus(); }, [showForm]);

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
    if (!confirm("Delete this automation rule?")) return;
    try {
      await api.delete(`/api/v1/automation-rules/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the rule.");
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

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  if (!canManageRules) return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <h1 className="text-2xl font-semibold text-slate-950">Inbox rules</h1>
      <p className="mt-2 text-sm text-slate-600">Your role cannot manage Inbox rules.</p>
    </DashboardShell>
  );

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Inbox rules</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Run actions automatically when an event fires and your conditions match.
          </p>
        </div>
        <button
          type="button"
          onClick={() => (showForm ? reset() : setShowForm(true))}
          className="nx-workspace-button nx-workspace-button-primary min-h-10"
        >
          {!showForm && <Plus aria-hidden="true" size={16} />}
          {showForm ? "Cancel" : "New rule"}
        </button>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      {showForm && (
        <form onSubmit={submit} className="mb-6 max-w-3xl space-y-4 rounded-lg border border-slate-200 bg-white p-5">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label htmlFor="inbox-rule-name" className="block text-sm font-medium text-slate-700">Name</label>
              <input
                id="inbox-rule-name"
                ref={nameInput}
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Auto-assign new chats"
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">When (event)</label>
              <select
                value={form.eventType}
                onChange={(e) => setForm((f) => ({ ...f, eventType: e.target.value }))}
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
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
            <label className="block text-sm font-medium text-slate-700">Description</label>
            <input
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Optional"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {/* conditions */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-sm font-medium text-slate-700">Conditions (all must match)</label>
              <button type="button" onClick={addCond} className="text-xs font-medium text-emerald-700 hover:underline">
                + Add condition
              </button>
            </div>
            {form.conditions.length === 0 && (
              <p className="text-xs text-slate-400">No conditions — runs on every {humanize(form.eventType).toLowerCase()}.</p>
            )}
            <div className="space-y-2">
              {form.conditions.map((c, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    value={c.field}
                    onChange={(e) => setCond(i, { field: e.target.value })}
                    placeholder="Field (e.g. priority)"
                    className="w-40 shrink-0 rounded-md border border-slate-300 px-3 py-2 text-sm"
                  />
                  <select
                    value={c.operator}
                    onChange={(e) => setCond(i, { operator: e.target.value as Operator })}
                    className="w-40 shrink-0 rounded-md border border-slate-300 px-2 py-2 text-sm"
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
                      className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => removeCond(i)}
                    className="shrink-0 rounded-md px-2 py-1 text-xs text-red-600 hover:bg-red-50"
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
              <label className="text-sm font-medium text-slate-700">Then run</label>
              <button type="button" onClick={addAct} className="text-xs font-medium text-emerald-700 hover:underline">
                + Add action
              </button>
            </div>
            <div className="space-y-2">
              {form.actions.map((a, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-5 text-right text-xs text-slate-400">{i + 1}.</span>
                  <select
                    value={a.type}
                    onChange={(e) => setAct(i, { type: e.target.value as ActionType })}
                    className="w-44 shrink-0 rounded-md border border-slate-300 px-2 py-2 text-sm"
                  >
                    {ACTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {humanize(t)}
                      </option>
                    ))}
                  </select>
                  {!VALUELESS_ACTIONS.includes(a.type) && (
                    <input
                      value={a.value}
                      onChange={(e) => setAct(i, { value: e.target.value })}
                      placeholder="Value"
                      className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => removeAct(i)}
                    disabled={form.actions.length === 1}
                    className="shrink-0 rounded-md px-2 py-1 text-xs text-red-600 hover:bg-red-50 disabled:opacity-40"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
              className="rounded border-slate-300"
            />
            Active
          </label>

          <button
            type="submit"
            disabled={busy}
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? "Saving…" : editingId ? "Update rule" : "Create rule"}
          </button>
        </form>
      )}

      <div className="space-y-3">
        {items.map((r) => (
          <div key={r.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-medium text-slate-900">{r.name}</h3>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${
                      r.active ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {r.active ? "Active" : "Off"}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  When <span className="font-medium">{humanize(r.eventType)}</span>
                  {r.conditions.length > 0 && ` · ${r.conditions.length} condition${r.conditions.length > 1 ? "s" : ""}`}
                </p>
                {r.description && <p className="text-sm text-slate-500">{r.description}</p>}
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button onClick={() => toggleActive(r)} className="text-slate-700 hover:underline">
                  {r.active ? "Disable" : "Enable"}
                </button>
                <button onClick={() => testAgainst(r)} className="text-slate-700 hover:underline">
                  Test
                </button>
                <button onClick={() => startEdit(r)} className="text-slate-700 hover:underline">
                  Edit
                </button>
                <button onClick={() => remove(r.id)} className="text-red-600 hover:underline">
                  Delete
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {r.actions.map((a, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700"
                >
                  <span className="font-medium">{humanize(a.type)}</span>
                  {a.value && <span className="text-slate-500">· {a.value}</span>}
                </span>
              ))}
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
            No automation rules yet. Create one to react to conversation events automatically.
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
