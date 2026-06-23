"use client";

// Settings → Macros. A macro is a named, ordered list of actions an agent can
// apply to a conversation in one click.

import { FormEvent, useEffect, useState } from "react";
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

interface MacroAction {
  type: ActionType;
  value: string;
}
interface Macro {
  id: string;
  name: string;
  description: string | null;
  actions: MacroAction[];
}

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

const VALUELESS: ActionType[] = ["RESOLVE", "REOPEN"];

function humanize(t: string): string {
  return t
    .toLowerCase()
    .split("_")
    .map((w, i) => (i === 0 ? w.charAt(0).toUpperCase() + w.slice(1) : w))
    .join(" ");
}

function valueHint(t: ActionType): string {
  switch (t) {
    case "ASSIGN_AGENT":
      return "Agent email or ID";
    case "ASSIGN_TEAM":
      return "Team name";
    case "ADD_LABEL":
    case "REMOVE_LABEL":
      return "Label name";
    case "SEND_MESSAGE":
      return "Message to send";
    case "ADD_PRIVATE_NOTE":
      return "Internal note";
    case "SNOOZE":
      return "Hours to snooze";
    default:
      return "";
  }
}

const EMPTY = { name: "", description: "", actions: [{ type: "SEND_MESSAGE" as ActionType, value: "" }] };

export default function MacrosPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<Macro[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<{ name: string; description: string; actions: MacroAction[] }>(EMPTY);

  async function refresh() {
    try {
      setErr(null);
      setItems(await api.get<Macro[]>("/api/v1/macros"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load macros.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function reset() {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY);
  }

  function startEdit(m: Macro) {
    setEditingId(m.id);
    setForm({
      name: m.name,
      description: m.description ?? "",
      actions: m.actions.length ? m.actions : EMPTY.actions,
    });
    setShowForm(true);
  }

  function setAction(i: number, patch: Partial<MacroAction>) {
    setForm((f) => ({
      ...f,
      actions: f.actions.map((a, idx) => (idx === i ? { ...a, ...patch } : a)),
    }));
  }
  function addAction() {
    setForm((f) => ({ ...f, actions: [...f.actions, { type: "SEND_MESSAGE", value: "" }] }));
  }
  function removeAction(i: number) {
    setForm((f) => ({ ...f, actions: f.actions.filter((_, idx) => idx !== i) }));
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const actions = form.actions.map((a) => ({
        type: a.type,
        value: VALUELESS.includes(a.type) ? "" : a.value.trim(),
      }));
      const payload = { name: form.name, description: form.description || undefined, actions };
      if (editingId) {
        await api.patch(`/api/v1/macros/${editingId}`, payload);
      } else {
        await api.post("/api/v1/macros", payload);
      }
      reset();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the macro.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this macro?")) return;
    try {
      await api.delete(`/api/v1/macros/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the macro.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Macros</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Bundle a sequence of actions agents can run on a conversation in one click.
          </p>
        </div>
        <button
          onClick={() => (showForm ? reset() : setShowForm(true))}
          className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          {showForm ? "Cancel" : "Add macro"}
        </button>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      {showForm && (
        <form onSubmit={submit} className="mb-6 max-w-2xl space-y-4 rounded-lg border border-slate-200 bg-white p-5">
          <div>
            <label className="block text-sm font-medium text-slate-700">Name</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Escalate to billing"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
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

          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="text-sm font-medium text-slate-700">Actions</label>
              <button type="button" onClick={addAction} className="text-xs font-medium text-emerald-700 hover:underline">
                + Add action
              </button>
            </div>
            <div className="space-y-2">
              {form.actions.map((a, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-5 text-right text-xs text-slate-400">{i + 1}.</span>
                  <select
                    value={a.type}
                    onChange={(e) => setAction(i, { type: e.target.value as ActionType })}
                    className="w-44 shrink-0 rounded-md border border-slate-300 px-2 py-2 text-sm"
                  >
                    {ACTION_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {humanize(t)}
                      </option>
                    ))}
                  </select>
                  {!VALUELESS.includes(a.type) && (
                    <input
                      value={a.value}
                      onChange={(e) => setAction(i, { value: e.target.value })}
                      placeholder={valueHint(a.type)}
                      className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => removeAction(i)}
                    disabled={form.actions.length === 1}
                    className="shrink-0 rounded-md px-2 py-1 text-xs text-red-600 hover:bg-red-50 disabled:opacity-40"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? "Saving…" : editingId ? "Update macro" : "Create macro"}
          </button>
        </form>
      )}

      <div className="space-y-3">
        {items.map((m) => (
          <div key={m.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-medium text-slate-900">{m.name}</h3>
                {m.description && <p className="text-sm text-slate-500">{m.description}</p>}
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button onClick={() => startEdit(m)} className="text-slate-700 hover:underline">
                  Edit
                </button>
                <button onClick={() => remove(m.id)} className="text-red-600 hover:underline">
                  Delete
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {m.actions.map((a, i) => (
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
            No macros yet. Create one to give agents one-click conversation actions.
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
