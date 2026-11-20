"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession, type BrowserSessionSnapshot } from "../../src/lib/api";
import { VoicePreview } from "./voice-preview";

const STATUSES = ["DRAFT", "LIVE", "PAUSED"];
const STATUS_LABELS: Record<string, string> = { DRAFT: "Draft", LIVE: "Configured", PAUSED: "Paused" };
const PROVIDERS = ["ELEVENLABS", "GEMINI"];
const TOOLS: Record<string, string> = {
  BOOK_APPOINTMENT: "Book appointment",
  CHECK_ORDER_STATUS: "Order status",
  CAPTURE_LEAD: "Capture lead",
  TRANSFER_TO_HUMAN: "Transfer to human",
  ANSWER_FAQ: "Answer FAQ",
};
const STATUS_STYLE: Record<string, string> = {
  LIVE: "bg-emerald-100 text-emerald-700",
  DRAFT: "bg-slate-100 text-slate-600",
  PAUSED: "bg-amber-100 text-amber-700",
};

interface Assistant {
  id: string;
  name: string;
  role: string | null;
  greeting: string | null;
  systemPrompt: string | null;
  model: string;
  voiceProvider: string;
  voiceId: string | null;
  tools: string[];
  recordCalls: boolean;
  status: string;
}
interface Stats {
  total: number;
  live: number;
  draft: number;
  paused: number;
}
type AssistantListScope = { ownerId: string; tenantId: string | null; session: BrowserSessionSnapshot };

const BLANK = {
  name: "",
  role: "",
  greeting: "",
  systemPrompt: "",
  model: "gemini-1.5-flash",
  voiceProvider: "ELEVENLABS",
  voiceId: "",
  tools: [] as string[],
  recordCalls: true,
};

