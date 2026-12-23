"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, Copy, Globe2, Mail, Megaphone, MessageSquare, PhoneCall, RefreshCw, Send, Share2, ShieldCheck, ShoppingBag, Youtube } from "lucide-react";
import { Permissions, RolePermissions, type Permission } from "@nexaflow/shared";
import { DashboardShell } from "../../src/components/DashboardShell";
import { BrandIcon } from "../../src/components/marketing/v3/brandIcons";
import { MetaPublishingConnect } from "../../src/components/MetaPublishingConnect";
import { isMetaPublicConnectPaused, isMetaPublicRouteVisible } from "../../src/lib/metaPublicAvailability";
import { useAuth } from "../../src/hooks/useAuth";
import { api, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
import { resolveApiBase } from "../../src/lib/apiBase";
import { channelEnabled } from "../../src/lib/channelAvailability";
import { platformActorUiKey } from "../../src/lib/platformNavigation";
import { useScopedUiSession } from "../../src/hooks/useScopedUiSession";
import { telegramRequest, telegramError, type TelegramCapabilities, type TelegramConnections } from "../../src/lib/telegram";

type ChannelKey = "whatsapp" | "instagram" | "facebook";
type ChannelState = { status: "loading" | "saved" | "setup" | "attention" | "unavailable" | "restricted"; detail?: string; identifiers?: Array<{ label: string; value: string }>; guidance: string };
type ChannelStates = Record<ChannelKey, ChannelState>;
interface WhatsAppConfig { phoneNumberId: string | null; displayPhoneNumber: string | null; hasAccessToken: boolean; tokenExpiryWarning?: string | null; lastSyncError?: string | null }
interface InstagramAccount { connected: boolean; username: string | null; igUserId: string | null; hasAccessToken: boolean }
interface SocialAccount { platform: string; handle: string; externalId: string | null; status: string; hasToken: boolean }
interface ChannelAccess { whatsapp: boolean; instagram: boolean; facebook: boolean }
interface Access extends ChannelAccess { integrations: boolean; commerce: boolean; inbox: boolean; telegram: boolean; outreach: boolean; calling: boolean; publishing: boolean; ads: boolean; visible: Record<ChannelKey | "webchat" | "telegram", boolean> }

const action = "nx-workspace-button min-h-11 px-3";
const apiBase = resolveApiBase();
const labels: Record<ChannelState["status"], string> = {
  loading: "Checking settings", saved: "Settings saved", setup: "Setup needed",
  attention: "Needs attention", unavailable: "Check unavailable", restricted: "Admin access needed",
};
const channelCards = [
  { key: "whatsapp" as const, name: "WhatsApp", icon: "whatsapp" as const, description: "Business messages, approved templates and team conversations.", href: "/whatsapp-settings", setup: "Set up WhatsApp", manage: "Manage WhatsApp" },
  { key: "instagram" as const, name: "Instagram DMs", icon: "instagram" as const, description: "Professional account DMs and Instagram comment automation setup.", href: "/instagram?view=account", setup: "Set up Instagram", manage: "Manage Instagram" },
  { key: "facebook" as const, name: "Facebook Messenger", icon: "messenger" as const, description: "Messages sent to your Facebook Pages in the shared inbox.", href: "/social#social-accounts-heading", setup: "Set up Messenger", manage: "Manage Facebook Pages" },
];
const stores = [
  { name: "Shopify", src: "/integrations/shopify.svg", width: 27, height: 30, href: "/integrations/shopify", description: "Review your store connection, supported webhooks and catalog imports.", label: "Open Shopify hub" },
  { name: "WooCommerce", src: "/integrations/woocommerce.png", width: 76, height: 21, href: "/integrations", description: "Manage your store credentials and supported order event setup in Integrations.", label: "Open store integrations" },
];

function initialStates(access: ChannelAccess): ChannelStates {
  return Object.fromEntries((["whatsapp", "instagram", "facebook"] as const).map(key => [key, access[key]
    ? { status: "loading", guidance: "Loading this workspace’s saved settings…" }
    : { status: "restricted", guidance: "Ask a workspace administrator with channel management access to review this connection." }])) as ChannelStates;
}

function StatusPill({ status }: { status: ChannelState["status"] }) {
  return <span className="shrink-0 rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] px-2.5 py-1 text-xs font-semibold text-[var(--nx-text)]">{labels[status]}</span>;
}

function TelegramChannelCard({ refreshVersion, onStateChange }: { refreshVersion: number; onStateChange: (state: ChannelState) => void }) {
  const { session, isCurrent, invalidated } = useScopedUiSession();
  const [state, setState] = useState<ChannelState>({ status: "loading", guidance: "Checking Telegram availability…" });
  useEffect(() => {
    const controller = new AbortController();
    const current = () => isCurrent() && !controller.signal.aborted;
    void (async () => {
      try {
        const capabilities = await telegramRequest<TelegramCapabilities>("get", "/capabilities", session, undefined, controller.signal);
        if (!current()) return;
        if (!capabilities.enabled) { setState({ status: "restricted", guidance: capabilities.reason || "Telegram is not enabled for this installation or plan." }); return; }
        const data = await telegramRequest<TelegramConnections>("get", "/connections", session, undefined, controller.signal);
        if (!current()) return;
        const active = data.connections.filter(bot => bot.status === "ACTIVE");
        setState({ status: active.length ? "saved" : data.connections.length ? "attention" : "setup", detail: active.map(bot => bot.displayName || bot.username || "Telegram bot").join(" · ") || undefined,
          identifiers: data.connections.map(bot => ({ label: bot.username ? `@${bot.username.replace(/^@/, "")}` : "Bot ID", value: bot.botId })),
          guidance: active.length ? "Webhook installation is saved. Review status and test a new private message before relying on delivery." : "Verify a bot token, install this workspace’s webhook and let a customer start a private chat. Existing external webhooks are replaced only after explicit confirmation." });
      } catch (cause) { if (current()) setState({ status: "unavailable", guidance: telegramError(cause, "Telegram status could not be checked. Open setup or refresh to retry.") }); }
    })();
    return () => controller.abort();
  }, [refreshVersion, session, isCurrent]);
  useEffect(() => { onStateChange(state); }, [state, onStateChange]);
  if (invalidated) return null;
  return <section aria-labelledby="telegram-heading" className="nx-surface flex min-w-0 flex-col p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span data-provider-icon="telegram" className="grid size-12 shrink-0 place-items-center rounded-xl border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] text-[#0088cc]"><Send size={26} aria-hidden="true" /></span><div className="min-w-0"><h3 id="telegram-heading" className="font-semibold text-[var(--nx-text)]">Telegram</h3>{state.detail && <p className="mt-0.5 break-words text-xs text-[var(--nx-muted)]">{state.detail}</p>}</div></div><StatusPill status={state.status} /></div><p className="mt-4 text-sm text-[var(--nx-muted)]">Private bot conversations, plain-text replies and scheduled messages. Media, groups and channels are unavailable.</p><p role={state.status === "unavailable" ? "alert" : "status"} className="mt-2 text-sm leading-6 text-[var(--nx-text)]">{state.guidance}</p><div className="mt-auto pt-4"><Link href="/telegram" className={`${action} nx-workspace-button-primary`}>Open Telegram setup<ArrowUpRight size={14} aria-hidden="true" /></Link></div></section>;
}

interface ConnectionRow { key: ChannelKey | "telegram"; name: string; type: string; icon: "whatsapp" | "instagram" | "messenger" | "telegram"; href: string; state: ChannelState }

function ConnectionTable({ rows, checking, unavailable }: { rows: ConnectionRow[]; checking: boolean; unavailable: boolean }) {
  return <section aria-labelledby="saved-connections-heading" className="nx-surface overflow-hidden">
    <div className="border-b border-[var(--nx-border)] p-4 sm:p-5">
      <h2 id="saved-connections-heading" className="text-lg font-semibold text-[var(--nx-text)]">Your connections</h2>
      <p id="saved-connections-help" className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">Saved messaging accounts and connections that need attention. Manage each account in its own setup page.</p>
    </div>
    <div role="region" aria-label="Saved channel connections" aria-describedby="saved-connections-help" tabIndex={0} className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]">
      <table className="w-full min-w-[48rem] table-fixed text-left text-sm">
        <caption className="sr-only">Saved messaging connection settings</caption>
        <thead className="border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[10px] uppercase tracking-wider text-[var(--nx-muted)]"><tr>
          <th scope="col" className="w-[24%] px-4 py-3 font-semibold">Channel</th><th scope="col" className="w-[38%] px-4 py-3 font-semibold">Connection details</th><th scope="col" className="w-[20%] px-4 py-3 font-semibold">Status</th><th scope="col" className="w-[18%] px-4 py-3 font-semibold">Actions</th>
        </tr></thead>
        <tbody className="divide-y divide-[var(--nx-border)]">{rows.map(row => <tr key={row.key} className="align-top">
          <th scope="row" className="px-4 py-4 font-normal"><div className="flex min-w-0 items-start gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg border border-[var(--nx-border)] bg-white">{row.icon === "telegram" ? <Send size={20} className="text-[#0088cc]" aria-hidden="true" /> : <BrandIcon name={row.icon} className="size-5" />}</span><div className="min-w-0"><span className="block font-semibold text-[var(--nx-text)]">{row.name}</span><span className="mt-1 block text-xs leading-5 text-[var(--nx-muted)]">{row.type}</span></div></div></th>
          <td className="px-4 py-4">{row.state.detail && <p className="mb-1 break-words font-medium text-[var(--nx-text)]">{row.state.detail}</p>}{row.state.identifiers?.length ? <dl className="space-y-1">{row.state.identifiers.slice(0, 4).map((identity, index) => <div key={`${identity.label}-${index}`} className="text-xs leading-5"><dt className="inline text-[var(--nx-muted)]">{identity.label}: </dt><dd className="inline break-all font-mono text-[var(--nx-text)]">{identity.value}</dd></div>)}{row.state.identifiers.length > 4 && <div className="text-xs text-[var(--nx-muted)]">Review all {row.state.identifiers.length} accounts in setup.</div>}</dl> : <p className="text-xs text-[var(--nx-muted)]">Review the saved account in setup.</p>}</td>
          <td className="px-4 py-4"><StatusPill status={row.state.status} /><p className="mt-2 text-xs leading-5 text-[var(--nx-muted)]">{row.state.status === "attention" ? "Review this connection before sending." : "Provider approval and delivery need their own checks."}</p></td>
          <td className="px-4 py-4"><Link href={row.href} data-messenger-setup={row.name === "Facebook Messenger" || undefined} aria-label={`Review ${row.name}`} className={`${action} whitespace-nowrap`}>Manage<ArrowUpRight size={14} aria-hidden="true" /></Link></td>
        </tr>)}</tbody>
      </table>
    </div>
    {checking && <p role="status" className="border-t border-[var(--nx-border)] px-4 py-3 text-sm text-[var(--nx-muted)]">Checking saved connections…</p>}
    {unavailable && <p role="status" className="border-t border-[var(--nx-border)] px-4 py-3 text-sm text-[var(--nx-muted)]">Some saved connections could not be checked. Refresh channels to retry; existing accounts have not been disconnected.</p>}
    {!rows.length && !checking && !unavailable && <div className="px-4 py-8 text-center"><p className="font-semibold text-[var(--nx-text)]">No saved messaging connections to show</p><p className="mt-2 text-sm text-[var(--nx-muted)]">Use an available gateway below, or ask an administrator to review access. Website installation is checked separately.</p></div>}
  </section>;
}

