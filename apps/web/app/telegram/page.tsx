"use client";

import Link from "next/link";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { Send, RefreshCw } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { useScopedUiSession } from "../../src/hooks/useScopedUiSession";
import { platformActorUiKey } from "../../src/lib/platformNavigation";
import { ApiClientError } from "../../src/lib/api";
import { telegramRequest, telegramError, telegramLocalDay, telegramLocalTime, telegramHistoryQuery, telegramSchedule, telegramStatus,
  type TelegramCapabilities, type TelegramConnections, type TelegramConnection, type TelegramDestination, type TelegramOutbound } from "../../src/lib/telegram";
import { reportConnected } from "../../src/lib/saveSignal";

const button = "nx-workspace-button min-h-10 px-4 py-2 text-sm";
const primary = `${button} nx-workspace-button-primary`;
const field = "mt-1 min-h-11 w-full rounded-lg border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-3 py-2 text-sm text-[var(--nx-text)] disabled:opacity-60";
const danger = "nx-status-danger rounded-xl border p-4 text-sm";
const dateLabel = (value: string | null) => value ? new Date(value).toLocaleString() : "Not recorded";

export default function TelegramPage() {
  const auth = useAuth({ required: true });
  if (auth.loading || !auth.user) return <PortalLoading label="Loading Telegram…" />;
  const canRead = RolePermissions[auth.user.role].includes(Permissions.CONVERSATION_READ) && (!auth.access || auth.access.permissions.includes(Permissions.CONVERSATION_READ));
  return <DashboardShell user={auth.user} features={auth.features} products={auth.products} signOut={auth.signOut}>
    <header className="mb-6 flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-wider text-[var(--ag-green-strong)]">Conversations</p><h1 className="mt-1 text-2xl font-semibold text-[var(--nx-text)]">Telegram</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">Connect your bot, receive private chats and prepare plain-text replies or scheduled messages.</p></div><Link href="/channels" className={button}>Connected channels</Link></header>
    {canRead ? <TelegramWorkspace key={platformActorUiKey(auth.user, auth.access?.permissions)} /> : <p role="status" className="nx-surface p-5">Telegram requires conversation access. Ask your workspace administrator.</p>}
  </DashboardShell>;
}

