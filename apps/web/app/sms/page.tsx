"use client";

// SMS gateway — configure a provider, send a test SMS, and review the send log.

import { useCallback, useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { Clock, FileText, History, MessageSquare, Settings2 } from "lucide-react";
import { Permissions, RolePermissions, isGsm7Text, smsSegments } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
import { SmsMarketingTools } from "./SmsMarketingTools";
import { MarketingChannelsNav } from "../../src/components/MarketingChannelsNav";
import { platformActorUiKey } from "../../src/lib/platformNavigation";

const E164 = /^\+[1-9]\d{6,14}$/;

interface Config {
  provider: string;
  senderId: string | null;
  baseUrl: string | null;
  enabled: boolean;
  hasApiKey: boolean;
  hasApiSecret: boolean;
}
interface Message {
  id: string;
  to: string;
  body: string;
  segments: number;
  status: string;
  error: string | null;
  createdAt: string;
}

const SMS_SECTIONS = [
  { id: "compose", label: "Compose SMS", icon: MessageSquare },
  { id: "tools", label: "Templates & schedule", icon: FileText },
  { id: "history", label: "Message history", icon: History },
  { id: "settings", label: "Provider settings", icon: Settings2 },
] as const;
type SmsSection = (typeof SMS_SECTIONS)[number]["id"];

export default function SmsPage() {
  const auth = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  if (auth.loading || !auth.user) return <PortalLoading />;
  const canManage = RolePermissions[auth.user.role].includes(Permissions.TEAM_MANAGE) && (!auth.access || auth.access.permissions.includes(Permissions.TEAM_MANAGE));
  if (!canManage) return <DashboardShell user={auth.user} features={auth.features} products={auth.products} signOut={auth.signOut}><p className="nx-surface p-5 text-[var(--nx-muted)]">Your role does not have access to manage SMS.</p></DashboardShell>;
  const canSend = RolePermissions[auth.user.role].includes(Permissions.CAMPAIGN_SEND) && (!auth.access || auth.access.permissions.includes(Permissions.CAMPAIGN_SEND));
  return <SmsWorkspace key={platformActorUiKey(auth.user, auth.access?.permissions)} user={auth.user} features={auth.features} products={auth.products} permissions={auth.access?.permissions} canQueue={canSend && auth.features?.campaigns !== false && auth.products?.campaigns !== false} signOut={auth.signOut} />;
}
function SmsWorkspace({ user, features, products, permissions, canQueue, signOut }: Pick<ReturnType<typeof useAuth>, "features" | "products" | "signOut"> & { user: NonNullable<ReturnType<typeof useAuth>["user"]>; permissions?: string[]; canQueue: boolean }) {
  const [session] = useState(captureBrowserSession);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [configLoading, setConfigLoading] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [messagesLoaded, setMessagesLoaded] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState<SmsSection>("compose");
  const [historySearch, setHistorySearch] = useState("");
  const [historyStatus, setHistoryStatus] = useState("ALL");

  // editable config fields
  const [provider, setProvider] = useState("GENERIC");
  const [senderId, setSenderId] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [enabled, setEnabled] = useState(false);
  const native = provider === "TWILIO_NATIVE";
  const savedNative = config?.provider === "TWILIO_NATIVE";
  const nativeReady = E164.test(senderId.trim()) && (apiKey.trim() ? /^AC[0-9a-fA-F]{32}$/.test(apiKey.trim()) : Boolean(savedNative && config?.hasApiKey)) && Boolean(apiSecret.trim() || savedNative && config?.hasApiSecret);

  // send test
  const [to, setTo] = useState("");
  const [body, setBody] = useState("");

  // Broadcast to a saved contact audience.
  const [segmentList, setSegmentList] = useState<{ id: string; name: string; matchCount: number }[]>([]);
  const [broadcastSegment, setBroadcastSegment] = useState("");
  const [broadcastBody, setBroadcastBody] = useState("");
  const [broadcastResult, setBroadcastResult] = useState<string | null>(null);
  const [broadcastNeedsReview, setBroadcastNeedsReview] = useState(false);
  const [audienceError, setAudienceError] = useState<string | null>(null);
  const [audienceLoaded, setAudienceLoaded] = useState(false);

  const refresh = useCallback(async () => {
    setConfigLoading(true); setConfigError(null);
    try {
      const [c, m, segs] = await Promise.allSettled([
        api.get<Config>("/api/v1/sms/config"),
        api.get<Message[]>("/api/v1/sms/messages"),
        api.get<{ id: string; name: string; matchCount: number }[]>("/api/v1/segments"),
      ]);
      if (!browserSessionIsCurrent(session)) return;
      if (segs.status === "fulfilled") { setSegmentList(segs.value); setAudienceLoaded(true); setAudienceError(null); }
      else setAudienceError("Saved audiences could not load. Retry before choosing recipients.");
      if (c.status === "fulfilled") {
        setConfig(c.value); setProvider(c.value.provider); setSenderId(c.value.senderId ?? "");
        setBaseUrl(c.value.baseUrl ?? ""); setEnabled(c.value.enabled);
      } else setConfigError(c.reason instanceof ApiClientError ? c.reason.message : "Unable to load SMS settings.");
      if (m.status === "fulfilled") { setMessages(m.value); setMessagesLoaded(true); setHistoryError(null); }
      else setHistoryError(m.reason instanceof ApiClientError ? m.reason.message : "SMS history could not load.");
    } catch (e) {
      if (browserSessionIsCurrent(session)) setConfigError(e instanceof ApiClientError ? e.message : "Unable to load SMS settings.");
    } finally { if (browserSessionIsCurrent(session)) setConfigLoading(false); }
  }, [session]);
  useEffect(() => {
    if (user) void refresh();
  }, [user, refresh]);
  async function refreshMessages() {
    try { const result = await api.get<Message[]>("/api/v1/sms/messages"); if (browserSessionIsCurrent(session)) { setMessages(result); setMessagesLoaded(true); setHistoryError(null); } }
    catch (failure) { if (browserSessionIsCurrent(session)) setHistoryError(failure instanceof ApiClientError ? failure.message : "SMS history could not refresh."); }
  }
  async function refreshAudiences() {
    setAudienceError(null);
    try { const rows = await api.get<{ id: string; name: string; matchCount: number }[]>("/api/v1/segments"); if (browserSessionIsCurrent(session)) { setSegmentList(rows); setAudienceLoaded(true); } }
    catch { if (browserSessionIsCurrent(session)) setAudienceError("Saved audiences could not load. Retry before choosing recipients."); }
  }

  async function saveConfig() {
    if (!browserSessionIsCurrent(session)) { setErr("The browser account changed. Reopen SMS before saving."); return; }
    if (!config || configLoading || configError || busy || native && enabled && !nativeReady) return;
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await api.put("/api/v1/sms/config", {
        provider,
        senderId: senderId || null,
        baseUrl: native ? null : baseUrl || null,
        apiKey: apiKey || undefined,
        apiSecret: apiSecret || undefined,
        enabled,
      });
      if (!browserSessionIsCurrent(session)) return;
      setApiKey("");
      setApiSecret("");
      setOk("Settings saved.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save settings.");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!canQueue || busy || !savedGatewayEnabled || configLoading || configError || !nativeRecipientReady) return;
    if (!browserSessionIsCurrent(session)) { setErr("The browser account changed. Reopen SMS before sending."); return; }
    if (!to.trim() || !body.trim()) {
      setErr("Recipient and message are required.");
      return;
    }
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      const clientRequestId = requestId ?? crypto.randomUUID();
      setRequestId(clientRequestId);
      const message = await api.post<Message>("/api/v1/sms/send", { to: to.trim(), body, clientRequestId });
      if (!browserSessionIsCurrent(session)) return;
      setMessages((previous) => [message, ...previous.filter((entry) => entry.id !== message.id)].slice(0, 50));
      if (message.status !== "SENT") {
        setErr(message.status === "FAILED" ? "The SMS gateway did not accept this message. Your message is still in the editor." : "SMS acceptance is unconfirmed. Check the gateway before another attempt. Your message is still in the editor.");
        return;
      }
      setOk("SMS accepted by the gateway.");
      setBody("");
      setRequestId(null);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to send SMS.");
    } finally {
      setBusy(false);
    }
  }

  async function broadcast() {
    if (!browserSessionIsCurrent(session)) { setErr("The browser account changed. Reopen SMS before sending."); return; }
    if (!canQueue || busy || broadcastNeedsReview || !savedGatewayEnabled || configLoading || configError || !audienceLoaded || audienceError) return;
    if (!broadcastSegment || !broadcastBody.trim()) {
      setErr("Pick a segment and write a message.");
      return;
    }
    setBusy(true);
    setErr(null);
    setOk(null);
    setBroadcastResult(null);
    setBroadcastNeedsReview(true);
    try {
      const res = await api.post<{ total: number; sent: number; failed: number }>(
        "/api/v1/sms/broadcast",
        { segmentId: broadcastSegment, body: broadcastBody },
      );
      if (!browserSessionIsCurrent(session)) return;
      setBroadcastResult(`${res.total} recipients · ${res.sent} accepted by gateway · ${res.failed} failed or unconfirmed`);
      if (!res.failed) { setBroadcastBody(""); setBroadcastNeedsReview(false); }
      await refreshMessages();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Broadcast failed.");
    } finally {
      setBusy(false);
    }
  }

  const seg = smsSegments(body);
  const savedGatewayEnabled = Boolean(config?.enabled && !configLoading && !configError && (config.provider !== "TWILIO_NATIVE" || config.hasApiKey && config.hasApiSecret && config.senderId && E164.test(config.senderId)));
  const nativeRecipientReady = config?.provider !== "TWILIO_NATIVE" || E164.test(to.trim().replace(/[\s().-]/g, ""));
  const filteredMessages = messages.filter(message =>
    (historyStatus === "ALL" || message.status === historyStatus) &&
    (!historySearch.trim() || `${message.to} ${message.body}`.toLowerCase().includes(historySearch.trim().toLowerCase())),
  );

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3"><span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"><MessageSquare size={23} aria-hidden="true" /></span><div className="min-w-0"><h1 className="text-2xl font-semibold text-[var(--nx-text)]">SMS marketing</h1>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">
          Compose a text message, reuse content and review recorded sends.
        </p></div></div>
        <p className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-xs text-[var(--nx-muted)]">
          {configLoading ? "Loading saved gateway settings…" : configError ? "Saved gateway settings unavailable" : config ? `${config.provider} · Gateway ${config.enabled ? "enabled" : "disabled"} in saved settings` : "Saved gateway settings unavailable"}
        </p>
      </header>
      <MarketingChannelsNav current="/sms" role={user.role} permissions={permissions} features={features} products={products} />

      <nav aria-label="SMS sections" className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1 md:flex md:w-fit">
        {SMS_SECTIONS.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={section === id} aria-controls={`sms-${id}-panel`} onClick={() => setSection(id)} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] ${section === id ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)]"}`}><Icon size={16} aria-hidden="true" />{label}</button>)}
      </nav>

      {err && (
        <div role="alert" className="nx-status-danger mb-4 rounded-md border p-3 text-sm font-medium">{err}</div>
      )}
      {ok && (
        <div role="status" className="mb-4 rounded-md border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] p-3 text-sm text-[var(--nx-text)]">
          {ok}
        </div>
      )}
      {configError && <div role="alert" className="nx-status-danger mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm"><p>{configError} Settings cannot be saved until they load.</p><button type="button" className="nx-workspace-button min-h-10 px-3" disabled={configLoading || busy} onClick={() => void refresh()}>Retry SMS settings</button></div>}
      {!canQueue && <p role="status" className="mb-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 text-sm text-[var(--nx-muted)]">Sending and scheduling are unavailable for your current role or workspace. Templates, saved settings and message history remain available.</p>}

      <div className="space-y-5">
        {/* config */}
        <section id="sms-settings-panel" aria-labelledby="sms-settings-heading" hidden={section !== "settings"} className="nx-surface min-w-0 rounded-xl border border-[var(--nx-border)] p-4 sm:p-5">
          <h2 id="sms-settings-heading" className="mb-3 text-lg font-semibold text-[var(--nx-text)]">Provider settings</h2>
          <p className="mb-3 text-xs text-[var(--nx-muted)]">Choose a JSON gateway or the separate Twilio native connection. Previously saved Twilio and MSG91 proxy settings keep their existing JSON format; they are not converted automatically.</p>
          {native && <p role="note" className="mb-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm text-[var(--nx-muted)]">Use your Twilio Account SID, Auth Token and an SMS-capable Twilio From number. Sender and recipient numbers must include + and the country code. Twilio controls sender permissions, trial-recipient verification, destination approval and charges. Saving settings does not send an SMS or verify delivery. This connection uses the standard Twilio endpoint; regional endpoints and Messaging Service senders are not offered here.</p>}
          <div className="grid gap-4 md:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block text-[var(--nx-text)]">Provider</span>
              <select
                value={provider}
                disabled={busy}
                onChange={(e) => setProvider(e.target.value)}
                className="nx-workspace-field min-h-11 w-full text-sm"
              >
                <option value="GENERIC">Generic JSON gateway</option>
                <option value="TWILIO_NATIVE">Twilio native</option>
                {config?.provider === "TWILIO" && <option value="TWILIO">Twilio JSON proxy (saved)</option>}
                {config?.provider === "MSG91" && <option value="MSG91">MSG91 JSON proxy (saved)</option>}
              </select>
            </label>
            <label className="grid gap-1 text-sm text-[var(--nx-text)]">{native ? "Twilio From number" : "Sender ID"}<input
              value={senderId}
              aria-label={native ? "Twilio From number" : "SMS sender ID"}
              disabled={busy}
              onChange={(e) => setSenderId(e.target.value)}
              placeholder={native ? "+country code and Twilio number" : "Sender ID (e.g. MYBRAND)"}
              className="nx-workspace-field block min-h-11 w-full rounded-lg px-3 py-2 text-sm"
            /></label>
            {!native && <label className="grid gap-1 text-sm text-[var(--nx-text)] md:col-span-2">Gateway URL<input
              value={baseUrl}
              aria-label="SMS gateway URL"
              disabled={busy}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="Gateway URL (https://…)"
              className="nx-workspace-field block min-h-11 w-full rounded-lg px-3 py-2 text-sm"
            /></label>}
            <label className="grid gap-1 text-sm text-[var(--nx-text)]">{native ? "Twilio Account SID" : "API key"}<input
              value={apiKey}
              aria-label={native ? "Twilio Account SID" : "SMS API key"}
              disabled={busy}
              type="password"
              autoComplete="off"
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={native ? savedNative && config?.hasApiKey ? "Account SID saved — leave blank to keep" : "AC followed by 32 hexadecimal characters" : config?.hasApiKey ? "API key (saved — leave blank to keep)" : "API key"}
              className="nx-workspace-field block min-h-11 w-full rounded-lg px-3 py-2 text-sm"
            /></label>
            <label className="grid gap-1 text-sm text-[var(--nx-text)]">{native ? "Twilio Auth Token" : "API secret"}<input
              value={apiSecret}
              aria-label={native ? "Twilio Auth Token" : "SMS API secret"}
              disabled={busy}
              type="password"
              autoComplete="off"
              onChange={(e) => setApiSecret(e.target.value)}
              placeholder={native ? savedNative && config?.hasApiSecret ? "Auth Token saved — leave blank to keep" : "Twilio Auth Token" : config?.hasApiSecret ? "API secret (saved — leave blank to keep)" : "API secret"}
              className="nx-workspace-field block min-h-11 w-full rounded-lg px-3 py-2 text-sm"
            /></label>
            <label className="flex items-center gap-2 text-sm text-[var(--nx-text)] md:col-span-2">
              <input
                type="checkbox"
                checked={enabled}
                disabled={busy || native && !enabled && !nativeReady}
                onChange={(e) => setEnabled(e.target.checked)}
                className="rounded border-slate-300"
              />
              Enabled
            </label>
            <button
              onClick={saveConfig}
              disabled={busy || !config || configLoading || Boolean(configError) || native && enabled && !nativeReady}
              className="nx-workspace-button nx-workspace-button-primary min-h-10 justify-self-start px-4 py-2 text-sm"
            >
              Save settings
            </button>
          </div>
          {native && !nativeReady && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Complete the Account SID, Auth Token and international From number before enabling Twilio native. An incomplete setup can be saved while disabled.</p>}
        </section>

        {/* send test */}
        <section id="sms-compose-panel" aria-labelledby="sms-compose-heading" hidden={section !== "compose"} className="nx-surface min-w-0 rounded-xl border border-[var(--nx-border)] p-4 sm:p-5">
          <h2 id="sms-compose-heading" className="mb-1 text-lg font-semibold text-[var(--nx-text)]">Send a test SMS</h2>
          <p className="mb-4 text-xs text-[var(--nx-muted)]">Gateway acceptance does not confirm delivery to the phone.</p>
          <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(14rem,2fr)]"><div className="min-w-0 space-y-3">
            <input
              value={to}
              aria-label="SMS recipient"
              disabled={busy}
              onChange={(e) => { setTo(e.target.value); setRequestId(null); }}
              placeholder="Recipient (e.g. +919876543210)"
              className="nx-workspace-field block min-h-11 w-full rounded-lg px-3 py-2 text-sm"
            />
            <textarea
              aria-label="Test message"
              value={body}
              disabled={busy}
              onChange={(e) => { setBody(e.target.value); setRequestId(null); }}
              placeholder="Message…"
              rows={4}
              maxLength={1600}
              className="nx-workspace-field block min-h-11 w-full rounded-lg px-3 py-2 text-sm"
            />
            <div className="flex items-center justify-between text-xs text-[var(--nx-muted)]">
              <span>
                {body.length} chars · {seg} segment{seg === 1 ? "" : "s"}
              </span>
              <span>{isGsm7Text(body) ? "GSM-7" : "Unicode"}</span>
            </div>
            <button
              onClick={send}
              disabled={!canQueue || busy || !savedGatewayEnabled || !nativeRecipientReady}
              className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4 py-2 text-sm"
            >
              Send SMS
            </button>
            {!savedGatewayEnabled && (
              <p className="text-xs text-[var(--nx-muted)]">Enable the saved gateway in Provider settings before sending.</p>
            )}
            {config?.provider === "TWILIO_NATIVE" && <p className="text-xs text-[var(--nx-muted)]">Enter the recipient with + and its country code. Twilio trial accounts require a verified recipient. A gateway acceptance is not a delivery receipt.</p>}
            {messages[0] && ["FAILED", "UNKNOWN", "SENDING"].includes(messages[0].status) && requestId && <button type="button" className="nx-workspace-button min-h-10 text-sm" disabled={busy} onClick={() => { if (window.confirm("Review the gateway first. Start a separate SMS attempt? It may send another copy if the earlier request was accepted.")) { setRequestId(null); setOk("A new attempt is ready. Review the message and press Send SMS."); } }}>Review gateway and start new attempt</button>}
            {messages[0] && <p className="flex flex-wrap items-center gap-2 border-t border-[var(--nx-border)] pt-3 text-xs text-[var(--nx-muted)]"><Clock size={14} aria-hidden="true" />Latest record: <span className="break-all">{messages[0].to}</span><span className="font-semibold">{messages[0].status}</span><button type="button" className="nx-workspace-button min-h-10 px-3" onClick={() => setSection("history")}>View history</button></p>}
          </div><aside aria-label="SMS draft preview" className="min-w-0 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4"><h3 className="text-sm font-semibold text-[var(--nx-text)]">Your message preview</h3><p className="mt-1 break-all text-xs text-[var(--nx-muted)]">{to || "Add a recipient to the composer"}</p><p className="mt-4 whitespace-pre-wrap break-words rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-sm text-[var(--nx-text)]">{body || "Your current test message will appear here."}</p><p className="mt-3 text-xs text-[var(--nx-muted)]">Preview only. No SMS is sent until you choose Send SMS.</p><button type="button" className="nx-workspace-button mt-4 min-h-10 w-full px-3" onClick={() => setSection("settings")}>Review provider settings</button></aside></div>
        </section>
      </div>

      {/* broadcast to a segment */}
      <section aria-labelledby="sms-broadcast-heading" hidden={section !== "compose"} className="nx-surface mt-5 rounded-xl border border-[var(--nx-border)] p-4 sm:p-5">
        <h2 id="sms-broadcast-heading" className="mb-1 text-lg font-semibold text-[var(--nx-text)]">Broadcast to a segment</h2>
        <p className="mb-3 text-sm text-[var(--nx-muted)]">Send to eligible contacts in a saved audience segment. Its total is not a guaranteed recipient count; opted-out or invalid recipients are excluded.</p>
        {audienceError && <p role="alert" className="nx-status-danger mb-3 rounded-lg border p-3 text-sm">{audienceError} <button type="button" className="nx-workspace-button min-h-10 px-3" disabled={busy} onClick={() => void refreshAudiences()}>Retry SMS audiences</button></p>}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <select
            aria-label="Audience segment"
            value={broadcastSegment}
            disabled={busy || !audienceLoaded || Boolean(audienceError)}
            onChange={(e) => setBroadcastSegment(e.target.value)}
            className="nx-workspace-field min-h-11 text-sm sm:w-64"
          >
            <option value="">Select a segment…</option>
            {segmentList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.matchCount})
              </option>
            ))}
          </select>
          <textarea
            aria-label="Broadcast message"
            value={broadcastBody}
            disabled={busy}
            onChange={(e) => setBroadcastBody(e.target.value)}
            placeholder="Message…"
            rows={2}
            maxLength={1600}
            className="nx-workspace-field min-h-11 min-w-0 flex-1 rounded-lg px-3 py-2 text-sm"
          />
        </div>
        <div className="mt-3 flex items-center gap-3">
          <button
            onClick={broadcast}
            disabled={!canQueue || busy || !savedGatewayEnabled || broadcastNeedsReview || !audienceLoaded || Boolean(audienceError)}
            className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4 py-2 text-sm"
          >
            Send broadcast
          </button>
          {broadcastResult && <span className="text-sm text-[var(--nx-muted)]">{broadcastResult}</span>}
        </div>
        {broadcastNeedsReview && !busy && <div className="mt-3 space-y-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm text-[var(--nx-text)]"><p>Review the gateway and recipients before another broadcast. Some recipients may already have received this message.</p><button type="button" className="nx-workspace-button min-h-10 px-3" onClick={() => { if (window.confirm("A previous broadcast may already have reached some recipients. Another broadcast can send duplicates to them. Have you reviewed the gateway and recipients and want to prepare a separate broadcast?")) setBroadcastNeedsReview(false); }}>Review recipients and prepare another broadcast</button></div>}
      </section>

      <div id="sms-tools-panel" hidden={section !== "tools"}><SmsMarketingTools segments={segmentList} canSchedule={canQueue && savedGatewayEnabled} campaignBusy={busy} onChanged={() => void refreshMessages()} onUse={(kind, text) => {
        if (busy) return;
        const existing = kind === "test" ? body : broadcastBody;
        if (existing && existing !== text && !window.confirm("Replace the current SMS draft with this template?")) return;
        if (kind === "test") { setBody(text); setRequestId(null); } else setBroadcastBody(text);
        setSection("compose");
        setOk("SMS template loaded. Review it before sending.");
      }} /></div>

      {/* log */}
      <section id="sms-history-panel" aria-labelledby="sms-history-heading" hidden={section !== "history"} className="nx-surface mt-5 min-w-0 rounded-xl border border-[var(--nx-border)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--nx-border)] p-4">
          <div><h2 id="sms-history-heading" className="text-lg font-semibold text-[var(--nx-text)]">Recent messages</h2><p className="mt-1 text-xs text-[var(--nx-muted)]">Up to 50 recent records. SENT means accepted by the gateway; phone delivery is not confirmed.</p></div>
          <button type="button" className="nx-workspace-button min-h-10 px-3 text-sm" disabled={busy} onClick={() => void refreshMessages()}>Refresh message history</button>
        </div>
        <div className="flex flex-wrap gap-3 p-4">
          <label className="grid min-w-0 flex-1 gap-1 text-xs text-[var(--nx-muted)]">Search recipient or message<input value={historySearch} onChange={event => setHistorySearch(event.target.value)} className="nx-workspace-field min-h-11 w-full text-sm" placeholder="Search recorded messages…" /></label>
          <label className="grid gap-1 text-xs text-[var(--nx-muted)]">Recorded status<select value={historyStatus} onChange={event => setHistoryStatus(event.target.value)} className="nx-workspace-field min-h-11 text-sm"><option value="ALL">All statuses</option>{["SENT", "FAILED", "UNKNOWN", "SENDING", "SCHEDULED", "CANCELLED"].map(status => <option key={status} value={status}>{status}</option>)}</select></label>
        </div>
        {historyError && <p role="alert" className="nx-status-danger mx-4 mb-4 rounded-lg border p-3 text-sm">{historyError}</p>}
        <div role="region" aria-label="SMS message records" tabIndex={0} className="relative overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-y border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-xs uppercase text-[var(--nx-muted)]"><tr>{["Recipient", "Message", "Recorded status", "Segments", "Created"].map(heading => <th key={heading} scope="col" className="px-4 py-3 font-medium">{heading}</th>)}</tr></thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {filteredMessages.map(message => <tr key={message.id}><td className="px-4 py-3 font-medium text-[var(--nx-text)]">{message.to}</td><td className="max-w-sm whitespace-pre-wrap break-words px-4 py-3 text-[var(--nx-text)]">{message.body}{message.error && <p className="nx-status-danger mt-2 rounded border p-2 text-xs">{message.error}</p>}</td><td className="px-4 py-3"><span className="rounded-full border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-2 py-1 text-xs font-medium text-[var(--nx-text)]">{message.status}</span></td><td className="px-4 py-3 text-[var(--nx-muted)]">{message.segments}</td><td className="px-4 py-3 text-xs text-[var(--nx-muted)]">{new Date(message.createdAt).toLocaleString()}</td></tr>)}
              {!filteredMessages.length && <tr><td colSpan={5} className="px-4 py-8 text-center text-[var(--nx-muted)]">{!messagesLoaded ? "Message history has not loaded. Try refreshing." : messages.length ? "No messages match these filters." : "No recent message records."}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </DashboardShell>
  );
}
