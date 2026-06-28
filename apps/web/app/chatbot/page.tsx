"use client";

// Chatbot — the simple no-code keyword/AI auto-reply manager. Distinct from the
// Flow Builder (advanced visual editor at /flows over the same bots) and from
// WhatsApp Forms (Meta native interactive forms at /whatsapp-forms).

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

interface Bot {
  id: string;
  name: string;
  isActive: boolean;
  isPublished: boolean;
  trigger: string;
  triggerKeywords: string[];
  aiIntentEnabled: boolean;
  fallbackMessage: string | null;
  replyPreview: string | null;
  nodeCount: number;
  isSimple: boolean;
  updatedAt: string;
}

const EMPTY = { name: "", keywords: "", reply: "", fallback: "", aiIntentEnabled: false };

export default function ChatbotPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [bots, setBots] = useState<Bot[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      setErr(null);
      setBots(await api.get<Bot[]>("/api/v1/chatbot"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load chatbots.");
    }
  }
  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function openCreate() {
    setEditingId(null);
    setForm({ ...EMPTY });
    setEditorOpen(true);
  }

  function openEdit(b: Bot) {
    setEditingId(b.id);
    setForm({
      name: b.name,
      keywords: b.triggerKeywords.join(", "),
      reply: b.replyPreview ?? "",
      fallback: b.fallbackMessage ?? "",
      aiIntentEnabled: b.aiIntentEnabled,
    });
    setEditorOpen(true);
  }

  function closeEditor() {
    setEditorOpen(false);
    setEditingId(null);
    setForm({ ...EMPTY });
  }

  async function save() {
    if (!form.name.trim() || !form.reply.trim()) {
      setErr("Give the bot a name and a reply message.");
      return;
    }
    setBusy(true);
    setErr(null);
    const payload = {
      name: form.name.trim(),
      keywords: form.keywords.trim() || undefined,
      reply: form.reply.trim(),
      fallbackMessage: form.fallback.trim() || null,
      aiIntentEnabled: form.aiIntentEnabled,
    };
    try {
      if (editingId) await api.patch(`/api/v1/chatbot/${editingId}`, payload);
      else await api.post("/api/v1/chatbot", payload);
      closeEditor();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the chatbot.");
    } finally {
      setBusy(false);
    }
  }

  async function patchBot(id: string, body: Record<string, unknown>) {
    try {
      await api.patch(`/api/v1/chatbot/${id}`, body);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update the chatbot.");
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this chatbot?")) return;
    try {
      await api.delete(`/api/v1/chatbot/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the chatbot.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Chatbot</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Simple keyword auto-replies — when an inbound message matches a keyword, the bot replies
            instantly. Toggle AI intent to also answer free-form questions.
          </p>
        </div>
        {!editorOpen && (
          <button
            onClick={openCreate}
            className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            New keyword bot
          </button>
        )}
      </header>

      <div className="mb-6 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
        Need a multi-step branching bot? Use the{" "}
        <Link href="/flows" className="font-medium text-slate-700 underline">
          Flow Builder
        </Link>
        . Need a native in-chat form? Use{" "}
        <Link href="/whatsapp-forms" className="font-medium text-slate-700 underline">
          WhatsApp Forms
        </Link>
        .
      </div>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {editorOpen && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="mb-3 font-medium text-slate-900">
            {editingId ? "Edit keyword bot" : "New keyword bot"}
          </h2>
          <div className="space-y-3">
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Bot name (e.g. Pricing auto-reply)"
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={form.keywords}
              onChange={(e) => setForm({ ...form, keywords: e.target.value })}
              placeholder="Trigger keywords, comma-separated (blank = any message)"
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              value={form.reply}
              onChange={(e) => setForm({ ...form, reply: e.target.value })}
              placeholder="Reply message sent when a keyword matches"
              rows={3}
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              value={form.fallback}
              onChange={(e) => setForm({ ...form, fallback: e.target.value })}
              placeholder="Fallback message when nothing matches (optional)"
              rows={2}
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={form.aiIntentEnabled}
                onChange={(e) => setForm({ ...form, aiIntentEnabled: e.target.checked })}
              />
              Also answer free-form questions with AI intent
            </label>
          </div>
          <div className="mt-4 flex items-center gap-2">
            <button
              onClick={save}
              disabled={busy}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {editingId ? "Save changes" : "Create bot"}
            </button>
            <button onClick={closeEditor} className="text-sm text-slate-500 hover:underline">
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {bots.map((b) => (
          <div key={b.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-medium text-slate-900">{b.name}</h3>
              <div className="flex shrink-0 gap-1">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    b.isPublished ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {b.isPublished ? "Published" : "Draft"}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    b.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {b.isActive ? "On" : "Off"}
                </span>
              </div>
            </div>
            {b.replyPreview && (
              <p className="mt-1 line-clamp-2 text-sm text-slate-500">“{b.replyPreview}”</p>
            )}
            <div className="mt-3 flex flex-wrap gap-1">
              {b.triggerKeywords.length === 0 ? (
                <span className="text-xs text-slate-400">Any message</span>
              ) : (
                b.triggerKeywords.map((k) => (
                  <span key={k} className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                    {k}
                  </span>
                ))
              )}
              {b.aiIntentEnabled && (
                <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700">AI intent</span>
              )}
              {!b.isSimple && (
                <span className="rounded bg-amber-50 px-2 py-0.5 text-xs text-amber-700">
                  Edited in builder
                </span>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2 text-xs">
              <button
                onClick={() => patchBot(b.id, { isPublished: !b.isPublished })}
                className="font-medium text-indigo-600 hover:underline"
              >
                {b.isPublished ? "Unpublish" : "Publish"}
              </button>
              <button
                onClick={() => patchBot(b.id, { isActive: !b.isActive })}
                className="text-slate-600 hover:underline"
              >
                {b.isActive ? "Turn off" : "Turn on"}
              </button>
              {b.isSimple ? (
                <button onClick={() => openEdit(b)} className="text-slate-600 hover:underline">
                  Edit
                </button>
              ) : (
                <Link href={`/flows/${b.id}/edit`} className="text-slate-600 hover:underline">
                  Open in builder
                </Link>
              )}
              <button onClick={() => remove(b.id)} className="text-red-600 hover:underline">
                Delete
              </button>
            </div>
          </div>
        ))}
        {bots.length === 0 && !editorOpen && (
          <div className="col-span-full rounded-lg border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
            No chatbots yet. Create a keyword auto-reply to get started.
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
