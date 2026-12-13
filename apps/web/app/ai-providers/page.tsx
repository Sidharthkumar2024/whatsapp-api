"use client";

// AI Providers admin (Complete Planning PDF §2.10). Surfaces the AI Provider
// Hub: configure providers + fallback order, test connectivity against the
// linked Secret Vault key, and view spend from the cost manager. English-
// first; localisation + a vault-secret picker are follow-ups.

import { Permissions, RolePermissions } from "@nexaflow/shared";
import { FormEvent, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Plug, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { ModernAlert } from "../../src/components/ui/ModernUI";
import { AiDeleteButton } from "../../src/components/AiDeleteButton";
import { AiKnowledgeNav } from "../../src/components/AiKnowledgeNav";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useScopedUiSession } from "../../src/hooks/useScopedUiSession";
import { canEditPlatformOperations, platformActorUiKey } from "../../src/lib/platformNavigation";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT } from "../../src/lib/api";
import { isImpersonating } from "../../src/lib/jwtDecode";

const PROVIDERS = ["OPENAI", "ANTHROPIC", "GEMINI", "DEEPSEEK", "GROK", "GROQ", "MISTRAL", "OPENROUTER", "AZURE_OPENAI", "REPLICATE", "CUSTOM"] as const;
const PROVIDER_LABEL: Record<string, string> = {
  OPENAI: "OpenAI", ANTHROPIC: "Anthropic", GEMINI: "Google Gemini", DEEPSEEK: "DeepSeek", GROK: "xAI Grok", GROQ: "Groq",
  MISTRAL: "Mistral", OPENROUTER: "OpenRouter", AZURE_OPENAI: "Azure OpenAI", REPLICATE: "Replicate (images)", CUSTOM: "Other (OpenAI-compatible)",
};
const PROVIDER_ICONS: Record<string, string> = {
  OPENAI: "openai", ANTHROPIC: "claude", GEMINI: "gemini", GROQ: "groq",
  MISTRAL: "mistral", DEEPSEEK: "deepseek", GROK: "grok", OPENROUTER: "openrouter",
  AZURE_OPENAI: "azure", REPLICATE: "replicate",
};
const VAULT_PROVIDERS = new Set(["OPENAI", "ANTHROPIC", "GEMINI", "DEEPSEEK", "GROK", "REPLICATE"]);
const VOICE_PREVIEW_PROVIDERS = new Set(["OPENAI", "ANTHROPIC", "GEMINI"]);
const CUSTOMER_MODULES = [
  { id: "AI_AGENTS", label: "AI Agents", description: "AI bot replies, playground runs and AI Agent steps in chatbot flows." },
  { id: "VOICE_PREVIEW", label: "Voice Preview", description: "Choose this model for a browser voice preview when your workspace has Voice Preview enabled." },
  { id: "COPYWRITING", label: "Copywriting", description: "Generate reviewed text drafts in AI Studio and Ads planner using your own provider account." },
  { id: "ADS_OPTIMIZER", label: "Ads optimizer", description: "Analyze connected Meta ad performance. Suggestions never change your live ads." },
] as const;
type CustomerModule = typeof CUSTOMER_MODULES[number]["id"];
const providerField = "nx-workspace-field mt-1 min-h-11 w-full rounded-lg";
const ACTION_LABEL: Record<string, string> = {
  created: "Added", updated: "Settings changed", key_changed: "Key changed", deleted: "Deleted", test: "Connection test", call: "Used",
};

interface KeyEvent {
  id: string; configId: string; provider: string; label: string; action: string; ok: boolean; model: string | null; feature: string | null;
  inputTokens: number | null; outputTokens: number | null; detail: string | null; createdAt: string;
}
const KINDS = ["TEXT", "EMBEDDING"] as const;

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
  modules?: CustomerModule[] | null;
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

function supportsVoicePreview(provider: string, baseUrl?: string | null) {
  return VOICE_PREVIEW_PROVIDERS.has(provider) && !baseUrl?.trim();
}

function supportsModule(module: CustomerModule, provider: string, baseUrl?: string | null) {
  if (module === "VOICE_PREVIEW") return supportsVoicePreview(provider, baseUrl);
  return module === "AI_AGENTS" || provider !== "REPLICATE";
}

function effectiveModules(provider: string, baseUrl: string | null, modules?: CustomerModule[] | null) {
  return CUSTOMER_MODULES.filter(({ id }) =>
    supportsModule(id, provider, baseUrl) &&
    (modules == null ? id === "AI_AGENTS" || id === "VOICE_PREVIEW" : modules.includes(id)),
  );
}

