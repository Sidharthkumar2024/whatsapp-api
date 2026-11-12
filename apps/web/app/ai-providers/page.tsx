"use client";

// AI Providers admin (Complete Planning PDF §2.10). Surfaces the AI Provider
// Hub: configure providers + fallback order, test connectivity against the
// linked Secret Vault key, and view spend from the cost manager. English-
// first; localisation + a vault-secret picker are follow-ups.

import { FormEvent, useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

const PROVIDERS = ["OPENAI", "ANTHROPIC", "GEMINI", "DEEPSEEK", "GROK", "GROQ", "MISTRAL", "OPENROUTER", "AZURE_OPENAI", "REPLICATE", "CUSTOM"] as const;
const PROVIDER_LABEL: Record<string, string> = {
  OPENAI: "OpenAI", ANTHROPIC: "Anthropic", GEMINI: "Google Gemini", DEEPSEEK: "DeepSeek", GROK: "xAI Grok", GROQ: "Groq",
  MISTRAL: "Mistral", OPENROUTER: "OpenRouter", AZURE_OPENAI: "Azure OpenAI", REPLICATE: "Replicate (images)", CUSTOM: "Other (OpenAI-compatible)",
};
const ACTION_LABEL: Record<string, string> = {
  created: "Added", updated: "Settings changed", key_changed: "Key changed", deleted: "Deleted", test: "Connection test", call: "Used",
};

interface KeyEvent {
  id: string; configId: string; provider: string; label: string; action: string; ok: boolean; model: string | null; feature: string | null;
  inputTokens: number | null; outputTokens: number | null; detail: string | null; createdAt: string;
}
const KINDS = ["TEXT", "IMAGE", "VIDEO", "VOICE", "EMBEDDING"] as const;

interface ProviderConfig {
  id: string;
  provider: string;
  kind: string;
  label: string;
  defaultModel: string | null;
  baseUrl: string | null;
  priority: number;
  isDefault: boolean;
  status: string;
  hasKey: boolean;
}

interface UsageSummary {
  sinceDays: number;
  totalEvents: number;
  totalCostCents: number;
  byModel: Array<{ key: string; events: number; costCents: number }>;
}

interface TestResult {
  ok: boolean;
  message: string;
}

function dollars(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

export default function AiProvidersPage() {
  const { user, features, loading, signOut } = useAuth({ required: true });
  const [items, setItems] = useState<ProviderConfig[]>([]);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [provider, setProvider] = useState<string>("OPENAI");
  const [kind, setKind] = useState<string>("TEXT");
  const [label, setLabel] = useState("");
  const [defaultModel, setDefaultModel] = useState("");
  const [secretId, setSecretId] = useState("");
  const [priority, setPriority] = useState(100);
  const [baseUrl, setBaseUrl] = useState("");
  const [activity, setActivity] = useState<KeyEvent[] | null>(null);
  const [activityFor, setActivityFor] = useState<ProviderConfig | null>(null);
  const needsBaseUrl = provider === "AZURE_OPENAI" || provider === "CUSTOM";
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    try {
      setErr(null);
      setItems(await api.get<ProviderConfig[]>("/api/v1/ai-providers"));
      setUsage(await api.get<UsageSummary>("/api/v1/ai-providers/usage?days=30"));
      await loadActivity(activityFor);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load AI providers.");
    }
  }

  async function loadActivity(config: ProviderConfig | null) {
    setActivityFor(config);
    try {
      setActivity(await api.get<KeyEvent[]>(config ? `/api/v1/ai-providers/${config.id}/activity?limit=100` : "/api/v1/ai-providers/activity?limit=100"));
    } catch {
      setActivity(null);
    }
  }

  useEffect(() => {
    if (user) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function addProvider(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/ai-providers", {
        provider,
        kind,
        label: label.trim(),
        defaultModel: defaultModel.trim() || undefined,
        secretId: secretId.trim() || undefined,
        baseUrl: needsBaseUrl && baseUrl.trim() ? baseUrl.trim() : undefined,
        priority,
      });
      setBaseUrl("");
      setLabel("");
      setDefaultModel("");
      setSecretId("");
      setPriority(100);
      setNotice("Provider added.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to add provider.");
    } finally {
      setBusy(false);
    }
  }

  async function testProvider(id: string) {
    setErr(null);
    setNotice(null);
    try {
      const r = await api.post<TestResult>(`/api/v1/ai-providers/${id}/test`, {});
      setNotice(`${r.ok ? "OK" : "Failed"}: ${r.message}`);
      await loadActivity(activityFor);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Test failed.");
    }
  }

  async function setDefault(id: string) {
    try {
      await api.post(`/api/v1/ai-providers/${id}/set-default`, {});
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to set default.");
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this provider config?")) return;
    try {
      await api.delete(`/api/v1/ai-providers/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete.");
    }
  }

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">AI</p>
        <h1 className="text-2xl font-semibold text-slate-950">AI providers</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Configure providers and fallback order. Requests try the default first,
          then the rest by ascending priority. Keys live in the Secret Vault.
          {user.role === "BUSINESS_ADMIN" && " Your AI bots use these keys first; replies on your own keys don't use NexaFlow AI credits but count toward your monthly AI limit."}
        </p>
      </div>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}</div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>
      )}

      {usage && (
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          <SummaryCard label="AI spend (30d)" value={dollars(usage.totalCostCents)} />
          <SummaryCard label="Requests (30d)" value={String(usage.totalEvents)} />
          <SummaryCard
            label="Top model"
            value={usage.byModel[0]?.key ?? "—"}
          />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[360px,1fr]">
        <form onSubmit={addProvider} className="h-fit rounded-md border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-base font-semibold text-slate-950">Add provider</h2>
          <label className="mt-4 block text-sm font-medium text-slate-700">
            Provider
            <select value={provider} onChange={(e) => setProvider(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {PROVIDERS.map((p) => <option key={p} value={p}>{PROVIDER_LABEL[p] ?? p}</option>)}
            </select>
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Kind
            <select value={kind} onChange={(e) => setKind(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm">
              {KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Label
            <input value={label} onChange={(e) => setLabel(e.target.value)} required maxLength={120} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          {needsBaseUrl && (
            <label className="mt-3 block text-sm font-medium text-slate-700">
              {provider === "AZURE_OPENAI" ? "Azure resource endpoint" : "Base URL"}
              <input type="url" required value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={provider === "AZURE_OPENAI" ? "https://your-resource.openai.azure.com" : "https://api.example.com/v1"} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
            </label>
          )}
          <label className="mt-3 block text-sm font-medium text-slate-700">
            {provider === "AZURE_OPENAI" ? "Deployment name" : "Default model (optional)"}
            <input value={defaultModel} required={provider === "AZURE_OPENAI"} onChange={(e) => setDefaultModel(e.target.value)} placeholder={provider === "AZURE_OPENAI" ? "e.g. gpt-4o-prod" : "e.g. gpt-4o-mini"} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Vault secret id (optional)
            <input value={secretId} onChange={(e) => setSecretId(e.target.value)} placeholder="sv_..." className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs" />
          </label>
          <label className="mt-3 block text-sm font-medium text-slate-700">
            Priority (lower = tried first)
            <input type="number" value={priority} min={0} max={10000} onChange={(e) => setPriority(Number(e.target.value))} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <button type="submit" disabled={busy} className="mt-5 w-full rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? "Adding..." : "Add provider"}
          </button>
        </form>

        <section className="rounded-md border border-slate-200 bg-white shadow-sm">
          {items.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No providers configured yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Provider</th>
                    <th className="px-4 py-3 font-semibold">Label</th>
                    <th className="px-4 py-3 font-semibold">Model</th>
                    <th className="px-4 py-3 font-semibold">Priority</th>
                    <th className="px-4 py-3 font-semibold">Key</th>
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-950">{PROVIDER_LABEL[it.provider] ?? it.provider}</div>
                        <div className="text-xs text-slate-500">{it.kind}{it.isDefault ? " · default" : ""}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{it.label}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{it.defaultModel ?? "—"}</td>
                      <td className="px-4 py-3 text-slate-600">{it.priority}</td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${it.hasKey ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                          {it.hasKey ? "linked" : "none"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button onClick={() => void testProvider(it.id)} className="mr-2 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Test</button>
                        <button onClick={() => void loadActivity(it)} className="mr-2 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Activity</button>
                        {!it.isDefault && (
                          <button onClick={() => void setDefault(it.id)} className="mr-2 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Set default</button>
                        )}
                        <button onClick={() => void remove(it.id)} className="rounded-md border border-red-200 px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50">Delete</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section aria-labelledby="key-activity" className="mt-6 rounded-md border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div>
            <h2 id="key-activity" className="text-base font-semibold text-slate-950">Key activity</h2>
            <p className="text-xs text-slate-500">When keys were added, changed, tested, used or failed. Keys themselves are never shown or stored here.</p>
          </div>
          {activityFor && (
            <button onClick={() => void loadActivity(null)} className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Showing {activityFor.label} · show all
            </button>
          )}
        </div>
        {!activity ? (
          <p className="p-4 text-sm text-slate-500">Loading…</p>
        ) : activity.length === 0 ? (
          <p className="p-4 text-sm text-slate-500">No key activity yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr><th className="px-4 py-2">When</th><th className="px-4 py-2">Provider</th><th className="px-4 py-2">What</th><th className="px-4 py-2">Result</th><th className="px-4 py-2">Details</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activity.map((ev) => (
                  <tr key={ev.id}>
                    <td className="whitespace-nowrap px-4 py-2 text-xs text-slate-500">{new Date(ev.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</td>
                    <td className="px-4 py-2"><span className="font-medium text-slate-900">{ev.label}</span><span className="block text-xs text-slate-500">{PROVIDER_LABEL[ev.provider] ?? ev.provider}</span></td>
                    <td className="px-4 py-2 text-slate-700">{ACTION_LABEL[ev.action] ?? ev.action}{ev.feature ? <span className="block text-xs text-slate-500">{ev.feature.startsWith("ai_agent:") ? "AI bot" : ev.feature}</span> : null}</td>
                    <td className="px-4 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${ev.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{ev.ok ? "OK" : "Failed"}</span></td>
                    <td className="px-4 py-2 text-xs text-slate-600">
                      {ev.model && <span className="font-mono">{ev.model}</span>}
                      {ev.inputTokens != null && <span> · {(ev.inputTokens + (ev.outputTokens ?? 0)).toLocaleString()} tokens</span>}
                      {ev.detail && <span className="block">{ev.detail}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </DashboardShell>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-xs font-bold uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-1 text-xl font-semibold text-slate-950">{value}</div>
    </div>
  );
}
