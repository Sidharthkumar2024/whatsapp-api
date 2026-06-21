"use client";

// Help Center → Categories. Create, reorder (sortOrder), edit and delete the
// first-class categories that organise help articles.

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { HelpCenterTabs } from "../../../src/components/HelpCenterTabs";
import { api, ApiClientError } from "../../../src/lib/api";

interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  articleCount: number;
}

const EMPTY = { name: "", description: "", sortOrder: 0 };

export default function HelpCategoriesPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<Category[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<{ name: string; description: string; sortOrder: number }>(EMPTY);

  async function refresh() {
    try {
      setErr(null);
      setItems(await api.get<Category[]>("/api/v1/help-center/categories"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load categories.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function startEdit(c: Category) {
    setEditingId(c.id);
    setForm({ name: c.name, description: c.description ?? "", sortOrder: c.sortOrder });
  }

  function reset() {
    setEditingId(null);
    setForm(EMPTY);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        description: form.description || undefined,
        sortOrder: Number(form.sortOrder) || 0,
      };
      if (editingId) {
        await api.patch(`/api/v1/help-center/categories/${editingId}`, payload);
      } else {
        await api.post("/api/v1/help-center/categories", payload);
      }
      reset();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the category.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this category? Articles keep their current category name.")) return;
    try {
      await api.delete(`/api/v1/help-center/categories/${id}`);
      if (editingId === id) reset();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the category.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">Help Center</h1>
        <p className="text-sm text-slate-500">Organise your help articles into categories.</p>
      </header>
      <HelpCenterTabs />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      <form onSubmit={submit} className="mb-6 grid gap-3 rounded-lg border border-slate-200 bg-white p-5 md:grid-cols-12">
        <div className="md:col-span-4">
          <label className="block text-sm font-medium text-slate-700">Name</label>
          <input
            required
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Getting Started"
            className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div className="md:col-span-5">
          <label className="block text-sm font-medium text-slate-700">Description</label>
          <input
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            placeholder="Optional"
            className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div className="md:col-span-1">
          <label className="block text-sm font-medium text-slate-700">Order</label>
          <input
            type="number"
            min={0}
            value={form.sortOrder}
            onChange={(e) => setForm((f) => ({ ...f, sortOrder: Number(e.target.value) }))}
            className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div className="flex items-end gap-2 md:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? "Saving…" : editingId ? "Update" : "Add"}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={reset}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
          )}
        </div>
      </form>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Order</th>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Description</th>
              <th className="px-4 py-3">Articles</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 text-slate-500">{c.sortOrder}</td>
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">{c.name}</div>
                  <div className="font-mono text-[11px] text-slate-400">{c.slug}</div>
                </td>
                <td className="px-4 py-3 text-slate-600">{c.description ?? "—"}</td>
                <td className="px-4 py-3 text-slate-600">{c.articleCount}</td>
                <td className="px-4 py-3 text-right">
                  <div className="flex items-center justify-end gap-3 text-xs">
                    <button onClick={() => startEdit(c)} className="text-slate-700 hover:underline">
                      Edit
                    </button>
                    <button onClick={() => remove(c.id)} className="text-red-600 hover:underline">
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {items.length === 0 && !err && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                  No categories yet. Add your first one above.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
