"use client";

// AI Agent Builder dashboard (T-052 slices 1-4 frontend).
//
// All write paths go through routes shipped in slices 1-4.

import { FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { Bot, FlaskConical, Plus, RefreshCw, Search, Settings2, X } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { AiDeleteButton } from "../../src/components/AiDeleteButton";
import { AutomationChannelsNav } from "../../src/components/AutomationChannelsNav";
import { AiAgentChannelBindings } from "../../src/components/AiAgentChannelBindings";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession, type BrowserSessionSnapshot } from "../../src/lib/api";

type AgentStatus = "DRAFT" | "ACTIVE" | "DISABLED" | "ARCHIVED";
type Provider = "openai" | "anthropic";
type Fallback = "ESCALATE_TO_HUMAN" | "SEND_TEMPLATE" | "SILENT";

interface KnowledgeScope {
  knowledgeBaseId?: string;
  categories: string[];
  tags: string[];
  topK: number;
}

interface Agent {
  id: string;
  tenantId: string;
  name: string;
  description: string | null;
  persona: string;
  provider: string;
  model: string;
  temperature: number;
  maxTokens: number;
  knowledgeScope: KnowledgeScope;
  tools: string[];
  fallbackBehavior: Fallback;
  fallbackTemplateId: string | null;
  isDefault: boolean;
  status: AgentStatus;
  publishedAt: string | null;
  disabledAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface AgentListResponse {
  agents: Agent[];
  pagination: { page: number; limit: number; total: number };
}

interface TestRunResult {
  reply: string | null;
  toolCalls: Array<{ tool: string; arguments: Record<string, unknown> }>;
  citations: Array<{
    entryId: string;
    title: string;
    category: string;
    score: number;
    snippet: string;
  }>;
  escalated: boolean;
  escalationBehavior: Fallback | null;
  modelUsed: string | null;
  providerUsed: "anthropic" | "openai" | null;
  reason: string;
}

const PROVIDERS = ["openai", "anthropic"] as const;
const MODEL_PRESETS: Record<
  (typeof PROVIDERS)[number],
  Array<{ label: string; model: string; hint: string }>
> = {
  openai: [
    {
      label: "Fast support",
      model: "gpt-4o-mini",
      hint: "Low-latency inbox answers and test runs.",
    },
    {
      label: "High reasoning",
      model: "gpt-4o",
      hint: "Complex sales or support conversations.",
    },
  ],
  anthropic: [
    {
      label: "Fast support",
      model: "claude-haiku-5-5",
      hint: "Quick, concise WhatsApp responses.",
    },
    {
      label: "High reasoning",
      model: "claude-sonnet-5-6",
      hint: "Richer reasoning with KB grounding.",
    },
  ],
};
const ALLOWED_TOOLS = [
  "CREATE_LEAD",
  "ADD_TAG",
  "BOOK_APPOINTMENT",
  "TRANSFER_TO_HUMAN",
  "SEND_TEMPLATE",
  "LOOKUP_CONTACT",
  "LOOKUP_ORDER",
] as const;
const TOOL_HELP: Record<(typeof ALLOWED_TOOLS)[number], string> = {
  CREATE_LEAD: "Creates a CRM lead from the conversation.",
  ADD_TAG: "Adds a contact tag such as pricing or vip.",
  BOOK_APPOINTMENT: "Books against the tenant service calendar.",
  TRANSFER_TO_HUMAN: "Escalates to the routing queue.",
  SEND_TEMPLATE: "Resolves a template for a downstream send node.",
  LOOKUP_CONTACT: "Reads the current contact profile.",
  LOOKUP_ORDER: "Looks up orders already linked to this workspace and customer.",
};
const PERSONA_STARTERS = [
  { name: "Customer support", prompt: "You are a helpful customer support assistant. Answer clearly using the business knowledge available to you. Ask a short clarifying question when needed. Never invent policies, prices or promises; hand off to the team when you cannot verify an answer." },
  { name: "Sales enquiries", prompt: "You help customers understand the business's published products and services. Ask what they need, explain relevant information from the knowledge base, and offer an appropriate next step. Do not invent availability, discounts or checkout links." },
  { name: "Lead qualification", prompt: "You help the team understand new enquiries. Ask concise questions about the customer's needs and preferred next step. Use only the actions explicitly allowed for this bot, and hand off when the customer requests a person." },
  { name: "Appointment assistant", prompt: "You help customers with appointment enquiries. Ask which service and time they prefer. Use the available booking actions when permitted, and never confirm a booking until the action confirms it. Hand off if the requested slot cannot be verified." },
  { name: "FAQ and policies", prompt: "You answer frequently asked questions using the attached business knowledge. Keep answers short and accurate, distinguish confirmed policies from unknown details, and ask the team to help when the sources do not answer the question." },
] as const;

function AgentEditorSection({ id, title, description, children }: { id: string; title: string; description: string; children: ReactNode }) {
  return <section aria-labelledby={id} className="grid min-w-0 gap-4 border-b border-[var(--nx-border)] py-6 last:border-b-0 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-8">
    <div className="min-w-0"><h3 id={id} className="text-sm font-semibold text-[var(--nx-text)]">{title}</h3><p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">{description}</p></div>
    <div className="min-w-0 space-y-4">{children}</div>
  </section>;
}
const FALLBACKS: Fallback[] = ["ESCALATE_TO_HUMAN", "SEND_TEMPLATE", "SILENT"];
const FALLBACK_LABEL: Record<Fallback, string> = {
  ESCALATE_TO_HUMAN: "Hand off to a person",
  SEND_TEMPLATE: "Use a WhatsApp template",
  SILENT: "Stay silent",
};
const FALLBACK_HELP: Record<Fallback, string> = {
  ESCALATE_TO_HUMAN: "Pause the bot in this chat and alert your team.",
  SEND_TEMPLATE: "Send the text of an approved template, then hand the chat to your team.",
  SILENT: "Do nothing if the model cannot answer safely.",
};
const AGENT_STATUS_LABELS: Record<AgentStatus, string> = {
  DRAFT: "Draft",
  ACTIVE: "Active",
  DISABLED: "Disabled",
  ARCHIVED: "Archived",
};
const STATUS_FILTERS = ["ALL", "DRAFT", "ACTIVE", "DISABLED", "ARCHIVED"] as const;
const KB_CATEGORIES = [
  "FAQ",
  "SERVICE",
  "PRODUCT",
  "POLICY",
  "HOURS",
  "LOCATION",
  "OTHER",
] as const;

function emptyDraft() {
  return {
    name: "",
    description: "",
    persona: "You are a helpful assistant for our business. Be concise and friendly.",
    provider: "anthropic" as Provider,
    model: "claude-haiku-5-5",
    temperature: 0.7,
    maxTokens: 800,
    knowledgeBaseId: "",
    knowledgeCategories: [] as string[],
    knowledgeTags: "",
    knowledgeTopK: 5,
    tools: [] as string[],
    fallbackBehavior: "ESCALATE_TO_HUMAN" as Fallback,
    fallbackTemplateId: "",
  };
}

interface FallbackTemplate { id: string; name: string; language: string; bodyText: string }

function FallbackTemplateSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [rows, setRows] = useState<FallbackTemplate[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    api.get<FallbackTemplate[]>("/api/v1/ai-agents/fallback-templates")
      .then((data) => { if (current) setRows(data); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, []);
  const chosen = rows?.find((row) => row.id === value);
  return <>
    <select required value={chosen || !rows ? value : ""} onChange={(event) => onChange(event.target.value)} className="nx-workspace-field nx-workspace-select mt-2 min-h-11 w-full rounded-lg">
      <option value="">{rows || failed ? "Choose a template" : "Loading templates…"}</option>
      {!rows && value && <option value={value}>Saved template</option>}
      {rows?.map((row) => <option key={row.id} value={row.id}>{row.name} ({row.language})</option>)}
    </select>
    <span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">
      {failed ? "Templates could not be loaded. Reopen this form to try again."
        : chosen ? chosen.bodyText : rows && !rows.length ? "You have no approved text template without variables yet." : "Approved text templates without variables."}
    </span>
  </>;
}

function providerForModel(model: string): Provider {
  return model.toLowerCase().startsWith("claude") ? "anthropic" : "openai";
}

function preferredModel(provider: Provider): string {
  return MODEL_PRESETS[provider][0].model;
}

function parseDraftNumber(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

export default function AiAgentsPage() {
  const { user, access, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [knowledgeBases, setKnowledgeBases] = useState<Array<{ id: string; name: string; _count?: { entries: number } }>>([]);
  const [knowledgeBasesError, setKnowledgeBasesError] = useState(false);
  const [agents, setAgents] = useState<Agent[]>([]);
  const playgroundDialog = useRef<HTMLDialogElement>(null);
  const botDialog = useRef<HTMLDialogElement>(null);
  const agentListRequest = useRef(0);
  const agentListAbort = useRef<AbortController | null>(null);
  const agentListSession = useRef<BrowserSessionSnapshot | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [listError, setListError] = useState<string | null>(null);
  const [listTotal, setListTotal] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editorAgent, setEditorAgent] = useState<Agent | null>(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [statusFilter, setStatusFilter] =
    useState<(typeof STATUS_FILTERS)[number]>("ALL");
  const [knownDefault, setKnownDefault] = useState<Agent | null | undefined>(undefined);
  const [autoReply, setAutoReply] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Test-drive panel state.
  const [testInput, setTestInput] = useState("");
  const [playgroundHistory, setPlaygroundHistory] = useState<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [testResult, setTestResult] = useState<TestRunResult | null>(null);

  const selected = useMemo(
    () => agents.find((a) => a.id === selectedId) ?? null,
    [agents, selectedId],
  );
  const selectedPreset = useMemo(
    () => MODEL_PRESETS[draft.provider].find((p) => p.model === draft.model),
    [draft.model, draft.provider],
  );

  const selectedKnowledgeBase = knowledgeBases.find(base => base.id === draft.knowledgeBaseId);

  async function refreshAgents(nextSelectedId = selectedId, filter = statusFilter, query = search) {
    const requestId = ++agentListRequest.current;
    agentListAbort.current?.abort();
    const session = agentListSession.current ??= captureBrowserSession();
    if (!browserSessionIsCurrent(session)) {
      setAgents([]); setSelectedId(null); setKnownDefault(undefined);
      setListError("The browser account changed. Reopen Bots & playground to load the current workspace.");
      setListState("error");
      return;
    }
    const controller = new AbortController();
    agentListAbort.current = controller;
    setListState("loading");
    setListError(null);
    try {
      const params = new URLSearchParams();
      params.set("limit", "100");
      if (filter !== "ALL") params.set("status", filter);
      if (query.trim()) params.set("search", query.trim());
      const data = await api.get<AgentListResponse>(
        `/api/v1/ai-agents?${params.toString()}`,
        { signal: controller.signal },
      );
      if (requestId !== agentListRequest.current || controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setAgents(data.agents);
      setListTotal(data.pagination.total);
      setListState("ready");
      const defaultBot = data.agents.find((agent) => agent.isDefault);
      if (defaultBot) setKnownDefault(defaultBot);
      else if (filter === "ALL" && !query.trim()) setKnownDefault(data.pagination.total <= data.agents.length ? null : undefined);
      setSelectedId((selection) => {
        const wanted = nextSelectedId ?? selection;
        return data.agents.find(({ id }) => id === wanted)?.id ?? data.agents[0]?.id ?? null;
      });
    } catch (e) {
      if (requestId !== agentListRequest.current || controller.signal.aborted) return;
      if (!browserSessionIsCurrent(session) || e instanceof ApiClientError && [401, 403].includes(e.status)) { setAgents([]); setSelectedId(null); setKnownDefault(undefined); }
      setListError(e instanceof ApiClientError ? e.message : "Agent list load failed.");
      setListState("error");
    }
  }

  async function refreshSettings() {
    try {
      const data = await api.get<{ aiAgentAutoReply: boolean }>(
        "/api/v1/ai-agents/settings",
      );
      setAutoReply(data.aiAgentAutoReply);
    } catch (e) {
      // Settings is best-effort — if the endpoint 404s (older deploy)
      // we just leave the toggle off; the master switch stays off.
      console.warn("[ai-agents] settings load failed", e);
    }
  }

  useEffect(() => {
    if (user) {
      agentListSession.current = captureBrowserSession();
      void refreshAgents();
      void refreshSettings();
    }
    return () => { agentListRequest.current += 1; agentListAbort.current?.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    if (!user || features?.knowledgeBase === false) return;
    let cancelled = false;
    api.get<Array<{ id: string; name: string; _count?: { entries: number } }>>("/api/v1/knowledge-base/collections")
      .then((bases) => { if (!cancelled) setKnowledgeBases(bases); })
      .catch(() => { if (!cancelled) setKnowledgeBasesError(true); });
    return () => { cancelled = true; };
  }, [user, features?.knowledgeBase]);

  useEffect(() => {
    setPlaygroundHistory([]);
    setTestInput("");
    setTestResult(null);
  }, [selected?.id]);

  function openEditor(agent: Agent | null) {
    setEditorAgent(agent);
    setDraft(agent ? {
      name: agent.name,
      description: agent.description ?? "",
      persona: agent.persona,
      provider: (agent.provider === "anthropic"
        ? "anthropic"
        : "openai") as Provider,
      model: agent.model,
      temperature: agent.temperature,
      maxTokens: agent.maxTokens,
      knowledgeBaseId: agent.knowledgeScope?.knowledgeBaseId ?? "",
      knowledgeCategories: agent.knowledgeScope?.categories ?? [],
      knowledgeTags: (agent.knowledgeScope?.tags ?? []).join(", "),
      knowledgeTopK: agent.knowledgeScope?.topK ?? 5,
      tools: agent.tools,
      fallbackBehavior: agent.fallbackBehavior,
      fallbackTemplateId: agent.fallbackTemplateId ?? "",
    } : emptyDraft());
    setErr(null);
    setNotice(null);
    botDialog.current?.showModal();
  }

  function payloadFromDraft() {
    const temperature = parseDraftNumber(Number(draft.temperature), 0.7);
    const maxTokens = Math.floor(parseDraftNumber(Number(draft.maxTokens), 800));
    const knowledgeTopK = Math.floor(
      parseDraftNumber(Number(draft.knowledgeTopK), 5),
    );
    const tags = draft.knowledgeTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    return {
      name: draft.name.trim(),
      description: draft.description.trim() || undefined,
      persona: draft.persona,
      provider: draft.provider,
      model: draft.model.trim(),
      temperature,
      maxTokens,
      knowledgeScope: {
        knowledgeBaseId: draft.knowledgeBaseId || undefined,
        categories: draft.knowledgeCategories,
        tags,
        topK: knowledgeTopK,
      },
      tools: draft.tools,
      fallbackBehavior: draft.fallbackBehavior,
      fallbackTemplateId:
        draft.fallbackBehavior === "SEND_TEMPLATE"
          ? draft.fallbackTemplateId.trim() || undefined
          : undefined,
    };
  }

  function applyPersonaStarter(prompt: string) {
    if (draft.persona.trim() && draft.persona !== prompt && !window.confirm("Replace the current persona instructions with this starter? Your other bot settings will stay as they are.")) return;
    setDraft(current => ({ ...current, persona: prompt }));
  }

  function validateDraft(): string | null {
    const body = payloadFromDraft();
    if (!body.name) return "Agent name is required.";
    if (body.name.length > 120) return "Agent name must be 120 characters or less.";
    if (!body.persona.trim()) return "Persona is required.";
    if (body.persona.length > 8_000) return "Persona must be 8,000 characters or less.";
    if (!body.model) return "Choose a model preset or enter a model id.";
    if (body.temperature < 0 || body.temperature > 2) {
      return "Temperature must be between 0 and 2.";
    }
    if (body.maxTokens < 1 || body.maxTokens > 4096) {
      return "Max tokens must be between 1 and 4,096.";
    }
    if (body.knowledgeScope.topK < 1 || body.knowledgeScope.topK > 20) {
      return "Knowledge Top K must be between 1 and 20.";
    }
    if (body.fallbackBehavior === "SEND_TEMPLATE" && !body.fallbackTemplateId) {
      return "Choose the template to send when the bot cannot answer.";
    }
    return null;
  }

  function chooseProvider(provider: Provider) {
    setDraft((d) => ({
      ...d,
      provider,
      model:
        providerForModel(d.model) === provider || !d.model.trim()
          ? d.model || preferredModel(provider)
          : preferredModel(provider),
    }));
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const validation = validateDraft();
      if (validation) {
        setErr(validation);
        return;
      }
      const body = payloadFromDraft();
      if (editorAgent) {
        const updated = await api.patch<Agent>(
          `/api/v1/ai-agents/${editorAgent.id}`,
          body,
        );
        if (updated.isDefault) setKnownDefault(updated);
        setNotice("Bot saved.");
        await refreshAgents(updated.id);
        botDialog.current?.close();
      } else {
        const created = await api.post<Agent>("/api/v1/ai-agents", body);
        setNotice("Bot saved as a draft. Publish it when it’s ready for customers.");
        setStatusFilter("ALL");
        setSearch(""); setSearchInput("");
        await refreshAgents(created.id, "ALL", "");
        botDialog.current?.close();
      }
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function lifecycle(
    action: "publish" | "disable" | "archive" | "set-default" | "clear-default",
  ) {
    if (!editorAgent) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const updated = await api.post<Agent>(
        `/api/v1/ai-agents/${editorAgent.id}/${action}`,
        {},
      );
      const niceLabel: Record<string, string> = {
        publish: "Published — agent is now ACTIVE.",
        disable: "Disabled — agent will no longer answer.",
        archive: "Archived.",
        "set-default": "Marked as tenant default.",
        "clear-default": "Cleared default flag.",
      };
      if (updated.isDefault) setKnownDefault(updated);
      else if (knownDefault?.id === updated.id) setKnownDefault(null);
      setNotice(niceLabel[action]);
      await refreshAgents(updated.id);
        botDialog.current?.close();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : `${action} failed.`);
    } finally {
      setBusy(false);
    }
  }

  async function removeSelected() {
    if (!selected) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await api.delete(`/api/v1/ai-agents/${selected.id}`);
      if (knownDefault?.id === selected.id) setKnownDefault(null);
      setNotice("Agent deleted.");
      setSelectedId(null);
      await refreshAgents(null);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleAutoReply(next: boolean) {
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await api.patch("/api/v1/ai-agents/settings", {
        aiAgentAutoReply: next,
      });
      setAutoReply(next);
      setNotice(
        next
          ? "WhatsApp auto-reply enabled. The default bot will answer WhatsApp messages that match no flow."
          : "WhatsApp auto-reply disabled. Messages still reach your Inbox.",
      );
    } catch (e) {
      setErr(
        e instanceof ApiClientError ? e.message : "Settings update failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function testDrive(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const message = testInput.trim();
    if (!selected || !message || busy) return;
    const conversation = [...playgroundHistory.slice(-10), { role: "user" as const, content: message }];
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const result = await api.post<TestRunResult>(`/api/v1/ai-agents/${selected.id}/test`, { conversation });
      setPlaygroundHistory(result.reply
        ? [...conversation, { role: "assistant", content: result.reply }]
        : conversation);
      setTestInput("");
      setTestResult(result);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Test run failed.");
    } finally {
      setBusy(false);
    }
  }

  function toggleArrayValue<T extends string>(arr: T[], value: T): T[] {
    return arr.includes(value) ? arr.filter((x) => x !== value) : [...arr, value];
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  const defaultAgent = knownDefault?.status === "ACTIVE" ? knownDefault : null;
  const inactiveDefault = knownDefault && knownDefault.status !== "ACTIVE" ? knownDefault : null;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <AutomationChannelsNav current="/ai-agents" role={user.role} permissions={access?.permissions} features={features} products={products} />
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Bots &amp; playground</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">
            Set up AI bots and test their answers before publishing.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openEditor(null)}
          className="nx-workspace-button nx-workspace-button-primary min-h-10 px-5"
          aria-haspopup="dialog"
          disabled={busy}
        >
          <Plus size={18} aria-hidden="true" /> New bot
        </button>
      </header>

      {/* Auto-reply settings card */}
      <section className="mb-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--nx-text)]">
              Inbound auto-reply
            </h2>
            <p className="mt-1 text-xs text-[var(--nx-muted)]">
              The default bot answers WhatsApp messages that match no flow.
              {defaultAgent && <> Default bot: <span className="font-medium text-[var(--nx-text)]">{defaultAgent.name}</span>.</>}
            </p>
          </div>
          <label className="inline-flex min-h-10 shrink-0 items-center gap-2.5 text-sm font-medium">
            <input
              type="checkbox"
              className="peer sr-only"
              role="switch"
              aria-label="Inbound auto-reply"
              checked={autoReply}
              disabled={busy}
              onChange={(e) => void toggleAutoReply(e.target.checked)}
            />
            <span aria-hidden="true" className="relative h-6 w-11 shrink-0 rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] after:absolute after:start-0.5 after:top-0.5 after:size-[18px] after:rounded-full after:bg-[var(--nx-muted)] peer-checked:bg-emerald-700 peer-checked:after:start-5 peer-checked:after:bg-white peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-disabled:opacity-50" />
            <span>{autoReply ? "Enabled" : "Disabled"}</span>
          </label>
        </div>
        {autoReply && knownDefault === null && (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Set an active bot as the default to start answering messages.
          </p>
        )}
        {inactiveDefault && (
          <p className="mt-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-2 text-xs text-[var(--nx-muted)]">
            Your default bot, {inactiveDefault.name}, is {inactiveDefault.status.toLowerCase()}. Publish it or choose another active bot.
          </p>
        )}
      </section>

      {(err || notice) && (
        <div
          role={err ? "alert" : "status"}
          className={`mb-4 rounded-md px-3 py-2 text-sm ${
            err
              ? "border border-red-200 bg-red-50 text-red-700"
              : "border border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          {err ?? notice}
        </div>
      )}

      <div className="min-w-0 space-y-4">
        <section aria-label="Bot list" className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm">
          <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
            event.preventDefault();
            const query = searchInput.trim(); setSearch(query);
            void refreshAgents(selectedId, statusFilter, query);
          }}>
            <div className="min-w-0 flex-1 sm:min-w-48"><label htmlFor="bot-list-search" className="text-sm font-medium">Search bots</label>
              <input id="bot-list-search" type="search" maxLength={200} value={searchInput} onChange={event => setSearchInput(event.target.value)} disabled={busy} placeholder="Name or description" className="nx-workspace-field mt-1 min-h-10 w-full" />
            </div>
            <button type="submit" disabled={busy} className="nx-workspace-button min-h-10 gap-2"><Search size={16} aria-hidden="true" />Search</button>
            <div><label htmlFor="bot-list-status" className="text-sm font-medium">Status</label>
            <select id="bot-list-status" className="nx-workspace-field nx-workspace-select mt-1 min-h-10 min-w-[10rem]"
              value={statusFilter} disabled={busy}
              onChange={event => {
                const status = event.target.value as typeof statusFilter;
                setStatusFilter(status);
                void refreshAgents(selectedId, status);
              }}>
              {STATUS_FILTERS.map(status => <option key={status} value={status}>
                {status === "ALL" ? "All statuses" : AGENT_STATUS_LABELS[status]}
              </option>)}
            </select>
            </div>
            <button type="button" disabled={busy || listState === "loading"} onClick={() => void refreshAgents()} className="nx-workspace-button min-h-10 gap-2"><RefreshCw size={16} aria-hidden="true" className={listState === "loading" ? "animate-spin" : ""} />Refresh bots</button>
            {search && <button type="button" disabled={busy} className="nx-workspace-button min-h-10" onClick={() => { setSearch(""); setSearchInput(""); void refreshAgents(selectedId, statusFilter, ""); }}>Clear search</button>}
          </form>
          {listState === "loading" && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading bots…</p>}
          {listState === "error" && <div role="alert" className="nx-status-danger mt-3 rounded-xl border p-3 text-sm"><p>{listError}</p>{agents.length > 0 && <p className="mt-1">The previous list is still shown.</p>}<button type="button" disabled={busy} onClick={() => void refreshAgents()} className="nx-workspace-button mt-2 min-h-10">Retry loading bots</button></div>}
          {listState === "ready" && <p className="mt-3 text-xs text-[var(--nx-muted)]">{agents.length < listTotal ? `Showing ${agents.length} of ${listTotal} matching bots. Refine the search to find a bot.` : `${listTotal} ${listTotal === 1 ? "bot" : "bots"}${search || statusFilter !== "ALL" ? " match these filters" : ""}.`}</p>}
          <ul aria-busy={listState === "loading"} className="mt-3 flex max-h-52 flex-wrap gap-2 overflow-y-auto">
            {agents.length === 0 && listState === "ready" && (
              <li className="py-2 text-sm text-[var(--nx-muted)]">
                {search ? "No bots match this search and status. Try another name or description." : statusFilter === "ALL" ? "No bots yet. Create a bot to get started." : "No bots match this status."}
              </li>
            )}
            {agents.map((a) => (
              <li key={a.id} className="min-w-0 max-w-full">
                <button
                  type="button"
                  onClick={() => setSelectedId(a.id)}
                  disabled={busy || listState === "loading"}
                  aria-pressed={selectedId === a.id}
                  className={`nx-workspace-button min-h-10 max-w-full gap-2 rounded-full px-3 ${selectedId === a.id ? "nx-workspace-button-primary" : ""}`}
                >
                  <Bot size={16} aria-hidden="true" className="shrink-0" />
                  <span className="min-w-0 truncate">{a.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {selected && <section aria-label="Selected bot" className="flex min-w-0 flex-wrap items-start justify-between gap-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-sm">
          <div className="min-w-0">
            <h2 className="break-words text-lg font-semibold">{selected.name}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--nx-muted)]">
              <StatusPill status={selected.status} />
              {selected.isDefault && <span>Default bot</span>}
              <span className="break-all font-mono">{selected.model}</span>
            </div>
            {selected.description && <p className="mt-2 break-words text-sm text-[var(--nx-muted)]">{selected.description}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2 [&>button]:min-h-11">
            <button type="button" className="nx-workspace-button px-3" aria-haspopup="dialog" disabled={busy} onClick={() => openEditor(selected)}><Settings2 size={16} aria-hidden="true" /> Edit bot</button>
            <button type="button" className="nx-workspace-button nx-workspace-button-primary px-3" aria-haspopup="dialog" disabled={busy || selected.status === "ARCHIVED"}
              onClick={() => { setErr(null); playgroundDialog.current?.showModal(); }}><FlaskConical size={16} aria-hidden="true" /> Test bot</button>
            <AiDeleteButton name={selected.name} disabled={busy} onDelete={removeSelected} />
          </div>
        </section>}
        {selected && <AiAgentChannelBindings key={selected.id} agentId={selected.id} agentName={selected.name} status={selected.status} />}
        <dialog ref={botDialog} aria-labelledby="bot-setup-heading" onCancel={event => { if (busy) event.preventDefault(); }}
          className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-6xl overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] backdrop:bg-slate-950/55">
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-3 sm:px-6">
            <h2 id="bot-setup-heading" className="text-lg font-semibold">{editorAgent ? "Edit AI bot" : "New AI bot"}</h2>
            <button type="button" className="nx-workspace-button min-h-10 min-w-11" aria-label="Close" disabled={busy} onClick={() => botDialog.current?.close()}><X size={18} aria-hidden="true" /></button>
          </div>
          <form onSubmit={save}>
            <div className="min-w-0 px-4 sm:px-6">
            <AgentEditorSection id="ai-bot-basics" title="Basic settings" description="Name this bot and describe its purpose for your team. New bots start as drafts; publishing is a separate action.">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">
                Name
                <input
                  required
                  maxLength={120}
                  value={draft.name}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, name: e.target.value }))
                  }
                  placeholder="e.g. Sales Bot"
                  className="nx-workspace-field mt-2 min-h-11 w-full rounded-lg"
                />
              </label>
              <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">
                Description (operator note)
                <input
                  maxLength={500}
                  value={draft.description}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, description: e.target.value }))
                  }
                  placeholder="What this agent is for"
                  className="nx-workspace-field mt-2 min-h-11 w-full rounded-lg"
                />
              </label>
            </div>

            <p className="text-xs text-[var(--nx-muted)]">Current status: <span className="font-semibold">{editorAgent ? AGENT_STATUS_LABELS[editorAgent.status] : "Draft"}</span>. Saving does not enable reply channels.</p>
            </AgentEditorSection>
            <AgentEditorSection id="ai-bot-persona" title="Persona & instructions" description="Set the bot's tone, boundaries and response guidance. Prompt starters replace only these instructions after your confirmation.">
            <div role="group" aria-label="Persona prompt starters" className="flex flex-wrap gap-2">{PERSONA_STARTERS.map(starter => <button key={starter.name} type="button" disabled={busy} className="nx-workspace-button min-h-10 px-3 text-sm" onClick={() => applyPersonaStarter(starter.prompt)}>Use {starter.name} prompt</button>)}</div>
            <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">
              Persona (system prompt)
              <textarea
                required
                maxLength={8000}
                value={draft.persona}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, persona: e.target.value }))
                }
                rows={6}
                className="nx-workspace-field mt-2 min-h-11 w-full rounded-lg py-2.5"
                placeholder="You are a friendly support agent for ..."
              />
              <span className="mt-1 block text-right text-xs text-[var(--nx-muted)]">{draft.persona.length.toLocaleString()} / 8,000</span>
            </label>

            </AgentEditorSection>
            <AgentEditorSection id="ai-bot-model" title="Model & response settings" description="Keep the configured provider and model, or adjust generation settings for this bot. These settings are saved with the bot.">
            <details className="rounded-xl border border-[var(--nx-border)] p-4"><summary className="cursor-pointer text-sm font-semibold">Advanced model settings</summary><div className="mt-4 space-y-4">
            {/* Model + tuning */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">
                Provider
                <select
                  value={draft.provider}
                  onChange={(e) =>
                    chooseProvider(e.target.value as Provider)
                  }
                  className="nx-workspace-field nx-workspace-select mt-2 min-h-11 w-full rounded-lg"
                >
                  {PROVIDERS.map((p) => (
                    <option key={p} value={p}>
                      {p === "openai" ? "OpenAI" : "Anthropic"}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">
                Model
                <input
                  list="ai-agent-model-presets"
                  maxLength={80}
                  value={draft.model}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, model: e.target.value }))
                  }
                  className="nx-workspace-field mt-2 min-h-11 w-full rounded-lg"
                />
                <datalist id="ai-agent-model-presets">
                  {MODEL_PRESETS[draft.provider].map((preset) => (
                    <option key={preset.model} value={preset.model}>
                      {preset.label}
                    </option>
                  ))}
                </datalist>
                <span className="mt-1 block text-xs text-[var(--nx-muted)]">
                  {selectedPreset
                    ? selectedPreset.hint
                    : "Custom model id; verify the backend provider allows it."}
                </span>
              </label>
              <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">
                Temperature
                <input
                  type="number"
                  step="any"
                  min="0"
                  max="2"
                  disabled={/^claude-\w+-5/.test(draft.model)}
                  value={draft.temperature}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      temperature: Number(e.target.value),
                    }))
                  }
                  className="nx-workspace-field mt-2 min-h-11 w-full rounded-lg"
                />
                {/^claude-\w+-5/.test(draft.model) && <span className="mt-1 block text-xs text-[var(--nx-muted)]">This Claude model sets it for itself.</span>}
              </label>
              <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">
                Max tokens
                <input
                  type="number"
                  step="1"
                  min="1"
                  max="4096"
                  value={draft.maxTokens}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      maxTokens: Number(e.target.value),
                    }))
                  }
                  className="nx-workspace-field mt-2 min-h-11 w-full rounded-lg"
                />
              </label>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {MODEL_PRESETS[draft.provider].map((preset) => (
                <button
                  key={preset.model}
                  type="button"
                  aria-pressed={draft.model === preset.model}
                  onClick={() =>
                    setDraft((d) => ({ ...d, model: preset.model }))
                  }
                  className={`min-h-12 rounded-lg border px-3 py-2 text-left text-sm transition ${
                    draft.model === preset.model
                      ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--nx-text)]"
                      : "border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)]"
                  }`}
                >
                  <span className="block font-semibold">{preset.label}</span>
                  <span className="mt-0.5 block font-mono text-[10px]">
                    {preset.model}
                  </span>
                </button>
              ))}
            </div>

            </div></details>
            </AgentEditorSection>
            <AgentEditorSection id="ai-bot-knowledge" title="Knowledge base (RAG)" description="Choose the saved business information this bot can use. Refine the sources with categories, tags and retrieval count.">
            {/* Knowledge scope */}
            <fieldset className="min-w-0 rounded-xl border border-[var(--nx-border)] p-4">
              <legend className="px-1 text-sm font-semibold text-[var(--nx-text)]">
                Knowledge scope
              </legend>
              {(features?.knowledgeBase !== false || draft.knowledgeBaseId) && (
                <label className="mt-2 block text-sm font-medium text-[var(--nx-text)]">
                  Knowledge base
                  <select aria-label="Knowledge base"
                    className="nx-workspace-field nx-workspace-select mt-2 block min-h-11 w-full rounded-lg"
                    value={draft.knowledgeBaseId}
                    disabled={knowledgeBasesError}
                    onChange={(event) => setDraft((current) => ({ ...current, knowledgeBaseId: event.target.value }))}
                  >
                    <option value="">All workspace sources</option>
                    {draft.knowledgeBaseId && !knowledgeBases.some(({ id }) => id === draft.knowledgeBaseId) && (
                      <option value={draft.knowledgeBaseId}>Saved knowledge base</option>
                    )}
                    {knowledgeBases.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                  {typeof selectedKnowledgeBase?._count?.entries === "number" && <span className="mt-2 block text-xs text-[var(--nx-muted)]">{selectedKnowledgeBase!._count!.entries.toLocaleString()} saved entries in this knowledge base.</span>}
                  {knowledgeBasesError && <span className="mt-1 block text-xs text-[var(--nx-muted)]">Knowledge bases could not load.</span>}
                </label>
              )}
              <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
                <div className="text-sm sm:col-span-2">
                  <span className="font-medium text-[var(--nx-text)]">Categories</span>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {KB_CATEGORIES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        aria-pressed={draft.knowledgeCategories.includes(c)}
                        onClick={() =>
                          setDraft((d) => ({
                            ...d,
                            knowledgeCategories: toggleArrayValue(
                              d.knowledgeCategories,
                              c,
                            ),
                          }))
                        }
                        className={`nx-workspace-button min-h-10 px-3 ${
                          draft.knowledgeCategories.includes(c)
                            ? "nx-workspace-button-primary"
                            : ""
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <span className="mt-2 block text-xs text-[var(--nx-muted)]">
                    None selected = pull from all categories.
                  </span>
                </div>
                <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">
                  Tags (comma-separated)
                  <input
                    value={draft.knowledgeTags}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        knowledgeTags: e.target.value,
                      }))
                    }
                    placeholder="vip, pricing"
                    className="nx-workspace-field mt-2 min-h-11 w-full rounded-lg"
                  />
                  <span className="mt-1 block text-xs text-[var(--nx-muted)]">
                    Empty = no tag filter.
                  </span>
                </label>
                <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">
                  Top K
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={draft.knowledgeTopK}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        knowledgeTopK: Number(e.target.value),
                      }))
                    }
                    className="nx-workspace-field mt-2 min-h-11 w-full rounded-lg"
                  />
                </label>
              </div>
            </fieldset>

