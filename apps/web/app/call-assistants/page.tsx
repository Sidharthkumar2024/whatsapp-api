"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession, type BrowserSessionSnapshot } from "../../src/lib/api";
import { VoicePreview } from "./voice-preview";
import { ModelPicker } from "./model-picker";

const STATUSES = ["DRAFT", "LIVE", "PAUSED"];
const STATUS_LABELS: Record<string, string> = { DRAFT: "Draft", LIVE: "Configured", PAUSED: "Paused" };
const VOICE_PROVIDERS = { ELEVENLABS: "ElevenLabs", GEMINI: "Google Gemini" };
const ASSISTANT_ROLES = ["Marketing", "Sales", "Customer Support", "Appointments"];
const formField = "nx-workspace-field mt-1 block min-h-11 w-full rounded-lg px-3 py-2";
const TOOLS: Record<string, string> = {
  BOOK_APPOINTMENT: "Book appointment",
  CHECK_ORDER_STATUS: "Order status",
  CAPTURE_LEAD: "Capture lead",
  TRANSFER_TO_HUMAN: "Transfer to human",
  ANSWER_FAQ: "Answer FAQ",
};
const STATUS_STYLE: Record<string, string> = {
  LIVE: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  DRAFT: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  PAUSED: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200",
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
  roleChoice: "",
  customRole: "",
  greeting: "",
  systemPrompt: "",
  model: "",
  voiceProvider: "ELEVENLABS",
  voiceId: "",
  tools: [] as string[],
  recordCalls: true,
};

