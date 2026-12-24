"use client";

import Link from "next/link";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";

type Rule = { id: string; name: string; enabled: boolean; matchType: "EXACT" | "CONTAINS"; keywords: string[]; replyText: string; priority: number; revision: number };
type Settings = { enabled: boolean; policyRevision: number; allOwnVideos: boolean; videoIds: string[]; dailyCap: number; lastPollAt: string | null; lastSuccessAt: string | null; backlog: boolean; errorCode: string | null };
type Account = { id: string; platform: string; handle: string; available: boolean; canAuthorize: boolean; reason: string | null; settings: Settings | null; rules: Rule[] };
type Receipt = { id: string; accountId: string; videoId: string; commentText: string | null; replyText: string | null; status: string; reason: string | null };
type Overview = { featureEnabled: boolean; canManage?: boolean; accounts: Account[]; receipts: Receipt[] };
const base = "/api/v1/social/comment-automation";
const panel = "nx-surface rounded-xl border border-[var(--nx-border)] p-4 sm:p-5";
const field = "nx-workspace-field min-h-11 w-full rounded-lg border px-3 py-2 text-sm";
const button = "nx-workspace-button min-h-10 px-3 text-sm font-semibold";
const primary = `${button} nx-workspace-button-primary`;
const blankRule = { id: "", name: "", enabled: false, matchType: "CONTAINS" as "EXACT" | "CONTAINS", keywords: "", replyText: "", priority: 0, revision: 0 };
const reasons: Record<string, string> = {
  INSTALLATION_DISABLED: "YouTube comment replies are not enabled on this installation.", OAUTH_NOT_CONFIGURED: "YouTube sign-in is not configured here.",
  COMMENT_AUTHORIZATION_REQUIRED: "Authorize this exact YouTube channel for public comment replies before enabling automation.",
  LINKEDIN_FEED_ACCESS_UNAVAILABLE: "LinkedIn comment monitoring and replies require approved feed read/write access. This connector supports publishing; automatic comments and DMs are unavailable.",
  PLATFORM_ROLE_READ_ONLY: "Your role can review comment replies. Changes require Owner access.",
};
const loadError = (error: unknown) => error instanceof ApiClientError && error.status === 404
  ? "Social reply automation is unavailable for this workspace. Ask your administrator to enable Social Publishing."
  : error instanceof ApiClientError ? error.message : "Could not load comment replies.";