function ChannelsWorkspace({ access }: { access: Access }) {
  const socialPending = isMetaPublicConnectPaused("social");
  const [states, setStates] = useState(() => initialStates(access));
  const [signup, setSignup] = useState<"loading" | "ready" | "missing" | "unknown">("loading");
  const [sessionChanged, setSessionChanged] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [telegramRefresh, setTelegramRefresh] = useState(0);
  const [telegramState, setTelegramState] = useState<ChannelState>({ status: "loading", guidance: "Checking Telegram availability…" });
  const request = useRef<AbortController | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { whatsapp, instagram, facebook } = access;

  const invalidateSession = useCallback(() => {
    request.current?.abort();
    setSessionChanged(true);
    setCopyFeedback(null);
  }, []);

  const refresh = useCallback(async () => {
    setTelegramRefresh(value => value + 1);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const session = captureBrowserSession();
    setStates(initialStates({ whatsapp, instagram, facebook }));
    setSignup("loading");
    const current = () => {
      if (controller.signal.aborted) return false;
      if (!browserSessionIsCurrent(session)) { invalidateSession(); return false; }
      return true;
    };
    const save = (key: ChannelKey, state: ChannelState) => { if (current()) setStates(previous => ({ ...previous, [key]: state })); };
    const unavailable = (key: ChannelKey) => save(key, { status: "unavailable", guidance: "Saved settings could not be checked. Refresh to try again; this does not mean your account was disconnected." });

    // Independent reads: a slow or unavailable provider must not hide another channel.
    await Promise.allSettled([
      whatsapp ? api.get<WhatsAppConfig>("/api/v1/whatsapp/config", { signal: controller.signal }).then(config => {
        const saved = Boolean(config.phoneNumberId && config.hasAccessToken);
        save("whatsapp", {
          status: config.tokenExpiryWarning === "expired" || (saved && config.lastSyncError) ? "attention" : saved ? "saved" : "setup",
          detail: config.displayPhoneNumber || undefined,
          identifiers: config.phoneNumberId ? [{ label: "Phone ID", value: config.phoneNumberId }] : [],
          guidance: config.tokenExpiryWarning === "expired" ? "The saved token has expired. Reconnect in WhatsApp settings."
            : saved ? "Review phone registration, Meta payment and messaging health in settings. A saved number alone does not confirm message delivery."
            : "Connect a business number through Meta, or use the existing manual configuration in WhatsApp settings.",
        });
      }).catch(() => unavailable("whatsapp")) : Promise.resolve(),
      whatsapp ? api.get<{ appId: string; configId: string } | null>("/api/v1/whatsapp/embedded-signup/config", { signal: controller.signal }).then(config => {
        if (current()) setSignup(config?.appId && config.configId ? "ready" : "missing");
      }).catch(() => { if (current()) setSignup("unknown"); }) : Promise.resolve(),
      instagram ? api.get<InstagramAccount>("/api/v1/instagram/account", { signal: controller.signal }).then(account => {
        const complete = account.connected && account.hasAccessToken && Boolean(account.igUserId);
        save("instagram", {
          status: complete ? "saved" : account.connected || account.igUserId ? "attention" : "setup",
          detail: account.username ? `@${account.username.replace(/^@/, "")}` : undefined,
          identifiers: account.igUserId ? [{ label: "Account ID", value: account.igUserId }] : [],
          guidance: complete ? "Account details are saved. Confirm Meta permissions and webhook subscription, then test a new DM."
            : "Add the professional account ID and its valid access token in Instagram setup. Review permissions and subscribe the webhook in Meta.",
        });
      }).catch(() => unavailable("instagram")) : Promise.resolve(),
      facebook ? api.get<SocialAccount[]>("/api/v1/social/accounts", { signal: controller.signal }).then(accounts => {
        const pages = accounts.filter(account => account.platform === "FACEBOOK");
        const complete = pages.filter(account => account.status === "CONNECTED" && account.hasToken && account.externalId);
        save("facebook", {
          status: pages.length === 0 ? "setup" : complete.length === pages.length ? "saved" : "attention",
          detail: pages.map(page => page.handle).join(" · ") || undefined,
          identifiers: pages.filter(page => page.externalId).map(page => ({ label: "Page ID", value: page.externalId! })),
          guidance: pages.length === 0 ? "Add your Facebook Page ID and a valid Page access token in Social publishing, then subscribe the Page webhook in Meta."
            : complete.length !== pages.length ? "One or more saved Pages need a Page ID, valid token or reconnection. Review each Page in Social publishing."
            : "Page details are saved. Confirm Page messaging permissions and webhook subscription, then test a new message.",
        });
      }).catch(() => unavailable("facebook")) : Promise.resolve(),
    ]);
  }, [whatsapp, instagram, facebook, invalidateSession]);

  useEffect(() => {
    const session = captureBrowserSession();
    const check = () => { if (!browserSessionIsCurrent(session)) invalidateSession(); };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, check);
    window.addEventListener("storage", check);
    void refresh();
    return () => {
      request.current?.abort();
      if (copyTimer.current) clearTimeout(copyTimer.current);
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, check);
      window.removeEventListener("storage", check);
    };
  }, [refresh, invalidateSession]);

  async function copyWebhook(key: ChannelKey) {
    const session = captureBrowserSession();
    try {
      await navigator.clipboard.writeText(`${apiBase}/api/v1/${key}/webhook`);
      if (!browserSessionIsCurrent(session)) return invalidateSession();
      setCopyFeedback(`${key}:copied`);
    } catch { if (browserSessionIsCurrent(session)) setCopyFeedback(`${key}:failed`); }
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopyFeedback(null), 2500);
  }

  if (sessionChanged) return <section className="nx-surface space-y-3 p-5"><h2 className="font-semibold text-[var(--nx-text)]">Your browser account changed</h2><p role="alert" className="text-sm text-[var(--nx-muted)]">Reload to check channels for the current workspace.</p><button type="button" className={action} onClick={() => window.location.reload()}>Reload channels</button></section>;

  const checking = Object.values(states).some(state => state.status === "loading") || (whatsapp && signup === "loading");
  const connectionRows: ConnectionRow[] = channelCards.filter(card => access.visible[card.key] && ["saved", "attention"].includes(states[card.key].status)).map(card => ({ ...card, type: card.key === "whatsapp" ? "Business messaging" : card.key === "instagram" ? "Professional account" : "Facebook Page messaging", state: states[card.key] }));
  const telegramVisible = access.visible.telegram && access.telegram;
  if (telegramVisible && ["saved", "attention"].includes(telegramState.status)) connectionRows.push({ key: "telegram", name: "Telegram", icon: "telegram", type: "Private Bot API conversations", href: "/telegram", state: telegramState });
  const connectionChecking = Object.values(states).some(state => state.status === "loading") || (telegramVisible && telegramState.status === "loading");
  const connectionUnavailable = Object.values(states).some(state => state.status === "unavailable") || (telegramVisible && telegramState.status === "unavailable");
  const tools = [
    ...(access.calling ? [{ key: "calling", name: "Calls & numbers", icon: PhoneCall, href: "/calling", label: "Open calling setup", description: "Review voice numbers, provider setup and call handling in your calling workspace." }] : []),
    ...(access.outreach ? [{ key: "sms", name: "SMS messaging", icon: MessageSquare, href: "/sms", label: "Open SMS setup", description: "Configure your SMS sender and review messages, templates and sending options." }, { key: "email", name: "Email marketing", icon: Mail, href: "/email-marketing", label: "Open email marketing", description: "Manage email templates and campaigns in the existing email workspace." }] : []),
    ...(access.publishing ? [{ key: "social", name: "Social publishing", icon: Share2, href: "/social", label: "Open publishing connections", description: "Review supported publishing accounts, including LinkedIn and YouTube. Publishing access does not enable Inbox DMs." }] : []),
    ...(access.publishing ? [{ key: "youtube", name: "YouTube", icon: Youtube, href: "/youtube", label: "Open YouTube connections", description: "Connect your Google channel for video publishing, scheduling and separately authorized live-chat tools. Google consent and platform configuration still apply." }] : []),
    ...(access.ads ? [{ key: "meta-ads", name: "Facebook & Instagram Ads", icon: Megaphone, href: "/meta-ads", label: "Open Meta Ads connection", description: "Authorize your advertising account in the Ads workspace, including Click-to-WhatsApp ad preparation. This is separate from WhatsApp number setup and social publishing." }] : []),
  ];
  return <div className="space-y-6">
    <ConnectionTable rows={connectionRows} checking={connectionChecking} unavailable={connectionUnavailable} />
    {socialPending && <p role="status" className="text-sm text-[var(--nx-muted)]">Facebook and Instagram setup is coming soon. Existing saved connections can still be reviewed.</p>}
    <section aria-labelledby="inbox-channels-heading" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 id="inbox-channels-heading" className="text-lg font-semibold text-[var(--nx-text)]">Available gateways</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">Open each provider’s setup page to add or review a connection. Nothing is connected or sent automatically when you open this screen.</p></div>
        <button type="button" onClick={() => void refresh()} disabled={checking} className={action}><RefreshCw size={15} aria-hidden="true" />{checking ? "Checking channels…" : "Refresh channels"}</button>
      </div>
      <div className="grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {channelCards.filter(card => access.visible[card.key] && (card.key === "whatsapp" || !socialPending || ["saved", "attention"].includes(states[card.key].status))).map(card => {
          const state = states[card.key];
          const canManage = access[card.key];
          return <section key={card.key} aria-labelledby={`${card.key}-heading`} className="nx-surface flex min-w-0 flex-col p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3"><span data-provider-icon={card.icon} className="grid size-12 shrink-0 place-items-center rounded-xl border border-[var(--nx-border-strong)] bg-white"><BrandIcon name={card.icon} className="size-7" /></span><div className="min-w-0"><h3 id={`${card.key}-heading`} className="font-semibold text-[var(--nx-text)]">{card.name}</h3>{state.detail && <p className="mt-0.5 break-words text-xs text-[var(--nx-muted)]">{state.detail}</p>}</div></div>
              <StatusPill status={state.status} />
            </div>
            <p className="mt-4 text-sm text-[var(--nx-muted)]">{card.description}</p>
            <p role={state.status === "unavailable" ? "alert" : "status"} className="mt-2 text-sm leading-6 text-[var(--nx-text)]">{state.guidance}</p>
            {card.key === "whatsapp" && canManage && <p className="mt-3 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-xs leading-5 text-[var(--nx-muted)]">{signup === "ready" ? "Meta sign-in is configured. Start or reconnect from WhatsApp settings, then approve access in Meta."
              : signup === "missing" ? "Meta sign-in is not configured by the platform operator. Manual settings remain available."
              : signup === "unknown" ? "Meta sign-in availability could not be checked. Open settings or refresh to retry."
              : "Checking Meta sign-in availability…"}</p>}
            {card.key !== "whatsapp" && canManage && <>
              <p className="mt-3 text-xs leading-5 text-[var(--nx-muted)]">Manual Inbox setup · publishing sign-in below does not enable DMs or Messenger messages. Meta account eligibility and app permissions still apply.</p>
              <details className="mt-3 rounded-lg border border-[var(--nx-border)] p-3 text-xs text-[var(--nx-muted)]">
                <summary className="cursor-pointer font-semibold text-[var(--nx-text)]">Webhook destination</summary>
                <div className="mt-3 flex min-w-0 flex-wrap items-center gap-2"><code className="min-w-0 flex-1 break-all text-xs leading-5">{apiBase}/api/v1/{card.key}/webhook</code><button type="button" onClick={() => void copyWebhook(card.key)} className={action} aria-label={`Copy ${card.name} webhook URL`}><Copy size={14} aria-hidden="true" />Copy</button></div>
                {copyFeedback?.startsWith(`${card.key}:`) && <p role="status" className="mt-2">{copyFeedback.endsWith(":copied") ? "Webhook URL copied." : "Copy was blocked. Select and copy the URL above."}</p>}
                <p className="mt-2 leading-5">The destination alone does not subscribe your account. Complete verification and message subscriptions in your Meta app.</p>
              </details>
            </>}
            {canManage && <div className="mt-auto pt-4"><Link href={card.href} data-messenger-setup={card.key === "facebook" || undefined} className={`${action} nx-workspace-button-primary`}>{state.status === "setup" ? card.setup : card.manage}<ArrowUpRight size={14} aria-hidden="true" /></Link></div>}
          </section>;
        })}
        {telegramVisible && <TelegramChannelCard refreshVersion={telegramRefresh} onStateChange={setTelegramState} />}
        {access.visible.webchat && <section aria-labelledby="webchat-heading" className="nx-surface flex min-w-0 flex-col p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span data-provider-icon="webchat" className="grid size-12 shrink-0 place-items-center rounded-xl border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] text-[var(--ag-green-strong)]"><Globe2 size={26} aria-hidden="true" /></span><h3 id="webchat-heading" className="font-semibold text-[var(--nx-text)]">Website live chat</h3></div><span className="rounded-full border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] px-2.5 py-1 text-xs font-semibold text-[var(--nx-text)]">Installation not checked</span></div>
          <p className="mt-4 text-sm leading-6 text-[var(--nx-muted)]">Create a website widget and copy its embed code. Visitor messages use the Web chat channel in Inbox.</p><p className="mt-2 text-sm leading-6 text-[var(--nx-text)]">Preview the widget, install it on your website, then send a test message. This screen cannot confirm whether the script is installed.</p>
          {access.inbox && <div className="mt-auto pt-4"><Link href="/webchat" className={`${action} nx-workspace-button-primary`}>Set up website chat<ArrowUpRight size={14} aria-hidden="true" /></Link></div>}
        </section>}
      </div>
      <p className="flex items-start gap-2 text-xs leading-5 text-[var(--nx-muted)]"><ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />Saved settings are separate from provider approval and live delivery. Review permissions and send a test message before relying on a channel.</p>
    </section>
    {access.publishing && (access.visible.facebook || access.visible.instagram) && <MetaPublishingConnect platforms={(["FACEBOOK", "INSTAGRAM"] as const).filter(platform => access.visible[platform === "FACEBOOK" ? "facebook" : "instagram"])} returnTo="channels" onConnected={() => refresh()} />}
    {tools.length > 0 && <section aria-labelledby="other-connection-tools-heading" className="space-y-4"><div><h2 id="other-connection-tools-heading" className="text-lg font-semibold text-[var(--nx-text)]">Publishing, voice & outreach</h2><p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">These tools have separate setup and delivery checks. They are not additional shared Inbox channels.</p></div><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{tools.filter(tool => isMetaPublicRouteVisible(tool.href)).map(tool => <section key={tool.key} aria-labelledby={`${tool.key}-tool-heading`} className="nx-surface flex min-w-0 flex-col p-4 sm:p-5"><span className="mb-3 grid size-11 place-items-center rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--ag-green-strong)]"><tool.icon size={23} aria-hidden="true" /></span><h3 id={`${tool.key}-tool-heading`} className="font-semibold text-[var(--nx-text)]">{tool.name}</h3><p className="mt-3 flex-1 text-sm leading-6 text-[var(--nx-muted)]">{tool.description}</p><Link href={tool.href} className={`${action} mt-4 self-start`}>{tool.label}<ArrowUpRight size={14} aria-hidden="true" /></Link></section>)}</div></section>}
    <section aria-labelledby="store-integrations-heading" className="nx-surface space-y-4 p-4 sm:p-5">
      <div className="flex items-center gap-2"><ShoppingBag size={20} aria-hidden="true" className="text-[var(--ag-green-strong)]" /><h2 id="store-integrations-heading" className="text-lg font-semibold text-[var(--nx-text)]">Ecommerce & store integrations</h2></div>
      <p className="text-sm leading-6 text-[var(--nx-muted)]">Keep your store connected alongside your messaging channels. Store connections provide commerce events and tools; they are not additional inbox channels.</p>
      <div className="grid gap-3 sm:grid-cols-2">{stores.map(store => <div key={store.name} className="flex min-w-0 flex-col rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
        <div className="flex items-center gap-3"><span className="grid h-12 w-24 shrink-0 place-items-center rounded-lg bg-white"><Image src={store.src} alt="" width={store.width} height={store.height} unoptimized /></span><h3 className="font-semibold text-[var(--nx-text)]">{store.name}</h3></div><p className="mt-3 flex-1 text-sm leading-6 text-[var(--nx-muted)]">{store.description}</p>
        {access.integrations ? <Link href={store.href} className={`${action} mt-4 self-start`}>{store.label}<ArrowUpRight size={14} aria-hidden="true" /></Link> : <p className="mt-4 text-xs text-[var(--nx-muted)]">Integrations management access is required.</p>}
      </div>)}</div>
      {access.commerce && <Link href="/commerce" className={action}>Open orders & catalogs<ArrowUpRight size={14} aria-hidden="true" /></Link>}
    </section>
  </div>;
}

