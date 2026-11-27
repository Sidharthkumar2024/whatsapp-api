"use client";

// Instagram automation — connect an IG account and manage keyword auto-replies
// (DM bot, comment replies, comment→DM). Includes a live rule tester.
// Comment to DM (ADR-095): comment rules can cover Instagram and/or the
// Facebook Page connected in Social, limit to posts, add a public note, and
// show how often they fired plus recent replies.

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
import { formatRelativeTime } from "../../src/lib/utils";
import { channelEnabled } from "../../src/lib/channelAvailability";

interface Account {
  connected: boolean;
  username: string | null;
  igUserId: string | null;
  pageId: string | null;
  hasAccessToken: boolean;
  connectedAt: string | null;
}
interface Rule {
  id: string;
  name: string;
  trigger: string;
  replyVia: string;
  matchType: string;
  keywords: string[];
  responseText: string;
  enabled: boolean;
  order: number;
  platform?: string;
  postIds?: string[];
  publicReply?: string | null;
  hitCount?: number;
  lastHitAt?: string | null;
  intent?: string | null;
  waNumberId?: string | null;
  waText?: string | null;
}
interface CommentReply {
  id: string;
  platform: string;
  commentId: string;
  postId: string | null;
  ruleId: string | null;
  status: string;
  error: string | null;
  createdAt: string;
}
interface SocialPost {
  id: string;
  text: string | null;
  imageUrl: string | null;
  permalink: string | null;
  createdAt: string | null;
}
interface WhatsAppNumber {
  id: string;
  label: string | null;
  displayPhoneNumber: string | null;
  isPrimary: boolean;
  status: string;
}

