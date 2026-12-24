"use client";

import Link from "next/link";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plus, RefreshCw, Youtube } from "lucide-react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { MarketingChannelsNav } from "../../src/components/MarketingChannelsNav";
import { useScopedPlatformApi } from "../../src/hooks/useScopedPlatformApi";
import { platformActorUiKey } from "../../src/lib/platformNavigation";
import { ApiClientError } from "../../src/lib/api";

type Rule = { key: string; name: string; enabled: boolean; matchType: "CONTAINS" | "EXACT"; keywords: string[]; replyText: string; priority: number };
type Settings = { id: string; accountId: string; videoId: string; liveChatId: string | null; enabled: boolean; policyRevision: number; rules: Rule[]; dailyCap: number; lastPollAt: string | null; lastSuccessAt: string | null; nextPollAt: string | null; endedAt: string | null; errorCode: string | null };
type Account = { id: string; channelId: string | null; handle: string; status: string; available: boolean; canAuthorize: boolean; reason: string | null };
type Receipt = { id: string; accountId: string; settingsId: string; videoId: string; messageText: string | null; replyText: string | null; status: string; reason: string | null; providerReplyId: string | null; createdAt: string };
type Overview = { featureEnabled: boolean; oauthReady: boolean; canManage: boolean; accounts: Account[]; settings: Settings[]; receipts: Receipt[] };
type Draft = { videoId: string; enabled: boolean; consent: boolean; dailyCap: number; expectedRevision: number; rules: Rule[] };
const base = "/api/v1/youtube/live-chat";
const button = "nx-workspace-button min-h-10 gap-2 px-4";
const primary = `${button} nx-workspace-button-primary`;
const field = "nx-workspace-field min-h-11 w-full min-w-0";
const panel = "nx-surface min-w-0 space-y-4 rounded-2xl border border-[var(--nx-border)] p-4 sm:p-5";
const label = "grid min-w-0 gap-1.5 text-sm font-medium text-[var(--nx-text)]";
const blank = (): Draft => ({ videoId: "", enabled: false, consent: false, dailyCap: 20, expectedRevision: 0, rules: [] });
const fromSaved = (saved: Settings): Draft => ({ videoId: saved.videoId, enabled: saved.enabled, consent: false, dailyCap: saved.dailyCap, expectedRevision: saved.policyRevision, rules: saved.rules });
const reasons: Record<string, string> = { INSTALLATION_DISABLED: "Live chat automation is not enabled by the platform operator. You can prepare a disabled draft.", OAUTH_NOT_CONFIGURED: "YouTube OAuth is not configured by the platform operator.", AUTHORIZATION_REQUIRED: "Authorize this exact saved channel for live chat access before enabling replies.", ROLE_READ_ONLY: "Your role can read this setup. Changes require Owner access." };
function errorText(error: unknown) { return error instanceof ApiClientError ? error.message : "The request could not complete. Your draft is kept."; }
function missingSocialProduct(error: unknown) { return error instanceof ApiClientError && error.status === 404 && error.code === "NOT_FOUND" && error.message === "Product not found."; }

