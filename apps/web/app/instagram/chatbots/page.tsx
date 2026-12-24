"use client";

import Link from "next/link";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bot, GitBranch, Instagram, Plus, RefreshCw } from "lucide-react";
import { Permissions, RolePermissions, type Permission } from "@nexaflow/shared";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { AutomationChannelsNav } from "../../../src/components/AutomationChannelsNav";
import { FlowChannelBindings } from "../../../src/components/FlowChannelBindings";
import { AiAgentChannelBindings } from "../../../src/components/AiAgentChannelBindings";
import { useAuth } from "../../../src/hooks/useAuth";
import { useScopedPlatformApi } from "../../../src/hooks/useScopedPlatformApi";
import { ApiClientError } from "../../../src/lib/api";
import { channelEnabled } from "../../../src/lib/channelAvailability";
import { platformActorUiKey } from "../../../src/lib/platformNavigation";
import { InstagramDmDraft, INSTAGRAM_DM_DRAFT_DESCRIPTION } from "./InstagramDmDraft";

type Connection = { channel: string; accountId: string; label: string; available: boolean; boundAgentId?: string | null };
type Flow = { id: string; name: string; description?: string | null; isActive: boolean; isPublished: boolean; whatsappEnabled: boolean; nativeBindings?: Array<{ channel: string }>; trigger: string; triggerKeywords: string[]; updatedAt: string };
type Agent = { id: string; name: string; description: string | null; status: "DRAFT" | "ACTIVE" | "DISABLED" | "ARCHIVED" };
type Capabilities = { channel: string; textLimit: number; replyButtonLimit: number; media: string[]; sessionHours: number | null };
const action = "nx-workspace-button min-h-10 px-3";
const field = "nx-workspace-field min-h-11 w-full";
const errorMessage = (cause: unknown, fallback: string) => cause instanceof ApiClientError ? cause.message : fallback;
const channelName = (channel: string) => ({ INSTAGRAM: "Instagram", FACEBOOK: "Messenger", WEBCHAT: "Website chat", TELEGRAM: "Telegram" } as Record<string, string>)[channel] ?? channel;