function TelegramWorkspace() {
  const { session, isCurrent, invalidated } = useScopedUiSession();
  const [capability, setCapability] = useState<TelegramCapabilities | null>(null);
  const [connections, setConnections] = useState<TelegramConnection[]>([]);
  const [destinations, setDestinations] = useState<TelegramDestination[]>([]);
  const [outbounds, setOutbounds] = useState<TelegramOutbound[]>([]);
  const [loaded, setLoaded] = useState(false), [loading, setLoading] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null), [notice, setNotice] = useState<string | null>(null);
  const [token, setToken] = useState(""), [replaceId, setReplaceId] = useState("");
  const [replaceWebhookId, setReplaceWebhookId] = useState<string | null>(null);
  const [destinationId, setDestinationId] = useState(""), [body, setBody] = useState("");
  const [mode, setMode] = useState<"draft" | "now" | "schedule">("draft"), [scheduledAt, setScheduledAt] = useState("");
  const [editing, setEditing] = useState<TelegramOutbound | null>(null), [acknowledgedUnknownId, setAcknowledgedUnknownId] = useState<string | null>(null);
  const [fromDay, setFromDay] = useState(() => telegramLocalDay(new Date(Date.now() - 7 * 86400000)));
  const [toDay, setToDay] = useState(() => telegramLocalDay(new Date(Date.now() + 30 * 86400000)));
  const [historyRange, setHistoryRange] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null), mutation = useRef<AbortController | null>(null);
  const saveIdentity = useRef<{ signature: string; key: string } | null>(null);
  const refresh = useCallback(async () => {
    if (!isCurrent()) return;
    let query: string;
    try { query = telegramHistoryQuery(fromDay, toDay); } catch (cause) { setError(cause instanceof Error ? cause.message : "Choose valid history dates."); return; }
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    setLoading(true); setLoaded(false); setError(null);
    const current = () => isCurrent() && !controller.signal.aborted && request.current === controller;
    try {
      const capabilities = await telegramRequest<TelegramCapabilities>("get", "/capabilities", session, undefined, controller.signal);
      if (!current()) return;
      setCapability(capabilities);
      const [bots, chats, messages] = await Promise.all([
        telegramRequest<TelegramConnections>("get", "/connections", session, undefined, controller.signal),
        telegramRequest<{ destinations: TelegramDestination[] }>("get", "/destinations", session, undefined, controller.signal),
        telegramRequest<{ outbounds: TelegramOutbound[] }>("get", `/outbounds?${query}`, session, undefined, controller.signal),
      ]);
      if (!current()) return;
      setCapability({ ...capabilities, canManage: capabilities.enabled && capabilities.canManage && bots.canManage, canReply: capabilities.enabled && capabilities.canReply && bots.canReply,
        canDisconnect: capabilities.canDisconnect && bots.canDisconnect, canCancel: capabilities.canCancel && bots.canCancel });
      setConnections(bots.connections); setDestinations(chats.destinations); setOutbounds(messages.outbounds);
      setHistoryRange(`${fromDay} – ${toDay}`); setLoaded(true);
    } catch (cause) {
      if (current()) { setError(telegramError(cause, "Telegram settings could not load. Retry without changing your draft.")); if (cause instanceof ApiClientError && [401, 403].includes(cause.status)) { setCapability(null); setConnections([]); setDestinations([]); setOutbounds([]); } }
    } finally { if (current()) setLoading(false); }
  }, [fromDay, toDay, isCurrent, session]);
  // Date inputs are applied explicitly. Changing the range never discards a composer draft.
  const initialRefresh = useRef(refresh);
  useEffect(() => { void initialRefresh.current(); return () => { request.current?.abort(); mutation.current?.abort(); }; }, []);

  const canManage = loaded && capability?.canManage === true;
  const canReply = loaded && capability?.canReply === true;
  const canDisconnect = loaded && capability?.canDisconnect === true;
  const canCancel = loaded && capability?.canCancel === true;
  const destination = destinations.find(item => item.id === destinationId);
  const sendable = destination?.type === "PRIVATE" && destination.status === "AUTHORIZED" && destination.canSend && destination.connection.status === "ACTIVE";
  const unknown = outbounds.filter(item => item.destinationId === destinationId && item.status === "UNKNOWN").sort((left, right) => +new Date(right.createdAt) - +new Date(left.createdAt))[0];
  const inFlight = outbounds.some(item => item.destinationId === destinationId && item.status === "SENDING");
  const locked = busy || loading;

  async function mutate<T>(path: string, input: unknown, success: (value: T) => void, method: "post" | "patch" = "post") {
    if (locked || !isCurrent()) return;
    const controller = new AbortController(); mutation.current = controller; setBusy(true); setError(null); setNotice(null);
    try {
      const result = await telegramRequest<T>(method, path, session, input, controller.signal);
      if (!isCurrent() || controller.signal.aborted) return;
      success(result); await refresh();
    } catch (cause) { if (isCurrent() && !controller.signal.aborted) setError(telegramError(cause, "The change could not be confirmed. Your input is kept; recheck status before retrying.")); }
    finally { if (isCurrent() && mutation.current === controller) setBusy(false); }
  }
  function connect(event: FormEvent) {
    event.preventDefault(); if (!canManage || !token.trim()) return;
    const previous = connections.find(item => item.id === replaceId);
    if (replaceId && !previous) { setError("Reload the bot before replacing its token."); return; }
    if (previous && !window.confirm("Replace this bot’s saved credentials? Existing bot bindings will be disabled until you re-enable them.")) return;
    void mutate<TelegramConnection>("/connections", { token: token.trim(), ...(previous ? { expectedRevision: previous.revision } : {}) }, () => { setToken(""); setReplaceId(""); setNotice("Bot identity verified. Install its webhook to receive messages."); });
  }
  function setup(row: TelegramConnection) {
    if (!canManage) return;
    const replaceExistingWebhook = replaceWebhookId === row.id;
    if (replaceExistingWebhook && !window.confirm("Replace this bot’s existing webhook with this workspace’s webhook? The other integration will stop receiving new updates.")) return;
    void mutate<TelegramConnection>(`/connections/${row.id}/setup`, { revision: row.revision, replaceExistingWebhook }, result => { setReplaceWebhookId(null); if (result.status === "ACTIVE") reportConnected("Telegram bot", "New messages will arrive in your inbox."); setNotice(result.status === "ACTIVE" ? "Webhook installation confirmed. Ask a customer to message the bot to create an observed chat." : "Webhook installation was not confirmed. Check its status before retrying."); });
  }
  function clearComposer() { setEditing(null); setBody(""); setScheduledAt(""); setMode("draft"); setAcknowledgedUnknownId(null); saveIdentity.current = null; }
  function saveMessage(event: FormEvent) {
    event.preventDefault(); if (!canReply || !sendable || locked || !isCurrent()) return;
    if (!body.trim() || body.length > 4096) { setError("Enter plain text up to 4,096 characters."); return; }
    let instant: string | null = null;
    try { if (mode === "schedule") instant = telegramSchedule(scheduledAt); } catch (cause) { setError(cause instanceof Error ? cause.message : "Choose a valid schedule."); return; }
    if (inFlight || unknown && acknowledgedUnknownId !== unknown.id) { setError("Check the uncertain or in-progress message in Telegram before creating another message."); return; }
    if (mode === "now" && !window.confirm("Queue this text for Telegram now? A queued message may be claimed immediately and cannot then be cancelled.")) return;
    const input = { body, scheduledAt: instant, draft: mode === "draft" };
    if (editing) void mutate<TelegramOutbound>(`/outbounds/${editing.id}`, { ...input, revision: editing.revision }, result => { clearComposer(); setNotice(result.status === "DRAFT" ? "Telegram draft updated." : "Telegram message queued. Sending and acceptance are shown separately."); }, "patch");
    else {
      const payload = { ...input, destinationId, ...(unknown ? { acknowledgeUnknownId: unknown.id } : {}) }, signature = JSON.stringify(payload);
      if (saveIdentity.current?.signature !== signature) saveIdentity.current = { signature, key: crypto.randomUUID() };
      void mutate<TelegramOutbound>("/outbounds", { ...payload, requestKey: saveIdentity.current.key }, result => { clearComposer(); setNotice(result.status === "DRAFT" ? "Telegram draft saved." : "Telegram message queued. Sending and acceptance are shown separately."); });
    }
  }
  function editMessage(row: TelegramOutbound) {
    if (!canReply || locked || !isCurrent()) return;
    if (body && (!editing || body !== editing.body || scheduledAt !== telegramLocalTime(editing.scheduledAt)) && !window.confirm("Replace the current unsaved message draft with this saved message?")) return;
    setEditing(row); setDestinationId(row.destinationId); setBody(row.body); setScheduledAt(telegramLocalTime(row.scheduledAt)); setMode(row.status === "DRAFT" ? "draft" : row.scheduledAt ? "schedule" : "now"); setAcknowledgedUnknownId(null); setError(null); setNotice(null);
  }
  if (invalidated) return <p role="alert" className={danger}>The browser account changed. Reopen Telegram before continuing.</p>;
  return <div className="min-w-0 space-y-6 text-[var(--nx-text)]">
    <div className="flex flex-wrap items-center gap-3"><button type="button" className={button} disabled={locked} onClick={() => void refresh()}><RefreshCw size={15} aria-hidden="true" />{loading ? "Checking Telegram…" : "Refresh Telegram"}</button><p className="text-xs text-[var(--nx-muted)]">Only private, observed chats support plain text. Media, groups and channels are unavailable.</p></div>
    {error && <p role="alert" className={danger}>{error}</p>}{notice && <p role="status" className="nx-surface p-4 text-sm">{notice}</p>}
    {capability && !capability.enabled && <section className="nx-surface space-y-2 p-5" aria-label="Telegram unavailable"><h2 className="font-semibold">Telegram is unavailable</h2><p className="text-sm">{capability.reason || "Telegram is not enabled for this installation or plan. Ask your workspace administrator."}</p><p className="text-sm text-[var(--nx-muted)]">New connections, replies and automatic sends are disabled. Authorized saved history and local stop actions remain available; these do not contact Telegram while disabled.</p></section>}
    {capability && <>
      <section className="nx-surface space-y-4 p-4 sm:p-5" aria-labelledby="telegram-bots-heading"><h2 id="telegram-bots-heading" className="text-lg font-semibold">Bot connections</h2>
        <p className="text-sm leading-6 text-[var(--nx-muted)]">Verify your bot token, then explicitly install this workspace’s webhook. Installation requires the platform’s public HTTPS API address. A customer must message the bot before their private chat is available here.</p>
        {capability.enabled && capability.canManage ? <form onSubmit={connect} className="grid gap-4 md:grid-cols-2"><label className="text-sm">Bot token<input type="password" autoComplete="off" spellCheck={false} value={token} onChange={event => setToken(event.target.value)} maxLength={512} required disabled={!canManage || locked} className={field} /></label><label className="text-sm">Token action<select value={replaceId} onChange={event => setReplaceId(event.target.value)} disabled={!canManage || locked} className={field}><option value="">Connect a new bot</option>{connections.map(row => <option key={row.id} value={row.id}>Replace token for {row.displayName || row.username || "saved bot"}</option>)}</select></label><p className="text-xs leading-5 text-[var(--nx-muted)]">Tokens stay private and are stored encrypted on the server. A saved token is never returned to this page. Replacement disables existing AI and flow bindings.</p><button type="submit" disabled={!canManage || locked || !token.trim()} className={`${primary} self-end justify-self-start`}>Verify and save bot</button></form> : <p role="status" className="text-sm text-[var(--nx-muted)]">{capability.enabled ? "Integration management permission is required to connect or check a bot." : "Connection setup and checks are disabled. Existing bot connections can only be stopped where your permissions allow it."}</p>}
        {!connections.length && loaded && <p role="status" className="text-sm">No bot is connected yet.</p>}
        <div className="space-y-3">{connections.map(row => <article key={row.id} className="rounded-xl border border-[var(--nx-border)] p-4" aria-label={`Bot ${row.displayName || row.username || row.botId}`}><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words font-semibold">{row.displayName || row.username || "Telegram bot"}</h3>{row.username && <p className="break-words text-sm text-[var(--nx-muted)]">@{row.username}</p>}</div><span className="rounded-full border border-[var(--nx-border-strong)] px-3 py-1 text-xs font-semibold">{row.status === "ACTIVE" ? "Webhook confirmed" : row.status === "SETUP_PENDING" ? "Webhook setup needed" : row.status === "DISCONNECTED" ? "Disconnected" : "Needs attention"}</span></div><dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[var(--nx-muted)]"><div><dt>Last checked</dt><dd>{dateLabel(row.lastCheckedAt)}</dd></div><div><dt>Last inbound</dt><dd>{dateLabel(row.lastInboundAt)}</dd></div></dl>{row.lastError && <p role="alert" className={`${danger} mt-3`}>{row.lastError}</p>}
          {(canManage || canDisconnect) && row.status !== "DISCONNECTED" && <div className="mt-4 space-y-3"><div className="flex flex-wrap gap-2">{canManage && <><button type="button" disabled={locked} className={button} onClick={() => setup(row)}>Install webhook</button><button type="button" disabled={locked} className={button} onClick={() => void mutate<TelegramConnection>(`/connections/${row.id}/check`, {}, () => setNotice("Bot status refreshed. Review the saved result below."))}>Check bot</button></>}{canDisconnect && <button type="button" disabled={locked} className={`${button} text-[var(--nx-danger)]`} onClick={() => { if (window.confirm("Disconnect this bot? Pending messages will be cancelled and bot bindings disabled.")) void mutate<{ disconnected: boolean; remoteWebhook?: "removed" | "unconfirmed" }>(`/connections/${row.id}/disconnect`, { revision: row.revision }, result => { setReplaceWebhookId(null); setNotice(result.remoteWebhook === "removed" ? "Bot disconnected and this workspace’s remote webhook removed." : "Bot disconnected locally. Remote webhook cleanup is unconfirmed; no send will use this saved connection."); }); }}>Disconnect bot</button>}</div>{canManage && <label className="flex items-start gap-2 text-xs leading-5"><input type="checkbox" className="mt-1 size-4" checked={replaceWebhookId === row.id} disabled={locked} onChange={event => setReplaceWebhookId(event.target.checked ? row.id : null)} />I understand that replacing an existing webhook stops its other integration from receiving new updates.</label>}</div>}
        </article>)}</div>
      </section>
      {capability.enabled && <section className="nx-surface space-y-4 p-4 sm:p-5" aria-labelledby="telegram-compose-heading"><h2 id="telegram-compose-heading" className="text-lg font-semibold">{editing ? "Edit pending Telegram message" : "Prepare a Telegram message"}</h2>
        <p className="text-sm leading-6 text-[var(--nx-muted)]">Choose a private chat already observed by your connected bot. Chat access, opt-out and bot status are checked again before a send. Times use {Intl.DateTimeFormat().resolvedOptions().timeZone || "your browser’s time zone"} and are stored in UTC.</p>
        {!destinations.length && loaded && <p role="status" className="text-sm">No observed chats are available. Ask a customer to start a private conversation with an active bot.</p>}
        <form onSubmit={saveMessage} className="space-y-4"><label className="block text-sm">Observed private chat<select value={destinationId} onChange={event => { setDestinationId(event.target.value); setAcknowledgedUnknownId(null); }} disabled={!canReply || locked || !!editing} required className={field}><option value="">Choose an observed chat</option>{destinations.map(chat => <option key={chat.id} value={chat.id} disabled={!chat.canSend || chat.type !== "PRIVATE" || chat.status !== "AUTHORIZED"}>{chat.title || "Private Telegram chat"} · {chat.connection.displayName || "Bot"}{chat.canSend ? "" : " · unavailable"}</option>)}</select></label>
          {destinationId && !destination && <p role="alert" className={danger}>The saved chat is no longer available to this account. Your text is kept.</p>}
          {destination && !sendable && <p role="alert" className={danger}>This chat or bot is currently unavailable for sending. Reconnect or refresh before continuing.</p>}
          {inFlight && <p role="alert" className={danger}>A message for this chat is still sending. Recheck its status before creating another.</p>}
          {unknown && <div role="alert" className={danger}><p>A previous send has an uncertain outcome. It will not be automatically resent. Check this chat in Telegram before creating another message.</p><label className="mt-3 flex items-start gap-2"><input type="checkbox" className="mt-1 size-4 shrink-0" checked={acknowledgedUnknownId === unknown.id} disabled={!canReply || locked} onChange={event => setAcknowledgedUnknownId(event.target.checked ? unknown.id : null)} />I checked this chat in Telegram and want to create a new message.</label></div>}
          <label className="block text-sm">Plain-text message<textarea value={body} onChange={event => setBody(event.target.value)} maxLength={4096} rows={5} required disabled={!canReply || locked} className={field} /><span className="mt-1 block text-xs text-[var(--nx-muted)]">{body.length.toLocaleString()} / 4,096 characters. Formatting and attachments are unavailable.</span></label>
          <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm">Delivery choice<select value={mode} onChange={event => setMode(event.target.value as typeof mode)} disabled={!canReply || locked} className={field}><option value="draft">Save as draft</option><option value="now">Queue now</option><option value="schedule" disabled={!capability.scheduling}>Schedule for later</option></select></label>{mode === "schedule" && <label className="block text-sm">Send at<input type="datetime-local" value={scheduledAt} onChange={event => setScheduledAt(event.target.value)} required disabled={!canReply || locked} className={field} /></label>}</div>
          <div className="flex flex-wrap gap-3"><button type="submit" disabled={!canReply || !sendable || locked || !body.trim() || inFlight || !!unknown && acknowledgedUnknownId !== unknown.id} className={primary}><Send size={15} aria-hidden="true" />{editing ? "Save message changes" : mode === "draft" ? "Save Telegram draft" : mode === "schedule" ? "Schedule Telegram message" : "Queue Telegram message"}</button>{editing && <button type="button" className={button} disabled={locked} onClick={() => { if (window.confirm("Discard your unsaved message edits? The saved message will stay unchanged.")) clearComposer(); }}>Discard edits</button>}</div>
          {!capability.canReply && <p role="status" className="text-sm text-[var(--nx-muted)]">Your role can read Telegram history. Reply permission is required to create, edit or cancel a message.</p>}
        </form>
      </section>}
      <section className="nx-surface space-y-4 p-4 sm:p-5" aria-labelledby="telegram-history-heading"><h2 id="telegram-history-heading" className="text-lg font-semibold">Message history & schedule</h2><form onSubmit={event => { event.preventDefault(); void refresh(); }} className="flex flex-wrap items-end gap-3"><label className="text-sm">From<input type="date" value={fromDay} onChange={event => setFromDay(event.target.value)} className={field} required /></label><label className="text-sm">Through<input type="date" value={toDay} onChange={event => setToDay(event.target.value)} className={field} required /></label><button type="submit" disabled={locked} className={button}>Apply history dates</button></form>{historyRange && <p className="text-xs text-[var(--nx-muted)]">Showing {historyRange}, using your browser’s local dates. Up to 500 messages per query.</p>}
        <p className="text-xs leading-5 text-[var(--nx-muted)]">Accepted by Telegram means its API accepted the message; it does not confirm that the customer read it. A queued message is separate from an accepted send. Uncertain outcomes need a manual check and are never automatically replayed.</p>
        {!outbounds.length && loaded && <p role="status" className="text-sm">No Telegram messages in this date range.</p>}
        <div className="space-y-3">{outbounds.map(row => <article key={row.id} className="min-w-0 rounded-xl border border-[var(--nx-border)] p-4" aria-label={`Telegram message ${row.id}`}><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold">{destinations.find(chat => chat.id === row.destinationId)?.title || "Telegram chat"}</h3><p className="mt-1 text-xs text-[var(--nx-muted)]">{row.scheduledAt ? `Scheduled ${dateLabel(row.scheduledAt)}` : `Created ${dateLabel(row.createdAt)}`} · {row.source === "AI" ? "AI reply" : row.source === "FLOW" ? "Flow reply" : "Operator message"}</p></div><span className="rounded-full border border-[var(--nx-border-strong)] px-3 py-1 text-xs font-semibold">{telegramStatus(row.status)}</span></div><p className="mt-3 whitespace-pre-wrap break-words text-sm">{row.body}</p>{row.failureReason && <p role="alert" className={`${danger} mt-3`}>{row.failureReason}</p>}{row.nextAttemptAt && <p className="mt-2 text-xs text-[var(--nx-muted)]">Provider-confirmed retry time: {dateLabel(row.nextAttemptAt)}</p>}
          <div className="mt-3 flex flex-wrap gap-2">{row.conversationId && <Link href={`/dashboard/inbox?channel=TELEGRAM&conversation=${encodeURIComponent(row.conversationId)}`} className={button}>Open chat</Link>}{(canReply || canCancel) && ["DRAFT", "SCHEDULED"].includes(row.status) && <>{canReply && ["MANUAL", "SCHEDULED"].includes(row.source) && <button type="button" className={button} disabled={locked} onClick={() => editMessage(row)}>Edit pending message</button>}{canCancel && <button type="button" className={button} disabled={locked} onClick={() => { if (window.confirm("Cancel this pending message? This works only before the sender claims it.")) void mutate(`/outbounds/${row.id}/cancel`, { revision: row.revision }, () => { if (editing?.id === row.id) clearComposer(); setNotice("Pending Telegram message cancelled."); }); }}>Cancel pending message</button>}</>}</div>
        </article>)}</div>
      </section>
      {capability.enabled && <section className="nx-surface space-y-3 p-5" aria-labelledby="telegram-automation-heading"><h2 id="telegram-automation-heading" className="font-semibold">Automatic replies</h2><p className="text-sm leading-6 text-[var(--nx-muted)]">Active bots can be selected in an AI agent’s Reply channels or a published chatbot’s channel settings where your permissions allow it. Connections start without an enabled binding. Inbox Pause/Resume and human handoff apply to automatic replies.</p><div className="flex flex-wrap gap-3"><Link href="/ai-agents" className={button}>Open AI agents</Link><Link href="/chatbot" className={button}>Open chatbots</Link></div></section>}
    </>}
  </div>;
}