export default function YouTubePage() {
  const auth = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  if (auth.loading || !auth.user) return <PortalLoading label="Loading YouTube…" />;
  const { user, features, products, access, signOut } = auth;
  const allowed = products?.social_scheduling !== false && RolePermissions[user.role].includes(Permissions.SOCIAL_MANAGE) && (!access || access.permissions.includes(Permissions.SOCIAL_MANAGE));
  return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    <MarketingChannelsNav current="/youtube" role={user.role} permissions={access?.permissions} features={features} products={products} />
    <header className="mb-5 flex items-start gap-3"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-red-600"><Youtube size={25} aria-hidden="true" /></span><div><h1 className="text-2xl font-semibold text-[var(--nx-text)]">YouTube</h1><p className="mt-1 text-sm text-[var(--nx-muted)]">Video publishing, public comment replies and live-stream chat automation.</p></div></header>
    {allowed ? <Workspace key={platformActorUiKey(user, access?.permissions)} /> : <section className={panel}><h2 className="font-semibold text-[var(--nx-text)]">YouTube setup requires Social Publishing access</h2><p role="status" className="text-sm text-[var(--nx-muted)]">Video and Shorts publishing, comment automation and live-chat automation are separate workflows. Your workspace needs the Social Publishing product and permission before channel details or controls can load.</p></section>}
  </DashboardShell>;
}
function Workspace() {
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const [tab, setTab] = useState<"publishing" | "comments" | "live">("publishing");
  const [data, setData] = useState<Overview | null>(null), [commentEnabled, setCommentEnabled] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [notice, setNotice] = useState<string | null>(null);
  const [productSetupNeeded, setProductSetupNeeded] = useState(false);
  const [accountId, setAccountId] = useState(""), [settingsId, setSettingsId] = useState("");
  const [draft, setDraft] = useState<Draft>(blank), [dirty, setDirty] = useState(false), [testText, setTestText] = useState("");
  const active = useRef(false), controller = useRef<AbortController | null>(null);
  const selected = data?.accounts.find(account => account.id === accountId), saved = data?.settings.find(item => item.id === settingsId);
  const canManage = data?.canManage === true;
  async function refresh() {
    controller.current?.abort(); const request = new AbortController(); controller.current = request; setLoading(true); setError(null); setProductSetupNeeded(false);
    try {
      const [next, comments] = await Promise.all([api.get<Overview>(base, { signal: request.signal }), api.get<{ featureEnabled: boolean }>("/api/v1/social/comment-automation", { signal: request.signal }).catch(() => null)]);
      if (request.signal.aborted || !isCurrent()) return null;
      setData(next); setCommentEnabled(comments?.featureEnabled ?? null); setAccountId(previous => next.accounts.some(account => account.id === previous) ? previous : next.accounts[0]?.id ?? ""); return next;
    } catch (cause) {
      if (!request.signal.aborted && isCurrent()) {
        const needsSetup = missingSocialProduct(cause); setProductSetupNeeded(needsSetup);
        if (needsSetup) setData(null);
        setError(needsSetup ? "Social Publishing has not been set up for this installation. Ask the platform operator to configure the product, then review your workspace access in Billing or Support. YouTube publishing and automation are unavailable until setup and access are confirmed." : errorText(cause));
      }
      return null;
    }
    finally { if (!request.signal.aborted && isCurrent()) setLoading(false); }
  }
  useEffect(() => { if (new URLSearchParams(window.location.search).get("tab") === "live") setTab("live"); void refresh(); return () => controller.current?.abort(); /* Initial request belongs to this keyed actor. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function discard() { return !dirty || window.confirm("Discard unsaved live-chat settings?"); }
  function chooseAccount(id: string) { if (!discard()) return; setAccountId(id); setSettingsId(""); setDraft(blank()); setDirty(false); setNotice(null); }
  function chooseSetup(id: string) { if (!discard()) return; const row = data?.settings.find(item => item.id === id); setSettingsId(id); setDraft(row ? fromSaved(row) : blank()); setDirty(false); setNotice(null); }
  async function perform(operation: () => Promise<void>) {
    if (active.current || !isCurrent()) return; active.current = true; setBusy(true); setError(null); setNotice(null);
    try { await operation(); } catch (cause) { if (isCurrent()) setError(errorText(cause)); }
    finally { active.current = false; if (isCurrent()) setBusy(false); }
  }
  async function authorize(live: boolean) {
    await perform(async () => {
      const result = await api.post<{ authorizationUrl: string }>(live ? `${base}/accounts/${encodeURIComponent(accountId)}/authorize` : "/api/v1/social/youtube/oauth/start", {}, { credentials: "include" });
      const url = new URL(result.authorizationUrl);
      if (url.origin !== "https://accounts.google.com" || url.pathname !== "/o/oauth2/v2/auth" || url.username || url.password) throw new Error("Unverified YouTube sign-in destination.");
      if (isCurrent()) window.location.assign(url.href);
    });
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!selected || !canManage) return;
    await perform(async () => {
      const result = await api.put<{ id: string }>(`${base}/accounts/${encodeURIComponent(selected.id)}/settings`, { ...draft, rules: draft.rules.map(rule => ({ ...rule, keywords: rule.keywords.map(value => value.trim()).filter(Boolean) })) });
      if (!isCurrent()) return; setDirty(false); const next = await refresh(); const row = next?.settings.find(item => item.id === result.id);
      if (row && isCurrent()) { setSettingsId(row.id); setDraft(fromSaved(row)); setNotice(row.enabled ? "Live keyword replies enabled for new eligible messages. Provider polling and send checks remain active." : "Disabled live-chat settings saved. No replies were enabled."); }
    });
  }
  async function stop() {
    if (!saved || !selected || !canManage || !discard()) return;
    await perform(async () => {
      await api.put(`${base}/accounts/${encodeURIComponent(selected.id)}/settings`, { ...fromSaved(saved), enabled: false });
      if (!isCurrent()) return; setDirty(false); const next = await refresh(); const row = next?.settings.find(item => item.id === saved.id);
      if (row) { setDraft(fromSaved(row)); setNotice("Live replies stopped. An already-started provider request may complete; no pending reply will be resent."); }
    });
  }
  function updateRule(index: number, patch: Partial<Rule>) { setDirty(true); setDraft(value => ({ ...value, rules: value.rules.map((rule, position) => position === index ? { ...rule, ...patch } : rule) })); }
  if (invalidated) return <p role="status" className={panel}>The browser account changed. Reopen YouTube to load the current workspace.</p>;
  return <div className="min-w-0 space-y-5 text-[var(--nx-text)]">
    <div role="group" aria-label="YouTube workflows" className="flex flex-wrap gap-2">{([["publishing", "Videos & Shorts"], ["comments", "Comment chatbot"], ["live", "Live chat chatbot"]] as const).map(([id, name]) => <button key={id} type="button" className={tab === id ? primary : button} aria-pressed={tab === id} onClick={() => setTab(id)}>{name}</button>)}<button type="button" className={`${button} ml-auto`} disabled={loading || busy} onClick={() => { if (discard()) { setDirty(false); setSettingsId(""); setDraft(blank()); void refresh(); } }}><RefreshCw size={16} aria-hidden="true" />Refresh YouTube</button></div>
    {error && <div role="alert" className="nx-status-danger space-y-3 rounded-xl border p-3 text-sm"><p>{error}</p>{productSetupNeeded && <div className="flex flex-wrap gap-2"><Link href="/dashboard/billing" className={button}>Review workspace access</Link><Link href="/dashboard/support" className={button}>Contact Support</Link></div>}</div>}{notice && <p role="status" className={`${panel} text-sm`}>{notice}</p>}{loading && !data && <p role="status">Loading saved YouTube channels…</p>}
    {tab === "publishing" && <section className={panel} aria-labelledby="youtube-publishing"><h2 id="youtube-publishing" className="text-lg font-semibold">Video & Shorts publishing</h2><p className="text-sm leading-6 text-[var(--nx-muted)]">Use the existing Social Publishing composer to upload an MP4, set the title, description, visibility, audience and category, then save a draft, schedule or explicitly publish. This installation’s uploader accepts files up to 16 MB.</p><p className="text-sm leading-6 text-[var(--nx-muted)]">Shorts use the same video upload. YouTube determines Shorts eligibility from the uploaded video; there is no separate Shorts upload endpoint or guaranteed Shorts status.</p><div className="flex flex-wrap gap-2"><Link href={`/social?platform=YOUTUBE${selected?.status === "CONNECTED" ? `&account=${encodeURIComponent(selected.id)}` : ""}#social-composer`} className={primary}>Open video publishing</Link><a href="https://support.google.com/youtube/answer/15424877" target="_blank" rel="noopener noreferrer" className={button}>YouTube Shorts requirements</a>{data?.oauthReady && canManage && <button type="button" className={button} disabled={busy} onClick={() => void authorize(false)}>Connect YouTube channel</button>}</div>{data && !data.oauthReady && <p role="status" className="text-sm text-[var(--nx-muted)]">YouTube sign-in is not configured by the platform operator. Saved channel settings do not prove current upload access.</p>}<ul aria-label="Saved YouTube channels" className="space-y-2">{data?.accounts.map(account => <li key={account.id} className="rounded-xl border border-[var(--nx-border)] p-3 text-sm"><span className="break-all font-semibold">{account.handle}</span><span className="mt-1 block text-xs text-[var(--nx-muted)]">{account.status === "CONNECTED" ? "Connection saved · provider readiness checked during use" : account.status}</span></li>)}</ul>{data?.accounts.length === 0 && <p className="text-sm text-[var(--nx-muted)]">No YouTube channel is saved in this workspace.</p>}</section>}
    {tab === "comments" && <section className={panel} aria-labelledby="youtube-comments"><h2 id="youtube-comments" className="text-lg font-semibold">Public comment chatbot</h2><p className="text-sm leading-6 text-[var(--nx-muted)]">Configure approved keyword replies on your own videos, including Shorts. The existing comment workspace provides rules, matching preview, explicit enablement, pause, attempt history and human handoff. These are public replies, not direct messages or AI-generated answers.</p><p role="status" className="text-sm text-[var(--nx-muted)]">{commentEnabled === true ? "Comment automation is enabled on this installation; the exact channel still needs permission, saved rules and explicit consent." : commentEnabled === false ? "Comment automation is off on this installation. The platform operator must enable it before account authorization or automated replies." : "Comment automation availability has not been confirmed. Open its workspace to review setup."}</p><Link href="/social/comment-replies" className={primary}>Open comment chatbot</Link></section>}
    {tab === "live" && <>
      <section className={panel} aria-labelledby="youtube-live"><h2 id="youtube-live" className="text-lg font-semibold">Live-stream chat chatbot</h2><p className="text-sm leading-6 text-[var(--nx-muted)]">Approved keyword replies are posted publicly as the connected channel in one selected active broadcast’s live chat. No AI generation, DMs, stream creation or automatic broadcast switching. Replies use only new text messages after enablement, skip the channel’s own messages and expire after two minutes. Attempts are paced at least ten seconds apart across this channel.</p>{!data && !loading && <button type="button" className={button} onClick={() => void refresh()}>Retry live-chat setup</button>}
        {data && <><label className={label}>YouTube channel<select className={`${field} nx-workspace-select`} disabled={busy} value={accountId} onChange={event => chooseAccount(event.target.value)}><option value="">Choose a saved channel</option>{data.accounts.map(account => <option key={account.id} value={account.id}>{account.handle}</option>)}</select></label>{!data.accounts.length && <p role="status" className="text-sm text-[var(--nx-muted)]">Connect a YouTube channel in Videos & Shorts first. Connecting never enables replies automatically.</p>}{selected?.reason && <p role="note" className="nx-status-danger rounded-xl border p-3 text-sm">{reasons[selected.reason] ?? "This channel is unavailable for live replies."}</p>}{selected?.canAuthorize && <button type="button" className={button} disabled={busy} onClick={() => void authorize(true)}>Authorize live-chat access</button>}</>}
      </section>
      {selected && <section className={panel} aria-labelledby="live-settings"><h2 id="live-settings" className="font-semibold">Broadcast rules & delivery</h2><label className={label}>Saved broadcast setup<select className={`${field} nx-workspace-select`} value={settingsId} disabled={busy} onChange={event => chooseSetup(event.target.value)}><option value="">New disabled setup</option>{data?.settings.filter(item => item.accountId === accountId).map(item => <option key={item.id} value={item.id}>{item.videoId} · {item.enabled ? "Enabled" : "Off"}</option>)}</select></label>
        <form aria-label="Live-chat settings" onSubmit={save} onChange={() => setDirty(true)} className="space-y-4">
          <label className={label}>Broadcast video ID<input className={field} required pattern="[A-Za-z0-9_-]{11}" maxLength={11} value={draft.videoId} disabled={busy || !canManage || Boolean(settingsId)} onChange={event => setDraft(value => ({ ...value, videoId: event.target.value }))} /><span className="text-xs font-normal leading-5 text-[var(--nx-muted)]">Use the eleven-character ID from your own live video URL. Starting replies verifies ownership, active live chat and audience settings. Ended or made-for-kids broadcasts cannot start.</span></label>
          <label className={`${label} max-w-sm`}>Maximum broadcast attempts per 24 hours<input type="number" min={1} max={100} className={field} value={draft.dailyCap} disabled={busy || !canManage} onChange={event => setDraft(value => ({ ...value, dailyCap: Number(event.target.value) }))} /></label>
          <div className="space-y-4">{draft.rules.map((rule, index) => <fieldset key={rule.key} className="min-w-0 space-y-3 rounded-xl border border-[var(--nx-border)] p-3"><legend className="px-1 text-sm font-semibold">Keyword rule {index + 1}</legend><label className={label}>Rule name<input className={field} required maxLength={100} value={rule.name} disabled={busy || !canManage} onChange={event => updateRule(index, { name: event.target.value })} /></label><label className={label}>Match<select className={`${field} nx-workspace-select`} value={rule.matchType} disabled={busy || !canManage} onChange={event => updateRule(index, { matchType: event.target.value as Rule["matchType"] })}><option value="CONTAINS">Contains a keyword</option><option value="EXACT">Exact message</option></select></label><label className={label}>Keywords, one per line<textarea className={field} required rows={2} value={rule.keywords.join("\n")} disabled={busy || !canManage} onChange={event => updateRule(index, { keywords: event.target.value.split("\n") })} /></label><label className={label}>Approved public reply<textarea className={field} required rows={3} maxLength={200} value={rule.replyText} disabled={busy || !canManage} onChange={event => updateRule(index, { replyText: event.target.value })} /><span className="text-xs font-normal text-[var(--nx-muted)]">App limit: 200 characters. The exact saved reply is posted; it is not generated by AI.</span></label><label className={label}>Priority<input className={field} type="number" min={0} max={100} value={rule.priority} disabled={busy || !canManage} onChange={event => updateRule(index, { priority: Number(event.target.value) })} /></label><label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={rule.enabled} disabled={busy || !canManage} onChange={event => updateRule(index, { enabled: event.target.checked })} />Enable this keyword rule</label><button type="button" className={button} disabled={busy || !canManage} onClick={() => { setDirty(true); setDraft(value => ({ ...value, rules: value.rules.filter((_, position) => position !== index) })); }}>Remove rule {index + 1}</button></fieldset>)}</div>
          <button type="button" className={button} disabled={busy || !canManage || draft.rules.length >= 20} onClick={() => { setDirty(true); setDraft(value => ({ ...value, rules: [...value.rules, { key: crypto.randomUUID(), name: "", enabled: false, matchType: "CONTAINS", keywords: [""], replyText: "", priority: value.rules.length }] })); }}><Plus size={16} aria-hidden="true" />Add keyword rule</button>
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={draft.enabled} disabled={busy || !canManage || !selected.available && !draft.enabled} onChange={event => setDraft(value => ({ ...value, enabled: event.target.checked }))} />Enable automatic live-chat replies</label>
          <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={draft.consent} disabled={busy || !canManage || !selected.available} onChange={event => setDraft(value => ({ ...value, consent: event.target.checked }))} />I authorize these exact approved replies to be posted publicly in this selected channel’s active live chat.</label>
          <div className="flex flex-wrap gap-2"><button type="submit" className={primary} disabled={busy || !canManage}>{busy ? "Saving…" : "Save live-chat settings"}</button>{saved?.enabled && <button type="button" className={button} disabled={busy || !canManage} onClick={() => void stop()}>Stop live replies</button>}</div>
        </form>
        <div className="space-y-3 border-t border-[var(--nx-border)] pt-4"><label className={label}>Preview incoming text<textarea className={field} rows={2} value={testText} onChange={event => setTestText(event.target.value)} /></label><button type="button" className={button} disabled={busy || !canManage} onClick={() => void perform(async () => { const result = await api.post<{ matched: string | null; replyText: string | null; sent: false }>(`${base}/preview`, { rules: draft.rules.map(rule => ({ ...rule, keywords: rule.keywords.map(value => value.trim()).filter(Boolean) })), text: testText }); if (isCurrent()) setNotice(result.matched ? `Preview only — would post: ${result.replyText}` : "Preview only — no keyword match. Nothing was sent."); })}>Preview without sending</button></div>
        {saved && <div aria-label="Saved live-chat monitoring" className="space-y-1 text-xs leading-5 text-[var(--nx-muted)]"><p>Saved automation: {saved.enabled ? "Enabled · provider checks still apply" : "Off"}</p><p>Last completed poll: {saved.lastSuccessAt ? new Date(saved.lastSuccessAt).toLocaleString() : "Not reported"}</p>{saved.endedAt && <p>Broadcast chat ended: {new Date(saved.endedAt).toLocaleString()}</p>}{saved.errorCode && <p>Action needed: {saved.errorCode.replaceAll("_", " ").toLowerCase()}.</p>}</div>}
      </section>}
      <section className={panel} aria-labelledby="live-history"><h2 id="live-history" className="font-semibold">Recent live-chat attempts</h2><p className="text-xs leading-5 text-[var(--nx-muted)]">Up to 100 recent workspace records, filtered to this channel. UNKNOWN means delivery was not confirmed: check the native chat. Mark handled never resends. Live-chat data is removed after thirty days.</p><ul className="space-y-3">{data?.receipts.filter(receipt => receipt.accountId === accountId).map(receipt => <li key={receipt.id} className="min-w-0 space-y-2 rounded-xl border border-[var(--nx-border)] p-3 text-sm"><p className="break-all font-semibold">{receipt.videoId} · {receipt.status}</p><p className="whitespace-pre-wrap break-words text-[var(--nx-muted)]">{receipt.messageText ?? "Message content unavailable"}</p>{receipt.replyText && <p className="whitespace-pre-wrap break-words">Approved reply: {receipt.replyText}</p>}{receipt.reason && <p className="break-words text-xs text-[var(--nx-muted)]">{receipt.reason.replaceAll("_", " ").toLowerCase()}</p>}{canManage && ["READY", "FAILED", "SKIPPED", "UNKNOWN"].includes(receipt.status) && <button type="button" className={button} disabled={busy} onClick={() => void perform(async () => { await api.post(`${base}/receipts/${encodeURIComponent(receipt.id)}/handoff`, {}); await refresh(); if (isCurrent()) setNotice("Marked handled without sending or retrying."); })}>Mark handled without resend</button>}</li>)}</ul>{data && !data.receipts.some(receipt => receipt.accountId === accountId) && <p className="text-sm text-[var(--nx-muted)]">No live-chat attempts are recorded for this channel.</p>}</section>
    </>}
  </div>;
}
