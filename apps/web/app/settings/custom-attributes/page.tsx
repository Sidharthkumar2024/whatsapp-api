"use client";

// Settings → Custom Attributes. Define custom fields for conversations or
// contacts (text, number, link, date, list, checkbox).

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface Attr {
  id: string;
  appliesTo: "CONVERSATION" | "CONTACT";
  key: string;
  label: string;
  type: "TEXT" | "NUMBER" | "LINK" | "DATE" | "LIST" | "CHECKBOX";
  description: string | null;
  options: string[];
}

const TYPES = ["TEXT", "NUMBER", "LINK", "DATE", "LIST", "CHECKBOX"] as const;
const EMPTY = { appliesTo: "CONVERSATION", label: "", type: "TEXT", description: "", options: "" };

export default function CustomAttributesPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<Attr[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);

  async function refresh() {
    try {
      setErr(null);
      setItems(await api.get<Attr[]>("/api/v1/custom-attributes"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load attributes.");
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

  function startEdit(a: Attr) {
    setEditingId(a.id);
    setForm({
      appliesTo: a.appliesTo,
      label: a.label,
      type: a.type,
      description: a.description ?? "",
      options: a.options.join(", "),
    });
    setShowForm(true);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const options =
        form.type === "LIST"
          ? form.options.split(",").map((o) => o.trim()).filter(Boolean)
          : undefined;
      const payload = {
        label: form.label,
        type: form.type,
        description: form.description || undefined,
        options,
      };
      if (editingId) {
        await api.patch(`/api/v1/custom-attributes/${editingId}`, payload);
      } else {
        await api.post("/api/v1/custom-attributes", { appliesTo: form.appliesTo, ...payload });
      }
      reset();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the attribute.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this attribute? Existing values on records are unaffected.")) return;
    try {
      await api.delete(`/api/v1/custom-attributes/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the attribute.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  const groups: Array<{ key: Attr["appliesTo"]; title: string }> = [
    { key: "CONVERSATION", title: "Conversation" },
    { key: "CONTACT", title: "Contact" },
  ];

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Custom Attributes</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Define custom fields to capture extra structured data on conversations and contacts.
          </p>
        </div>
        <button
          onClick={() => (showForm ? reset() : setShowForm(true))}
          className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          {showForm ? "Cancel" : "Add attribute"}
        </button>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      {showForm && (
        <form onSubmit={submit} className="mb-6 grid max-w-2xl gap-3 rounded-lg border border-slate-200 bg-white p-5 md:grid-cols-2">
          <div>
            <label className="block text-sm font-medium text-slate-700">Applies to</label>
            <select
              value={form.appliesTo}
              disabled={!!editingId}
              onChange={(e) => setForm((f) => ({ ...f, appliesTo: e.target.value }))}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            >
              <option value="CONVERSATION">Conversation</option>
              <option value="CONTACT">Contact</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Type</label>
            <select
              value={form.type}
              onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t.charAt(0) + t.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-slate-700">Display name</label>
            <input
              required
              value={form.label}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              placeholder="e.g. Order ID, Plan tier"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {form.type === "LIST" && (
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-slate-700">Options (comma-separated)</label>
              <input
                value={form.options}
                onChange={(e) => setForm((f) => ({ ...f, options: e.target.value }))}
                placeholder="Low, Medium, High"
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          )}
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-slate-700">Description</label>
            <input
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Optional"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? "Saving…" : editingId ? "Update" : "Create"}
            </button>
          </div>
        </form>
      )}

      {groups.map((g) => {
        const rows = items.filter((a) => a.appliesTo === g.key);
        return (
          <section key={g.key} className="mb-6">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              {g.title} attributes
            </h2>
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Key</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {a.label}
                        {a.description && (
                          <div className="text-xs font-normal text-slate-500">{a.description}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500">{a.key}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {a.type.charAt(0) + a.type.slice(1).toLowerCase()}
                        {a.type === "LIST" && a.options.length > 0 && (
                          <span className="text-slate-400"> · {a.options.length}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-3 text-xs">
                          <button onClick={() => startEdit(a)} className="text-slate-700 hover:underline">
                            Edit
                          </button>
                          <button onClick={() => remove(a.id)} className="text-red-600 hover:underline">
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-sm text-slate-400">
                        No {g.title.toLowerCase()} attributes yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </DashboardShell>
  );
}
