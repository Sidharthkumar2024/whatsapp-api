"use client";

// AI Prompt Management. SUPER_ADMIN-curated prompt templates consumed across
// AI features. Backed by /api/v1/admin/ai-prompts (+ /:id/preview).

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { canEditPlatformOperations, platformActorUiKey } from "../../src/lib/platformNavigation";
import { useScopedUiSession } from "../../src/hooks/useScopedUiSession";
import { api, ApiClientError } from "../../src/lib/api";

interface Template {
  id: string;
  key: string;
  name: string;
  description: string | null;
  category: string | null;
  template: string;
  variables: string[];
  model: string | null;
  isActive: boolean;
  version: number;
}

export default function AiPromptsPage() {
  const auth = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  if (auth.loading || !auth.user) return <p role="status" className="p-8 text-sm">Loading…</p>;
  return <AiPromptsPageWorkspace key={platformActorUiKey(auth.user, auth.access?.permissions)} auth={auth} />;
}

function AiPromptsPageWorkspace({ auth }: { auth: ReturnType<typeof useAuth> }) {
  const { user, features, loading, signOut } = auth;
  const { isCurrent, invalidated } = useScopedUiSession();
  const canWrite = Boolean(user && canEditPlatformOperations(user.platformRole));
  const [readReady, setReadReady] = useState(false);
  const canMutate = canWrite && readReady;
  const [creating, setCreating] = useState(false);
  const createInFlight = useRef(false);
  const readVersion = useRef(0);

  const [items, setItems] = useState<Template[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [key, setKey] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [model, setModel] = useState("");
  const [template, setTemplate] = useState("");

  const [editId, setEditId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewVars, setPreviewVars] = useState("{}");
  const [previewResult, setPreviewResult] = useState<{ text: string; missing: string[] } | null>(null);
  const [categoryOptions, setCategoryOptions] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    if (!isCurrent()) return;
    const version = ++readVersion.current; setReadReady(false);
    try {
      setErr(null);
      const rows = await api.get<Template[]>("/api/v1/admin/ai-prompts");
      if (!isCurrent() || version !== readVersion.current) return;
      setItems(rows); setReadReady(true);
      // Managed AI Template Categories power the category picker (best-effort).
      try {
        const cats = await api.get<{ name: string; enabled: boolean }[]>("/api/v1/admin/ai-template-categories");
        if (!isCurrent() || version !== readVersion.current) return;
        setCategoryOptions(cats.filter((c) => c.enabled).map((c) => c.name));
      } catch {
        /* categories are optional — fall back to free-text entry */
      }
    } catch (e) {
      if (isCurrent() && version === readVersion.current) setErr(e instanceof ApiClientError ? e.message : "Unable to load prompts (Super Admin only).");
    }
  }, [isCurrent]);

  useEffect(() => {
    if (user) void refresh();
  }, [user, refresh]);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canMutate || createInFlight.current || !isCurrent()) return;
    createInFlight.current = true; setCreating(true);
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/admin/ai-prompts", {
        key: key.trim(),
        name: name.trim(),
        category: category.trim() || undefined,
        model: model.trim() || undefined,
        template,
      });
      if (!isCurrent()) return;
      setKey("");
      setName("");
      setCategory("");
      setModel("");
      setTemplate("");
      setNotice("Prompt template created.");
      await refresh();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to create template.");
    } finally {
      if (isCurrent()) { createInFlight.current = false; setCreating(false); }
    }
  }

  async function saveEdit(id: string) {
    if (!canMutate || !isCurrent()) return;
    try {
      await api.patch(`/api/v1/admin/ai-prompts/${id}`, { template: editText });
      if (!isCurrent()) return;
      setEditId(null);
      setNotice("Template updated (version bumped).");
      await refresh();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to update template.");
    }
  }

  async function toggleActive(t: Template) {
    if (!canMutate || !isCurrent()) return;
    try {
      await api.patch(`/api/v1/admin/ai-prompts/${t.id}`, { isActive: !t.isActive });
      await refresh();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to toggle.");
    }
  }

  async function runPreview(id: string) {
    if (!canMutate || !isCurrent()) return;
    setErr(null);
    let variables: unknown;
    try {
      variables = JSON.parse(previewVars || "{}");
    } catch {
      setErr("Variables must be valid JSON, e.g. { \"name\": \"Acme\" }.");
      return;
    }
    try {
      const result = await api.post<{ text: string; missing: string[] }>(`/api/v1/admin/ai-prompts/${id}/preview`, { variables });
      if (isCurrent()) setPreviewResult(result);
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to preview.");
    }
  }

  async function remove(id: string) {
    if (!canMutate || !isCurrent()) return;
    if (!window.confirm("Delete this template?") || !isCurrent()) return;
    try {
      await api.delete(`/api/v1/admin/ai-prompts/${id}`);
      await refresh();
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to delete.");
    }
  }

  if (invalidated) return <p role="status" className="p-8 text-sm">The browser account changed. Reopen this page to continue.</p>;
  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Super Admin</p>
        <h1 className="text-2xl font-semibold text-slate-950">AI Prompt Management</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Manage the prompt templates used across AI features. Use <code className="rounded bg-slate-100 px-1">{"{{variable}}"}</code> placeholders; preview with sample values before saving.
        </p>
      </div>

      {!canWrite && <p role="status" className="nx-surface mb-4 p-3 text-sm">Your role has read-only access. Changes require Owner or Operations.</p>}
      {!readReady && err && <button type="button" className="nx-workspace-button mb-4 min-h-11 px-4" onClick={() => void refresh()}>Retry page data</button>}
      {err && <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}</div>}
      {notice && <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>}

      <div className="grid gap-6 lg:grid-cols-[340px,1fr]">
        <form onSubmit={create} className="h-fit rounded-md border border-slate-200 bg-white p-4 shadow-sm"><fieldset disabled={!canMutate || creating} className="min-w-0">
          <h2 className="text-base font-semibold text-slate-950">New template</h2>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Key
            <input value={key} onChange={(e) => setKey(e.target.value)} required placeholder="whatsapp.reply_suggestion" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} required className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="block text-sm font-medium text-slate-700">
              Category
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                list="ai-template-categories"
                placeholder={categoryOptions.length ? "Pick or type…" : "optional"}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
              />
              <datalist id="ai-template-categories">
                {categoryOptions.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label className="block text-sm font-medium text-slate-700">
              Model
              <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="optional" className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
          </div>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Template
            <textarea value={template} onChange={(e) => setTemplate(e.target.value)} required rows={5} placeholder="Reply to {{author}} about their {{rating}}-star review…" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <button type="submit" className="mt-4 w-full rounded-md bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700">Create template</button>
        </fieldset></form>

        <div className="space-y-3">
          {items.length === 0 && <p className="text-sm text-slate-500">No templates yet.</p>}
          {items.map((t) => (
            <div key={t.id} className="rounded-md border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-sm font-medium text-slate-800">{t.name}</span>
                  <span className="ml-2 text-xs text-slate-400">{t.key} · v{t.version}{t.category ? ` · ${t.category}` : ""}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => void toggleActive(t)} disabled={!canMutate} className={`rounded-full border px-2 py-0.5 text-xs font-medium ${t.isActive ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-100 text-slate-500"}`}>
                    {t.isActive ? "active" : "inactive"}
                  </button>
                  <button onClick={() => void remove(t.id)} disabled={!canMutate} className="text-xs text-slate-400 hover:text-red-600">Delete</button>
                </div>
              </div>

              {editId === t.id ? (
                <div className="mt-3">
                  <textarea value={editText} onChange={(e) => setEditText(e.target.value)} rows={5} className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono" />
                  <div className="mt-2 flex gap-2">
                    <button onClick={() => void saveEdit(t.id)} disabled={!canMutate} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700">Save</button>
                    <button onClick={() => setEditId(null)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel</button>
                  </div>
                </div>
              ) : (
                <pre className="mt-2 whitespace-pre-wrap rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">{t.template}</pre>
              )}

              {t.variables.length > 0 && (
                <p className="mt-2 text-xs text-slate-400">variables: {t.variables.join(", ")}</p>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button onClick={() => { setEditId(t.id); setEditText(t.template); }} disabled={!canMutate} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Edit</button>
                <button onClick={() => { setPreviewId(previewId === t.id ? null : t.id); setPreviewResult(null); }} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Preview</button>
              </div>

              {previewId === t.id && (
                <div className="mt-3 rounded-md border border-slate-200 bg-slate-50 p-3">
                  <label className="block text-xs font-medium text-slate-600">
                    Sample variables (JSON)
                    <textarea value={previewVars} onChange={(e) => setPreviewVars(e.target.value)} rows={2} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs" />
                  </label>
                  <div className="mt-2 flex gap-2">
                    <button onClick={() => void runPreview(t.id)} disabled={!canMutate} className="rounded-md bg-slate-800 px-3 py-1.5 text-sm font-semibold text-white hover:bg-slate-900">Render</button>
                  </div>
                  {previewResult && (
                    <div className="mt-2">
                      <p className="whitespace-pre-wrap rounded-md bg-white px-3 py-2 text-sm text-slate-700 shadow-sm">{previewResult.text}</p>
                      {previewResult.missing.length > 0 && (
                        <p className="mt-1 text-xs text-amber-700">missing: {previewResult.missing.join(", ")}</p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </DashboardShell>
  );
}