export default function CommentRepliesPage() {
  const { user, access, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  if (loading || !user) return <PortalLoading />;
  const permitted = RolePermissions[user.role].includes(Permissions.SOCIAL_MANAGE) && (!access || access.permissions.includes(Permissions.SOCIAL_MANAGE));
  return <DashboardShell user={user} features={features} signOut={signOut}>{permitted ? <Workspace key={`${user.tenantId}:${user.id}`} /> : <p role="status">Your role cannot manage Social Publishing.</p>}</DashboardShell>;
}
function Workspace() {
  const [session] = useState(captureBrowserSession);
  const active = useRef(false), adoptRevision = useRef(false), selectedId = useRef("");
  const [data, setData] = useState<Overview | null>(null), [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [notice, setNotice] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false), [ruleDirty, setRuleDirty] = useState(false), [rule, setRule] = useState(blankRule), [testText, setTestText] = useState("");
  const [settings, setSettings] = useState({ enabled: false, consent: false, allOwnVideos: false, videoIds: "", dailyCap: 10, expectedRevision: 0 });
  const selected = data?.accounts.find(account => account.id === accountId) ?? null;
  const canManage = data?.canManage !== false;
  const configure = Boolean(selected?.platform === "YOUTUBE" && data?.featureEnabled && canManage);
  const refresh = useCallback(async () => {
    const next = await api.get<Overview>(base); if (!browserSessionIsCurrent(session)) return;
    const id = next.accounts.some(account => account.id === selectedId.current) ? selectedId.current : next.accounts[0]?.id ?? "";
    selectedId.current = id; setData(next); setAccountId(id);
    if (adoptRevision.current) { adoptRevision.current = false; const revision = next.accounts.find(account => account.id === id)?.settings?.policyRevision ?? 0; setSettings(value => ({ ...value, expectedRevision: revision })); }
  }, [session]);
  useEffect(() => { let canceled = false; void refresh().catch(e => { if (!canceled && browserSessionIsCurrent(session)) setError(loadError(e)); }); return () => { canceled = true; }; }, [refresh, session]);
  useEffect(() => {
    if (!selected || dirty) return; const saved = selected.settings;
    setSettings({ enabled: saved?.enabled ?? false, consent: false, allOwnVideos: saved?.allOwnVideos ?? false, videoIds: saved?.videoIds.join("\n") ?? "", dailyCap: saved?.dailyCap ?? 10, expectedRevision: saved?.policyRevision ?? 0 });
  }, [selected, dirty]);
  async function perform(operation: () => Promise<void>, success?: string, formatError?: (error: unknown) => string) {
    if (active.current || !browserSessionIsCurrent(session)) return; active.current = true; setBusy(true); setError(null); setNotice(null);
    try { await operation(); if (browserSessionIsCurrent(session)) { if (success) setNotice(success); await refresh(); } }
    catch (e) { if (browserSessionIsCurrent(session)) setError(formatError ? formatError(e) : e instanceof ApiClientError ? e.message : "Could not complete this request. Your draft is kept."); }
    finally { active.current = false; setBusy(false); }
  }
  const ruleBody = () => ({ name: rule.name, enabled: rule.enabled, matchType: rule.matchType, keywords: rule.keywords.split(/\n|,/).map(value => value.trim()).filter(Boolean), replyText: rule.replyText, priority: rule.priority, expectedRevision: rule.revision });
  async function saveSettings(event: FormEvent) {
    event.preventDefault(); if (!selected || !canManage) return;
    await perform(async () => { await api.put(`${base}/accounts/${encodeURIComponent(selected.id)}/settings`, { ...settings, videoIds: settings.videoIds.split(/\n|,/).map(value => value.trim()).filter(Boolean) }); setDirty(false); }, settings.enabled ? "Public replies enabled for new eligible comments." : "Automatic public replies paused.");
  }
  async function saveRule(event: FormEvent) {
    event.preventDefault(); if (!selected || !canManage) return;
    await perform(async () => { const path = `${base}/accounts/${encodeURIComponent(selected.id)}/rules`;
      if (rule.id) await api.patch(`${path}/${encodeURIComponent(rule.id)}`, ruleBody()); else await api.post(path, ruleBody());
      setRule(blankRule); setRuleDirty(false); adoptRevision.current = true;
    }, "Keyword rule saved. Account enablement is separate.");
  }
  async function authorize() {
    if (!selected || !canManage) return; await perform(async () => {
      const result = await api.post<{ authorizationUrl: string }>(`${base}/accounts/${encodeURIComponent(selected.id)}/authorize`, {}, { credentials: "include" }), url = new URL(result.authorizationUrl);
      if (url.origin !== "https://accounts.google.com" || url.pathname !== "/o/oauth2/v2/auth" || url.username || url.password) throw new Error("Unverified authorization URL.");
      if (browserSessionIsCurrent(session)) window.location.assign(url.href);
    });
  }
  return <div className="space-y-4 text-[var(--nx-text)]">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-semibold">Social comment replies</h1><p className="mt-2 text-sm text-[var(--nx-muted)]">Keyword-based public replies on your own YouTube videos.</p></div><div className="flex gap-2"><Link href="/social" className={button}>Social publishing</Link><button className={button} disabled={busy} onClick={() => void perform(refresh, undefined, loadError)}>{!data && error ? "Retry" : "Refresh"}</button></div></div>
    {error && <p role="alert" className="nx-status-danger rounded-lg border p-3 text-sm">{error}</p>}{notice && <p role="status" className={`${panel} text-sm`}>{notice}</p>}
    {!data && !error && <p role="status">Loading comment reply settings…</p>}
    {data && <>
      {!canManage && <p role="status" className={panel}>Your role can review comment replies. Changes require Owner access.</p>}
      <label className="grid max-w-xl gap-1 text-sm font-medium">Social account<select className={`${field} nx-workspace-select`} value={accountId} disabled={busy} onChange={event => { if ((dirty || ruleDirty) && !window.confirm("Discard unsaved reply settings?")) return; setDirty(false); setRuleDirty(false); setRule(blankRule); selectedId.current = event.target.value; setAccountId(event.target.value); setNotice(null); setError(null); }}><option value="">Choose an account</option>{data.accounts.map(account => <option key={account.id} value={account.id}>{account.platform === "YOUTUBE" ? "YouTube" : "LinkedIn"} · {account.handle}</option>)}</select></label>
      {!data.accounts.length && <p className={panel}>Connect a YouTube channel or LinkedIn profile in Social publishing first.</p>}
      {selected && <>
        {selected.reason && <p role="note" className="nx-status-danger rounded-lg border p-3 text-sm">{reasons[selected.reason] ?? "This account is unavailable for public reply automation."}</p>}
        {selected.platform === "LINKEDIN" && <a className={button} href="https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/comments-api" target="_blank" rel="noreferrer noopener">LinkedIn access requirements</a>}
        {selected.platform === "YOUTUBE" && <>
          {selected.canAuthorize && <button className={button} disabled={busy || !canManage} onClick={() => void authorize()}>Authorize YouTube comment access</button>}
          <section className={panel} aria-labelledby="comment-settings"><h2 id="comment-settings" className="font-semibold">Public reply settings</h2><p className="mt-2 text-sm text-[var(--nx-muted)]">Off by default. OAuth does not enable replies. Only new comments after enablement and within seven days are eligible.</p>
            <form onSubmit={saveSettings} onChange={() => setDirty(true)} className="mt-4 space-y-3">
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={settings.enabled} disabled={busy || !canManage || !selected.available && !settings.enabled} onChange={event => setSettings(value => ({ ...value, enabled: event.target.checked }))} />Enable automatic public replies</label>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={settings.allOwnVideos} disabled={busy || !configure} onChange={event => setSettings(value => ({ ...value, allOwnVideos: event.target.checked }))} />All videos owned by this channel</label>
              {!settings.allOwnVideos && <label className="grid gap-1 text-sm">Owned video IDs (one per line)<textarea className={field} rows={2} value={settings.videoIds} disabled={busy || !configure} onChange={event => setSettings(value => ({ ...value, videoIds: event.target.value }))} /><span className="text-xs text-[var(--nx-muted)]">Up to 20; ownership is checked before enablement and dispatch.</span></label>}
              <label className="grid max-w-xs gap-1 text-sm">Maximum reply attempts per 24 hours<input type="number" min={1} max={50} className={field} value={settings.dailyCap} disabled={busy || !configure} onChange={event => setSettings(value => ({ ...value, dailyCap: Number(event.target.value) }))} /></label>
              <label className="flex min-h-11 items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={settings.consent} disabled={busy || !configure} onChange={event => setSettings(value => ({ ...value, consent: event.target.checked }))} />I authorize the saved keyword rules to publish their exact reply text publicly for the selected new comments on this channel.</label>
              <button type="submit" className={primary} disabled={busy || !canManage || !configure && !(selected.settings?.enabled && !settings.enabled)}>Save reply settings</button>
            </form>
            {selected.settings && <div className="mt-4 space-y-1 text-xs text-[var(--nx-muted)]"><p>Last poll: {selected.settings.lastPollAt ? new Date(selected.settings.lastPollAt).toLocaleString() : "Not polled"}</p><p>Last completed scan: {selected.settings.lastSuccessAt ? new Date(selected.settings.lastSuccessAt).toLocaleString() : "Not completed"}</p>{selected.settings.backlog && <p className="nx-action-danger">Catching up with a bounded backlog.</p>}{selected.settings.errorCode && <p className="nx-action-danger">Action needed: {selected.settings.errorCode.replaceAll("_", " ").toLowerCase()}.</p>}</div>}
          </section>
          <section className={panel} aria-labelledby="comment-rules"><h2 id="comment-rules" className="font-semibold">Keyword rules</h2><p className="mt-2 text-sm text-[var(--nx-muted)]">Lower priorities run first. One automatic reply is claimed per comment across rule versions.</p>
            <ul className="mt-3 space-y-2">{selected.rules.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--nx-border)] p-3 text-sm"><span>{item.name} · {item.enabled ? "Enabled" : "Off"}</span><button className={button} disabled={busy || !configure} onClick={() => { setRule({ ...item, keywords: item.keywords.join("\n") }); setRuleDirty(true); }}>Edit {item.name}</button></li>)}</ul>
            <form onSubmit={saveRule} onChange={() => setRuleDirty(true)} className="mt-4 grid gap-3">
              <label className="grid gap-1 text-sm">Rule name<input className={field} required maxLength={100} value={rule.name} disabled={busy || !configure} onChange={event => setRule(value => ({ ...value, name: event.target.value }))} /></label>
              <label className="grid gap-1 text-sm">Match<select className={`${field} nx-workspace-select`} value={rule.matchType} disabled={busy || !configure} onChange={event => setRule(value => ({ ...value, matchType: event.target.value as Rule["matchType"] }))}><option value="CONTAINS">Contains a keyword</option><option value="EXACT">Exact comment</option></select></label>
              <label className="grid gap-1 text-sm">Keywords (one per line)<textarea className={field} required rows={2} value={rule.keywords} disabled={busy || !configure} onChange={event => setRule(value => ({ ...value, keywords: event.target.value }))} /></label>
              <label className="grid gap-1 text-sm">Public reply text<textarea className={field} required rows={3} maxLength={10_000} value={rule.replyText} disabled={busy || !configure} onChange={event => setRule(value => ({ ...value, replyText: event.target.value }))} /></label>
              <label className="grid max-w-xs gap-1 text-sm">Priority<input className={field} type="number" min={0} max={100} value={rule.priority} disabled={busy || !configure} onChange={event => setRule(value => ({ ...value, priority: Number(event.target.value) }))} /></label>
              <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={rule.enabled} disabled={busy || !configure} onChange={event => setRule(value => ({ ...value, enabled: event.target.checked }))} />Enable this keyword rule</label>
              <div className="flex flex-wrap gap-2"><button className={primary} type="submit" disabled={busy || !configure}>{rule.id ? "Save rule changes" : "Create keyword rule"}</button>{rule.id && <button className={button} type="button" disabled={busy} onClick={() => { setRule(blankRule); setRuleDirty(false); }}>New rule</button>}</div>
            </form>
            <label className="mt-5 grid gap-1 text-sm">Test comment text<textarea className={field} rows={2} value={testText} onChange={event => setTestText(event.target.value)} /></label>
            <button className={`${button} mt-2`} disabled={busy || !configure} onClick={() => void perform(async () => { const result = await api.post<{ matches: boolean; replyText: string | null; sent: false }>(`${base}/test`, { rule: ruleBody(), text: testText }); if (browserSessionIsCurrent(session)) setNotice(result.matches ? `Preview only — would reply: ${result.replyText}` : "Preview only — no match. Nothing was sent."); })}>Preview matching without sending</button>
          </section>
        </>}
        <section className={panel} aria-labelledby="comment-attempts"><h2 id="comment-attempts" className="font-semibold">Recent reply attempts</h2><p className="mt-2 text-xs text-[var(--nx-muted)]">Latest 50 attempts across accounts; showing this account. These are Nexadly workflow states.</p>
          <ul className="mt-3 space-y-3">{data.receipts.filter(item => item.accountId === selected.id).map(item => <li key={item.id} className="space-y-2 rounded-lg border border-[var(--nx-border)] p-3 text-sm"><p className="font-semibold">{item.status.replaceAll("_", " ")}</p><p className="whitespace-pre-wrap break-words">{item.commentText ?? "Stored comment text removed."}</p>{item.replyText && <p className="whitespace-pre-wrap break-words text-[var(--nx-muted)]">Configured reply: {item.replyText}</p>}{item.reason && <p className="text-xs text-[var(--nx-muted)]">{item.reason.replaceAll("_", " ").toLowerCase()}</p>}{item.status === "UNKNOWN" && <p className="nx-action-danger">Delivery unconfirmed. Automatic resend is blocked; check the native thread.</p>}<div className="flex flex-wrap gap-2">{/^[A-Za-z0-9_-]{11}$/.test(item.videoId) && <a className={button} target="_blank" rel="noopener noreferrer" href={`https://www.youtube.com/watch?v=${encodeURIComponent(item.videoId)}`}>Open YouTube video</a>}{["READY", "FAILED", "SKIPPED", "UNKNOWN"].includes(item.status) && <button className={button} disabled={busy || !canManage} onClick={() => { if (canManage) void perform(async () => { await api.post(`${base}/receipts/${encodeURIComponent(item.id)}/handoff`, {}); }, "Marked handled without resending."); }}>Mark handled without resending</button>}</div></li>)}</ul>
          {!data.receipts.some(item => item.accountId === selected.id) && <p className="mt-3 text-sm text-[var(--nx-muted)]">No attempts for this account in the recent list.</p>}
          <button className={`${button} mt-4`} disabled={busy || !canManage} onClick={() => { if (canManage && window.confirm("Disable this automation and delete stored comment data and rules? This does not delete YouTube comments or disconnect publishing.")) void perform(async () => { await api.delete(`${base}/accounts/${encodeURIComponent(selected.id)}/data`); setDirty(false); setRuleDirty(false); setRule(blankRule); }, "Stored comment data deleted; replies are off."); }}>Delete stored comment data</button>
        </section>
      </>}
    </>}
  </div>;
}