export default function ChannelsPage() {
  const auth = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  if (auth.loading || !auth.user) return <p role="status" className="p-8 text-sm">Loading channels…</p>;
  const { user, features, products, access: permissions, signOut } = auth;
  const can = (permission: Permission) => RolePermissions[user.role].includes(permission) && (!permissions || permissions.permissions.includes(permission));
  const visible = { whatsapp: channelEnabled(features, "WHATSAPP"), instagram: channelEnabled(features, "INSTAGRAM"), facebook: channelEnabled(features, "FACEBOOK"), webchat: channelEnabled(features, "WEBCHAT"), telegram: channelEnabled(features, "TELEGRAM") };
  const access: Access = {
    visible,
    whatsapp: visible.whatsapp && user.role === "BUSINESS_ADMIN" && can(Permissions.WABA_CONFIGURE), instagram: visible.instagram && can(Permissions.TEAM_MANAGE),
    facebook: visible.facebook && products?.social_scheduling !== false && can(Permissions.SOCIAL_MANAGE),
    telegram: visible.telegram && can(Permissions.CONVERSATION_READ),
    outreach: can(Permissions.TEAM_MANAGE), calling: user.role === "BUSINESS_ADMIN" && can(Permissions.CALL_MANAGE), publishing: products?.social_scheduling !== false && can(Permissions.SOCIAL_MANAGE),
    ads: features?.adsIntegration !== false && can(Permissions.META_ADS_VIEW),
    integrations: user.role === "BUSINESS_ADMIN" && features?.integrations !== false && can(Permissions.INTEGRATION_MANAGE),
    commerce: user.role === "BUSINESS_ADMIN" && products?.commerce !== false && can(Permissions.COMMERCE_MANAGE), inbox: Object.values(visible).some(Boolean) && can(Permissions.CONVERSATION_READ),
  };
  return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    <header className="nx-surface mb-6 p-4 sm:p-6"><p className="text-xs font-semibold uppercase tracking-wider text-[var(--ag-green-strong)]">Conversations</p><div className="mt-2 flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-bold tracking-tight text-[var(--nx-text)]">Connected channels</h1><p className="mt-2 max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">One place to review your messaging accounts, finish setup and reach your store integrations.</p></div>{access.inbox && <Link href="/dashboard/inbox" className={action}>Open inbox<ArrowUpRight size={14} aria-hidden="true" /></Link>}</div></header>
    <ChannelsWorkspace key={platformActorUiKey(user, permissions?.permissions)} access={access} />
  </DashboardShell>;
}
