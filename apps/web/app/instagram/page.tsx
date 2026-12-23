"use client";

// Comment automation and saved legacy DM-rule history. Incoming DM chatbots
// use native visual/AI channel bindings in /instagram/chatbots.
// Comment to DM (ADR-095): comment rules can cover Instagram and/or the
// Facebook Page connected in Social, limit to posts, add a public note, and
// show how often they fired plus recent replies.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Activity, ArrowLeft, Bot, CheckCircle2, EyeOff, Facebook, GitBranch, Instagram, Layers, Link2, MessageSquare, Pencil, Plus, RefreshCw, Search, Send, Settings2, ShieldCheck, Sparkles, ThumbsUp, Trash2 } from "lucide-react";
import { Permissions, RolePermissions, type Permission } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { AutomationChannelsNav } from "../../src/components/AutomationChannelsNav";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession, type BrowserSessionSnapshot } from "../../src/lib/api";
import { formatRelativeTime } from "../../src/lib/utils";
import { channelEnabled } from "../../src/lib/channelAvailability";
import { CommentNativeOptions, type CommentContinuationType, type CommentNativeValue } from "../../src/components/CommentNativeOptions";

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
  publicReplyVariants?: string[];
  oncePerSender?: boolean;
  hitCount?: number;
  lastHitAt?: string | null;
  intent?: string | null;
  waNumberId?: string | null;
  waText?: string | null;
  continuationType?: CommentContinuationType;
  continuationTargetId?: string | null;
  autoHide?: boolean;
  autoLike?: boolean;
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
  processingStatus?: string | null;
  actionResults?: Array<{ kind: string; status: string; error?: string }>;
  continuation?: { type: string; status: string; confirmedAt: string; expiresAt: string } | null;
}
interface RuleSummary {
  recordedComments: number;
  successfulRuns: number;
  failedRuns: number;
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

const TRIGGERS = ["COMMENT"];
const REPLY_VIA = ["DM", "COMMENT"];
const MATCH_TYPES = ["CONTAINS", "EXACT", "ANY"];
const MAX_PUBLIC_REPLY_VARIANTS = 4;
const button = "nx-workspace-button inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm disabled:opacity-60";
const primaryButton = `${button} nx-workspace-button-primary`;
const field = "nx-workspace-field min-h-10 min-w-0 rounded-lg border px-3 py-2 text-sm";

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
  const hasPermission = (permission: Permission) => Boolean(user && RolePermissions[user.role].includes(permission) && (!auth.access || auth.access.permissions.includes(permission)));
  const canManageAi = hasPermission(Permissions.AI_AGENT_MANAGE);
  const canPublishFlows = hasPermission(Permissions.FLOW_PUBLISH);
  const canManageContinuation = (type?: CommentContinuationType) => type === "AI_AGENT" ? canManageAi : type === "VISUAL_FLOW" ? canPublishFlows : true;
  const instagramEnabled = channelEnabled(features, "INSTAGRAM");
  const facebookEnabled = channelEnabled(features, "FACEBOOK");
  const whatsappEnabled = channelEnabled(features, "WHATSAPP");
  const canManageDmChatbots = instagramEnabled && ((canPublishFlows && features?.flows !== false && auth.products?.chatbot_builder !== false) || (canManageAi && features?.aiAgents !== false && auth.products?.ai_agents !== false));
  const platforms = PLATFORMS.filter(([key]) => key === "ALL" ? instagramEnabled && facebookEnabled : key === "INSTAGRAM" ? instagramEnabled : facebookEnabled);
  const [account, setAccount] = useState<Account | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [summary, setSummary] = useState<RuleSummary | null>(null);
  const [loadingRules, setLoadingRules] = useState(true);
  const [rulesLoaded, setRulesLoaded] = useState(false);
  const [view, setView] = useState<"rules" | "editor" | "account">("rules");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("view") === "account") setView("account");
  }, []);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [channelFilter, setChannelFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const refreshRequest = useRef<AbortController | null>(null);
  const actionRequest = useRef<AbortController | null>(null);
  const testRequest = useRef<AbortController | null>(null);
  const postsRequest = useRef<AbortController | null>(null);
  const numbersRequest = useRef<AbortController | null>(null);
  const editorSession = useRef<BrowserSessionSnapshot | null>(null);

  // account fields
  const [username, setUsername] = useState("");
  const [igUserId, setIgUserId] = useState("");
  const [pageId, setPageId] = useState("");
  const [accessToken, setAccessToken] = useState("");

  // new rule
  const [rName, setRName] = useState("");
  const [rTrigger, setRTrigger] = useState("COMMENT");
  const [rReplyVia, setRReplyVia] = useState("DM");
  const [rMatch, setRMatch] = useState("CONTAINS");
  const [rKeywords, setRKeywords] = useState("");
  const [rResponse, setRResponse] = useState("");
  const [rPlatform, setRPlatform] = useState(instagramEnabled ? "INSTAGRAM" : "FACEBOOK");
  const [rPublicReply, setRPublicReply] = useState("");
  const [rPublicReplyVariants, setRPublicReplyVariants] = useState<string[]>([]);
  const [rOncePerSender, setROncePerSender] = useState(false);
  const [rPostScope, setRPostScope] = useState<"ALL" | "SELECTED">("ALL");
  const [rPostIds, setRPostIds] = useState("");
  const [rIntent, setRIntent] = useState("");
  const [rNative, setRNative] = useState<CommentNativeValue>({ continuationType: "NONE", continuationTargetId: "", autoHide: false, autoLike: false });
  const [originalContinuationType, setOriginalContinuationType] = useState<CommentContinuationType>("NONE");
  const [nativeValidation, setNativeValidation] = useState<string | null>(null);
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
  const [replies, setReplies] = useState<CommentReply[] | null>(null);

  // tester
  const [testText, setTestText] = useState("");
  const [testTrigger, setTestTrigger] = useState("COMMENT");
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
      setLoadingRules(true);
      const [a, r, log, stats] = await Promise.all([
        instagramEnabled ? api.get<Account>("/api/v1/instagram/account", { signal: controller.signal }) : Promise.resolve<Account>({ connected: false, username: null, igUserId: null, pageId: null, hasAccessToken: false, connectedAt: null }),
        api.get<Rule[]>("/api/v1/instagram/rules", { signal: controller.signal }),
        api.get<CommentReply[]>("/api/v1/instagram/comment-replies?limit=10", { signal: controller.signal }).catch(() => null),
        api.get<RuleSummary>("/api/v1/instagram/rules/summary", { signal: controller.signal }).catch(() => null),
      ]);
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setReplies(log);
      setSummary(stats);
      setAccount(a);
      setUsername(a.username ?? "");
      setIgUserId(a.igUserId ?? "");
      setPageId(a.pageId ?? "");
      setRules(r.filter(rule => rule.trigger === "DM" ? instagramEnabled : rule.platform === "ALL" ? instagramEnabled || facebookEnabled : rule.platform === "FACEBOOK" ? facebookEnabled : instagramEnabled));
      setRulesLoaded(true);
    } catch (e) {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to load Instagram settings.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setLoadingRules(false);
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
      setOk("Instagram account settings saved.");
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

  function openEditor(rule?: Rule) {
    if (rule?.trigger === "DM") { setErr("Legacy DM rules are read-only. Use Instagram chatbots for incoming DM conversations."); return; }
    editorSession.current = captureBrowserSession();
    clearPostResults();
    setErr(null);
    setOk(null);
    setEditingId(rule?.id ?? null);
    setRName(rule?.name ?? "");
    setRTrigger(rule?.trigger ?? "COMMENT");
    setRReplyVia(rule?.replyVia ?? "DM");
    setRMatch(rule?.matchType ?? "CONTAINS");
    setRKeywords(rule?.keywords.join(", ") ?? "");
    setRResponse(rule?.responseText ?? "");
    setRPlatform(rule?.platform ?? (instagramEnabled ? "INSTAGRAM" : "FACEBOOK"));
    setRPublicReply(rule?.publicReply ?? "");
    setRPublicReplyVariants(rule?.publicReplyVariants ?? []);
    setROncePerSender(rule?.oncePerSender ?? false);
    setRPostScope(rule?.postIds?.length ? "SELECTED" : "ALL");
    setRPostIds(rule?.postIds?.join(", ") ?? "");
    setRIntent(rule?.intent ?? "");
    setOriginalContinuationType(rule?.continuationType ?? "NONE");
    setRNative({ continuationType: rule?.continuationType ?? "NONE", continuationTargetId: rule?.continuationTargetId ?? "", autoHide: rule?.autoHide ?? false, autoLike: rule?.autoLike ?? false });
    setNativeValidation(null);
    setContinueOnWhatsApp(Boolean(rule?.waNumberId));
    setWaNumberId(rule?.waNumberId ?? "");
    setWaText(rule?.waText ?? "");
    if (whatsappEnabled && rule?.waNumberId && numbers === null) void loadNumbers();
    setView("editor");
  }

  function backToRules() {
    clearPostResults();
    setAccessToken("");
    setErr(null);
    setOk(null);
    editorSession.current = null;
    setView("rules");
  }

  async function saveRule() {
    if (rTrigger !== "COMMENT") { setErr("Incoming DM chatbots are configured in Instagram chatbots. Comment rules must use a comment trigger."); return; }
    if (!editorSession.current || !browserSessionIsCurrent(editorSession.current)) {
      setErr("The browser account changed. Reopen the editor before saving this rule.");
      return;
    }
    if (!canManageContinuation(originalContinuationType)) {
      setErr("You need chatbot management permission to change this saved rule. Ask a workspace administrator.");
      return;
    }
    if (!rName.trim() || !rResponse.trim()) {
      setErr("Rule name and response are required.");
      return;
    }
    if (rTrigger === "COMMENT" && rMatch === "AI_INTENT" && !rIntent.trim()) {
      setErr("Describe the customer intent this comment rule should match.");
      return;
    }
    const publicReplyVariants = rTrigger === "COMMENT"
      ? rPublicReplyVariants.map(variant => variant.trim()).filter(Boolean)
      : [];
    if (rReplyVia === "DM" && publicReplyVariants.length > 0 && !rPublicReply.trim()) {
      setErr("Enter the first public note before adding variants.");
      return;
    }
    const usesWhatsApp = rTrigger === "COMMENT" && rReplyVia === "DM" && continueOnWhatsApp;
    if (rTrigger === "COMMENT" && nativeValidation) { setErr(nativeValidation); return; }
    if (rTrigger === "COMMENT" && rNative.continuationType !== "NONE" && (rReplyVia !== "DM" || usesWhatsApp || !rNative.continuationTargetId)) {
      setErr("Choose a native chatbot with a private DM, or use a WhatsApp link for this rule.");
      return;
    }
    if (usesWhatsApp && !whatsappEnabled) {
      setErr("WhatsApp is unavailable. Remove the WhatsApp link or re-enable the channel before saving.");
      return;
    }
    const postIds = rTrigger === "COMMENT" && rPostScope === "SELECTED"
      ? [...new Set(rPostIds.split(/[\s,]+/).filter(Boolean))]
      : [];
    if (rTrigger === "COMMENT" && rPostScope === "SELECTED" && postIds.length === 0) {
      setErr("Choose a post or switch the rule to all posts.");
      return;
    }
    if (postIds.length > 20) {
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
    refreshRequest.current?.abort();
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      const payload = {
        name: rName.trim(),
        trigger: rTrigger,
        replyVia: rReplyVia,
        matchType: rMatch,
        keywords: rMatch === "ANY" || rMatch === "AI_INTENT" ? [] : rKeywords.split(",").map((k) => k.trim()).filter(Boolean),
        responseText: rResponse.trim(),
        platform: rTrigger === "COMMENT" ? rPlatform : "INSTAGRAM",
        publicReply: rTrigger === "COMMENT" && rReplyVia === "DM" ? rPublicReply.trim() || null : null,
        publicReplyVariants,
        oncePerSender: rTrigger === "COMMENT" && rOncePerSender,
        postIds,
        intent: rMatch === "AI_INTENT" ? rIntent.trim() : null,
        waNumberId: usesWhatsApp ? waNumberId : null,
        waText: usesWhatsApp ? waText.trim() || null : null,
        continuationType: rTrigger === "COMMENT" ? rNative.continuationType : "NONE",
        continuationTargetId: rTrigger === "COMMENT" && rNative.continuationType !== "NONE" ? rNative.continuationTargetId : null,
        autoHide: rTrigger === "COMMENT" && rNative.autoHide,
        autoLike: rTrigger === "COMMENT" && rNative.autoLike,
      };
      if (editingId) await api.patch(`/api/v1/instagram/rules/${encodeURIComponent(editingId)}`, payload, { signal: controller.signal });
      else await api.post("/api/v1/instagram/rules", payload, { signal: controller.signal });
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setView("rules");
      setOk("Auto-reply rule saved.");
      await refresh();
    } catch (e) {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to save rule.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  async function toggleRule(rule: Rule) {
    if (rule.trigger === "DM") { setErr("Legacy DM rules cannot be enabled here. Use Instagram chatbots for incoming DMs."); return; }
    if (!canManageContinuation(rule.continuationType)) { setErr("You need chatbot management permission to change this rule."); return; }
    actionRequest.current?.abort();
    const controller = new AbortController();
    actionRequest.current = controller;
    const session = captureBrowserSession();
    refreshRequest.current?.abort();
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await api.patch(`/api/v1/instagram/rules/${encodeURIComponent(rule.id)}`, { enabled: !rule.enabled }, { signal: controller.signal });
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      await refresh();
    } catch (e) {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to update rule.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setBusy(false);
    }
  }

  async function deleteRule(id: string) {
    if (!canManageContinuation(rules.find(rule => rule.id === id)?.continuationType)) { setErr("You need chatbot management permission to delete this rule."); return; }
    if (!confirm("Delete this rule?")) return;
    actionRequest.current?.abort();
    const controller = new AbortController();
    actionRequest.current = controller;
    const session = captureBrowserSession();
    refreshRequest.current?.abort();
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await api.delete(`/api/v1/instagram/rules/${encodeURIComponent(id)}`, { signal: controller.signal });
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      await refresh();
    } catch (e) {
      if (controller.signal.aborted || !browserSessionIsCurrent(session)) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete rule.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setBusy(false);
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

  const query = search.trim().toLowerCase();
  const commentRules = rules.filter(rule => rule.trigger === "COMMENT");
  const legacyDmRules = rules.filter(rule => rule.trigger === "DM");
  const visibleRules = commentRules.filter(rule => {
    const platform = rule.platform ?? "INSTAGRAM";
    return (!channelFilter || platform === channelFilter || platform === "ALL") &&
      (!statusFilter || rule.enabled === (statusFilter === "enabled")) &&
      (!query || [rule.name, platformLabel(platform), ...rule.keywords, ...(rule.postIds ?? []), rule.intent ?? ""]
        .some(value => value.toLowerCase().includes(query)));
  });
  const metrics = [
    { label: "Total rules", value: rulesLoaded ? commentRules.length : null, Icon: Layers, detail: "Saved comment rules", foot: "Legacy DM records listed separately", tone: "text-[var(--nx-text)]" },
    { label: "Enabled rules", value: rulesLoaded ? commentRules.filter(rule => rule.enabled).length : null, Icon: Activity, detail: "Comment rules enabled in saved configuration", foot: "Provider readiness checked separately", tone: "text-[var(--ag-green-strong)]" },
    { label: "Recorded comments", value: summary?.recordedComments, Icon: MessageSquare, detail: "Matched records, including pending and failed", foot: "All recorded comments", tone: "text-[var(--nx-text)]" },
    { label: "Successful runs", value: summary?.successfulRuns, Icon: CheckCircle2, detail: "Recorded completions, not DM delivery", foot: summary?.failedRuns ? `${summary.failedRuns.toLocaleString()} failed runs` : "Recorded automation outcomes", tone: "text-[var(--ag-green-strong)]" },
  ];

  return (
    <DashboardShell user={user} features={features} products={auth.products} signOut={signOut}>
      <AutomationChannelsNav current="/instagram" role={user.role} permissions={auth.access?.permissions} features={features} products={auth.products} />
      <div className={`mx-auto min-w-0 space-y-6 ${view === "rules" ? "max-w-[1600px]" : "max-w-7xl"}`}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {view !== "rules" && <button type="button" onClick={backToRules} disabled={busy} className={`${button} mb-3`}><ArrowLeft size={16} aria-hidden="true" /> Back to rules</button>}
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">
            {view === "editor" ? editingId ? "Edit rule" : "Create rule" : view === "account" ? "Account settings" : "Comment to DM"}
          </h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">
            {view === "editor" ? "Choose when this rule matches and what reply it sends." : view === "account" ? "Manage the provider accounts used by your rules." : "Manage replies to Instagram and Facebook comments."}
          </p>
        </div>
        {view === "rules" && <div className="flex flex-wrap gap-2">
          {instagramEnabled && auth.products?.social_scheduling !== false && hasPermission(Permissions.SOCIAL_MANAGE) && <Link href="/social#social-accounts-heading" className={button}>Instagram publishing &amp; scheduling</Link>}
          {canManageDmChatbots && <Link href="/instagram/chatbots" className={button}><Bot size={16} aria-hidden="true" />Instagram DM chatbots</Link>}
          <button type="button" className={button} onClick={() => { setOk(null); setErr(null); setView("account"); }} disabled={busy}><Settings2 size={16} aria-hidden="true" /> Account settings</button>
        </div>}
      </header>

      {err && <div role="alert" className="nx-status-danger mb-4 rounded-md border p-3 text-sm font-medium">{err}</div>}
      {ok && (
        <div role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{ok}</div>
      )}

      {/* account */}
      {view === "account" && <div className="space-y-4">
      {instagramEnabled && auth.products?.social_scheduling !== false && hasPermission(Permissions.SOCIAL_MANAGE) && <section className="nx-surface space-y-3 rounded-xl border border-[var(--nx-border)] p-5">
        <h2 className="font-semibold text-[var(--nx-text)]">Instagram publishing &amp; scheduling</h2>
        <p className="text-sm leading-6 text-[var(--nx-muted)]">Connect your professional Instagram account through Meta in Social Publishing, then create a post and choose its schedule. Inbox DMs and comment rules use the separate account setup below.</p>
        <div className="flex flex-wrap gap-2"><Link href="/social#social-accounts-heading" className={`${button} nx-workspace-button-primary`}>Connect Instagram for publishing</Link><Link href="/social#social-posts-heading" className={button}>Schedule Instagram posts</Link></div>
      </section>}
      {facebookEnabled && <section className="nx-surface rounded-xl border border-[var(--nx-border)] p-5">
        <h2 className="font-semibold text-[var(--nx-text)]">Facebook Page</h2>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">Comment rules use the Facebook Page connected in Social publishing.</p>
        <a href="/social" className={`${button} mt-3`}>Open Social publishing</a>
      </section>}
      {instagramEnabled && <div className="nx-surface rounded-xl border border-[var(--nx-border)] p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold text-[var(--nx-text)]">Instagram account</h2>
          {account && <span
            className={`rounded-full px-2 py-0.5 text-xs ${
              account.connected ? "nx-status-success" : "nx-status-danger"
            }`}
          >
            {account.connected ? `Settings saved${account.username ? ` · @${account.username}` : ""}` : "Not configured"}
          </span>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <input aria-label="Instagram username" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="IG username" className={field} />
          <input aria-label="Instagram user ID" value={igUserId} onChange={(e) => setIgUserId(e.target.value)} placeholder="IG user ID" className={field} />
          <input aria-label="Facebook Page ID" value={pageId} onChange={(e) => setPageId(e.target.value)} placeholder="Facebook Page ID" className={field} />
          <input aria-label="Access token" type="password" autoComplete="off" value={accessToken} onChange={(e) => setAccessToken(e.target.value)}
            placeholder={account?.hasAccessToken ? "Access token (saved — leave blank to keep)" : "Access token"}
            className={field} />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button onClick={saveAccount} disabled={busy} className={primaryButton}>
            {account?.connected ? "Save" : "Connect"}
          </button>
          {account?.connected && (
            <button onClick={disconnect} disabled={busy} className="text-sm text-red-600 hover:underline disabled:opacity-60">Disconnect</button>
          )}
        </div>
      </div>}
      </div>}

      {view === "rules" && <>
        <dl aria-label="Automation activity" aria-busy={loadingRules} className="nx-surface grid overflow-hidden rounded-2xl border border-[var(--nx-border)] sm:grid-cols-2 xl:grid-cols-4">
          {metrics.map(({ label, value, Icon, detail, foot, tone }) => <div key={label} className="flex min-w-0 flex-col border-b border-[var(--nx-border)] p-5 last:border-b-0 sm:even:border-l sm:last:border-b xl:border-b-0 xl:[&:not(:first-child)]:border-l sm:p-6">
            <dt className="flex items-center justify-between gap-3 text-xs font-semibold uppercase tracking-wide text-[var(--nx-muted)]">{label}<span className={`rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-2 ${tone}`}><Icon size={19} aria-hidden="true" /></span></dt>
            <dd aria-label={`${label} count`} className="mt-3 text-3xl font-semibold tabular-nums text-[var(--nx-text)]">{value?.toLocaleString() ?? "—"}</dd>
            <dd className="mt-1 min-h-10 text-xs leading-5 text-[var(--nx-muted)]">{detail}</dd>
            <dd className={`mt-4 border-t border-[var(--nx-border)] pt-3 text-xs font-medium ${tone}`}>{foot}</dd>
          </div>)}
        </dl>
        <div role="group" aria-label="Rule filters and actions" className="flex min-w-0 flex-wrap items-center gap-3">
              <label className="relative min-w-0 basis-full sm:min-w-60 sm:flex-1 sm:basis-auto"><span className="sr-only">Search rules</span><Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-[var(--nx-muted)]" /><input className={`${field} min-h-11 w-full !pl-10`} type="search" placeholder="Search by rule name, keyword, channel or post" value={search} onChange={event => setSearch(event.target.value)} /></label>
              <select className={`${field} min-h-11 min-w-36 flex-1 sm:flex-none`} aria-label="Filter rules by channel" value={channelFilter} onChange={event => setChannelFilter(event.target.value)}>
                <option value="">All channels</option>
                {instagramEnabled && <option value="INSTAGRAM">Instagram</option>}
                {facebookEnabled && <option value="FACEBOOK">Facebook</option>}
              </select>
              <select className={`${field} min-h-11 min-w-32 flex-1 sm:flex-none`} aria-label="Filter rules by status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
                <option value="">All statuses</option><option value="enabled">Enabled</option><option value="disabled">Off</option>
              </select>
              <div className="ml-auto flex gap-2"><button type="button" className={`${button} min-h-11`} onClick={() => void refresh()} disabled={busy || loadingRules}><RefreshCw size={16} aria-hidden="true" className={loadingRules ? "animate-spin motion-reduce:animate-none" : ""} /> Refresh</button><button type="button" className={`${primaryButton} min-h-11`} onClick={() => openEditor()} disabled={busy}><Plus size={17} aria-hidden="true" /> Create rule</button></div>
        </div>
        <section aria-labelledby="rules-heading" className="nx-surface min-w-0 overflow-hidden rounded-2xl border border-[var(--nx-border)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nx-border)] px-5 py-4"><h2 id="rules-heading" className="text-sm font-semibold text-[var(--nx-text)]">Auto-reply rules</h2><p className="text-xs text-[var(--nx-muted)]">{rulesLoaded ? `${visibleRules.length} of ${rules.length} rules` : "Rules unavailable"}{loadingRules ? " · Updating…" : ""}</p></div>
          {visibleRules.length ? <div role="region" aria-label="Automation rules table" tabIndex={0} className="relative overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]">
            <table className="w-full min-w-[70rem] border-collapse text-left text-sm">
              <caption className="sr-only">Saved automation rules. Performance counts recorded matches, not confirmed DM delivery. Scroll horizontally to inspect all columns.</caption>
              <thead className="bg-[var(--nx-surface-raised)] text-xs uppercase tracking-wide text-[var(--nx-muted)]"><tr>
                {['Rule / channel', 'Post scope', 'Trigger criteria', 'Actions configured', 'Performance', 'Status', 'Actions'].map(label => <th scope="col" key={label} className="whitespace-nowrap px-5 py-4 font-semibold">{label}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-[var(--nx-border)]">
                {visibleRules.map(rule => <tr key={rule.id} className="align-middle text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-raised)]">
                  <th scope="row" className="min-w-60 max-w-xs px-5 py-5 text-left font-semibold">
                    <div className="flex items-center gap-3"><span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--nx-border)] ${rule.platform === "FACEBOOK" ? "text-blue-600 dark:text-blue-300" : "text-fuchsia-700 dark:text-fuchsia-300"}`}>{rule.platform === "FACEBOOK" ? <Facebook size={21} aria-hidden="true" /> : <Instagram size={21} aria-hidden="true" />}</span><div className="min-w-0"><span className="block break-words leading-6">{rule.name}</span><span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">{rule.trigger === "DM" ? "Instagram DM" : `${platformLabel(rule.platform)} comment`}</span></div></div>
                  </th>
                  <td className="min-w-36 max-w-48 px-5 py-5 text-xs">{rule.trigger === "DM" ? <span className="text-[var(--nx-muted)]">Direct messages</span> : rule.postIds?.length ? <><span className="font-semibold">{rule.postIds.length} selected</span><ul aria-label={`Selected posts for ${rule.name}`} className="mt-2 space-y-1 text-[var(--nx-muted)]">{rule.postIds.slice(0, 2).map(id => <li key={id} className="break-all">Post: {id}</li>)}</ul>{rule.postIds.length > 2 && <span className="mt-1 block text-[var(--nx-muted)]">+{rule.postIds.length - 2} more · Open Edit to view</span>}</> : <><span className="font-semibold">All posts</span><span className="mt-1 block text-[var(--nx-muted)]">No post restriction</span></>}</td>
                  <td className="min-w-44 max-w-60 px-5 py-5">{rule.matchType === "AI_INTENT" ? <div><span className="inline-flex items-center gap-1.5 text-xs font-semibold text-violet-700 dark:text-violet-300"><Sparkles size={15} aria-hidden="true" />AI intent</span><span className="mt-2 block break-words text-xs text-[var(--nx-muted)]">{rule.intent || "Saved intent criteria"}</span></div> : rule.matchType === "ANY" ? <span className="text-xs text-[var(--nx-muted)]">Any message</span> : <><div className="flex flex-wrap gap-1.5">{rule.keywords.map((keyword, index) => <span key={`${index}:${keyword}`} className="max-w-full break-words rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-2 py-1 text-xs">{keyword}</span>)}</div><span className="mt-2 block text-xs text-[var(--nx-muted)]">{rule.matchType === "EXACT" ? "Exact keyword match" : "Contains a keyword"}</span></>}</td>
                  <td className="min-w-52 px-5 py-5" title={rule.responseText}>
                    <div className="mb-2 flex flex-wrap gap-1.5"><span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-2 py-1.5 text-xs font-medium">{rule.replyVia === "DM" ? <Send size={14} aria-hidden="true" /> : <MessageSquare size={14} aria-hidden="true" />}{rule.replyVia === "DM" ? "Private DM" : "Public reply"}</span>{rule.autoLike && <span title="Facebook auto-like" className="rounded-lg border border-[var(--nx-border)] p-1.5"><ThumbsUp size={14} aria-hidden="true" /><span className="sr-only">Facebook auto-like</span></span>}{rule.autoHide && <span title="Auto-hide" className="rounded-lg border border-[var(--nx-border)] p-1.5"><EyeOff size={14} aria-hidden="true" /><span className="sr-only">Auto-hide</span></span>}{rule.waNumberId && <span title="WhatsApp link" className="rounded-lg border border-[var(--nx-border)] p-1.5"><Link2 size={14} aria-hidden="true" /></span>}{rule.continuationType && rule.continuationType !== "NONE" && <span className="rounded-lg border border-[var(--nx-border)] p-1.5 text-[var(--ag-green-strong)]">{rule.continuationType === "AI_AGENT" ? <Bot size={14} aria-hidden="true" /> : <GitBranch size={14} aria-hidden="true" />}</span>}</div>
                    {rule.trigger === "COMMENT" && !!rule.publicReplyVariants?.length
                      ? <span className="block text-xs text-[var(--nx-muted)]">{rule.publicReplyVariants.length + 1} rotating public replies</span>
                      : rule.publicReply && <span className="block text-xs text-[var(--nx-muted)]">Public note</span>}
                    {rule.waNumberId && <span className="block text-xs text-[var(--nx-muted)]">WhatsApp link</span>}
                    {rule.continuationType && rule.continuationType !== "NONE" && <span className="block text-xs text-[var(--nx-muted)]">{rule.continuationType === "AI_AGENT" ? "AI bot" : "Visual chatbot"} after customer reply</span>}
                    {!canManageContinuation(rule.continuationType) && <span className="mt-1 block text-xs text-[var(--nx-muted)]">Chatbot management permission required to change this rule.</span>}
                    {rule.oncePerSender && <span className="mt-2 inline-flex items-center gap-1 rounded-md border border-[var(--nx-border)] px-2 py-1 text-xs text-[var(--ag-green-strong)]"><ShieldCheck size={13} aria-hidden="true" />Once per sender</span>}
                  </td>
                  <td className="min-w-36 px-5 py-5"><span className="text-lg font-semibold tabular-nums">{rule.trigger === "COMMENT" ? (rule.hitCount ?? 0).toLocaleString() : "—"}</span><span className="mt-1 block text-xs text-[var(--nx-muted)]">Recorded matches</span>
                    {rule.lastHitAt && <span className="mt-1 block whitespace-nowrap text-xs text-[var(--nx-muted)]">{formatRelativeTime(rule.lastHitAt)}</span>}
                  </td>
                  <td className="px-5 py-5"><button type="button" role="switch" aria-checked={rule.enabled} aria-label={`Enable ${rule.name}`} onClick={() => void toggleRule(rule)} disabled={busy || !canManageContinuation(rule.continuationType)} className="group inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:cursor-not-allowed disabled:opacity-50"><span className={`relative h-6 w-11 rounded-full border transition-colors ${rule.enabled ? "border-[var(--ag-green-strong)] bg-[var(--ag-green-strong)]" : "border-[var(--nx-border)] bg-[var(--nx-surface-raised)]"}`}><span className={`absolute top-0.5 h-[18px] w-[18px] rounded-full shadow-sm transition-transform motion-reduce:transition-none ${rule.enabled ? "translate-x-[1.25rem] bg-white dark:bg-[#13231b]" : "translate-x-0.5 bg-[var(--nx-muted)]"} left-0`} /></span><span className="sr-only">{rule.enabled ? "Enabled" : "Off"}</span></button></td>
                  <td className="px-5 py-5"><div className="flex gap-1.5">
                    <button type="button" className={`${button} min-h-11 min-w-11 !px-2 text-[var(--ag-green-strong)]`} disabled={busy} onClick={() => openEditor(rule)} aria-label={`Edit ${rule.name}`} title={`Edit ${rule.name}`}><Pencil size={16} aria-hidden="true" /></button>
                    <button type="button" className={`${button} nx-button-danger min-h-11 min-w-11 !px-2`} disabled={busy || !canManageContinuation(rule.continuationType)} onClick={() => void deleteRule(rule.id)} aria-label={`Delete ${rule.name}`} title={`Delete ${rule.name}`}><Trash2 size={16} aria-hidden="true" /></button>
                  </div></td>
                </tr>)}
              </tbody>
            </table>
          </div> : <p className="p-6 text-center text-sm text-[var(--nx-muted)]">
            {loadingRules ? "Loading rules…" : !rulesLoaded ? "Rules could not load. Try refreshing." : commentRules.length ? "No rules match these filters." : "No comment rules yet. Create a rule to reply to comments automatically."}
          </p>}
        </section>
        {legacyDmRules.length > 0 && <details className="nx-surface rounded-xl border border-[var(--nx-border)] p-4 sm:p-5">
          <summary className="cursor-pointer font-semibold text-[var(--nx-text)]">Saved legacy DM rules ({legacyDmRules.length})</summary>
          <section aria-label="Legacy DM rule records" className="mt-4 space-y-3">
            <p className="text-sm leading-6 text-[var(--nx-muted)]">These saved records no longer handle incoming DMs. They are kept for review; their old enabled flag does not activate a chatbot. Incoming DM conversations use the dedicated Instagram chatbot workspace.</p>
            {canManageDmChatbots ? <Link href="/instagram/chatbots" className={button}>Set up Instagram DM chatbots</Link> : <p className="text-sm text-[var(--nx-muted)]">Ask an administrator with chatbot access to configure Instagram DM replies.</p>}
            <ul className="space-y-3">{legacyDmRules.map(rule => <li key={rule.id} className="min-w-0 space-y-2 rounded-xl border border-[var(--nx-border)] p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words font-semibold text-[var(--nx-text)]">{rule.name}</h3><p className="mt-1 text-xs text-[var(--nx-muted)]">Legacy record · not an active DM automation</p></div><button type="button" className={`${button} nx-button-danger`} disabled={busy || !canManageContinuation(rule.continuationType)} onClick={() => void deleteRule(rule.id)} aria-label={`Delete legacy ${rule.name}`}>Delete record</button></div><dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-xs text-[var(--nx-muted)]">Saved keywords</dt><dd className="mt-1 break-words text-[var(--nx-text)]">{rule.keywords.join(", ") || "Any message"}</dd></div><div><dt className="text-xs text-[var(--nx-muted)]">Old saved flag</dt><dd className="mt-1 text-[var(--nx-muted)]">{rule.enabled ? "Enabled in the old record" : "Off in the old record"}</dd></div><div className="sm:col-span-2"><dt className="text-xs text-[var(--nx-muted)]">Saved response</dt><dd className="mt-1 whitespace-pre-wrap break-words text-[var(--nx-text)]">{rule.responseText}</dd></div></dl></li>)}</ul>
          </section>
        </details>}
      </>}

      {view === "editor" && <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(15rem,20rem)]">
          <form className="nx-surface min-w-0 rounded-xl border border-[var(--nx-border)] p-4 sm:p-5" onSubmit={event => { event.preventDefault(); void saveRule(); }}>
            <h2 className="mb-3 font-semibold text-[var(--nx-text)]">Trigger and reply</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              <input aria-label="Rule name" value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Rule name" maxLength={120}
                className={`${field} sm:col-span-2`} />
              <select aria-label="Rule trigger" value={rTrigger} onChange={(e) => {
                setRTrigger(e.target.value);
                if (e.target.value === "DM" && rMatch === "AI_INTENT") setRMatch("CONTAINS");
                clearPostResults();
              }}
                className={field}>
                {TRIGGERS.map(t => <option key={t} value={t}>On comment</option>)}
              </select>
              <select aria-label="Reply delivery" value={rReplyVia} onChange={(e) => setRReplyVia(e.target.value)}
                className={field}>
                {REPLY_VIA.map((t) => <option key={t} value={t}>{t === "DM" ? "Private DM" : "Public comment"}</option>)}
              </select>
              <select aria-label="Match type" value={rMatch} onChange={(e) => setRMatch(e.target.value)}
                className={field}>
                {MATCH_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                {rTrigger === "COMMENT" && <option value="AI_INTENT">AI intent</option>}
              </select>
              <input aria-label="Keywords" value={rKeywords} onChange={(e) => setRKeywords(e.target.value)}
                placeholder="Keywords (comma-separated)" disabled={rMatch === "ANY" || rMatch === "AI_INTENT"}
                className={`${field} disabled:opacity-60`} />
              {rTrigger === "COMMENT" && rMatch === "AI_INTENT" && (
                <label className="text-sm font-medium text-slate-800 sm:col-span-2">
                  Customer intent
                  <textarea value={rIntent} onChange={(e) => setRIntent(e.target.value)} maxLength={300} rows={2}
                    placeholder="For example, a customer asking for the price or availability of this product"
                    className={`${field} mt-1 block w-full font-normal`} />
                  <span className="mt-1 block text-xs font-normal text-slate-500">{rIntent.length}/300 characters. AI evaluates eligible incoming comments using the workspace&apos;s configured provider and usage limits. Keyword and catch-all rules run first.</span>
                </label>
              )}
              <textarea aria-label="Response message" value={rResponse} onChange={(e) => setRResponse(e.target.value)} placeholder="Response message ({{name}} = their first name)" maxLength={2000}
                rows={3} className={`${field} sm:col-span-2`} />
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
                    className={field}>
                    {!platforms.some(([value]) => value === rPlatform) && <option value={rPlatform} disabled>{platformLabel(rPlatform)} · unavailable</option>}
                    {platforms.map(([value, text]) => <option key={value} value={value}>Comments on {text}</option>)}
                  </select>
                  <select aria-label="Post scope" className={field} value={rPostScope} onChange={event => {
                    setRPostScope(event.target.value === "SELECTED" ? "SELECTED" : "ALL");
                    clearPostResults();
                  }}>
                    <option value="ALL">All posts</option><option value="SELECTED">Selected posts</option>
                  </select>
                  {rPostScope === "SELECTED" && <fieldset className="min-w-0 rounded-lg border border-[var(--nx-border)] p-3 sm:col-span-2">
                    <legend className="px-1 text-sm font-medium text-slate-800">Choose recent posts</legend>
                    <input aria-label="Selected post IDs" value={rPostIds} onChange={(e) => setRPostIds(e.target.value)} placeholder="Post IDs (comma-separated)" className={`${field} mb-2 w-full`} />
                    <div className="flex flex-wrap items-center gap-2">
                      {rPlatform === "ALL" && (
                        <select aria-label="Browse posts from" value={pickerPlatform} onChange={(e) => {
                          setPickerPlatform(e.target.value);
                          clearPostResults();
                        }} className={field}>
                          {instagramEnabled && <option value="INSTAGRAM">Instagram posts</option>}
                          {facebookEnabled && <option value="FACEBOOK">Facebook Page posts</option>}
                        </select>
                      )}
                      <button type="button" onClick={loadPosts} disabled={busy || postsLoading} className={button}>
                        {postsLoading ? "Loading posts…" : "Load recent posts"}
                      </button>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">Select up to 20 posts, or enter their IDs directly.</p>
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
                  </fieldset>}
                  <fieldset className="min-w-0 space-y-3 rounded-lg border border-[var(--nx-border)] p-3 sm:col-span-2" aria-describedby="comment-frequency-help">
                    <legend className="px-1 text-sm font-medium text-[var(--nx-text)]">Reply frequency</legend>
                    <label htmlFor="comment-once-per-sender" className="flex min-h-11 items-center gap-3 text-sm font-medium text-[var(--nx-text)]">
                      <input id="comment-once-per-sender" type="checkbox" checked={rOncePerSender} onChange={event => setROncePerSender(event.target.checked)} className="size-5 shrink-0 accent-emerald-700" />
                      Respond once per person for this rule
                    </label>
                    <p id="comment-frequency-help" className="text-xs leading-5 text-[var(--nx-muted)]">Applies separately to each connected Instagram account or Facebook Page. The first matched attempt is reserved, including failed or unconfirmed sends, so another comment cannot cause a duplicate reply. Earlier replies without this setting are not checked.</p>
                  </fieldset>
                  <fieldset className="min-w-0 space-y-3 rounded-lg border border-[var(--nx-border)] p-3 sm:col-span-2">
                    <legend className="px-1 text-sm font-medium text-[var(--nx-text)]">Public reply rotation</legend>
                    <p className="text-xs leading-5 text-[var(--nx-muted)]">
                      {rReplyVia === "DM" ? "Add a public note alongside the private DM." : "Your response message is the first public reply."}
                      {" "}Additional replies go out one at a time on successive matched comments.
                    </p>
                    {rReplyVia === "DM" && <label className="block text-sm font-medium text-[var(--nx-text)]">
                      Public note under the comment
                      <textarea value={rPublicReply} onChange={event => setRPublicReply(event.target.value)} maxLength={500} rows={2}
                        placeholder="Optional, e.g. Sent you a DM, {{name}}!"
                        className={`${field} mt-1 block w-full font-normal`} />
                    </label>}
                    {rPublicReplyVariants.map((variant, index) => (
                      <div className="flex flex-wrap items-end gap-2 sm:flex-nowrap" key={index}>
                        <label className="block min-w-0 flex-1 text-sm font-medium text-[var(--nx-text)]">
                          Public reply variant {index + 1}
                          <textarea value={variant} onChange={event => {
                            const value = event.target.value;
                            setRPublicReplyVariants(current => current.map((reply, position) => position === index ? value : reply));
                          }} maxLength={500} rows={2} className={`${field} mt-1 block w-full font-normal`} />
                        </label>
                        <button type="button" className={button} aria-label={`Remove public reply variant ${index + 1}`}
                          onClick={() => setRPublicReplyVariants(current => current.filter((_, position) => position !== index))}>Remove</button>
                      </div>
                    ))}
                    {rPublicReplyVariants.length < MAX_PUBLIC_REPLY_VARIANTS && <button type="button" className={button}
                      onClick={() => setRPublicReplyVariants(current => [...current, ""])}>Add public reply variant</button>}
                  </fieldset>
                  <CommentNativeOptions platform={rPlatform} delivery={rReplyVia} value={rNative} originalType={originalContinuationType}
                    onChange={setRNative} onValidationChange={setNativeValidation} disabled={busy} canManageAi={canManageAi} canPublishFlows={canPublishFlows}
                    aiEnabled={features?.aiAgents !== false} flowsEnabled={features?.flows !== false} whatsAppLink={continueOnWhatsApp}
                    instagramConnected={account ? account.connected : null} />
                  {rReplyVia === "DM" && (
                    <>
                      {(whatsappEnabled || continueOnWhatsApp) && <fieldset className="min-w-0 rounded-lg border border-[var(--nx-border)] p-3 sm:col-span-2">
                        <legend className="px-1 text-sm font-medium text-slate-800">Continue on WhatsApp</legend>
                        <label className="flex min-h-10 items-center gap-2 text-sm text-slate-800">
                          <input type="checkbox" checked={continueOnWhatsApp} disabled={rNative.continuationType !== "NONE"} onChange={(e) => {
                            setContinueOnWhatsApp(e.target.checked);
                            if (whatsappEnabled && e.target.checked && numbers === null) void loadNumbers();
                          }} /> Add a WhatsApp link to the private reply
                        </label>
                        <p className="mt-1 text-xs text-slate-500">The customer chooses whether to open WhatsApp and send the opening message.</p>
                        {rNative.continuationType !== "NONE" && <p className="mt-1 text-xs text-[var(--nx-muted)]">Remove native chatbot continuation before adding a WhatsApp link.</p>}
                        {!whatsappEnabled && <p className="mt-1 text-xs text-[var(--nx-muted)]">WhatsApp is unavailable. Remove the link before saving this rule.</p>}
                        {continueOnWhatsApp && whatsappEnabled && (
                          <div className="mt-3 space-y-3">
                            <label className="block text-sm font-medium text-slate-800">Destination WhatsApp number
                              <select value={waNumberId} onChange={(e) => setWaNumberId(e.target.value)} disabled={numbersLoading || numbersError !== null}
                                className={`${field} mt-1 block w-full font-normal`}>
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
                                className={`${field} mt-1 block w-full font-normal`} />
                              <span className="mt-1 block text-xs font-normal text-slate-500">{waText.length}/200 characters</span>
                            </label>
                          </div>
                        )}
                      </fieldset>}
                    </>
                  )}
                  <p className="text-xs text-slate-500 sm:col-span-2">
                    Each comment gets at most one public reply and one private DM. Facebook comments use the Page connected in Social. In your Meta app, subscribe Instagram to “comments” and the Page to “feed”.
                  </p>
                </>
              )}
            </div>
            <p className="mt-3 text-xs leading-5 text-[var(--nx-muted)]">This editor responds to public comments.{canManageDmChatbots ? <> For conversations started in DMs, use <Link href="/instagram/chatbots" className="underline">Instagram DM chatbots</Link>.</> : " Incoming DM chatbots require separate chatbot access."}</p>
            <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-[var(--nx-border)] pt-4">
              <button type="button" onClick={backToRules} disabled={busy} className={button}>Cancel</button>
              <button type="submit" disabled={busy || !canManageContinuation(originalContinuationType)} className={primaryButton}>{busy ? "Saving…" : "Save rule"}</button>
            </div>
          </form>
          <aside className="nx-surface min-w-0 self-start rounded-xl border border-[var(--nx-border)] p-4" aria-label="Reply preview">
            <h2 className="font-semibold text-[var(--nx-text)]">Reply preview</h2>
            <p className="my-2 text-xs text-[var(--nx-muted)]">{rReplyVia === "DM" ? "Private DM" : "Public comment"}</p>
            <p className="min-h-16 whitespace-pre-wrap break-words rounded-lg bg-[var(--nx-surface-raised)] p-3 text-sm text-[var(--nx-text)]">{rResponse.trim() || "Your response will appear here."}</p>
            {rTrigger === "COMMENT" && rReplyVia === "DM" && rPublicReply.trim() && <p className="mt-3 break-words text-sm text-[var(--nx-muted)]">Public note · {rPublicReply.trim()}</p>}
            {rTrigger === "COMMENT" && rPublicReplyVariants.some(variant => variant.trim()) && (
              <ol aria-label="Additional public replies" className="mt-3 list-decimal space-y-2 pl-5 text-sm text-[var(--nx-muted)]">
                {rPublicReplyVariants.map((variant, index) => variant.trim() && <li key={index} className="whitespace-pre-wrap break-words">{variant.trim()}</li>)}
              </ol>
            )}
            {rTrigger === "COMMENT" && rReplyVia === "DM" && continueOnWhatsApp && whatsappEnabled && <p className="mt-3 text-sm text-[var(--ag-green-strong)]">Includes a link to continue on WhatsApp</p>}
            {rTrigger === "COMMENT" && rNative.continuationType !== "NONE" && <p className="nx-status-info mt-3 rounded-lg border p-3 text-xs">{rNative.continuationType === "AI_AGENT" ? "AI bot" : "Visual chatbot"} continuation waits for the customer to reply to the private DM.</p>}
            {rTrigger === "COMMENT" && rOncePerSender && <p className="nx-status-info mt-3 rounded-lg border p-3 text-xs">First matched attempt only for each sender, rule and connected account.</p>}
          </aside>
      </div>}

      {view === "rules" && <div className="grid gap-4 lg:grid-cols-2">
        <section className="nx-surface min-w-0 rounded-xl border border-[var(--nx-border)] p-4">
          <h2 className="mb-2 font-medium text-slate-900">Test keyword rules</h2>
          <p id="keyword-test-help" className="mb-3 text-xs text-slate-500">Enter a sample message to preview a saved keyword or catch-all match without sending a message. This preview does not run AI intent, platform or post filters.</p>
          <select aria-label="Test trigger" value={testTrigger} onChange={(e) => {
            testRequest.current?.abort();
            setTestTrigger(e.target.value);
            setTestResult(null);
            setTesting(false);
          }}
            className={`${field} mb-2 w-full`}>
            {TRIGGERS.map(t => <option key={t} value={t}>Incoming comment</option>)}
          </select>
          <textarea value={testText} onChange={(e) => {
            testRequest.current?.abort();
            setTestText(e.target.value);
            setTestResult(null);
            setTesting(false);
          }} placeholder="Type a sample message…" maxLength={2000}
            rows={3} className={`${field} mb-2 w-full`} />
          <button onClick={runTest} disabled={testing || busy || !testText.trim()} aria-describedby="keyword-test-help"
            className={`${button} w-full`}>
            {testing ? "Testing…" : "Test keyword rules"}
          </button>
          {testResult && (
            <div role="status" className="mt-3 rounded-md bg-slate-50 p-3 text-xs text-slate-700">{testResult}</div>
          )}

        </section>
        <section className="nx-surface min-w-0 rounded-xl border border-[var(--nx-border)] p-4">
          <h2 className="mb-2 font-medium text-slate-900">Recent comment replies</h2>
          {replies === null ? (
            <p className="text-xs text-[var(--nx-muted)]">{loadingRules ? "Loading recent replies…" : "Recent replies could not load. Try refreshing."}</p>
          ) : replies.length === 0 ? (
            <p className="text-xs text-slate-500">None yet. Replies to comments show here with how they went.</p>
          ) : (
            <ul className="space-y-2">
              {replies.map((reply) => (
                <li key={reply.id} className="rounded-md bg-slate-50 p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800">{reply.platform === "FACEBOOK" ? "Facebook" : "Instagram"}</span>
                    <span className={`rounded-full px-2 py-0.5 font-semibold ${reply.status === "SENT" ? "bg-emerald-100 text-emerald-800" : reply.status === "FAILED" ? "bg-red-100 text-red-800" : "bg-slate-200 text-slate-700"}`}>
                      {reply.processingStatus === "UNKNOWN" ? "Needs review" : reply.status === "SENT" ? "Sent" : reply.status === "FAILED" ? "Failed" : reply.processingStatus === "PENDING" || reply.processingStatus === "PREPARING" ? "Queued" : reply.processingStatus === "RUNNING" ? "Processing" : "Sending"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-500">{rules.find((r) => r.id === reply.ruleId)?.name ?? "Rule removed"} · {formatRelativeTime(reply.createdAt)}</p>
                  {reply.error && <p className="mt-0.5 break-words text-red-700">{reply.error}</p>}
                  {!!reply.actionResults?.length && <ul className="mt-2 space-y-1" aria-label="Recorded comment actions">
                    {reply.actionResults.map((action, index) => <li key={`${action.kind}:${index}`} className={`min-w-0 rounded-md border p-2 ${action.status === "FAILED" || action.status === "UNKNOWN" ? "nx-status-danger" : "border-[var(--nx-border)] text-[var(--nx-text)]"}`}>
                      <span className="font-medium">{{ private: "Private DM", public: "Public reply", hide: "Hide", like: "Facebook like", continuation: "Chatbot readiness" }[action.kind] ?? "Comment action"}</span>
                      {" · "}{action.status === "CONFIRMED" ? "Confirmed" : action.status === "RUNNING" ? "Processing" : action.status === "UNKNOWN" ? "Needs review" : action.status === "SKIPPED" ? "Skipped" : "Failed"}
                      {action.error && <p className="mt-1 break-words">{action.error}</p>}
                    </li>)}
                  </ul>}
                  {reply.continuation && <p className="mt-2 text-[var(--nx-muted)]">{reply.continuation.status === "WAITING_REPLY" ? "Chatbot is waiting for the customer's private reply." : reply.continuation.status === "CLAIMED" ? "Customer reply received for the chatbot." : "Chatbot continuation needs review."}</p>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>}
      </div>
    </DashboardShell>
  );
}
