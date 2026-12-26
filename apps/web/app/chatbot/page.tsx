"use client";

// Chatbot — the simple no-code keyword/AI auto-reply manager. Distinct from the
// Flow Builder (advanced visual editor at /flows over the same bots) and from
// WhatsApp Forms (Meta native interactive forms at /whatsapp-forms).

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { ArrowLeft, ArrowUpRight, BellRing, BookOpen, Bot as BotIcon, ClipboardList, Download, GitBranch, LayoutTemplate, MessageCircle, Plus, RefreshCw, Repeat2, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { Permissions, RolePermissions, type Permission } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { AutomationChannelsNav } from "../../src/components/AutomationChannelsNav";
import { ChatbotTemplatePreview, type StarterDefinition } from "../../src/components/ChatbotTemplatePreview";
import { api, ApiClientError } from "../../src/lib/api";

interface Bot {
  id: string;
  name: string;
  isActive: boolean;
  isPublished: boolean;
  whatsappEnabled?: boolean;
  nativeChannels?: string[];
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
const FILTERS = [
  { id: "all", label: "All" }, { id: "published", label: "Published" }, { id: "draft", label: "Drafts" },
] as const;
type StatusFilter = (typeof FILTERS)[number]["id"];
const field = "nx-workspace-field min-h-10 w-full rounded-xl";
const action = "nx-workspace-button min-h-10 rounded-xl px-3";
const primary = `${action} nx-workspace-button-primary`;

interface StarterTemplate {
  slug: string;
  name: string;
  industry: string;
  description: string | null;
}

const triggerLabels: Record<string, string> = {
  keyword: "Keyword match", message_received: "New message", ad_referral: "Click-to-WhatsApp ad", first_message: "First message",
  unmatched_message: "Unmatched message", outside_business_hours: "Outside business hours", manual: "Manual / API",
  shopify_order_created: "Shopify order created", shopify_order_paid: "Shopify payment confirmed",
  shopify_order_fulfilled: "Shopify order fulfilled", shopify_payment_failed: "Shopify payment failed",
  woo_order_created: "WooCommerce order created", woo_order_completed: "WooCommerce order completed",
  cod_order_created: "Cash on delivery order", calendly_booked: "Calendly booking", calendly_cancelled: "Calendly cancellation", shopify_order_cancelled: "Shopify order cancelled", woo_order_cancelled: "WooCommerce order cancelled",
};

const industryLabel = (value: string) => value === "ecommerce" ? "E-commerce" : value.replace(/[-_]/g, " ").replace(/\b\w/g, char => char.toUpperCase());

export default function ChatbotPage() {
  const router = useRouter();
  const { user, access, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [bots, setBots] = useState<Bot[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [listState, setListState] = useState<"loading" | "loaded" | "error">("loading");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY });
  const [busy, setBusy] = useState(false);
  const [rowAction, setRowAction] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [triggerFilter, setTriggerFilter] = useState("");
  const listRequest = useRef<AbortController | null>(null);
  const formName = useRef<HTMLInputElement>(null);
  const rolePermissions = user ? RolePermissions[user.role] : [];
  const can = (permission: Permission) => rolePermissions.includes(permission) && (!access || access.permissions.includes(permission));
  const canManageBots = can(Permissions.FLOW_PUBLISH);
  const canUseVisualBuilder = user?.role === "BUSINESS_ADMIN" && canManageBots && features?.flows !== false && products?.chatbot_builder !== false;
  const canUseReminders = user?.role === "BUSINESS_ADMIN" && canManageBots && features?.flows !== false;
  const canManageRules = can(Permissions.TEAM_MANAGE);
  const canManageForms = user?.role === "BUSINESS_ADMIN" && canManageRules;
  const canManageKnowledge = can(Permissions.KNOWLEDGE_BASE_MANAGE) && features?.knowledgeBase !== false && products?.knowledge_base !== false;
  const tools = [
    { href: "/auto-reminders", label: "Auto reminders", icon: BellRing, visible: canUseReminders },
    { href: "/dashboard/workflow-builder", label: "Drip sequences", icon: Repeat2, visible: can(Permissions.DRIP_SEQUENCE_MANAGE) },
    { href: "/settings/auto-replies", label: "Welcome & away", icon: MessageCircle, visible: canUseReminders },
    { href: "/whatsapp-forms", label: "WhatsApp Flows", icon: ClipboardList, visible: canManageForms },
    { href: "/settings/automation", label: "Auto-assign rules", icon: SlidersHorizontal, visible: canManageRules },
    { href: "/knowledge-base", label: "AI & Knowledge", icon: BookOpen, visible: canManageKnowledge },
  ].filter(({ visible }) => visible);

  const visibleBots = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const from = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
    const to = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;
    return bots.filter((bot) => {
      if (triggerFilter && bot.trigger !== triggerFilter) return false;
      if ((statusFilter === "published" && !bot.isPublished) || (statusFilter === "draft" && bot.isPublished)) return false;
      const updated = new Date(bot.updatedAt).getTime();
      if (from !== null && updated < from) return false;
      if (to !== null && updated > to) return false;
      if (!needle) return true;
      return [bot.name, bot.trigger, bot.replyPreview ?? "", ...bot.triggerKeywords]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [bots, fromDate, query, statusFilter, toDate, triggerFilter]);
  const triggerOptions = [...new Set([...bots.map(bot => bot.trigger), triggerFilter])]
    .filter(Boolean)
    .map(value => ({ value, label: triggerLabels[value] ?? value.replaceAll("_", " ") }))
    .sort((a, b) => a.label.localeCompare(b.label));

  const refresh = useCallback(async () => {
    listRequest.current?.abort();
    const request = new AbortController();
    listRequest.current = request;
    try {
      setListState("loading");
      setErr(null);
      const rows = await api.get<Bot[]>("/api/v1/chatbot", { signal: request.signal });
      if (request.signal.aborted) return;
      setBots(rows);
      setListState("loaded");
    } catch (e) {
      if (request.signal.aborted) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to load chatbots.");
      setListState("error");
    } finally {
      if (listRequest.current === request) listRequest.current = null;
    }
  }, []);
  const userId = user?.id;
  const tenantId = user?.tenantId;
  useEffect(() => {
    if (!userId || !tenantId || !canManageBots) return;
    void refresh();
    return () => listRequest.current?.abort();
  }, [userId, tenantId, canManageBots, refresh]);

  useEffect(() => { if (editorOpen) formName.current?.focus(); }, [editorOpen]);

  function openCreate() {
    setErr(null);
    setEditingId(null);
    setForm({ ...EMPTY });
    setEditorOpen(true);
  }

  function openEdit(b: Bot) {
    setErr(null);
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

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManageBots || busy) return;
    const words = form.keywords.split(",").map((word) => word.trim()).filter(Boolean);
    if (words.length > 100 || words.some((word) => word.length > 40)) {
      setErr("Use up to 100 keywords of 40 characters or fewer.");
      return;
    }
    if (!form.name.trim() || !form.reply.trim()) {
      setErr("Give the bot a name and a reply message.");
      return;
    }
    setBusy(true);
    setErr(null);
    const payload = {
      name: form.name.trim(),
      keywords: form.keywords.trim(),
      reply: form.reply.trim(),
      fallbackMessage: form.fallback.trim() || null,
      aiIntentEnabled: form.aiIntentEnabled,
    };
    try {
      if (editingId) await api.patch(`/api/v1/chatbot/${encodeURIComponent(editingId)}`, payload);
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
    if (!canManageBots || rowAction) return;
    setRowAction(id);
    setErr(null);
    try {
      await api.patch(`/api/v1/chatbot/${encodeURIComponent(id)}`, body);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update the chatbot.");
    } finally {
      setRowAction(null);
    }
  }

  async function remove(id: string) {
    if (!canManageBots || rowAction || !confirm("Delete this chatbot?")) return;
    setRowAction(id);
    setErr(null);
    try {
      await api.delete(`/api/v1/chatbot/${encodeURIComponent(id)}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the chatbot.");
    } finally {
      setRowAction(null);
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
        row.map((value) => {
          const safe = /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
          return `"${safe.replace(/"/g, '""')}"`;
        }).join(","),
      )
      .join("\n");
    const href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = "nexaflow-chatbots.csv";
    anchor.click();
    URL.revokeObjectURL(href);
  }

  if (loading || !user) return <PortalLoading />;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <AutomationChannelsNav current="/chatbot" role={user.role} permissions={access?.permissions} features={features} products={products} />
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--nx-text)]">Automation</h1>
          <p className="mt-1 max-w-xl text-sm leading-6 text-[var(--nx-muted)]">Manage keyword replies and multi-step conversations. Choose receiving channels before publishing a visual chatbot.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManageRules && <Link href="/settings/automation?new=1" className={action}><SlidersHorizontal aria-hidden="true" size={16} /> New rule</Link>}
          {canManageBots && <NewChatbot canUseVisualBuilder={canUseVisualBuilder} disabled={editorOpen} onKeyword={openCreate}
            onCreated={(id) => router.push(`/flows/${encodeURIComponent(id)}/edit`)} />}
        </div>
      </header>

      {tools.length > 0 && (
        <nav aria-label="Related automation tools" className="nx-surface mb-5 flex flex-wrap items-center gap-2 p-3">
          {tools.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className={action}>
              <Icon aria-hidden="true" size={16} className="text-[var(--ag-green-strong)]" /> {label}
              <ArrowUpRight aria-hidden="true" size={13} className="text-[var(--nx-muted)]" />
            </Link>
          ))}
        </nav>
      )}

      {err && <p role="alert" className="mb-4 rounded-xl border border-[var(--nx-border)] bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {canManageBots ? <>
        {editorOpen && (
          <section aria-labelledby="keyword-bot-editor" className="nx-surface mb-5 p-4 sm:p-5">
            <h2 id="keyword-bot-editor" className="text-base font-semibold text-[var(--nx-text)]">{editingId ? "Edit keyword bot" : "New keyword bot"}</h2>
            <form onSubmit={save} className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-sm font-medium text-[var(--nx-text)]">Bot name
                  <input ref={formName} required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Pricing auto-reply" className={field} />
                </label>
                <label className="grid gap-1.5 text-sm font-medium text-[var(--nx-text)]">Trigger keywords
                  <input value={form.keywords} onChange={(event) => setForm({ ...form, keywords: event.target.value })} aria-describedby="keyword-bot-keywords" placeholder="price, pricing" className={field} />
                </label>
              </div>
              <p id="keyword-bot-keywords" className="text-xs text-[var(--nx-muted)]">Separate keywords with commas. Leave blank to match any message.</p>
              <label className="grid gap-1.5 text-sm font-medium text-[var(--nx-text)]">Reply message
                <textarea required maxLength={4096} rows={3} value={form.reply} onChange={(event) => setForm({ ...form, reply: event.target.value })} className={`${field} py-2.5`} />
              </label>
              <label className="grid gap-1.5 text-sm font-medium text-[var(--nx-text)]">Fallback message (optional)
                <span className="text-xs font-normal text-[var(--nx-muted)]">Sent when no chatbot, AI agent or teammate answers a WhatsApp message. At most once every 4 hours in a chat.</span>
                <textarea maxLength={1000} rows={2} value={form.fallback} onChange={(event) => setForm({ ...form, fallback: event.target.value })} className={`${field} py-2.5`} />
              </label>
              <label className="flex items-center gap-2 text-sm text-[var(--nx-text)]">
                <input type="checkbox" checked={form.aiIntentEnabled} onChange={(event) => setForm({ ...form, aiIntentEnabled: event.target.checked })} className="size-4 accent-[#087456]" />
                Also answer free-form questions with AI intent
              </label>
              {form.aiIntentEnabled && <p className="text-xs text-[var(--nx-muted)]">When no keyword matches, AI checks if the question is about this bot&apos;s name and keywords. It needs AI set up on your account and uses AI credits.</p>}
              <div className="flex flex-wrap gap-2 border-t border-[var(--nx-border)] pt-3">
                <button type="submit" disabled={busy} className={primary}>{editingId ? "Save changes" : "Create bot"}</button>
                <button type="button" onClick={closeEditor} disabled={busy} className={action}>Cancel</button>
              </div>
            </form>
          </section>
        )}

        <section aria-label="Saved chatbots" aria-busy={listState === "loading"} className="nx-surface min-w-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--nx-border)] p-3 sm:p-4">
            <div role="group" aria-label="Chatbot status" className="nx-workspace-tabs max-w-full">
              {FILTERS.map(({ id, label }) => <button type="button" key={id} aria-pressed={statusFilter === id} onClick={() => setStatusFilter(id)} className="nx-workspace-tab min-h-8 aria-pressed:bg-[var(--nx-control-selected)] aria-pressed:text-[var(--ag-green-strong)]">{label}</button>)}
            </div>
            <label className="relative min-w-36 flex-1">
              <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-3 size-4 text-[var(--nx-muted)]" />
              <input type="search" aria-label="Search chatbots" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search chatbots" className={`${field} ps-9`} />
            </label>
            <label className="grid min-w-36 gap-1 text-xs font-medium text-[var(--nx-muted)]">
              Trigger
              <select className={field} value={triggerFilter} onChange={event => setTriggerFilter(event.target.value)}>
                <option value="">All triggers</option>
                {triggerOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-[var(--nx-muted)]">From
                <input type="date" aria-label="Updated from" max={toDate || undefined} value={fromDate} onChange={(event) => setFromDate(event.target.value)} className="nx-workspace-field min-h-10 rounded-xl text-xs" />
              </label>
              <label className="flex items-center gap-1.5 text-xs text-[var(--nx-muted)]">To
                <input type="date" aria-label="Updated to" min={fromDate || undefined} value={toDate} onChange={(event) => setToDate(event.target.value)} className="nx-workspace-field min-h-10 rounded-xl text-xs" />
              </label>
            </div>
            <Link href="/settings/custom-attributes" className={action}>Form fields</Link>
            <button type="button" onClick={() => void refresh()} disabled={listState === "loading" || busy || rowAction !== null} className={action}>
              <RefreshCw aria-hidden="true" size={16} /> {listState === "loading" ? "Refreshing…" : "Refresh"}
            </button>
            <button type="button" onClick={exportBots} disabled={!visibleBots.length} className={action}><Download aria-hidden="true" size={16} /> Export</button>
          </div>
          {listState === "loading" && !bots.length && <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">Loading chatbots…</p>}
          {listState === "error" && <div className="p-4"><button type="button" onClick={() => void refresh()} className={action}>Retry loading chatbots</button></div>}
          {listState === "loaded" && <p role="status" className="px-4 pt-3 text-xs text-[var(--nx-muted)]">{visibleBots.length} {visibleBots.length === 1 ? "chatbot" : "chatbots"}</p>}
          {listState === "loaded" && !visibleBots.length && <p className="p-6 text-sm text-[var(--nx-muted)]">{bots.length ? "No chatbots match these filters." : "Create a chatbot to set up your first keyword reply."}</p>}
          {visibleBots.length > 0 && (
            <ul className="grid auto-rows-fr gap-4 p-3 md:grid-cols-2 sm:p-4 2xl:grid-cols-3">
              {visibleBots.map((bot) => (
                <li key={bot.id} className="flex min-w-0 flex-col rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 shadow-sm transition-shadow hover:shadow-md focus-within:shadow-md">
                  <div className="flex items-start gap-2.5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"><BotIcon aria-hidden="true" size={17} /></span>
                    <div className="min-w-0 flex-1">
                      <h2 className="break-words text-sm font-semibold text-[var(--nx-text)]">{bot.name}</h2>
                      <p className="mt-0.5 text-xs text-[var(--nx-muted)]">{triggerLabels[bot.trigger] ?? bot.trigger.replaceAll("_", " ")} · {bot.nodeCount} {bot.nodeCount === 1 ? "step" : "steps"}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${bot.isPublished ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "bg-[var(--nx-surface)] text-[var(--nx-muted)]"}`}>{bot.isPublished ? "Published" : "Draft"}</span>
                  </div>
                  <div className="mt-4 rounded-xl bg-[var(--nx-surface)] p-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--nx-muted)]">
                      <GitBranch size={16} aria-hidden="true" />
                      <span>{bot.isSimple ? "Keyword reply" : "Visual flow"}</span>
                      <span className="ml-auto">{bot.isActive ? "Active" : "Inactive"}</span>
                    </div>
                    {bot.replyPreview && <div className="mt-2 flex items-start gap-2 rounded-xl rounded-bl-sm bg-[var(--nx-control-selected)] p-3 text-sm leading-5 text-[var(--nx-text)]"><MessageCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true"/><p className="line-clamp-2 min-w-0 break-words">{bot.replyPreview}</p></div>}
                  </div>
                  <div className="mb-3 mt-2 flex flex-wrap gap-1.5 text-xs text-[var(--nx-muted)]">
                    {bot.triggerKeywords.slice(0, 3).map((keyword) => <span key={keyword} className="max-w-full truncate rounded-md bg-[var(--nx-surface)] px-2 py-1">{keyword}</span>)}
                    {bot.triggerKeywords.length > 3 && <span className="px-1 py-1">+{bot.triggerKeywords.length - 3} more</span>}
                    {bot.trigger === "message_received" && <span>Any message</span>}
                    {bot.trigger === "keyword" && !bot.triggerKeywords.length && <span>No keywords yet</span>}
                    {bot.aiIntentEnabled && <span className="rounded-md bg-[var(--nx-surface)] px-2 py-1">AI intent</span>}
                  </div>
                  <p className="mb-3 text-xs text-[var(--nx-muted)]">Channels: {[
                    ...(bot.whatsappEnabled !== false ? ["WhatsApp"] : []),
                    ...(bot.nativeChannels ?? []).map(channel => ({ INSTAGRAM: "Instagram", FACEBOOK: "Messenger", WEBCHAT: "Website chat" }[channel] ?? channel)),
                  ].join(", ") || "None enabled"}</p>
                  <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-[var(--nx-border)] pt-3">
                    <button type="button" role="switch" aria-checked={bot.isActive} aria-label={`${bot.name} active`} disabled={rowAction !== null} onClick={() => void patchBot(bot.id, { isActive: !bot.isActive })}
                      className="inline-flex min-h-10 items-center gap-2 rounded-lg pe-1 text-xs font-medium text-[var(--nx-muted)]">
                      <span aria-hidden="true" className={`relative h-5 w-9 rounded-full ${bot.isActive ? "bg-[#087456]" : "bg-[#667b71]"}`}><span className={`absolute top-0.5 size-4 rounded-full bg-[#fff] ${bot.isActive ? "end-0.5" : "start-0.5"}`} /></span>
                      {bot.isActive ? "Active" : "Inactive"}
                    </button>
                    {bot.isSimple && <button type="button" onClick={() => openEdit(bot)} disabled={rowAction !== null} className={action}>Edit</button>}
                    {canUseVisualBuilder && <Link href={`/flows/${encodeURIComponent(bot.id)}/edit`} className={action}>Open builder</Link>}
                    {canUseVisualBuilder && <Link href={`/flows/${encodeURIComponent(bot.id)}/edit#reply-channels`} className={action}>Channels</Link>}
                    <button type="button" onClick={() => void patchBot(bot.id, { isPublished: !bot.isPublished })} disabled={rowAction !== null} className={action}>{bot.isPublished ? "Unpublish" : "Publish"}</button>
                    <button type="button" onClick={() => void remove(bot.id)} disabled={rowAction !== null} aria-label={`Delete ${bot.name}`} className="nx-workspace-button nx-action-danger min-h-10 gap-2 rounded-xl px-3"><Trash2 size={15} aria-hidden="true" /> Delete</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </> : <p className="nx-surface p-4 text-sm text-[var(--nx-muted)]">Chatbot management is unavailable for this account.</p>}
    </DashboardShell>
  );
}

function NewChatbot({ canUseVisualBuilder, disabled, onKeyword, onCreated }: {
  canUseVisualBuilder: boolean;
  disabled: boolean;
  onKeyword: () => void;
  onCreated: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const templateRequest = useRef<AbortController | null>(null);
  const stepBack = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const templateOption = useRef<HTMLButtonElement>(null);
  const [view, setView] = useState<"choose" | "templates" | "blank">("choose");
  const [name, setName] = useState("");
  const [templates, setTemplates] = useState<StarterTemplate[] | null>(null);
  const [industry, setIndustry] = useState("");
  const [search, setSearch] = useState("");
  const [selectedTemplate, setSelectedTemplate] = useState<StarterTemplate | null>(null);
  const [definition, setDefinition] = useState<StarterDefinition | null>(null);
  const previewBack = useRef<HTMLButtonElement>(null);
  const templateButton = useRef<HTMLButtonElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  useEffect(() => () => templateRequest.current?.abort(), []);
  useEffect(() => {
    function dismissHiddenPicker() {
      if (document.hidden && view === "templates" && !pending && dialog.current?.open) {
        templateRequest.current?.abort();
        dialog.current.close();
      }
    }
    document.addEventListener("visibilitychange", dismissHiddenPicker);
    return () => document.removeEventListener("visibilitychange", dismissHiddenPicker);
  }, [view, pending]);
  useEffect(() => {
    if (view === "templates") stepBack.current?.focus();
    if (view === "blank") nameInput.current?.focus();
  }, [view]);

  useEffect(() => {
    if (!selectedTemplate) return;
    const request = new AbortController();
    previewBack.current?.focus();
    void api.get<{ definition: StarterDefinition }>(`/api/v1/flow-templates/${encodeURIComponent(selectedTemplate.slug)}`, { signal: request.signal })
      .then(data => { if (!request.signal.aborted) setDefinition(data.definition); })
      .catch(cause => {
        if (!request.signal.aborted) setError(cause instanceof ApiClientError ? cause.message : "Unable to load template preview.");
      });
    return () => request.abort();
  }, [selectedTemplate]);

  function closePreview() {
    setSelectedTemplate(null);
    setDefinition(null);
    setError(null);
    window.requestAnimationFrame(() => templateButton.current?.focus());
  }

  function open() {
    setView("choose");
    setError(null);
    setTemplates(null);
    setIndustry("");
    setName("");
    setSearch("");
    setSelectedTemplate(null);
    setDefinition(null);
    dialog.current?.showModal();
  }

  function closePicker() {
    templateRequest.current?.abort();
    dialog.current?.close();
  }

  function returnToChoices() {
    templateRequest.current?.abort();
    setView("choose");
    setIndustry("");
    setError(null);
    window.requestAnimationFrame(() => templateOption.current?.focus());
  }

  async function loadTemplates() {
    if (!canUseVisualBuilder) return;
    templateRequest.current?.abort();
    const request = new AbortController();
    templateRequest.current = request;
    setView("templates");
    setTemplates(null);
    setError(null);
    try {
      const items = await api.get<StarterTemplate[]>("/api/v1/flow-templates", { signal: request.signal });
      if (!request.signal.aborted) setTemplates(items);
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof ApiClientError ? cause.message : "Unable to load chatbot templates.");
    }
  }

  async function createDraft(template?: StarterTemplate) {
    if (pending || !canUseVisualBuilder) return;
    setPending(template?.slug ?? "blank");
    setError(null);
    try {
      const id = template
        ? (await api.post<{ flowId: string }>(`/api/v1/flow-templates/${encodeURIComponent(template.slug)}/install`, {})).flowId
        : (await api.post<{ id: string }>("/api/v1/flows", {
            name: name.trim(),
            trigger: "manual",
            isActive: false,
            isPublished: false,
            definition: { nodes: [{ id: "start", type: "START", isEntry: true, config: {} }], edges: [] },
          })).id;
      dialog.current?.close();
      onCreated(id);
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "Unable to create chatbot draft.");
    } finally {
      setPending(null);
    }
  }

  const industries = [...new Set(templates?.map((item) => item.industry))].sort((a, b) => industryLabel(a).localeCompare(industryLabel(b)));
  const searchTerms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const visibleTemplates = templates?.filter(item =>
    (!industry || item.industry === industry) &&
    searchTerms.every(term => `${item.name} ${item.description ?? ""} ${industryLabel(item.industry)}`.toLowerCase().includes(term)),
  );

  return <>
    {canUseVisualBuilder && <button type="button" aria-haspopup="dialog" disabled={disabled} className={action} onClick={() => { open(); void loadTemplates(); }}>
      <LayoutTemplate aria-hidden="true" size={16} /> Templates
    </button>}
    <button type="button" aria-haspopup="dialog" onClick={open} disabled={disabled} className={primary}><Plus aria-hidden="true" size={16} /> New chatbot</button>
    <dialog ref={dialog} aria-labelledby={selectedTemplate ? "chatbot-preview-title" : "new-chatbot-title"} onClose={(event) => {
      if (!event.currentTarget.open) {
        templateRequest.current?.abort();
        setSelectedTemplate(null);
        setDefinition(null);
      }
    }}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) {
          if (selectedTemplate) closePreview();
          else closePicker();
        }
      }}
      className={selectedTemplate
        ? "fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-xl overflow-y-auto border-l border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55"
        : "m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55 sm:p-5"}>
      {selectedTemplate && <div className="flex min-h-full flex-col gap-4">
        <div className="flex items-start gap-3 border-b border-[var(--nx-border)] pb-4">
          <button ref={previewBack} type="button" disabled={Boolean(pending)} onClick={closePreview} aria-label="Back to chatbot templates" className="nx-workspace-button size-9 shrink-0 px-0"><ArrowLeft size={16} aria-hidden="true" /></button>
          <div className="min-w-0 flex-1">
            <h2 id="chatbot-preview-title" className="text-lg font-semibold">{selectedTemplate.name}</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">{selectedTemplate.description}</p>
          </div>
          <button type="button" disabled={Boolean(pending)} onClick={closePicker} aria-label="Close template preview" className="nx-workspace-button size-9 shrink-0 px-0"><X size={16} aria-hidden="true" /></button>
        </div>
        {definition && <ChatbotTemplatePreview definition={definition} />}
        {!definition && !error && <p role="status">Loading template preview…</p>}
        {error && <p role="alert" className="nx-action-danger text-sm">{error}</p>}
        <footer className="mt-auto flex items-center justify-between gap-3 border-t border-[var(--nx-border)] pt-4">
          {definition?.starterTrigger?.trigger && <p className="text-sm text-[var(--nx-muted)]">{triggerLabels[definition.starterTrigger.trigger] ?? definition.starterTrigger.trigger.replaceAll("_", " ")}</p>}
          <button type="button" disabled={!definition || Boolean(pending)} onClick={() => void createDraft(selectedTemplate)} className={`${primary} ml-auto`}>{pending ? "Creating…" : "Use this template"}</button>
        </footer>
      </div>}
      <div hidden={Boolean(selectedTemplate)}>
      <div className="mb-4 flex items-center gap-2 border-b border-[var(--nx-border)] pb-3">
        {view !== "choose" && <button ref={stepBack} type="button" onClick={returnToChoices} disabled={Boolean(pending)} aria-label="Back to starting options" className="nx-workspace-button size-9 px-0"><ArrowLeft size={16} aria-hidden="true" /></button>}
        <h2 id="new-chatbot-title" className="mr-auto text-lg font-semibold">{view === "templates" ? "Chatbot templates" : "New chatbot"}</h2>
        <button type="button" aria-label="Close new chatbot" onClick={closePicker} disabled={Boolean(pending)} className="nx-workspace-button size-9 px-0"><X size={16} aria-hidden="true" /></button>
      </div>
      {error && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {view === "choose" ? (
        <div className="grid items-stretch gap-3 sm:grid-cols-2">
          {canUseVisualBuilder && <>
            <div className="flex flex-col rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
              <GitBranch aria-hidden="true" size={20} className="mb-3 text-[var(--ag-green-strong)]" />
              <p className="mb-4 text-sm leading-6 text-[var(--nx-muted)]">Build your own sequence of steps in the visual editor.</p>
              <button type="button" onClick={() => setView("blank")} className={`${action} mt-auto w-full`}>Start from scratch</button>
            </div>
            <div className="flex flex-col rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
              <LayoutTemplate aria-hidden="true" size={20} className="mb-3 text-[var(--ag-green-strong)]" />
              <p className="mb-4 text-sm leading-6 text-[var(--nx-muted)]">Choose a ready-made chatbot and tailor it to your business.</p>
              <button ref={templateOption} type="button" disabled={Boolean(pending)} onClick={() => void loadTemplates()} className={`${primary} mt-auto w-full`}>Start from template</button>
            </div>
          </>}
          <button type="button" disabled={Boolean(pending)} onClick={() => { closePicker(); onKeyword(); }} className={`${action} justify-self-start sm:col-span-2`}>
            <BotIcon aria-hidden="true" size={16} /> Create a keyword reply
          </button>
        </div>
      ) : view === "blank" ? (
        <form onSubmit={(event) => { event.preventDefault(); if (name.trim()) void createDraft(); }} className="space-y-4">
          <label className="grid gap-1.5 text-sm font-medium">Chatbot name
            <input ref={nameInput} required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} className={field} placeholder="Booking assistant" />
          </label>
          <button type="submit" disabled={Boolean(pending) || !name.trim()} className={primary}>{pending === "blank" ? "Creating…" : "Open builder"}</button>
        </form>
      ) : (
        <div>
          {!templates && !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading chatbot templates…</p>}
          {!templates && error && <button type="button" onClick={() => void loadTemplates()} className={action}>Retry loading templates</button>}
          {templates?.length === 0 && <p className="text-sm text-[var(--nx-muted)]">No chatbot templates are available.</p>}
          {templates && templates.length > 0 && visibleTemplates && <>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
              <label className="grid flex-1 gap-1.5 text-xs font-medium text-[var(--nx-muted)]">Search templates
                <input type="search" value={search} onChange={event => setSearch(event.target.value)} className={field} />
              </label>
              <label className="grid w-full gap-1.5 text-xs font-medium text-[var(--nx-muted)] sm:w-52">Industry
                <select value={industry} disabled={Boolean(pending)} onChange={(event) => setIndustry(event.target.value)} className="nx-workspace-field nx-workspace-select !min-h-12 w-full">
                  <option value="">All industries</option>
                  {industries.map((value) => <option key={value} value={value}>{industryLabel(value)}</option>)}
                </select>
              </label>
              <p role="status" className="flex min-h-10 items-center text-xs font-medium text-[var(--nx-muted)]">
                {visibleTemplates.length} {visibleTemplates.length === 1 ? "template" : "templates"}
              </p>
            </div>
            {!visibleTemplates.length && <p className="text-sm text-[var(--nx-muted)]">No templates match your search and industry.</p>}
            <ul aria-label="Chatbot starter templates" className="grid auto-rows-fr gap-3 sm:grid-cols-2">
              {visibleTemplates.map((template) => <li key={template.slug} className="flex min-w-0 flex-col rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
                <p className="flex items-center gap-2 text-xs font-medium text-[var(--nx-muted)]"><LayoutTemplate size={17} aria-hidden="true"/>{industryLabel(template.industry)}</p>
                <h3 className="mt-1.5 break-words text-sm font-semibold leading-5">{template.name}</h3>
                {template.description && <p className="mt-1.5 text-sm leading-5 text-[var(--nx-muted)]">{template.description}</p>}
                <div className="mt-auto pt-4">
                  <button type="button" disabled={Boolean(pending)} aria-label={`Preview template: ${template.name}`} onClick={event => { templateButton.current = event.currentTarget; setError(null); setSelectedTemplate(template); }} className={`${action} w-full`}>
                    Preview template
                  </button>
                </div>
              </li>)}
            </ul>
          </>}
        </div>
      )}
      </div>
    </dialog>
  </>;
}
