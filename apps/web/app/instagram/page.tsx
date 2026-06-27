"use client";

// Instagram automation — connect an IG account and manage keyword auto-replies
// (DM bot, comment replies, comment→DM). Includes a live rule tester.

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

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
}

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

  // tester
  const [testText, setTestText] = useState("");
  const [testTrigger, setTestTrigger] = useState("DM");
  const [testResult, setTestResult] = useState<string | null>(null);

  async function refresh() {
    try {
      setErr(null);
      const [a, r] = await Promise.all([
        api.get<Account>("/api/v1/instagram/account"),
        api.get<Rule[]>("/api/v1/instagram/rules"),
      ]);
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
      });
      setRName("");
      setRKeywords("");
      setRResponse("");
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
        <h1 className="text-2xl font-semibold text-slate-950">Instagram Automation</h1>
        <p className="text-sm text-slate-500">
          Connect Instagram and auto-reply to DMs and comments with keyword rules.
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
                    On {rule.trigger === "DM" ? "DM" : "comment"} → reply via {rule.replyVia} ·{" "}
                    {rule.matchType === "ANY" ? "any message" : `${rule.matchType.toLowerCase()}: ${rule.keywords.join(", ")}`}
                  </p>
                  <p className="mt-1 truncate text-sm text-slate-600">{rule.responseText}</p>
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
              <textarea value={rResponse} onChange={(e) => setRResponse(e.target.value)} placeholder="Response message"
                rows={2} className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2" />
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
        </div>
      </div>
    </DashboardShell>
  );
}
