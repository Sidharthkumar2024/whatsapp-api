"use client";

// Settings → Labels. Define conversation labels (name + color) used to tag
// and filter conversations.

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface Label {
  id: string;
  name: string;
  color: string;
  description: string | null;
  usageCount: number;
}

const SWATCHES = ["#64748b", "#ef4444", "#f59e0b", "#10b981", "#3b82f6", "#8b5cf6", "#ec4899"];
const EMPTY = { name: "", color: "#64748b", description: "" };

export default function LabelsSettingsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<Label[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);

  async function refresh() {
    try {
      setErr(null);
      setItems(await api.get<Label[]>("/api/v1/labels"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load labels.");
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

  function startEdit(l: Label) {
    setEditingId(l.id);
    setForm({ name: l.name, color: l.color, description: l.description ?? "" });
    setShowForm(true);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const payload = { name: form.name, color: form.color, description: form.description || undefined };
      if (editingId) await api.patch(`/api/v1/labels/${editingId}`, payload);
      else await api.post("/api/v1/labels", payload);
      reset();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the label.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this label? Conversations keep their existing tags.")) return;
    try {
      await api.delete(`/api/v1/labels/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the label.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Labels</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Labels help you categorise conversations. Assign them in the inbox to organise and
            filter your work.
          </p>
        </div>
        <button
          onClick={() => (showForm ? reset() : setShowForm(true))}
          className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          {showForm ? "Cancel" : "Add label"}
        </button>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      {showForm && (
        <form onSubmit={submit} className="mb-6 max-w-xl space-y-4 rounded-lg border border-slate-200 bg-white p-5">
          <div>
            <label className="block text-sm font-medium text-slate-700">Label name</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Billing, VIP, Bug"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Color</label>
            <div className="mt-1 flex items-center gap-2">
              {SWATCHES.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setForm((f) => ({ ...f, color: c }))}
                  aria-label={c}
                  className={`h-7 w-7 rounded-full border-2 ${form.color === c ? "border-slate-900" : "border-transparent"}`}
                  style={{ backgroundColor: c }}
                />
              ))}
              <input
                value={form.color}
                onChange={(e) => setForm((f) => ({ ...f, color: e.target.value }))}
                className="ml-2 w-24 rounded-md border border-slate-300 px-2 py-1 font-mono text-xs"
              />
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
          <button
            type="submit"
            disabled={busy}
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? "Saving…" : editingId ? "Update label" : "Create label"}
          </button>
        </form>
      )}

      {items.length === 0 && !showForm ? (
        <p className="py-16 text-center text-sm text-slate-500">No labels yet. Add your first one.</p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Label</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Conversations</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-2">
                      <span className="h-3 w-3 rounded-full" style={{ backgroundColor: l.color }} />
                      <span className="font-medium text-slate-900">{l.name}</span>
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{l.description ?? "—"}</td>
                  <td className="px-4 py-3 text-slate-600">{l.usageCount}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-3 text-xs">
                      <button onClick={() => startEdit(l)} className="text-slate-700 hover:underline">
                        Edit
                      </button>
                      <button onClick={() => remove(l.id)} className="text-red-600 hover:underline">
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </DashboardShell>
  );
}
