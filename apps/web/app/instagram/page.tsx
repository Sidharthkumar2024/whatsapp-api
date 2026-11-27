"use client";

// Instagram automation — connect an IG account and manage keyword auto-replies
// (DM bot, comment replies, comment→DM). Includes a live rule tester.
// Comment to DM (ADR-095): comment rules can cover Instagram and/or the
// Facebook Page connected in Social, limit to posts, add a public note, and
// show how often they fired plus recent replies.

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { formatRelativeTime } from "../../src/lib/utils";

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

const PLATFORMS: Array<[string, string]> = [["INSTAGRAM", "Instagram"], ["FACEBOOK", "Facebook Page"], ["ALL", "Instagram and Facebook"]];
const platformLabel = (value?: string) => PLATFORMS.find(([key]) => key === value)?.[1] ?? "Instagram";

const TRIGGERS = ["DM", "COMMENT"];
const REPLY_VIA = ["DM", "COMMENT"];
const MATCH_TYPES = ["CONTAINS", "EXACT", "ANY"];

export default function InstagramPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [account, setAccount] = useState<Account | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // account fields
  const [username, setUsername] = useState("");
  const [igUserId, setIgUserId] = useState("");
  const [pageId, setPageId] = useState("");
  const [accessToken, setAccessToken] = useState("");

  // new rule
  const [rName, setRName] = useState("");
  const [rTrigger, setRTrigger] = useState("DM");
  const [rReplyVia, setRReplyVia] = useState("DM");
  const [rMatch, setRMatch] = useState("CONTAINS");
  const [rKeywords, setRKeywords] = useState("");
  const [rResponse, setRResponse] = useState("");
  const [rPlatform, setRPlatform] = useState("INSTAGRAM");
  const [rPublicReply, setRPublicReply] = useState("");
  const [rPostIds, setRPostIds] = useState("");
  const [replies, setReplies] = useState<CommentReply[]>([]);

  // tester
  const [testText, setTestText] = useState("");
  const [testTrigger, setTestTrigger] = useState("DM");
  const [testResult, setTestResult] = useState<string | null>(null);

  async function refresh() {
    try {
      setErr(null);
      const [a, r, log] = await Promise.all([
        api.get<Account>("/api/v1/instagram/account"),
        api.get<Rule[]>("/api/v1/instagram/rules"),
        api.get<CommentReply[]>("/api/v1/instagram/comment-replies?limit=10").catch(() => [] as CommentReply[]),
      ]);
      setReplies(log);
      setAccount(a);
      setUsername(a.username ?? "");
      setIgUserId(a.igUserId ?? "");
      setPageId(a.pageId ?? "");
      setRules(r);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load Instagram settings.");
    }
  }
  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  async function saveAccount() {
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
      });
      setAccessToken("");
      setOk("Instagram account connected.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save account.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    if (!confirm("Disconnect this Instagram account?")) return;
    try {
      await api.post("/api/v1/instagram/account/disconnect", {});
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to disconnect.");
    }
  }

  async function addRule() {
    if (!rName.trim() || !rResponse.trim()) {
      setErr("Rule name and response are required.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/instagram/rules", {
        name: rName.trim(),
        trigger: rTrigger,
        replyVia: rReplyVia,
        matchType: rMatch,
        keywords: rKeywords.split(",").map((k) => k.trim()).filter(Boolean),
        responseText: rResponse.trim(),
        ...(rTrigger === "COMMENT" ? {
          platform: rPlatform,
          publicReply: rReplyVia === "DM" && rPublicReply.trim() ? rPublicReply.trim() : null,
          postIds: rPostIds.split(/[\s,]+/).map((id) => id.trim()).filter(Boolean),
        } : {}),
      });
      setRName("");
      setRKeywords("");
      setRResponse("");
      setRPublicReply("");
      setRPostIds("");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to add rule.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleRule(rule: Rule) {
    try {
      await api.patch(`/api/v1/instagram/rules/${rule.id}`, { enabled: !rule.enabled });
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update rule.");
    }
  }

  async function deleteRule(id: string) {
    if (!confirm("Delete this rule?")) return;
    try {
      await api.delete(`/api/v1/instagram/rules/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete rule.");
    }
  }

  async function runTest() {
    setTestResult(null);
    try {
      const res = await api.post<{ matched: Rule | null }>("/api/v1/instagram/rules/test", {
        text: testText,
        trigger: testTrigger,
      });
      setTestResult(
        res.matched ? `→ "${res.matched.name}": ${res.matched.responseText}` : "No rule matched.",
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Test failed.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">Instagram and Facebook automation</h1>
        <p className="text-sm text-slate-500">
          Auto-reply to Instagram DMs, and turn comments on Instagram or your Facebook Page into a private DM (comment to DM).
        </p>
      </header>

      {err && <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}
      {ok && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{ok}</div>
      )}

      {/* account */}
      <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-medium text-slate-900">Account</h2>
          <span
            className={`rounded-full px-2 py-0.5 text-xs ${
              account?.connected ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"
            }`}
          >
            {account?.connected ? `Connected${account.username ? ` · @${account.username}` : ""}` : "Not connected"}
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="IG username"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
          <input value={igUserId} onChange={(e) => setIgUserId(e.target.value)} placeholder="IG user ID"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
          <input value={pageId} onChange={(e) => setPageId(e.target.value)} placeholder="Facebook Page ID"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
          <input value={accessToken} onChange={(e) => setAccessToken(e.target.value)}
            placeholder={account?.hasAccessToken ? "Access token (saved — leave blank to keep)" : "Access token"}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <button onClick={saveAccount} disabled={busy}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60">
            {account?.connected ? "Save" : "Connect"}
          </button>
          {account?.connected && (
            <button onClick={disconnect} className="text-sm text-red-600 hover:underline">Disconnect</button>
          )}
        </div>
      </div>

      {/* rules */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr),320px]">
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
                    {rule.matchType === "ANY" ? "any message" : `${rule.matchType.toLowerCase()}: ${rule.keywords.join(", ")}`}
                    {rule.trigger === "COMMENT" && (rule.postIds?.length ? ` · ${rule.postIds.length} post${rule.postIds.length === 1 ? "" : "s"}` : " · all posts")}
                  </p>
                  <p className="mt-1 truncate text-sm text-slate-600">{rule.responseText}</p>
                  {rule.trigger === "COMMENT" && rule.publicReply && <p className="truncate text-xs text-slate-500">Public note: {rule.publicReply}</p>}
                  {rule.trigger === "COMMENT" && (
                    <p className="mt-1 text-xs font-medium text-slate-500">
                      {rule.hitCount ? `Fired ${rule.hitCount.toLocaleString()} ${rule.hitCount === 1 ? "time" : "times"}${rule.lastHitAt ? ` · last ${formatRelativeTime(rule.lastHitAt)}` : ""}` : "Not fired yet"}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2 text-xs">
                  <button onClick={() => toggleRule(rule)}
                    className={rule.enabled ? "text-emerald-700 hover:underline" : "text-slate-400 hover:underline"}>
                    {rule.enabled ? "On" : "Off"}
                  </button>
                  <button onClick={() => deleteRule(rule.id)} className="text-red-600 hover:underline">Delete</button>
                </div>
              </div>
            ))}
            {rules.length === 0 && <div className="p-8 text-center text-sm text-slate-400">No rules yet.</div>}
          </div>

          {/* new rule */}
          <div className="border-t border-slate-200 p-4">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">New rule</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <input value={rName} onChange={(e) => setRName(e.target.value)} placeholder="Rule name"
                className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2" />
              <select value={rTrigger} onChange={(e) => setRTrigger(e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-2 text-sm">
                {TRIGGERS.map((t) => <option key={t} value={t}>On {t === "DM" ? "DM" : "comment"}</option>)}
              </select>
              <select value={rReplyVia} onChange={(e) => setRReplyVia(e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-2 text-sm">
                {REPLY_VIA.map((t) => <option key={t} value={t}>Reply via {t}</option>)}
              </select>
              <select value={rMatch} onChange={(e) => setRMatch(e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-2 text-sm">
                {MATCH_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <input value={rKeywords} onChange={(e) => setRKeywords(e.target.value)}
                placeholder="Keywords (comma-separated)" disabled={rMatch === "ANY"}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50" />
              <textarea value={rResponse} onChange={(e) => setRResponse(e.target.value)} placeholder="Response message ({{name}} = their first name)"
                rows={2} className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2" />
              {rTrigger === "COMMENT" && (
                <>
                  <select aria-label="Comments on" value={rPlatform} onChange={(e) => setRPlatform(e.target.value)}
                    className="rounded-md border border-slate-300 px-2 py-2 text-sm">
                    {PLATFORMS.map(([value, text]) => <option key={value} value={value}>Comments on {text}</option>)}
                  </select>
                  <input value={rPostIds} onChange={(e) => setRPostIds(e.target.value)} placeholder="Only these post IDs (optional, comma-separated)"
                    className="rounded-md border border-slate-300 px-3 py-2 text-sm" />
                  {rReplyVia === "DM" && (
                    <input value={rPublicReply} onChange={(e) => setRPublicReply(e.target.value)} maxLength={500}
                      placeholder="Public note under the comment (optional), e.g. Sent you a DM, {{name}}!"
                      className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2" />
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
          <h2 className="mb-2 font-medium text-slate-900">Test a message</h2>
          <p className="mb-3 text-xs text-slate-500">See which rule would fire.</p>
          <select value={testTrigger} onChange={(e) => setTestTrigger(e.target.value)}
            className="mb-2 w-full rounded-md border border-slate-300 px-2 py-2 text-sm">
            {TRIGGERS.map((t) => <option key={t} value={t}>Incoming {t === "DM" ? "DM" : "comment"}</option>)}
          </select>
          <textarea value={testText} onChange={(e) => setTestText(e.target.value)} placeholder="Type a sample message…"
            rows={3} className="mb-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
          <button onClick={runTest}
            className="w-full rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Test
          </button>
          {testResult && (
            <div className="mt-3 rounded-md bg-slate-50 p-3 text-xs text-slate-700">{testResult}</div>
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
