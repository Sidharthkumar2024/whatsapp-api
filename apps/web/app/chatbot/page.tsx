"use client";

// Chatbot — the simple no-code keyword/AI auto-reply manager. Distinct from the
// Flow Builder (advanced visual editor at /flows over the same bots) and from
// WhatsApp Forms (Meta native interactive forms at /whatsapp-forms).

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Bot as BotIcon, Download, Plus, Search, Sparkles } from "lucide-react";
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
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const visibleBots = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const from = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
    const to = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;
    return bots.filter((bot) => {
      const updated = new Date(bot.updatedAt).getTime();
      if (from !== null && updated < from) return false;
      if (to !== null && updated > to) return false;
      if (!needle) return true;
      return [bot.name, bot.trigger, bot.replyPreview ?? "", ...bot.triggerKeywords]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [bots, fromDate, query, toDate]);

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

  function exportBots() {
    const header = ["Name", "Trigger", "Keywords", "State", "Active", "Updated"];
    const rows = visibleBots.map((bot) => [
      bot.name,
      bot.trigger,
      bot.triggerKeywords.join(" | "),
      bot.isPublished ? "Published" : "Draft",
      bot.isActive ? "Active" : "Inactive",
      bot.updatedAt,
    ]);
    const csv = [header, ...rows]
      .map((row) =>
        row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","),
      )
      .join("\n");
    const href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = "nexaflow-chatbots.csv";
    anchor.click();
    URL.revokeObjectURL(href);
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="nx-mono mb-2 flex items-center gap-2 text-[9px] font-semibold text-[#5c52d6]">
            <Sparkles className="h-3.5 w-3.5" /> WhatsApp automation
          </div>
          <h1 className="nx-display text-3xl text-[#17171f]">Chatbots</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#6c6c78]">
            Simple keyword auto-replies — when an inbound message matches a keyword, the bot replies
            instantly. Toggle AI intent to also answer free-form questions.
          </p>
        </div>
        {!editorOpen && (
          <button
            onClick={openCreate}
            className="nx-button nx-button-primary shrink-0"
          >
            <Plus className="h-4 w-4" /> Create chatbot
          </button>
        )}
      </header>

      <div className="mb-5 rounded-xl border border-[#d8d5ff] bg-[#f6f5ff] p-3 text-xs text-[#68657d]">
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

      <div className="mb-4 flex flex-col gap-3 rounded-[16px] border border-[#e4e4eb] bg-white p-3 xl:flex-row xl:items-end xl:justify-between">
        <div className="grid flex-1 gap-3 sm:grid-cols-[minmax(0,1fr)_9rem_9rem]">
        <label className="relative block w-full">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9696a3]" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search chatbot, trigger or reply…"
            className="nx-input h-10 pl-9"
          />
        </label>
          <label className="text-[10px] font-semibold uppercase tracking-wide text-[#777783]">
            From
            <input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="nx-input mt-1 h-10 text-xs normal-case tracking-normal" />
          </label>
          <label className="text-[10px] font-semibold uppercase tracking-wide text-[#777783]">
            To
            <input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} className="nx-input mt-1 h-10 text-xs normal-case tracking-normal" />
          </label>
        </div>
        <div className="flex items-center gap-2">
          <span className="mr-auto text-xs font-semibold text-[#777783] sm:mr-2">
            {visibleBots.length} result{visibleBots.length === 1 ? "" : "s"}
          </span>
          <Link href="/settings/custom-attributes" className="nx-button nx-button-secondary">
            Form fields
          </Link>
          <button type="button" onClick={exportBots} className="nx-button nx-button-secondary">
            <Download className="h-4 w-4" /> Export
          </button>
        </div>
      </div>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {editorOpen && (
        <div className="mb-6 rounded-[18px] border border-[#d8d5ff] bg-white p-5 shadow-[0_14px_42px_rgba(31,29,73,.08)]">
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

      <div className="nx-table-shell overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead className="border-b border-[#e8e8ee] bg-[#fbfbfd] text-[10px] font-semibold uppercase tracking-[.08em] text-[#777783]">
            <tr>
              <th className="px-5 py-4">Bot name</th>
              <th className="px-4 py-4">Triggers</th>
              <th className="px-4 py-4">Nodes</th>
              <th className="px-4 py-4">State</th>
              <th className="px-4 py-4">Active</th>
              <th className="px-5 py-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#eeeef3]">
            {visibleBots.map((bot) => (
              <tr key={bot.id} className="hover:bg-[#fbfbfd]">
                <td className="px-5 py-4">
                  <div className="flex items-start gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#eeedff] text-[#5147c3]">
                      <BotIcon className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="font-bold text-[#17171f]">{bot.name}</div>
                      <div className="mt-1 max-w-xs truncate text-xs text-[#777783]">
                        {bot.replyPreview || "No reply preview"}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-4">
                  <div className="flex max-w-[220px] flex-wrap gap-1">
                    {bot.triggerKeywords.length ? (
                      bot.triggerKeywords.slice(0, 3).map((keyword) => (
                        <span key={keyword} className="rounded-md bg-[#f1f1f5] px-2 py-1 text-[11px] font-medium text-[#5f5f6b]">
                          {keyword}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-[#9696a3]">Any message</span>
                    )}
                    {bot.aiIntentEnabled && (
                      <span className="rounded-md bg-[#eeedff] px-2 py-1 text-[11px] font-medium text-[#5147c3]">AI intent</span>
                    )}
                  </div>
                </td>
                <td className="px-4 py-4 font-semibold text-[#555560]">{bot.nodeCount}</td>
                <td className="px-4 py-4">
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${bot.isPublished ? "bg-[#eeedff] text-[#5147c3]" : "bg-[#f1f1f5] text-[#777783]"}`}>
                    {bot.isPublished ? "Published" : "Draft"}
                  </span>
                </td>
                <td className="px-4 py-4">
                  <button
                    type="button"
                    aria-label={bot.isActive ? `Turn off ${bot.name}` : `Turn on ${bot.name}`}
                    onClick={() => patchBot(bot.id, { isActive: !bot.isActive })}
                    className={`relative h-6 w-11 rounded-full transition ${bot.isActive ? "bg-[#159669]" : "bg-[#d8d8e1]"}`}
                  >
                    <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow-sm transition ${bot.isActive ? "left-6" : "left-1"}`} />
                  </button>
                </td>
                <td className="px-5 py-4">
                  <div className="flex items-center justify-end gap-3 text-xs font-semibold">
                    <button onClick={() => patchBot(bot.id, { isPublished: !bot.isPublished })} className="text-[#5147c3] hover:underline">
                      {bot.isPublished ? "Unpublish" : "Publish"}
                    </button>
                    {bot.isSimple ? (
                      <button onClick={() => openEdit(bot)} className="text-[#555560] hover:underline">Edit</button>
                    ) : (
                      <Link href={`/flows/${bot.id}/edit`} className="text-[#555560] hover:underline">Builder</Link>
                    )}
                    <button onClick={() => remove(bot.id)} className="text-red-600 hover:underline">Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {visibleBots.length === 0 && !editorOpen && (
          <div className="border-t border-dashed border-[#e4e4eb] p-10 text-center text-sm text-[#9696a3]">
            {bots.length === 0 ? "No chatbots yet. Create a keyword auto-reply to get started." : "No chatbot matches this search."}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