function safeHttpsUrl(value: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const PLATFORMS: Array<[string, string]> = [["INSTAGRAM", "Instagram"], ["FACEBOOK", "Facebook Page"], ["ALL", "Instagram and Facebook"]];
const platformLabel = (value?: string) => PLATFORMS.find(([key]) => key === value)?.[1] ?? "Instagram";

const TRIGGERS = ["DM", "COMMENT"];
const REPLY_VIA = ["DM", "COMMENT"];
const MATCH_TYPES = ["CONTAINS", "EXACT", "ANY"];

export default function InstagramPage() {
  const auth = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  if (auth.loading || !auth.user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  if (!channelEnabled(auth.features, "INSTAGRAM") && !channelEnabled(auth.features, "FACEBOOK")) return <DashboardShell user={auth.user} features={auth.features} signOut={auth.signOut}><p role="status" className="nx-surface p-5 text-[var(--nx-text)]">Social messaging channels are disabled for this business account.</p></DashboardShell>;
  return <InstagramWorkspace key={`${auth.user.id}:${auth.user.tenantId}:${auth.user.role}:${channelEnabled(auth.features, "INSTAGRAM")}:${channelEnabled(auth.features, "FACEBOOK")}:${channelEnabled(auth.features, "WHATSAPP")}`} auth={auth} />;
}

function InstagramWorkspace({ auth }: { auth: ReturnType<typeof useAuth> }) {
  const { user, features, signOut } = auth;
  const instagramEnabled = channelEnabled(features, "INSTAGRAM");
  const facebookEnabled = channelEnabled(features, "FACEBOOK");
  const whatsappEnabled = channelEnabled(features, "WHATSAPP");
  const platforms = PLATFORMS.filter(([key]) => key === "ALL" ? instagramEnabled && facebookEnabled : key === "INSTAGRAM" ? instagramEnabled : facebookEnabled);
  const [account, setAccount] = useState<Account | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refreshRequest = useRef<AbortController | null>(null);
  const actionRequest = useRef<AbortController | null>(null);
  const testRequest = useRef<AbortController | null>(null);
  const postsRequest = useRef<AbortController | null>(null);
  const numbersRequest = useRef<AbortController | null>(null);

  // account fields
  const [username, setUsername] = useState("");
  const [igUserId, setIgUserId] = useState("");
  const [pageId, setPageId] = useState("");
  const [accessToken, setAccessToken] = useState("");

  // new rule
  const [rName, setRName] = useState("");
  const [rTrigger, setRTrigger] = useState(instagramEnabled ? "DM" : "COMMENT");
  const [rReplyVia, setRReplyVia] = useState("DM");
  const [rMatch, setRMatch] = useState("CONTAINS");
  const [rKeywords, setRKeywords] = useState("");
  const [rResponse, setRResponse] = useState("");
  const [rPlatform, setRPlatform] = useState(instagramEnabled ? "INSTAGRAM" : "FACEBOOK");
  const [rPublicReply, setRPublicReply] = useState("");
  const [rPostIds, setRPostIds] = useState("");
  const [rIntent, setRIntent] = useState("");
  const [continueOnWhatsApp, setContinueOnWhatsApp] = useState(false);
  const [waNumberId, setWaNumberId] = useState("");
  const [waText, setWaText] = useState("");
  const [numbers, setNumbers] = useState<WhatsAppNumber[] | null>(null);
  const [numbersError, setNumbersError] = useState<string | null>(null);
  const [numbersLoading, setNumbersLoading] = useState(false);
  const [posts, setPosts] = useState<SocialPost[] | null>(null);
  const [postsError, setPostsError] = useState<string | null>(null);
  const [postsLoading, setPostsLoading] = useState(false);
  const [pickerPlatform, setPickerPlatform] = useState(instagramEnabled ? "INSTAGRAM" : "FACEBOOK");
  const [replies, setReplies] = useState<CommentReply[]>([]);

  // tester
  const [testText, setTestText] = useState("");
  const [testTrigger, setTestTrigger] = useState(instagramEnabled ? "DM" : "COMMENT");
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => () => {
    for (const request of [refreshRequest, actionRequest, testRequest, postsRequest, numbersRequest]) request.current?.abort();
  }, []);

  function clearPostResults() {
    postsRequest.current?.abort();
    setPosts(null);
    setPostsError(null);
    setPostsLoading(false);
  }

  function clearAccountResults() {
    clearPostResults();
    numbersRequest.current?.abort();
    testRequest.current?.abort();
    setTestResult(null);
    setTesting(false);
    setRPostIds("");
    setNumbers(null);
    setNumbersError(null);
    setNumbersLoading(false);
    setWaNumberId("");
  }

  const refresh = useCallback(async () => {
    refreshRequest.current?.abort();
    const controller = new AbortController();
    refreshRequest.current = controller;
    const session = captureBrowserSession();
    try {
      setErr(null);
      const [a, r, log] = await Promise.all([
        instagramEnabled ? api.get<Account>("/api/v1/instagram/account", { signal: controller.signal }) : Promise.resolve<Account>({ connected: false, username: null, igUserId: null, pageId: null, hasAccessToken: false, connectedAt: null }),
        api.get<Rule[]>("/api/v1/instagram/rules", { signal: controller.signal }),
        api.get<CommentReply[]>("/api/v1/instagram/comment-replies?limit=10", { signal: controller.signal }).catch(() => [] as CommentReply[]),
      ]);
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setReplies(log);
      setAccount(a);
      setUsername(a.username ?? "");
      setIgUserId(a.igUserId ?? "");
      setPageId(a.pageId ?? "");
      setRules(r.filter(rule => rule.trigger === "DM" ? instagramEnabled : rule.platform === "ALL" ? instagramEnabled || facebookEnabled : rule.platform === "FACEBOOK" ? facebookEnabled : instagramEnabled));
    } catch (e) {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to load Instagram settings.");
    }
  }, [instagramEnabled, facebookEnabled]);
  useEffect(() => {
    void refresh();
    return () => refreshRequest.current?.abort();
  }, [refresh]);

  async function loadPosts() {
    postsRequest.current?.abort();
    const controller = new AbortController();
    postsRequest.current = controller;
    const session = captureBrowserSession();
    setPosts(null);
    setPostsError(null);
    setPostsLoading(true);
    try {
      const platform = rPlatform === "ALL" ? pickerPlatform : rPlatform;
      const result = await api.get<SocialPost[]>(`/api/v1/instagram/posts?${new URLSearchParams({ platform })}`, { signal: controller.signal });
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setPosts(result);
    } catch (error) {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setPostsError(error instanceof ApiClientError ? error.message : "Recent posts could not load. You can still enter post IDs.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setPostsLoading(false);
    }
  }

  async function loadNumbers() {
    numbersRequest.current?.abort();
    const controller = new AbortController();
    numbersRequest.current = controller;
    const session = captureBrowserSession();
    setNumbersLoading(true);
    setNumbersError(null);
    try {
      const result = await api.get<WhatsAppNumber[]>("/api/v1/whatsapp/numbers", { signal: controller.signal });
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setNumbers(result.filter(number => number.status === "ACTIVE"));
    } catch (error) {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setNumbersError(error instanceof ApiClientError ? error.message : "WhatsApp numbers could not load.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setNumbersLoading(false);
    }
  }

  async function saveAccount() {
    actionRequest.current?.abort();
    const controller = new AbortController();
    actionRequest.current = controller;
    const session = captureBrowserSession();
    refreshRequest.current?.abort();
    clearAccountResults();
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await api.put("/api/v1/instagram/account", {
        username: username || null,
        igUserId: igUserId || null,
        pageId: pageId || null,
        accessToken: accessToken || undefined,
        connected: true,
      }, { signal: controller.signal });
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setAccessToken("");
      setOk("Instagram account connected.");
      await refresh();
    } catch (e) {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to save account.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  async function disconnect() {
    if (!confirm("Disconnect this Instagram account?")) return;
    actionRequest.current?.abort();
    const controller = new AbortController();
    actionRequest.current = controller;
    const session = captureBrowserSession();
    refreshRequest.current?.abort();
    clearAccountResults();
    setBusy(true);
    try {
      await api.post("/api/v1/instagram/account/disconnect", {}, { signal: controller.signal });
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      await refresh();
    } catch (e) {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to disconnect.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  async function addRule() {
    if (!rName.trim() || !rResponse.trim()) {
      setErr("Rule name and response are required.");
      return;
    }
    if (rTrigger === "COMMENT" && rMatch === "AI_INTENT" && !rIntent.trim()) {
      setErr("Describe the customer intent this comment rule should match.");
      return;
    }
    const usesWhatsApp = whatsappEnabled && rTrigger === "COMMENT" && rReplyVia === "DM" && continueOnWhatsApp;
    if (rTrigger === "COMMENT" && rPostIds.split(/[\s,]+/).filter(Boolean).length > 20) {
      setErr("Choose up to 20 post IDs for this comment rule.");
      return;
    }
    if (usesWhatsApp && !numbers?.some(number => number.id === waNumberId)) {
      setErr("Choose an active WhatsApp number from this workspace.");
      return;
    }
    actionRequest.current?.abort();
    const controller = new AbortController();
    actionRequest.current = controller;
    const session = captureBrowserSession();
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/instagram/rules", {
        name: rName.trim(),
        trigger: rTrigger,
        replyVia: rReplyVia,
        matchType: rMatch,
        keywords: rMatch === "ANY" || rMatch === "AI_INTENT" ? [] : rKeywords.split(",").map((k) => k.trim()).filter(Boolean),
        responseText: rResponse.trim(),
        ...(rTrigger === "COMMENT" ? {
          platform: rPlatform,
          publicReply: rReplyVia === "DM" && rPublicReply.trim() ? rPublicReply.trim() : null,
          postIds: rPostIds.split(/[\s,]+/).map((id) => id.trim()).filter(Boolean),
          intent: rMatch === "AI_INTENT" ? rIntent.trim() : null,
          waNumberId: usesWhatsApp ? waNumberId : null,
          waText: usesWhatsApp ? waText.trim() || null : null,
        } : {}),
      }, { signal: controller.signal });
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setRName("");
      setRKeywords("");
      setRResponse("");
      setRPublicReply("");
      setRPostIds("");
      setRIntent("");
      setWaText("");
      setContinueOnWhatsApp(false);
      setWaNumberId("");
      setOk("Auto-reply rule saved.");
      await refresh();
    } catch (e) {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to add rule.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  async function toggleRule(rule: Rule) {
    actionRequest.current?.abort();
    const controller = new AbortController();
    actionRequest.current = controller;
    const session = captureBrowserSession();
    try {
      await api.patch(`/api/v1/instagram/rules/${rule.id}`, { enabled: !rule.enabled }, { signal: controller.signal });
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      await refresh();
    } catch (e) {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to update rule.");
    }
  }

  async function deleteRule(id: string) {
    if (!confirm("Delete this rule?")) return;
    actionRequest.current?.abort();
    const controller = new AbortController();
    actionRequest.current = controller;
    const session = captureBrowserSession();
    try {
      await api.delete(`/api/v1/instagram/rules/${id}`, { signal: controller.signal });
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      await refresh();
    } catch (e) {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete rule.");
    }
  }

  async function runTest() {
    testRequest.current?.abort();
    const controller = new AbortController();
    testRequest.current = controller;
    const session = captureBrowserSession();
    setTestResult(null);
    setTesting(true);
    try {
      const res = await api.post<{ matched: Rule | null }>("/api/v1/instagram/rules/test", {
        text: testText,
        trigger: testTrigger,
      }, { signal: controller.signal });
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setTestResult(
        res.matched ? `→ "${res.matched.name}": ${res.matched.responseText}` : "No rule matched.",
      );
    } catch (e) {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setErr(e instanceof ApiClientError ? e.message : "Test failed.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setTesting(false);
    }
  }

  if (!user) return null;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">Instagram and Facebook automation</h1>
        <p className="text-sm text-slate-500">
          Manage DM matching rules and turn comments on enabled Instagram or Facebook accounts into a private reply.
        </p>
      </header>

      {err && <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}
      {ok && (
        <div role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{ok}</div>
      )}

      {/* account */}
      {instagramEnabled && <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-medium text-slate-900">Account</h2>
          <span
            className={`rounded-full px-2 py-0.5 text-xs ${
              account?.connected ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"
            }`}
          >
            {account?.connected ? `Settings saved${account.username ? ` · @${account.username}` : ""}` : "Not configured"}
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="IG username"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
          <input value={igUserId} onChange={(e) => setIgUserId(e.target.value)} placeholder="IG user ID"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
          <input value={pageId} onChange={(e) => setPageId(e.target.value)} placeholder="Facebook Page ID"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
          <input type="password" autoComplete="off" value={accessToken} onChange={(e) => setAccessToken(e.target.value)}
            placeholder={account?.hasAccessToken ? "Access token (saved — leave blank to keep)" : "Access token"}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button onClick={saveAccount} disabled={busy}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">
            {account?.connected ? "Save" : "Connect"}
          </button>
          {account?.connected && (
            <button onClick={disconnect} disabled={busy} className="text-sm text-red-600 hover:underline disabled:opacity-60">Disconnect</button>
          )}
        </div>
      </div>}

      {/* rules */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="font-medium text-slate-900">Auto-reply rules</h2>
          </div>
          <div className="divide-y divide-slate-100">
            {rules.map((rule) => (
              <div key={rule.id} className="flex items-start justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{rule.name}</p>
                  <p className="text-xs text-slate-500">
                    On {rule.trigger === "DM" ? "DM" : `${platformLabel(rule.platform)} comment`} → reply via {rule.replyVia} ·{" "}
                    {rule.matchType === "AI_INTENT" ? `AI intent: ${rule.intent ?? "customer intent"}` : rule.matchType === "ANY" ? "any message" : `${rule.matchType.toLowerCase()}: ${rule.keywords.join(", ")}`}
                    {rule.trigger === "COMMENT" && (rule.postIds?.length ? ` · ${rule.postIds.length} post${rule.postIds.length === 1 ? "" : "s"}` : " · all posts")}
                  </p>
                  <p className="mt-1 truncate text-sm text-slate-600">{rule.responseText}</p>
                  {rule.trigger === "COMMENT" && rule.publicReply && <p className="truncate text-xs text-slate-500">Public note: {rule.publicReply}</p>}
                  {rule.waNumberId && <p className="mt-1 text-xs text-slate-500">Continue on WhatsApp link included</p>}
                  {rule.trigger === "COMMENT" && (
                    <p className="mt-1 text-xs font-medium text-slate-500">
                      {rule.hitCount ? `Fired ${rule.hitCount.toLocaleString()} ${rule.hitCount === 1 ? "time" : "times"}${rule.lastHitAt ? ` · last ${formatRelativeTime(rule.lastHitAt)}` : ""}` : "Not fired yet"}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2 text-xs">
                  <button onClick={() => toggleRule(rule)} disabled={busy}
                    className={rule.enabled ? "text-emerald-700 hover:underline" : "text-slate-400 hover:underline"}>
                    {rule.enabled ? "On" : "Off"}
                  </button>
                  <button onClick={() => deleteRule(rule.id)} disabled={busy} className="text-red-600 hover:underline disabled:opacity-60">Delete</button>
                </div>
              </div>
            ))}
            {rules.length === 0 && <div className="p-8 text-center text-sm text-slate-400">No rules yet.</div>}
          </div>

          {/* new rule */}
          <div className="border-t border-slate-200 p-4">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">New rule</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <input aria-label="Rule name" value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Rule name" maxLength={120}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2" />
              <select aria-label="Rule trigger" value={rTrigger} onChange={(e) => {
                setRTrigger(e.target.value);
                if (e.target.value === "DM" && rMatch === "AI_INTENT") setRMatch("CONTAINS");
                clearPostResults();
              }}
                className="rounded-md border border-slate-300 px-2 py-2 text-sm">
                {TRIGGERS.filter(t => t !== "DM" || instagramEnabled).map((t) => <option key={t} value={t}>On {t === "DM" ? "DM" : "comment"}</option>)}
              </select>
              <select aria-label="Reply delivery" value={rReplyVia} onChange={(e) => setRReplyVia(e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-2 text-sm">
                {REPLY_VIA.map((t) => <option key={t} value={t}>Reply via {t}</option>)}
              </select>
              <select aria-label="Match type" value={rMatch} onChange={(e) => setRMatch(e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-2 text-sm">
                {MATCH_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                {rTrigger === "COMMENT" && <option value="AI_INTENT">AI intent</option>}
              </select>
              <input aria-label="Keywords" value={rKeywords} onChange={(e) => setRKeywords(e.target.value)}
                placeholder="Keywords (comma-separated)" disabled={rMatch === "ANY" || rMatch === "AI_INTENT"}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50" />
              {rTrigger === "COMMENT" && rMatch === "AI_INTENT" && (
                <label className="text-sm font-medium text-slate-800 sm:col-span-2">
                  Customer intent
                  <textarea value={rIntent} onChange={(e) => setRIntent(e.target.value)} maxLength={300} rows={2}
                    placeholder="For example, a customer asking for the price or availability of this product"
                    className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-normal" />
                  <span className="mt-1 block text-xs font-normal text-slate-500">{rIntent.length}/300 characters. AI evaluates eligible incoming comments using the workspace&apos;s configured provider and usage limits. Keyword and catch-all rules run first.</span>
                </label>
              )}
              <textarea aria-label="Response message" value={rResponse} onChange={(e) => setRResponse(e.target.value)} placeholder="Response message ({{name}} = their first name)" maxLength={2000}
                rows={2} className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2" />
              {rTrigger === "COMMENT" && (
                <>
                  <select aria-label="Comments on" value={rPlatform} onChange={(e) => {
                    setRPlatform(e.target.value);
                    setRPostIds("");
                    clearPostResults();
                    testRequest.current?.abort();
                    setTestResult(null);
                    setTesting(false);
                  }}
                    className="rounded-md border border-slate-300 px-2 py-2 text-sm">
                    {platforms.map(([value, text]) => <option key={value} value={value}>Comments on {text}</option>)}
                  </select>
                  <input aria-label="Selected post IDs" value={rPostIds} onChange={(e) => setRPostIds(e.target.value)} placeholder="Only these post IDs (optional, comma-separated)"
                    className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
                  <fieldset className="min-w-0 rounded-lg border border-slate-200 p-3 sm:col-span-2">
                    <legend className="px-1 text-sm font-medium text-slate-800">Choose recent posts</legend>
                    <div className="flex flex-wrap items-center gap-2">
                      {rPlatform === "ALL" && (
                        <select aria-label="Browse posts from" value={pickerPlatform} onChange={(e) => {
                          setPickerPlatform(e.target.value);
                          clearPostResults();
                        }} className="min-h-10 rounded-md border border-slate-300 px-2 py-2 text-sm">
                          {instagramEnabled && <option value="INSTAGRAM">Instagram posts</option>}
                          {facebookEnabled && <option value="FACEBOOK">Facebook Page posts</option>}
                        </select>
                      )}
                      <button type="button" onClick={loadPosts} disabled={busy || postsLoading} className="min-h-10 rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                        {postsLoading ? "Loading posts…" : "Load recent posts"}
                      </button>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">Select up to 20 posts, or enter their IDs above. Leaving the selection empty applies the rule to all posts on the chosen platform.</p>
                    {postsError && <p role="alert" className="mt-2 text-xs text-red-700">{postsError}</p>}
                    {posts?.length === 0 && <p role="status" className="mt-2 text-xs text-slate-500">No recent posts were returned. Check the connected account and its permissions.</p>}
                    {posts && posts.length > 0 && (
                      <ul aria-label="Recent posts" className="mt-3 max-h-72 space-y-2 overflow-y-auto">
                        {posts.map(post => {
                          const imageUrl = safeHttpsUrl(post.imageUrl);
                          const permalink = safeHttpsUrl(post.permalink);
                          const ids = rPostIds.split(/[\s,]+/).filter(Boolean);
                          const selected = ids.includes(post.id);
                          return (
                            <li key={post.id} className="flex items-start gap-3 rounded-md bg-slate-50 p-2.5">
                              <label className="flex min-w-0 flex-1 items-start gap-2 text-sm text-slate-800">
                                <input type="checkbox" checked={selected} disabled={!selected && ids.length >= 20} onChange={(e) => setRPostIds((current) => {
                                  const chosen = current.split(/[\s,]+/).filter(Boolean);
                                  return (e.target.checked ? Array.from(new Set([...chosen, post.id])) : chosen.filter(id => id !== post.id)).join(", ");
                                })} className="mt-1" />
                                {imageUrl && <img src={imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-12 w-12 shrink-0 rounded-md object-cover" />}
                                <span className="min-w-0 break-words">{post.text || `Post ${post.id}`}</span>
                              </label>
                              {permalink && <a href={permalink} target="_blank" rel="noopener noreferrer" className="shrink-0 text-xs font-semibold text-emerald-800 underline">View post</a>}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </fieldset>
                  {rReplyVia === "DM" && (
                    <>
                      <input value={rPublicReply} onChange={(e) => setRPublicReply(e.target.value)} maxLength={500}
                        placeholder="Public note under the comment (optional), e.g. Sent you a DM, {{name}}!"
                        className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2" />
                      {whatsappEnabled && <fieldset className="min-w-0 rounded-lg border border-slate-200 p-3 sm:col-span-2">
                        <legend className="px-1 text-sm font-medium text-slate-800">Continue on WhatsApp</legend>
                        <label className="flex min-h-10 items-center gap-2 text-sm text-slate-800">
                          <input type="checkbox" checked={continueOnWhatsApp} onChange={(e) => {
                            setContinueOnWhatsApp(e.target.checked);
                            if (e.target.checked && numbers === null) void loadNumbers();
                          }} /> Add a WhatsApp link to the private reply
                        </label>
                        <p className="mt-1 text-xs text-slate-500">The customer chooses whether to open WhatsApp and send the opening message.</p>
                        {continueOnWhatsApp && (
                          <div className="mt-3 space-y-3">
                            <label className="block text-sm font-medium text-slate-800">Destination WhatsApp number
                              <select value={waNumberId} onChange={(e) => setWaNumberId(e.target.value)} disabled={numbersLoading || numbersError !== null}
                                className="mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm font-normal">
                                <option value="">{numbersLoading ? "Loading active numbers…" : "Choose an active number"}</option>
                                {numbers?.map(number => <option key={number.id} value={number.id}>{number.label || number.displayPhoneNumber || "WhatsApp number"}{number.isPrimary ? " · Primary" : ""}</option>)}
                              </select>
                            </label>
                            {numbersError && <p role="alert" className="text-xs text-red-700">{numbersError}</p>}
                            {!numbersLoading && (numbersError || numbers?.length === 0) && <button type="button" onClick={loadNumbers} className="text-sm font-semibold text-emerald-800 underline">Reload active numbers</button>}
                            <p className="text-xs text-slate-500">Only active numbers in WhatsApp Numbers are available. Reconnect a legacy primary number there if it does not appear.</p>
                            <label className="block text-sm font-medium text-slate-800">Opening WhatsApp message
                              <textarea value={waText} onChange={(e) => setWaText(e.target.value)} maxLength={200} rows={2}
                                placeholder="Optional message the customer can review before sending"
                                className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-normal" />
                              <span className="mt-1 block text-xs font-normal text-slate-500">{waText.length}/200 characters</span>
                            </label>
                          </div>
                        )}
                      </fieldset>}
                    </>
                  )}
                  <p className="text-xs text-slate-500 sm:col-span-2">
                    Each comment gets one reply. Facebook comments use the Page connected in Social. In your Meta app, subscribe Instagram to “comments” and the Page to “feed”.
                  </p>
                </>
              )}
              <button onClick={addRule} disabled={busy}
                className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60 sm:col-start-2">
                Add rule
              </button>
            </div>
          </div>
        </div>

        {/* tester */}
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="mb-2 font-medium text-slate-900">Test keyword rules</h2>
          <p id="keyword-test-help" className="mb-3 text-xs text-slate-500">Enter a sample message to preview a saved keyword or catch-all match without sending a message. This preview does not run AI intent, platform or post filters.</p>
          <select aria-label="Test trigger" value={testTrigger} onChange={(e) => {
            testRequest.current?.abort();
            setTestTrigger(e.target.value);
            setTestResult(null);
            setTesting(false);
          }}
            className="nx-workspace-field mb-2 w-full rounded-md px-2 py-2 text-sm">
            {TRIGGERS.filter(t => t !== "DM" || instagramEnabled).map((t) => <option key={t} value={t}>Incoming {t === "DM" ? "DM" : "comment"}</option>)}
          </select>
          <textarea value={testText} onChange={(e) => {
            testRequest.current?.abort();
            setTestText(e.target.value);
            setTestResult(null);
            setTesting(false);
          }} placeholder="Type a sample message…" maxLength={2000}
            rows={3} className="mb-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          <button onClick={runTest} disabled={testing || busy || !testText.trim()} aria-describedby="keyword-test-help"
            className="nx-button nx-button-secondary w-full disabled:opacity-60">
            {testing ? "Testing…" : "Test keyword rules"}
          </button>
          {testResult && (
            <div role="status" className="mt-3 rounded-md bg-slate-50 p-3 text-xs text-slate-700">{testResult}</div>
          )}

          <h2 className="mb-2 mt-6 font-medium text-slate-900">Recent comment replies</h2>
          {replies.length === 0 ? (
            <p className="text-xs text-slate-500">None yet. Replies to comments show here with how they went.</p>
          ) : (
            <ul className="space-y-2">
              {replies.map((reply) => (
                <li key={reply.id} className="rounded-md bg-slate-50 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">{reply.platform === "FACEBOOK" ? "Facebook" : "Instagram"}</span>
                    <span className={`rounded-full px-2 py-0.5 font-semibold ${reply.status === "SENT" ? "bg-emerald-100 text-emerald-800" : reply.status === "FAILED" ? "bg-red-100 text-red-800" : "bg-slate-200 text-slate-700"}`}>
                      {reply.status === "SENT" ? "Sent" : reply.status === "FAILED" ? "Failed" : "Sending"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-500">{rules.find((r) => r.id === reply.ruleId)?.name ?? "Rule removed"} · {formatRelativeTime(reply.createdAt)}</p>
                  {reply.error && <p className="mt-0.5 break-words text-red-700">{reply.error}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </DashboardShell>
  );
}