function InstagramAccounts({ options }: { options: Connection[] }) {
  const accounts = options.filter(row => row.channel === "INSTAGRAM");
  return <section aria-label="Instagram account availability" className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
    <h3 className="text-sm font-semibold text-[var(--nx-text)]">Instagram accounts</h3>
    {accounts.length ? <ul className="mt-2 space-y-2">{accounts.map(account => <li key={account.accountId} className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm"><span className="min-w-0 flex-1 break-words text-[var(--nx-text)]">{account.label}</span><span className="rounded-full border border-[var(--nx-border)] px-2 py-1 text-xs text-[var(--nx-muted)]">{account.available ? "Settings available" : "Setup or access needed"}</span></li>)}</ul> : <p className="mt-2 text-sm text-[var(--nx-muted)]">No saved Instagram account is available for this tool. Connect your professional account in Connected channels.</p>}
    <p className="mt-3 text-xs leading-5 text-[var(--nx-muted)]">Saved settings do not confirm Meta permissions, webhook delivery or a successful reply. Test a new incoming DM before relying on automation.</p>
  </section>;
}

function VisualInstagramChatbots({ canEdit }: { canEdit: boolean }) {
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const [data, setData] = useState<{ flows: Flow[]; options: Connection[]; capability?: Capabilities } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<"INSTAGRAM" | "ALL">("INSTAGRAM");
  const [selected, setSelected] = useState<Flow | null>(null);
  const [creating, setCreating] = useState(false);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    setLoading(true); setError(null);
    try {
      const [flows, connections, capabilities] = await Promise.all([
        api.get<Flow[]>("/api/v1/flows", { signal: controller.signal }),
        api.get<{ options: Connection[] }>("/api/v1/flows/channel-options", { signal: controller.signal }),
        api.get<{ channels: Capabilities[] }>("/api/v1/flows/channel-capabilities", { signal: controller.signal }),
      ]);
      if (!controller.signal.aborted && isCurrent()) { setData({ flows, options: connections.options, capability: capabilities.channels.find(row => row.channel === "INSTAGRAM") }); setSelected(current => current ? flows.find(flow => flow.id === current.id) ?? null : null); }
    } catch (cause) { if (!controller.signal.aborted && isCurrent()) setError(errorMessage(cause, "Instagram visual chatbots could not load.")); }
    finally { if (!controller.signal.aborted && isCurrent()) setLoading(false); }
  }, [api, isCurrent]);
  useEffect(() => { void load(); return () => request.current?.abort(); }, [load]);
  if (invalidated) return null;
  const rows = data?.flows.filter(flow => (scope === "ALL" || flow.nativeBindings?.some(binding => binding.channel === "INSTAGRAM") ||
    !flow.isPublished && flow.whatsappEnabled === false && !flow.nativeBindings?.length || flow.description?.trim() === INSTAGRAM_DM_DRAFT_DESCRIPTION) &&
    `${flow.name} ${flow.triggerKeywords.join(" ")}`.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  return <section aria-labelledby="instagram-visual-heading" className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="instagram-visual-heading" className="text-lg font-semibold text-[var(--nx-text)]">Visual DM chatbots</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Use the same drag-and-drop visual builder as WhatsApp for steps, reply choices and handoff. Select Instagram in the saved chatbot’s Reply channels; WhatsApp-only steps remain unavailable on Instagram.</p></div><div className="flex flex-wrap gap-2"><button type="button" disabled={loading || creating} className={action} onClick={() => void load()}><RefreshCw size={16} aria-hidden="true" />Refresh visual chatbots</button>{canEdit && <button type="button" disabled={loading || !!error || creating} className={`${action} nx-workspace-button-primary`} onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />New Instagram chatbot</button>}</div></div>
    {!canEdit && <p className="text-sm text-[var(--nx-muted)]">A Business Admin creates and edits visual chatbot drafts. You can review saved chatbots and manage permitted reply channels here.</p>}
    {creating && <InstagramDmDraft close={() => setCreating(false)} created={id => { setCreatedId(id); setCreating(false); setScope("INSTAGRAM"); setQuery(""); void load(); }} />}
    {createdId && <p role="status" className="nx-surface flex flex-wrap items-center gap-3 p-4 text-sm text-[var(--nx-text)]">Instagram chatbot draft created. It is inactive and unassigned.<Link href={`/flows/${encodeURIComponent(createdId)}/edit`} className={action}>Open new draft in editor</Link></p>}
    {error && <div className="nx-status-danger rounded-xl border p-4"><p role="alert" className="text-sm">{error} Saved chatbots have not been removed.</p><button type="button" disabled={loading} className={`${action} mt-3`} onClick={() => void load()}>Retry visual chatbots</button></div>}
    {loading && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading visual chatbots and Instagram accounts…</p>}
    {data && !loading && !error && <>
      <InstagramAccounts options={data.options} />
      {data.capability && <p className="text-xs leading-5 text-[var(--nx-muted)]">Instagram supports up to {data.capability.textLimit} text characters, {data.capability.replyButtonLimit} reply choices and {data.capability.media.length ? data.capability.media.join(", ") : "no media"}.{data.capability.sessionHours !== null && ` Replies need a valid ${data.capability.sessionHours}-hour messaging window.`} WhatsApp templates, forms and catalogs stay on WhatsApp.</p>}
      <div className="nx-surface grid items-end gap-3 p-4 sm:grid-cols-2"><label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Search visual chatbots<input type="search" className={field} value={query} onChange={event => setQuery(event.target.value)} /></label><label className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">Visual chatbot scope<select value={scope} onChange={event => setScope(event.target.value === "ALL" ? "ALL" : "INSTAGRAM")} className={`${field} nx-workspace-select`}><option value="INSTAGRAM">Instagram chatbots &amp; new drafts</option><option value="ALL">All workspace chatbots</option></select></label></div>
      <p className="text-xs leading-5 text-[var(--nx-muted)]">{scope === "INSTAGRAM" ? "Showing Instagram assignments and drafts prepared without WhatsApp. Choose All workspace chatbots to reuse an existing WhatsApp or other-channel flow." : "Showing all saved workspace visual chatbots. Instagram badges identify enabled Instagram assignments; no account is assigned just by opening a flow."}</p>
      <ul aria-label="Visual chatbot list" className="space-y-3">{rows.map(flow => <li key={flow.id} className="nx-surface min-w-0 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words font-semibold text-[var(--nx-text)]">{flow.name}</h3><p className="mt-1 text-xs text-[var(--nx-muted)]">{flow.isPublished ? flow.isActive ? "Published · Active" : "Published · Inactive" : "Draft"} · {flow.trigger.replaceAll("_", " ")}</p><div className="mt-2 flex flex-wrap gap-2 text-xs text-[var(--nx-muted)]">{flow.whatsappEnabled !== false && <span className="rounded border border-[var(--nx-border)] px-2 py-1">WhatsApp</span>}{flow.whatsappEnabled === false && !flow.nativeBindings?.length && <span className="rounded border border-[var(--nx-border)] px-2 py-1">No channels assigned</span>}{[...new Set(flow.nativeBindings?.map(binding => binding.channel) ?? [])].map(channel => <span key={channel} className="rounded border border-[var(--nx-border)] px-2 py-1">{channelName(channel)}</span>)}</div></div><div className="flex flex-wrap gap-2">{canEdit && <Link aria-label={`Open visual builder for ${flow.name}`} className={action} href={`/flows/${encodeURIComponent(flow.id)}/edit`}>Open visual builder</Link>}<button type="button" aria-label={`Reply channels for ${flow.name}`} aria-pressed={selected?.id === flow.id} className={action} onClick={() => {
          if (selected && selected.id !== flow.id && !window.confirm("Open another chatbot’s reply channels? Unsaved changes in the current channel panel will be discarded.")) return;
          window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}#reply-channels`); setSelected(flow);
        }}>Reply channels</button></div></div></li>)}</ul>
      {!rows.length && <p role="status" className="nx-surface p-5 text-sm text-[var(--nx-muted)]">{scope === "INSTAGRAM" && !query.trim() ? "No Instagram chatbot or new draft in this view yet. Create an Instagram draft, or choose All workspace chatbots to reuse an existing flow." : data.flows.length ? "No visual chatbots match this view." : "No visual chatbots saved yet. A Business Admin can create an inactive Instagram draft above."}</p>}
    </>}
    {selected && <section aria-label={`Selected visual chatbot ${selected.name}`} className="space-y-3"><h3 className="break-words font-semibold text-[var(--nx-text)]">Reply channels · {selected.name}</h3><p className="text-xs text-[var(--nx-muted)]">Review Instagram and the other saved channels together. Saving channels is separate from publishing the visual chatbot.</p><FlowChannelBindings key={selected.id} flowId={selected.id} published={selected.isPublished} active={selected.isActive} /></section>}
  </section>;
}

function AiInstagramChatbots() {
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const [data, setData] = useState<{ agents: Agent[]; options: Connection[]; pagination: { page: number; limit: number; total: number } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [filters, setFilters] = useState({ search: "", page: 1 });
  const [selected, setSelected] = useState<Agent | null>(null);
  const request = useRef<AbortController | null>(null);
  const load = useCallback(async () => {
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    setLoading(true); setError(null);
    try {
      const [agents, connections] = await Promise.all([
        api.get<{ agents: Agent[]; pagination: { page: number; limit: number; total: number } }>(`/api/v1/ai-agents?status=ALL&limit=25&page=${filters.page}&search=${encodeURIComponent(filters.search)}`, { signal: controller.signal }),
        api.get<{ options: Connection[] }>("/api/v1/ai-agents/channel-options", { signal: controller.signal }),
      ]);
      if (!controller.signal.aborted && isCurrent()) { setData({ ...agents, options: connections.options }); setSelected(current => current ? agents.agents.find(agent => agent.id === current.id) ?? current : null); }
    } catch (cause) { if (!controller.signal.aborted && isCurrent()) setError(errorMessage(cause, "Instagram AI agents could not load.")); }
    finally { if (!controller.signal.aborted && isCurrent()) setLoading(false); }
  }, [api, isCurrent, filters]);
  useEffect(() => { void load(); return () => request.current?.abort(); }, [load]);
  if (invalidated) return null;
  return <section aria-labelledby="instagram-ai-heading" className="space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="instagram-ai-heading" className="text-lg font-semibold text-[var(--nx-text)]">AI DM replies</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Use an active AI agent for Instagram questions and knowledge-based answers. Visual chatbot rules run first; the assigned AI agent handles eligible unmatched messages.</p></div><div className="flex flex-wrap gap-2"><Link className={action} href="/ai-agents">Manage AI agents</Link><button type="button" disabled={loading} className={action} onClick={() => void load()}>Refresh AI agents</button></div></div>
    <p className="text-xs leading-5 text-[var(--nx-muted)]">Configure your AI provider before relying on generated replies. Publishing an agent and saving reply channels are separate actions; handoff and Inbox pause controls still apply.</p>
    {error && <div className="nx-status-danger rounded-xl border p-4"><p role="alert" className="text-sm">{error} Saved agents have not been removed.</p><button type="button" disabled={loading} className={`${action} mt-3`} onClick={() => void load()}>Retry AI agents</button></div>}
    {loading && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading AI agents and Instagram accounts…</p>}
    {data && !loading && !error && <>
      <InstagramAccounts options={data.options} />
      <form aria-label="Find AI agents" onSubmit={event => { event.preventDefault(); setFilters({ search: searchInput.trim(), page: 1 }); }} className="flex flex-wrap items-end gap-3"><label className="grid min-w-0 flex-1 gap-1 text-sm font-medium text-[var(--nx-text)]">Search AI agents<input type="search" className={field} value={searchInput} maxLength={200} onChange={event => setSearchInput(event.target.value)} /></label><button type="submit" className={action}>Search agents</button></form>
      <ul aria-label="AI agent list" className="space-y-3">{data.agents.map(agent => <li key={agent.id} className="nx-surface flex min-w-0 flex-wrap items-start justify-between gap-3 p-4"><div className="min-w-0"><h3 className="break-words font-semibold text-[var(--nx-text)]">{agent.name}</h3><p className="mt-1 text-xs text-[var(--nx-muted)]">{agent.status.toLowerCase()}</p>{agent.description && <p className="mt-2 break-words text-sm text-[var(--nx-muted)]">{agent.description}</p>}</div><button type="button" className={action} aria-label={`Reply channels for ${agent.name}`} aria-pressed={selected?.id === agent.id} onClick={() => { if (!selected || selected.id === agent.id || window.confirm("Open another agent’s reply channels? Unsaved changes in the current panel will be discarded.")) setSelected(agent); }}>Reply channels</button></li>)}</ul>
      {!data.agents.length && <p role="status" className="nx-surface p-5 text-sm text-[var(--nx-muted)]">No AI agents match this page. Create or manage an agent in AI agents, then return to assign its Instagram account.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-[var(--nx-muted)]"><span>Page {data.pagination.page} · {data.pagination.total} saved agents match this search</span><div className="flex gap-2"><button type="button" className={action} disabled={filters.page <= 1} onClick={() => setFilters(current => ({ ...current, page: current.page - 1 }))}>Previous agents</button><button type="button" className={action} disabled={filters.page * data.pagination.limit >= data.pagination.total} onClick={() => setFilters(current => ({ ...current, page: current.page + 1 }))}>Next agents</button></div></div>
    </>}
    {selected && <AiAgentChannelBindings key={selected.id} agentId={selected.id} agentName={selected.name} status={selected.status} />}
  </section>;
}

function InstagramChatbotWorkspace({ visual, ai, canEdit }: { visual: boolean; ai: boolean; canEdit: boolean }) {
  const [view, setView] = useState<"visual" | "ai">(visual ? "visual" : "ai");
  const [aiVisited, setAiVisited] = useState(!visual && ai);
  return <div className="space-y-5"><div role="group" aria-label="Instagram chatbot type" className="flex flex-wrap gap-2">{visual && <button type="button" className={`${action} ${view === "visual" ? "nx-workspace-button-primary" : ""}`} aria-pressed={view === "visual"} onClick={() => setView("visual")}><GitBranch size={16} aria-hidden="true" />Visual chatbots</button>}{ai && <button type="button" className={`${action} ${view === "ai" ? "nx-workspace-button-primary" : ""}`} aria-pressed={view === "ai"} onClick={() => { setAiVisited(true); setView("ai"); }}><Bot size={16} aria-hidden="true" />AI replies</button>}</div>{visual && <div hidden={view !== "visual"}><VisualInstagramChatbots canEdit={canEdit} /></div>}{ai && aiVisited && <div hidden={view !== "ai"}><AiInstagramChatbots /></div>}</div>;
}

export default function InstagramChatbotsPage() {
  const auth = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  if (auth.loading || !auth.user) return <PortalLoading label="Loading Instagram chatbots…" />;
  const { user, access, features, products, signOut } = auth;
  const can = (permission: Permission) => RolePermissions[user.role].includes(permission) && (!access || access.permissions.includes(permission));
  const instagram = channelEnabled(features, "INSTAGRAM");
  const visual = can(Permissions.FLOW_PUBLISH) && features?.flows !== false && products?.chatbot_builder !== false;
  const ai = can(Permissions.AI_AGENT_MANAGE) && features?.aiAgents !== false && products?.ai_agents !== false;
  return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    <header className="mb-5 flex min-w-0 items-start gap-3"><span className="grid size-12 shrink-0 place-items-center rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-pink-600"><Instagram size={25} aria-hidden="true" /></span><div className="min-w-0"><h1 className="text-2xl font-semibold text-[var(--nx-text)]">Instagram chatbots</h1><p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">Automate conversations started in Instagram DMs. Comment to DM rules are managed separately.</p></div></header>
    <AutomationChannelsNav current="/instagram/chatbots" role={user.role} permissions={access?.permissions} features={features} products={products} />
    {instagram && (visual || ai) ? <><div className="nx-surface mb-5 flex flex-wrap items-center justify-between gap-3 p-4"><p className="max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">Connect a professional Instagram account, prepare and test a chatbot, then explicitly save its reply-channel assignment. Opening this page does not publish or send anything.</p><Link href="/channels" className={action}>Connected channels</Link></div><InstagramChatbotWorkspace key={platformActorUiKey(user, access?.permissions)} visual={visual} ai={ai} canEdit={user.role === "BUSINESS_ADMIN"} /></> : <section className="nx-surface p-5"><h2 className="font-semibold text-[var(--nx-text)]">Instagram chatbots unavailable</h2><p role="status" className="mt-2 text-sm text-[var(--nx-muted)]">{!instagram ? "Instagram is disabled for this workspace." : "This workspace needs Visual chatbots or AI agents access and permission to manage the selected tool."}</p></section>}
  </DashboardShell>;
}