export default function CallAssistantsPage() {
  const { user, access, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [assistants, setAssistants] = useState<Assistant[]>([]);
  const [stats, setStats] = useState<Stats>({ total: 0, live: 0, draft: 0, paused: 0 });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<(typeof BLANK & { session: BrowserSessionSnapshot }) | null>(null);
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
    const draft = form;
    if (busy) return;
    if (!draft?.name.trim()) {
      setErr("Give the assistant a name.");
      return;
    }
    const { session } = draft;
    if (!browserSessionIsCurrent(session)) {
      setErr("The browser account changed. Reopen the page to create an assistant.");
      return;
    }
    const role = draft.roleChoice === "custom" ? draft.customRole.trim() : draft.roleChoice;
    if (draft.roleChoice === "custom" && !role) {
      setErr("Enter a name for the custom role.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/call-assistants", {
        name: draft.name.trim(),
        role: role || undefined,
        greeting: draft.greeting || undefined,
        systemPrompt: draft.systemPrompt || undefined,
        model: draft.model || null,
        voiceProvider: draft.voiceProvider,
        voiceId: draft.voiceId || undefined,
        tools: draft.tools,
        recordCalls: draft.recordCalls,
      });
      if (browserSessionIsCurrent(session)) {
        setForm(null);
        await refresh();
      }
    } catch (e) {
      if (browserSessionIsCurrent(session)) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to create assistant.");
      }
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

  if (loading || !user) return <PortalLoading />;

  const canManageProviders = RolePermissions[user.role].includes(Permissions.AI_PROVIDER_MANAGE) &&
    (!access || access.permissions.includes(Permissions.AI_PROVIDER_MANAGE));
  const previewAssistant = preview && preview.ownerId === user.id && preview.tenantId === user.tenantId
    ? assistants.find((assistant) => assistant.id === preview.assistantId)
    : undefined;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">AI Call Assistants</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Save the assistant’s greeting, model, voice and tools.</p>
        </div>
        {!form && (
          <button
            onClick={() => {
              setPreview(null);
              setErr(null);
              setForm({ ...BLANK, session: captureBrowserSession() });
            }}
            className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4"
          >
            + New assistant
          </button>
        )}
      </header>

      <p className="mb-6 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm text-[var(--nx-text)]">
        <strong>Browser voice preview.</strong> Live AI calling and recording are currently unavailable.
      </p>

      {err && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Total", stats.total],
          ["Configured", stats.live],
          ["Drafts", stats.draft],
          ["Paused", stats.paused],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
            <p className="text-xs uppercase tracking-wide text-[var(--nx-muted)]">{label}</p>
            <p className="mt-1 text-2xl font-semibold text-[var(--nx-text)]">{value}</p>
          </div>
        ))}
      </div>

      {form && (
        <form onSubmit={(event) => { event.preventDefault(); void create(); }} aria-busy={busy}
          className="mb-6 space-y-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)]">
          <h2 className="text-lg font-semibold">New assistant</h2>

          <section>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">Assistant name
                <input value={form.name} onChange={(e) => patch({ name: e.target.value })} maxLength={120}
                  placeholder="e.g. Nexa Marketing Assistant" className={formField} />
              </label>
              <label className="text-sm font-medium">Role
                <select value={form.roleChoice} onChange={(e) => patch({ roleChoice: e.target.value })} className={formField}>
                  <option value="">Choose a role</option>
                  {ASSISTANT_ROLES.map((role) => <option key={role}>{role}</option>)}
                  <option value="custom">Custom</option>
                </select>
              </label>
              {form.roleChoice === "custom" && (
                <label className="text-sm font-medium sm:col-span-2">Custom role
                  <input value={form.customRole} onChange={(e) => patch({ customRole: e.target.value })} maxLength={120}
                    placeholder="e.g. After-hours support" className={formField} />
                </label>
              )}
              <label className="text-sm font-medium sm:col-span-2">Greeting
                <input value={form.greeting} onChange={(e) => patch({ greeting: e.target.value })} maxLength={600}
                  placeholder="What the assistant says first" className={formField} />
              </label>
            </div>
          </section>

          <section className="space-y-4">
            <label className="block text-sm font-medium">Assistant instructions
              <textarea value={form.systemPrompt} onChange={(e) => patch({ systemPrompt: e.target.value })}
                maxLength={4000} rows={3} placeholder="Describe how the assistant should respond" className={formField} />
            </label>
            <ModelPicker value={form.model} onChange={(model) => patch({ model })} session={form.session}
              canManageProviders={canManageProviders} />
          </section>

          <fieldset className="min-w-0">
            <legend className="text-sm font-medium">Tools</legend>
            <p className="mb-3 mt-1 text-xs text-[var(--nx-muted)]">Save actions for future live calls. Voice Preview tests the spoken reply.</p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(TOOLS).map(([k, label]) => (
                <button key={k} type="button" onClick={() => toggleTool(k)} aria-pressed={form.tools.includes(k)}
                  className={`nx-workspace-button min-h-11 px-3 ${form.tools.includes(k) ? "nx-workspace-button-primary" : ""}`}>
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <section>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">Voice provider
                <select value={form.voiceProvider} onChange={(e) => patch({ voiceProvider: e.target.value })}
                  className={formField} aria-describedby="assistant-voice-help">
                  {Object.entries(VOICE_PROVIDERS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium">Voice ID
                <input value={form.voiceId} onChange={(e) => patch({ voiceId: e.target.value })} maxLength={120}
                  placeholder="Optional" className={formField} />
              </label>
            </div>
            <p id="assistant-voice-help" className="mt-2 text-xs text-[var(--nx-muted)]">Voice preferences are saved for live calling. Voice Preview uses Sarvam Shubh.</p>
          </section>

          <section>
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" checked={form.recordCalls} onChange={(e) => patch({ recordCalls: e.target.checked })}
                className="rounded border-slate-300" />
              Recording preference
            </label>
          </section>

          <div className="flex items-center gap-2 border-t border-[var(--nx-border)] pt-4">
            <button type="submit" disabled={busy}
              className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4 disabled:opacity-60">
              Create assistant
            </button>
            <button type="button" disabled={busy} onClick={() => { setForm(null); setErr(null); }} className="nx-workspace-button min-h-10 px-3">Cancel</button>
          </div>
        </form>
      )}

      {preview && previewAssistant && (
        <VoicePreview
          key={`${preview.ownerId}:${preview.tenantId}:${preview.assistantId}`}
          assistantId={previewAssistant.id}
          name={previewAssistant.name}
          preferredModel={previewAssistant.model}
          session={preview.session}
          onClose={() => {
            setPreview(null);
            previewButton.current?.focus();
          }}
        />
      )}

      <div className="overflow-x-auto rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)]">
        <table className="w-full text-sm">
          <thead className="bg-[var(--nx-surface-raised)] text-left text-xs uppercase tracking-wide text-[var(--nx-muted)]">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Voice</th>
              <th className="px-4 py-3">Tools</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--nx-border)]">
            {assistants.map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3">
                  <p className="font-medium text-[var(--nx-text)]">{a.name}</p>
                  {a.role && <p className="text-xs text-[var(--nx-muted)]">{a.role}</p>}
                  {a.model && <p className="text-xs text-[var(--nx-muted)]">{a.model}</p>}
                  <button
                    type="button"
                    aria-label={`Test voice for ${a.name}`}
                    aria-expanded={previewAssistant?.id === a.id}
                    aria-controls={previewAssistant?.id === a.id ? "assistant-voice-preview" : undefined}
                    className="nx-workspace-button mt-2 min-h-10 whitespace-nowrap px-3"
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
                <td className="px-4 py-3 text-xs text-[var(--nx-muted)]">
                  {VOICE_PROVIDERS[a.voiceProvider as keyof typeof VOICE_PROVIDERS] ?? a.voiceProvider}
                  {a.voiceId ? ` · ${a.voiceId}` : ""}
                </td>
                <td className="px-4 py-3 text-xs text-[var(--nx-muted)]">{a.tools.length} tools</td>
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
                <td colSpan={5} className="px-4 py-10 text-center text-sm text-[var(--nx-muted)]">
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