function textConnection(items: ProviderConfig[], key: string) {
  return items.find(({ provider, kind }) => provider === key && kind === "TEXT") ?? null;
}

export default function AiProvidersPage() {
  const { user, access, features, loading, signOut } = useAuth({ required: true });
  if (loading || !user) return <p className="p-8 text-sm text-[var(--nx-muted)]">Loading…</p>;

  const canRead = RolePermissions[user.role].includes(Permissions.AI_PROVIDER_MANAGE) &&
    (!access || access.permissions.includes(Permissions.AI_PROVIDER_MANAGE));
  const canEdit = canRead && (user.role !== "SUPER_ADMIN" || canEditPlatformOperations(user.platformRole));
  const customerWorkspace = user.role === "BUSINESS_ADMIN" && Boolean(user.tenantId);
  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <AiKnowledgeNav current="/ai-providers" role={user.role} permissions={access?.permissions} knowledge={features?.knowledgeBase} agents={features?.aiAgents} />
      {canRead ? (
        <Suspense fallback={<p className="text-sm text-[var(--nx-muted)]">Loading AI providers…</p>}>
          <ProviderSetup key={platformActorUiKey(user, access?.permissions)} customerWorkspace={customerWorkspace} canEdit={canEdit} />
        </Suspense>
      ) : <p role="status" className="text-sm text-[var(--nx-muted)]">AI provider setup requires permission to manage AI providers.</p>}
    </DashboardShell>
  );
}