export default function CallAssistantsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [assistants, setAssistants] = useState<Assistant[]>([]);
  const [stats, setStats] = useState<Stats>({ total: 0, live: 0, draft: 0, paused: 0 });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<typeof BLANK | null>(null);
  const [preview, setPreview] = useState<(AssistantListScope & { assistantId: string }) | null>(null);
  const listScope = useRef<AssistantListScope | null>(null);
  const previewButton = useRef<HTMLButtonElement | null>(null);

  const refresh = useCallback(async () => {
    if (!user) return;
    if (listScope.current?.ownerId !== user.id || listScope.current.tenantId !== user.tenantId) {
      listScope.current = { ownerId: user.id, tenantId: user.tenantId, session: captureBrowserSession() };
    }
    const scope = listScope.current;
    if (!browserSessionIsCurrent(scope.session)) return;
    try {
      setErr(null);
      const [list, s] = await Promise.all([
        api.get<Assistant[]>("/api/v1/call-assistants"),
        api.get<Stats>("/api/v1/call-assistants/stats"),
      ]);
      if (!browserSessionIsCurrent(scope.session) || listScope.current !== scope) return;
      setAssistants(list);
      setStats(s);
    } catch (e) {
      if (browserSessionIsCurrent(scope.session) && listScope.current === scope) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to load assistants.");
      }
    }
  }, [user]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  function patch(p: Partial<typeof BLANK>) {
    setForm((f) => (f ? { ...f, ...p } : f));
  }
  function toggleTool(t: string) {
    setForm((f) => {
      if (!f) return f;
      return { ...f, tools: f.tools.includes(t) ? f.tools.filter((x) => x !== t) : [...f.tools, t] };
    });
  }

  async function create() {
    if (!form?.name.trim()) {
      setErr("Give the assistant a name.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/call-assistants", {
        name: form.name.trim(),
        role: form.role || undefined,
        greeting: form.greeting || undefined,
        systemPrompt: form.systemPrompt || undefined,
        model: form.model || undefined,
        voiceProvider: form.voiceProvider,
        voiceId: form.voiceId || undefined,
        tools: form.tools,
        recordCalls: form.recordCalls,
      });
      setForm(null);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create assistant.");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(id: string, status: string) {
    setAssistants((as) => as.map((a) => (a.id === id ? { ...a, status } : a)));
    try {
      await api.patch(`/api/v1/call-assistants/${id}/status`, { status });
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update status.");
      await refresh();
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this assistant?")) return;
    try {
      await api.delete(`/api/v1/call-assistants/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  const previewAssistant = preview && preview.ownerId === user.id && preview.tenantId === user.tenantId
    ? assistants.find((assistant) => assistant.id === preview.assistantId)
    : undefined;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">AI Call Assistants</h1>
          <p className="mt-1 text-sm text-slate-600">Save the assistant’s greeting, model, voice and tools.</p>
        </div>
        {!form && (
          <button
            onClick={() => { setPreview(null); setForm({ ...BLANK }); }}
            className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4"
          >
            + New assistant
          </button>
        )}
      </header>

      <p className="mb-6 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm text-[var(--nx-text)]">
        <strong>Browser voice preview.</strong> Live AI calling and recording are currently unavailable.
      </p>

      {err && <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Total", stats.total],
          ["Configured", stats.live],
          ["Drafts", stats.draft],
          ["Paused", stats.paused],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
            <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
          </div>
        ))}
      </div>

      {form && (
        <div className="mb-6 space-y-5 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="font-medium text-slate-900">New assistant</h2>

          <section>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">1 · Identity</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <input value={form.name} onChange={(e) => patch({ name: e.target.value })} placeholder="Assistant name"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
              <input value={form.role} onChange={(e) => patch({ role: e.target.value })} placeholder="Role (e.g. After-hours support)"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
              <input value={form.greeting} onChange={(e) => patch({ greeting: e.target.value })} placeholder="Greeting (first thing it says)"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2" />
            </div>
          </section>

          <section>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">2 · Intelligence</p>
            <textarea value={form.systemPrompt} onChange={(e) => patch({ systemPrompt: e.target.value })}
              placeholder="System prompt — how it should behave" rows={3}
              className="mb-2 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            <input value={form.model} onChange={(e) => patch({ model: e.target.value })} placeholder="Model"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm sm:w-64" />
          </section>

          <section>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">3 · Tools</p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(TOOLS).map(([k, label]) => (
                <button key={k} onClick={() => toggleTool(k)}
                  className={`rounded-full border px-3 py-1 text-xs ${
                    form.tools.includes(k)
                      ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}>
                  {label}
                </button>
              ))}
            </div>
          </section>

          <section>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">4 · Voice</p>
            <div className="flex flex-wrap items-center gap-3">
              <select value={form.voiceProvider} onChange={(e) => patch({ voiceProvider: e.target.value })}
                className="rounded-md border border-slate-300 px-2 py-2 text-sm">
                {PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <input value={form.voiceId} onChange={(e) => patch({ voiceId: e.target.value })} placeholder="Voice ID"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </section>

          <section>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">5 · Recording</p>
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={form.recordCalls} onChange={(e) => patch({ recordCalls: e.target.checked })}
                className="rounded border-slate-300" />
              Recording preference
            </label>
          </section>

          <div className="flex items-center gap-2 border-t border-slate-100 pt-4">
            <button onClick={create} disabled={busy}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60">
              Create assistant
            </button>
            <button onClick={() => setForm(null)} className="text-sm text-slate-500 hover:underline">Cancel</button>
          </div>
        </div>
      )}

      {preview && previewAssistant && (
        <VoicePreview
          key={`${preview.ownerId}:${preview.tenantId}:${preview.assistantId}`}
          assistantId={previewAssistant.id}
          name={previewAssistant.name}
          session={preview.session}
          onClose={() => {
            setPreview(null);
            previewButton.current?.focus();
          }}
        />
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Voice</th>
              <th className="px-4 py-3">Tools</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {assistants.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-900">{a.name}</p>
                  {a.role && <p className="text-xs text-slate-500">{a.role}</p>}
                  <button
                    type="button"
                    aria-label={`Test voice for ${a.name}`}
                    aria-expanded={previewAssistant?.id === a.id}
                    aria-controls={previewAssistant?.id === a.id ? "assistant-voice-preview" : undefined}
                    className="nx-workspace-button mt-2 min-h-11 whitespace-nowrap px-3"
                    onClick={(event) => {
                      if (previewAssistant?.id === a.id) {
                        setPreview(null);
                        return;
                      }
                      const scope = listScope.current;
                      if (!scope || scope.ownerId !== user.id || scope.tenantId !== user.tenantId || !browserSessionIsCurrent(scope.session)) {
                        setErr("The browser account changed. Reopen the page to start a new preview.");
                        return;
                      }
                      previewButton.current = event.currentTarget;
                      setPreview({ ...scope, assistantId: a.id });
                    }}
                  >
                    Test voice
                  </button>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  {a.voiceProvider}
                  {a.voiceId ? ` · ${a.voiceId}` : ""}
                </td>
                <td className="px-4 py-3 text-xs text-slate-500">{a.tools.length} tools</td>
                <td className="px-4 py-3">
                  <select aria-label={`Configuration status for ${a.name}`} value={a.status} onChange={(e) => changeStatus(a.id, e.target.value)}
                    className={`rounded-full border-0 px-2 py-0.5 text-xs ${STATUS_STYLE[a.status]}`}>
                    {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                  </select>
                </td>
                <td className="px-4 py-3 text-right">
                  <button onClick={() => remove(a.id)} className="text-xs text-red-600 hover:underline">Delete</button>
                </td>
              </tr>
            ))}
            {assistants.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-400">
                  No assistant configurations yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
