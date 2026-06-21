"use client";

// Help Center — article management (Omnibox Help Center). Create, publish,
// archive and delete knowledge articles, backed by /api/v1/help-center.

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { HelpCenterTabs } from "../../src/components/HelpCenterTabs";
import { api, ApiClientError } from "../../src/lib/api";

interface Article {
  id: string;
  title: string;
  slug: string;
  category: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  excerpt: string | null;
  views: number;
  updatedAt: string;
}

const STATUS_STYLES: Record<Article["status"], string> = {
  DRAFT: "bg-slate-100 text-slate-600",
  PUBLISHED: "bg-emerald-50 text-emerald-700",
  ARCHIVED: "bg-amber-50 text-amber-700",
};

const FILTERS = ["ALL", "DRAFT", "PUBLISHED", "ARCHIVED"] as const;

export default function HelpCenterPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<Article[]>([]);
  const [status, setStatus] = useState<(typeof FILTERS)[number]>("ALL");
  const [search, setSearch] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: "", category: "General", content: "", publish: false });

  async function refresh() {
    try {
      setErr(null);
      const params = new URLSearchParams();
      if (status !== "ALL") params.set("status", status);
      if (search.trim()) params.set("search", search.trim());
      const data = await api.get<{ articles: Article[] }>(
        `/api/v1/help-center/articles?${params.toString()}`,
      );
      setItems(data.articles);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load articles.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, status]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await api.post("/api/v1/help-center/articles", form);
      setShowForm(false);
      setForm({ title: "", category: "General", content: "", publish: false });
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the article.");
    } finally {
      setBusy(false);
    }
  }

  async function act(id: string, action: "publish" | "archive") {
    try {
      await api.post(`/api/v1/help-center/articles/${id}/${action}`, {});
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : `Unable to ${action} the article.`);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this article? This cannot be undone.")) return;
    try {
      await api.delete(`/api/v1/help-center/articles/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the article.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Help Center</h1>
          <p className="text-sm text-slate-500">Publish help articles for your customers.</p>
        </div>
        <button
          onClick={() => setShowForm((s) => !s)}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          {showForm ? "Cancel" : "New article"}
        </button>
      </header>
      <HelpCenterTabs />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      {showForm && (
        <form onSubmit={submit} className="mb-6 grid gap-3 rounded-lg border border-slate-200 bg-white p-5">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-slate-700">Title</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="How do I reset my password?"
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700">Category</label>
              <input
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                placeholder="General"
                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Content</label>
            <textarea
              required
              rows={6}
              value={form.content}
              onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))}
              placeholder="Write the article body…"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.publish}
                onChange={(e) => setForm((f) => ({ ...f, publish: e.target.checked }))}
              />
              Publish immediately
            </label>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? "Saving…" : "Save article"}
            </button>
          </div>
        </form>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setStatus(f)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              status === f ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
            }`}
          >
            {f.charAt(0) + f.slice(1).toLowerCase()}
          </button>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void refresh();
          }}
          className="ml-auto"
        >
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search…"
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
          />
        </form>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Title</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Views</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3">
                  <div className="font-medium text-slate-900">{a.title}</div>
                  {a.excerpt && (
                    <div className="line-clamp-1 max-w-md text-xs text-slate-500">{a.excerpt}</div>
                  )}
                </td>
                <td className="px-4 py-3 text-slate-600">{a.category}</td>
                <td className="px-4 py-3">
                  <span
                    className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLES[a.status]}`}
                  >
                    {a.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-600">{a.views}</td>
                <td className="px-4 py-3 text-right">
                  <div className="flex items-center justify-end gap-3 text-xs">
                    {a.status !== "PUBLISHED" && (
                      <button onClick={() => act(a.id, "publish")} className="text-emerald-600 hover:underline">
                        Publish
                      </button>
                    )}
                    {a.status !== "ARCHIVED" && (
                      <button onClick={() => act(a.id, "archive")} className="text-amber-600 hover:underline">
                        Archive
                      </button>
                    )}
                    <button onClick={() => remove(a.id)} className="text-red-600 hover:underline">
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {items.length === 0 && !err && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                  No articles yet. Create your first help article.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