function ProviderSetup({ customerWorkspace, canEdit }: { customerWorkspace: boolean; canEdit: boolean }) {
  const requestedProvider = useSearchParams()?.get("provider");
  const handledProvider = useRef<string | null>(null);
  const { session, isCurrent, invalidated } = useScopedUiSession();
  const [sessionChanged, setSessionChanged] = useState(false);
  const canManageCustomerModules = canEdit && customerWorkspace && !isImpersonating(session.access);
  const [items, setItems] = useState<ProviderConfig[] | null>(null);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [provider, setProvider] = useState<string>("OPENAI");
  const [kind, setKind] = useState<string>("TEXT");
  const [label, setLabel] = useState("");
  const [defaultModel, setDefaultModel] = useState("");
  const [modules, setModules] = useState<CustomerModule[] | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [customModel, setCustomModel] = useState(false);
  const supportsModelList = !["AZURE_OPENAI", "CUSTOM", "REPLICATE"].includes(provider);
  const modelOptions = [...new Set([
    ...(provider === "OPENAI" && !models.length ? ["gpt-4.1-mini", "gpt-4.1", "gpt-4.1-nano"] : models),
    ...(defaultModel && !customModel ? [defaultModel] : []),
  ])];
  const [apiKey, setApiKey] = useState("");
  const [editing, setEditing] = useState<ProviderConfig | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [enabled, setEnabled] = useState(true);
  const setupDialog = useRef<HTMLDialogElement>(null);
  const [priority, setPriority] = useState(100);
  const [baseUrl, setBaseUrl] = useState("");
  const [activity, setActivity] = useState<KeyEvent[] | null>(null);
  const [activityFor, setActivityFor] = useState<ProviderConfig | null>(null);
  const needsBaseUrl = provider === "AZURE_OPENAI" || provider === "CUSTOM";
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const moduleEditor = canManageCustomerModules && kind === "TEXT";
  const selectedModules = effectiveModules(provider, baseUrl, modules);

  const loadActivity = useCallback(async (config: ProviderConfig | null) => {
    if (!isCurrent()) return;
    setActivityFor(config);
    try {
      const events = await api.get<KeyEvent[]>(config ? `/api/v1/ai-providers/${config.id}/activity?limit=100` : "/api/v1/ai-providers/activity?limit=100");
      if (isCurrent()) setActivity(events);
    } catch {
      if (isCurrent()) setActivity(null);
    }
  }, [isCurrent]);

  const refresh = useCallback(async (config: ProviderConfig | null) => {
    if (!isCurrent()) return;
    try {
      setErr(null);
      const providers = await api.get<ProviderConfig[]>("/api/v1/ai-providers?includeDisabled=true");
      if (!isCurrent()) return;
      setItems(providers);
      const summary = await api.get<UsageSummary>("/api/v1/ai-providers/usage?days=30");
      if (!isCurrent()) return;
      setUsage(summary);
      await loadActivity(config);
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to load AI providers.");
    }
  }, [loadActivity, isCurrent]);

  useEffect(() => {
    const sessionChange = () => {
      if (isCurrent()) return;
      setApiKey("");
      setSetupOpen(false);
      setSessionChanged(true);
    };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, sessionChange);
    window.addEventListener("storage", sessionChange);
    sessionChange();
    void refresh(null);
    return () => {
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, sessionChange);
      window.removeEventListener("storage", sessionChange);
    };
  }, [refresh, isCurrent]);

  useEffect(() => {
    const dialog = setupDialog.current;
    if (setupOpen && dialog && !dialog.open) dialog.showModal();
    if (!setupOpen && dialog?.open) dialog.close();
  }, [setupOpen]);

  const openSetup = useCallback((key: string, config: ProviderConfig | null = null) => {
    if (!canEdit || !isCurrent()) return;
    setProvider(key);
    setEditing(config);
    setKind(config?.kind ?? "TEXT");
    setLabel(config?.label ?? PROVIDER_LABEL[key]);
    setDefaultModel(config?.defaultModel ?? "");
    setModules(config?.modules ?? null);
    setModels([]);
    setCustomModel(false);
    setBaseUrl(config?.baseUrl ?? "");
    setPriority(config?.priority ?? 100);
    setEnabled(config?.status !== "DISABLED");
    setApiKey("");
    setSetupError(null);
    setSetupOpen(true);
  }, [canEdit, isCurrent]);

  useEffect(() => {
    if (!requestedProvider || !VOICE_PREVIEW_PROVIDERS.has(requestedProvider)) {
      handledProvider.current = null;
      return;
    }
    if (!canManageCustomerModules || !items || setupOpen || handledProvider.current === requestedProvider || !isCurrent()) return;
    handledProvider.current = requestedProvider;
    openSetup(requestedProvider, textConnection(items, requestedProvider));
  }, [canManageCustomerModules, items, openSetup, requestedProvider, isCurrent, setupOpen]);

  function toggleModule(id: CustomerModule) {
    const current = selectedModules.map((option) => option.id);
    setModules(current.includes(id) ? current.filter((moduleId) => moduleId !== id) : [...current, id]);
  }

  async function loadModels() {
    if (!canEdit || !isCurrent()) return;
    setLoadingModels(true);
    setSetupError(null);
    try {
      const results = await api.post<string[]>("/api/v1/ai-providers/models", {
        provider, apiKey: apiKey.trim() || undefined, configId: editing?.id,
      });
      if (!isCurrent()) return;
      setModels(results);
      if (!results.length) setSetupError("This provider returned no models for this key.");
    } catch (error) {
      if (isCurrent()) setSetupError(error instanceof ApiClientError ? error.message : "Unable to load models.");
    } finally {
      setLoadingModels(false);
    }
  }

  async function addProvider(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canEdit || busy || !isCurrent()) return;
    setBusy(true);
    setSetupError(null);
    setNotice(null);
    let unlinkedSecret: string | undefined;
    try {
      if (apiKey.trim()) {
        const secret = await api.post<{ id: string }>("/api/v1/secret-vault", {
          provider: VAULT_PROVIDERS.has(provider) ? provider : "CUSTOM",
          label: `${PROVIDER_LABEL[provider]} · ${crypto.randomUUID()}`,
          value: apiKey.trim(),
        });
        if (!isCurrent()) return;
        unlinkedSecret = secret.id;
        setApiKey("");
      }
      const settings = {
        label: label.trim(),
        defaultModel: defaultModel.trim() || null,
        secretId: unlinkedSecret,
        baseUrl: needsBaseUrl ? baseUrl.trim() : undefined,
        priority,
        ...(moduleEditor ? { modules: selectedModules.map(({ id }) => id) } : {}),
      };
      const status = enabled ? "ACTIVE" : "DISABLED";
      const saved = editing
        ? await api.patch<ProviderConfig>(`/api/v1/ai-providers/${editing.id}`, { ...settings, status })
        : await api.post<ProviderConfig>("/api/v1/ai-providers", { ...settings, provider, kind, status });
      unlinkedSecret = undefined;
      if (!isCurrent()) return;
      if (enabled) {
        try {
          const result = await api.post<TestResult>(`/api/v1/ai-providers/${saved.id}/test`, {});
          if (isCurrent()) setNotice(result.ok ? "Provider saved. Connection test passed." : `Provider saved. Test failed: ${result.message}`);
        } catch {
          if (isCurrent()) setNotice("Provider saved. The connection test could not complete.");
        }
      } else setNotice("Provider saved and disabled.");
      if (!isCurrent()) return;
      setSetupOpen(false);
      await refresh(activityFor);
    } catch (e) {
      if (!isCurrent()) return;
      if (unlinkedSecret && e instanceof ApiClientError && e.status >= 400 && e.status < 500) {
        await api.delete(`/api/v1/secret-vault/${unlinkedSecret}`).catch(() => {});
      }
      if (isCurrent()) setSetupError(e instanceof ApiClientError ? e.message : "Unable to save provider.");
    } finally {
      setBusy(false);
    }
  }

  async function testProvider(id: string) {
    if (!canEdit || !isCurrent()) return;
    setErr(null);
    setNotice(null);
    try {
      const r = await api.post<TestResult>(`/api/v1/ai-providers/${id}/test`, {});
      if (!isCurrent()) return;
      setNotice(`${r.ok ? "OK" : "Failed"}: ${r.message}`);
      await loadActivity(activityFor);
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Test failed.");
    }
  }

  async function setDefault(id: string) {
    if (!canEdit || !isCurrent()) return;
    try {
      await api.post(`/api/v1/ai-providers/${id}/set-default`, {});
      await refresh(activityFor);
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to set default.");
    }
  }

  async function remove(id: string) {
    if (!canEdit || busy || !isCurrent()) return;
    setBusy(true);
    try {
      await api.delete(`/api/v1/ai-providers/${id}`);
      await refresh(activityFor?.id === id ? null : activityFor);
    } catch (e) {
      if (isCurrent()) setErr(e instanceof ApiClientError ? e.message : "Unable to delete.");
    } finally {
      setBusy(false);
    }
  }

  if (sessionChanged || invalidated) return <p role="status" className="text-sm text-[var(--nx-muted)]">The browser account changed. Reopen AI providers to continue.</p>;

  return (
    <>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">AI</p>
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">AI providers</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">
          Configure providers and fallback order. Requests try the default first,
          then the rest by ascending priority. Keys live in the Secret Vault.
          {customerWorkspace && " Your AI bots use these keys first; replies on your own keys don't use NexaFlow AI credits but count toward your monthly AI limit."}
        </p>
        {customerWorkspace && <p className="mt-2 max-w-2xl text-sm text-[var(--nx-muted)]">Enable Copywriting for AI Studio and Ads planner text, or Ads optimizer for Meta campaign analysis. These two tools require your own selected connection and never fall back to a platform key or debit a Nexa Flow wallet. Ad image variations separately require a successfully tested OpenAI key. Provider bills are authoritative; recorded usage amounts can omit unknown provider costs.</p>}
      </div>

      {!canEdit && <p role="status" className="nx-surface mb-4 p-3 text-sm text-[var(--nx-muted)]">Your platform role is read-only. Provider configuration and activity remain visible; connection changes and tests require Owner or Operations.</p>}
      {err && (
        <ModernAlert type="error" title="AI provider request failed" message={err} onDismiss={() => setErr(null)} dismissLabel="Dismiss provider error" className="mb-4" />
      )}
      {notice && (
        <ModernAlert type="success" title="AI provider updated" message={notice} onDismiss={() => setNotice(null)} dismissLabel="Dismiss provider update" className="mb-4" />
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

      <section aria-label="AI providers" className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {PROVIDERS.filter(key => key !== "REPLICATE").map(key => {
          const config = textConnection(items ?? [], key);
          const icon = PROVIDER_ICONS[key];
          return <button type="button" key={key} disabled={!canEdit} aria-haspopup={canEdit ? "dialog" : undefined} onClick={() => openSetup(key, config)}
            className="flex min-h-24 items-start gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-left hover:border-[var(--nx-control-selected-border)] hover:bg-[var(--nx-surface-raised)]">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-white text-slate-800">
              {icon ? <img src={`/ai-providers/${icon}.svg`} alt="" className="size-6" /> : <Plug size={22} aria-hidden="true" />}
            </span>
            <span className="min-w-0"><span className="block font-semibold text-[var(--nx-text)]">{PROVIDER_LABEL[key]}</span>
              <span className="mt-1 block text-xs text-[var(--nx-muted)]">{config?.hasKey ? config.status === "DISABLED" ? "Disabled" : config.defaultModel || "Key saved" : canEdit ? "Not connected · Add API key" : "Not connected"}</span>
            </span>
          </button>;
        })}
      </section>
      {canEdit && <dialog ref={setupDialog} aria-labelledby="provider-setup-title" onCancel={event => { event.preventDefault(); if (!busy && !loadingModels) { setApiKey(""); setSetupOpen(false); } }}
        className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55">
        <form onSubmit={addProvider} className="space-y-4">
          <header className="flex items-center justify-between gap-3">
            <h2 id="provider-setup-title" className="text-lg font-semibold">{PROVIDER_LABEL[provider]}</h2>
            <button type="button" disabled={busy || loadingModels} onClick={() => { setApiKey(""); setSetupOpen(false); }} aria-label="Close provider setup" className="nx-workspace-button size-9 px-0"><X size={16} aria-hidden="true" /></button>
          </header>
          <label className="block text-sm font-medium">API key
            <input type="password" autoComplete="off" spellCheck={false} value={apiKey} required={!editing?.hasKey}
              placeholder={editing?.hasKey ? "Enter a new key to replace the saved key" : "Paste your API key"}
              onChange={event => setApiKey(event.target.value)} className={providerField} />
          </label>
          {supportsModelList && <div>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="provider-default-model" className="text-sm font-medium">Default model</label>
              <button type="button" onClick={() => void loadModels()}
                disabled={busy || loadingModels || (!apiKey.trim() && !editing?.hasKey)}
                className="nx-workspace-button rounded-lg">{loadingModels ? "Loading…" : "Load models"}</button>
            </div>
            <select id="provider-default-model" value={customModel ? "__custom" : defaultModel}
              onChange={event => {
                setCustomModel(event.target.value === "__custom");
                setDefaultModel(event.target.value === "__custom" ? "" : event.target.value);
              }} className={`${providerField} nx-workspace-select`}>
              <option value="">Use provider default</option>
              {modelOptions.map(model => <option key={model} value={model}>{model}</option>)}
              <option value="__custom">Enter a model ID</option>
            </select>
          </div>}
          {(!supportsModelList || customModel) && <label className="block text-sm font-medium">
            {provider === "AZURE_OPENAI" ? "Deployment name" : "Model ID"}
            <input value={defaultModel} required onChange={event => setDefaultModel(event.target.value)} className={providerField} />
          </label>}
          {needsBaseUrl && <label className="block text-sm font-medium">{provider === "AZURE_OPENAI" ? "Azure resource endpoint" : "Base URL"}
            <input type="url" required value={baseUrl} onChange={event => setBaseUrl(event.target.value)} className={providerField} />
          </label>}
          {moduleEditor && (
            <fieldset className="space-y-2 rounded-lg border border-[var(--nx-border)] p-3" disabled={busy}>
              <legend className="px-1 text-sm font-semibold">Modules</legend>
              {CUSTOMER_MODULES.map(({ id, label: moduleLabel, description }) => {
                const available = supportsModule(id, provider, baseUrl);
                return (
                  <label key={id} className="flex min-h-11 items-center gap-3 rounded-lg bg-[var(--nx-surface-raised)] px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label={moduleLabel}
                      aria-describedby={`provider-module-${id}`}
                      checked={selectedModules.some((choice) => choice.id === id)}
                      disabled={!available}
                      onChange={() => toggleModule(id)}
                      className="size-4 shrink-0"
                    />
                    <span>
                      <span className="block text-sm font-medium">{moduleLabel}</span>
                      <span id={`provider-module-${id}`} className="block text-xs text-[var(--nx-muted)]">
                        {available ? description : id === "VOICE_PREVIEW" ? "Voice Preview uses official OpenAI, Claude and Gemini text connections." : "Choose a supported text AI provider for this module. Replicate is for images."}
                      </span>
                    </span>
                  </label>
                );
              })}
            </fieldset>
          )}
          <details className="rounded-lg border border-[var(--nx-border)] px-3 py-2">
            <summary className="cursor-pointer text-sm font-medium">Advanced settings</summary>
            <label className="mt-3 block text-sm">Label<input value={label} onChange={event => setLabel(event.target.value)} required maxLength={120} className={providerField} /></label>
            {!editing && <label className="mt-3 block text-sm">Kind<select value={kind} onChange={event => setKind(event.target.value)} className={`${providerField} nx-workspace-select`}>{KINDS.map(k => <option key={k} value={k}>{k === "TEXT" ? "Chat and replies" : "Knowledge embeddings"}</option>)}</select></label>}
            <label className="mt-3 block text-sm">Fallback priority<input type="number" min={0} max={10000} value={priority} onChange={event => setPriority(Number(event.target.value))} className={providerField} /></label>
          </details>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" role="switch" checked={enabled} onChange={event => setEnabled(event.target.checked)} className="size-4" />Enabled</label>
          {setupError && <p role="alert" className="nx-action-danger text-sm">{setupError}</p>}
          <div className="flex justify-end border-t border-[var(--nx-border)] pt-3">
            <button type="submit" disabled={busy || loadingModels || (!apiKey.trim() && !editing?.hasKey)} className="nx-workspace-button nx-workspace-button-primary rounded-lg">{busy ? "Saving…" : enabled ? "Save & test" : "Save"}</button>
          </div>
        </form>
      </dialog>}

      <div>
        <section className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-sm">
          {items === null ? <p role="status" className="p-8 text-sm text-[var(--nx-muted)]">{err ? "Provider list unavailable. Reopen this page to retry." : "Loading providers…"}</p> : items.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--nx-muted)]">No providers configured yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-[var(--nx-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Provider</th>
                    <th className="px-4 py-3 font-semibold">Label</th>
                    <th className="px-4 py-3 font-semibold">Model</th>
                    {canManageCustomerModules && <th className="px-4 py-3 font-semibold">Modules</th>}
                    <th className="px-4 py-3 font-semibold">Priority</th>
                    <th className="px-4 py-3 font-semibold">Key</th>
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((it) => (
                    <tr key={it.id}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--nx-text)]">{PROVIDER_LABEL[it.provider] ?? it.provider}</div>
                        <div className="text-xs text-[var(--nx-muted)]">{it.kind}{it.isDefault ? " · default" : ""}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{it.label}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600">{it.defaultModel ?? "—"}</td>
                      {canManageCustomerModules && <td className="px-4 py-3 text-xs text-[var(--nx-muted)]">{it.kind === "TEXT" ? effectiveModules(it.provider, it.baseUrl, it.modules).map(({ label }) => label).join(", ") || "No modules selected" : "—"}</td>}
                      <td className="px-4 py-3 text-slate-600">{it.priority}</td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${it.hasKey ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
                          {it.hasKey ? "linked" : "none"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {canEdit && <><button onClick={() => openSetup(it.provider, it)} className="nx-workspace-button mr-2 rounded-lg px-2.5 text-xs">Edit</button>
                        <button onClick={() => void testProvider(it.id)} className="mr-2 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Test</button>
                        </>}<button onClick={() => void loadActivity(it)} className="mr-2 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Activity</button>
                        {canEdit && !it.isDefault && (
                          <button onClick={() => void setDefault(it.id)} className="mr-2 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Set default</button>
                        )}
                        {canEdit && <AiDeleteButton name={it.label} disabled={busy} onDelete={() => remove(it.id)} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section aria-labelledby="key-activity" className="mt-6 rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div>
            <h2 id="key-activity" className="text-base font-semibold text-[var(--nx-text)]">Key activity</h2>
            <p className="text-xs text-[var(--nx-muted)]">When keys were added, changed, tested, used or failed. Keys themselves are never shown or stored here.</p>
          </div>
          {activityFor && (
            <button onClick={() => void loadActivity(null)} className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              Showing {activityFor.label} · show all
            </button>
          )}
        </div>
        {!activity ? (
          <p className="p-4 text-sm text-[var(--nx-muted)]">Loading…</p>
        ) : activity.length === 0 ? (
          <p className="p-4 text-sm text-[var(--nx-muted)]">No key activity yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-[var(--nx-muted)]">
                <tr><th className="px-4 py-2">When</th><th className="px-4 py-2">Provider</th><th className="px-4 py-2">What</th><th className="px-4 py-2">Result</th><th className="px-4 py-2">Details</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activity.map((ev) => (
                  <tr key={ev.id}>
                    <td className="whitespace-nowrap px-4 py-2 text-xs text-[var(--nx-muted)]">{new Date(ev.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</td>
                    <td className="px-4 py-2"><span className="font-medium text-slate-900">{ev.label}</span><span className="block text-xs text-[var(--nx-muted)]">{PROVIDER_LABEL[ev.provider] ?? ev.provider}</span></td>
                    <td className="px-4 py-2 text-slate-700">{ACTION_LABEL[ev.action] ?? ev.action}{ev.feature ? <span className="block text-xs text-[var(--nx-muted)]">{ev.feature.startsWith("ai_agent:") ? "AI bot" : ev.feature}</span> : null}</td>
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
    </>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm">
      <div className="text-xs font-bold uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-1 text-xl font-semibold text-[var(--nx-text)]">{value}</div>
    </div>
  );
}