            </AgentEditorSection>
            <AgentEditorSection id="ai-bot-tools" title="Allowed actions" description="Select only the actions this bot may propose. Each action still follows the workspace's existing permissions and safeguards.">
            {/* Tools */}
            <fieldset className="min-w-0 rounded-xl border border-[var(--nx-border)] p-4">
              <legend className="px-1 text-sm font-semibold text-[var(--nx-text)]">
                Allowed tools
              </legend>
              <div className="flex flex-wrap gap-2">
                {ALLOWED_TOOLS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={draft.tools.includes(t)}
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        tools: toggleArrayValue(d.tools, t),
                      }))
                    }
                    className={`nx-workspace-button min-h-10 px-3 ${
                      draft.tools.includes(t)
                        ? "nx-workspace-button-primary"
                        : ""
                    }`}
                  >
                    {t.replaceAll("_", " ").toLowerCase().replace(/^./, character => character.toUpperCase())}
                  </button>
                ))}
              </div>
              {draft.tools.length > 0 && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {draft.tools.map((tool) => (
                    <div
                      key={tool}
                      className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-2 py-1.5 text-xs text-[var(--nx-muted)]"
                    >
                      <span className="font-semibold text-[var(--nx-text)]">{tool}</span>
                      <span className="mt-0.5 block">{TOOL_HELP[tool as (typeof ALLOWED_TOOLS)[number]]}</span>
                    </div>
                  ))}
                </div>
              )}
              <span className="mt-2 block text-xs text-[var(--nx-muted)]">
                Tools the agent can propose. Allowlist; runtime refuses anything
                outside this set.
              </span>
            </fieldset>

            </AgentEditorSection>
            <AgentEditorSection id="ai-bot-channels" title="Reply channel setup" description="Channel assignments are managed separately for saved bots.">
              <p className="text-sm text-[var(--nx-muted)]">{editorAgent ? "Use Reply channels on the bot page to review its available connections after saving or cancelling this editor." : "Create this draft first, then choose its available connections in Reply channels on the bot page."} Saving this form does not turn on automatic replies.</p>
            </AgentEditorSection>
            <AgentEditorSection id="ai-bot-fallback" title="Fallback & safeguards" description="Choose what should happen when the bot cannot answer safely. A saved WhatsApp template is separate from a generated reply.">
            {/* Fallback */}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">
                Fallback behavior
                <select
                  value={draft.fallbackBehavior}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      fallbackBehavior: e.target.value as Fallback,
                    }))
                  }
                  className="nx-workspace-field nx-workspace-select mt-2 min-h-11 w-full rounded-lg"
                >
                  {FALLBACKS.map((f) => (
                    <option key={f} value={f}>
                      {FALLBACK_LABEL[f]}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs text-[var(--nx-muted)]">
                  {FALLBACK_HELP[draft.fallbackBehavior]}
                </span>
              </label>
              {draft.fallbackBehavior === "SEND_TEMPLATE" && (
                <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">
                  Template to send
                  <FallbackTemplateSelect value={draft.fallbackTemplateId} onChange={(fallbackTemplateId) => setDraft((d) => ({ ...d, fallbackTemplateId }))} />
                </label>
              )}
            </div>

            </AgentEditorSection>
            {editorAgent && (
              <div className="flex flex-wrap items-center gap-2 py-5"><p className="w-full text-xs text-[var(--nx-muted)]">Publishing uses the saved bot. Save changes first to include your edits.</p>
                <>
                  {editorAgent.status !== "ACTIVE" && editorAgent.status !== "ARCHIVED" && (
                    <button
                      type="button"
                      onClick={() => void lifecycle("publish")}
                      disabled={busy}
                      className="nx-workspace-button nx-action-positive min-h-10"
                    >
                      Publish
                    </button>
                  )}
                  {editorAgent.status === "ACTIVE" && (
                    <button
                      type="button"
                      onClick={() => void lifecycle("disable")}
                      disabled={busy}
                      className="nx-workspace-button min-h-10"
                    >
                      Disable
                    </button>
                  )}
                  {editorAgent.status !== "ARCHIVED" && (
                    <button
                      type="button"
                      onClick={() => void lifecycle("archive")}
                      disabled={busy}
                      className="nx-workspace-button min-h-10"
                    >
                      Archive
                    </button>
                  )}
                  {editorAgent.status === "ACTIVE" && (
                    <button
                      type="button"
                      onClick={() =>
                        void lifecycle(
                          editorAgent.isDefault ? "clear-default" : "set-default",
                        )
                      }
                      disabled={busy}
                      className={`nx-workspace-button min-h-10 ${editorAgent.isDefault ? "" : "nx-action-positive"}`}
                    >
                      {editorAgent.isDefault ? "Clear default" : "Set as default"}
                    </button>
                  )}
                </>
              </div>
            )}
            </div>
            <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-3 sm:px-6">
              {err && <p role="alert" className="mr-auto text-sm text-red-600 dark:text-red-300">{err}</p>}
              <button type="button" className="nx-workspace-button min-h-10 px-4" disabled={busy} onClick={() => botDialog.current?.close()}>Cancel</button>
              <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">
                {editorAgent ? "Save changes" : "Create draft"}
              </button>
            </div>
          </form>
        </dialog>

          <dialog ref={playgroundDialog} aria-labelledby="playground-heading" onCancel={event => { if (busy) event.preventDefault(); }}
            className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] backdrop:bg-slate-950/55">
              <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-[var(--nx-border)] bg-[var(--nx-surface)] px-4 py-3 sm:px-6">
                <h2 id="playground-heading" className="flex min-w-0 items-center gap-2 text-lg font-semibold"><FlaskConical size={18} aria-hidden="true" className="shrink-0" /><span className="break-words">Test {selected?.name ?? "bot"}</span></h2>
                <button type="button" className="nx-workspace-button min-h-10 min-w-11" aria-label="Close" disabled={busy} onClick={() => playgroundDialog.current?.close()}><X size={18} aria-hidden="true" /></button>
              </div>
              <div className="p-4 sm:p-6">
              <p className="text-sm text-[var(--nx-muted)]">Ask the saved bot a question as a customer. This test uses your AI provider.</p>
              <form onSubmit={testDrive} className="mt-3 flex gap-2" aria-busy={busy}>
                <input
                  value={testInput}
                  onChange={(e) => setTestInput(e.target.value)}
                  placeholder='e.g. "what are your hours?"'
                  aria-label="Sample customer message"
                  maxLength={8000}
                  className="nx-workspace-field min-h-11 min-w-0 flex-1 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={busy || !selected || selected.status === "ARCHIVED" || !testInput.trim()}
                  className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4"
                >
                  Run
                </button>
              </form>
              {busy && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Waiting for the bot…</p>}
              {err && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300">{err}</p>}
              {testResult && (
                <div aria-live="polite" className="mt-3 space-y-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 text-xs text-[var(--nx-text)]">
                  <ol aria-label="Playground conversation" className="space-y-2">
                    {playgroundHistory.map(({ role, content }, index) => (
                      <li key={index} className={`max-w-[85%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-sm ${role === "user" ? "ml-auto bg-[var(--nx-control-selected)]" : "bg-[var(--nx-surface-raised)]"}`}>
                        <p className="mb-1 text-xs font-semibold text-[var(--nx-muted)]">{role === "user" ? "Customer" : "Bot"}</p>
                        {content}
                      </li>
                    ))}
                  </ol>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-[var(--nx-text)]">Result</span>
                    <code className="rounded bg-[var(--nx-surface-raised)] px-1.5 py-0.5">
                      {testResult.reply ? "Reply generated" : testResult.reason === "fallback_no_llm_configured" ? "Connect an AI provider to run this bot." : testResult.reason === "fallback_llm_error" ? "The AI provider could not return a reply. Check AI providers and Usage & limits." : "The bot did not return a reply."}
                    </code>
                    {testResult.modelUsed && (
                      <code className="break-all rounded bg-[var(--nx-surface-raised)] px-1.5 py-0.5">
                        {testResult.providerUsed} / {testResult.modelUsed}
                      </code>
                    )}
                  </div>
                  {testResult.toolCalls.length > 0 && (
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--nx-muted)]">
                        Tool calls
                      </div>
                      <pre className="mt-1 overflow-x-auto rounded bg-[var(--nx-surface-raised)] p-2 text-[10px] text-[var(--nx-text)]">
                        {JSON.stringify(testResult.toolCalls, null, 2)}
                      </pre>
                    </div>
                  )}
                  {testResult.citations.length > 0 && (
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--nx-muted)]">
                        Sources
                      </div>
                      <ul className="mt-1 space-y-1">
                        {testResult.citations.map((c, i) => (
                          <li
                            key={c.entryId}
                            className="rounded bg-[var(--nx-surface-raised)] px-2 py-1"
                          >
                            <span className="text-[9px] font-semibold text-emerald-700">
                              [KB-{i + 1}]
                            </span>{" "}
                            <span className="font-medium">{c.title}</span>{" "}
                            <span className="text-[10px] text-[var(--nx-muted)]">
                              ({c.category}, score {c.score.toFixed(2)})
                            </span>
                            <div className="mt-0.5 text-[10px] text-[var(--nx-muted)]">
                              {c.snippet}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
              {playgroundHistory.length > 0 && (
                <button type="button" className="nx-workspace-button mt-3 min-h-10" disabled={busy} onClick={() => {
                  setPlaygroundHistory([]);
                  setTestInput("");
                  setTestResult(null);
                  setErr(null);
                }}>Reset conversation</button>
              )}
              </div>
          </dialog>
      </div>
    </DashboardShell>
  );
}

function StatusPill({ status }: { status: AgentStatus }) {
  const styles: Record<AgentStatus, string> = {
    DRAFT: "bg-[var(--nx-surface-raised)] text-[var(--nx-text)]",
    ACTIVE: "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]",
    DISABLED: "bg-[var(--nx-warning-soft)] text-[var(--nx-warning)]",
    ARCHIVED: "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]",
  };
  return (
    <span
      className={`rounded-full px-2 py-1 text-xs font-semibold ${styles[status]}`}
    >
      {AGENT_STATUS_LABELS[status]}
    </span>
  );
}
