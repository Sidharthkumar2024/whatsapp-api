"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, Check, Copy } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { ApiClientError, api } from "../../src/lib/api";

interface AiApp { id: string; appName: string; scopes: string[]; createdAt: string; lastUsedAt: string | null }
interface AiAppsData { address: string; connections: AiApp[]; sentToday: number; dailyLimit: number }

const when = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const EXAMPLES = ["How did my last three campaigns do?", "Which chatbot failed most this week?", "Find contacts tagged VIP and prepare the festive offer for Asha."];

export default function AiAppsPage() {
  const { user, features, loading, signOut } = useAuth({ roles: ["BUSINESS_ADMIN"] });
  const [data, setData] = useState<AiAppsData | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try { setData(await api.get<AiAppsData>("/api/v1/ai-apps")); }
    catch (err) { setError(err instanceof ApiClientError ? err.message : "Could not load AI apps."); }
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  async function copy() {
    try { await navigator.clipboard.writeText(data!.address); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch { setError("Could not copy. Select the address and copy it yourself."); }
  }
  async function disconnect(id: string) {
    setBusy(true);
    try { await api.delete(`/api/v1/ai-apps/${id}`); setConfirming(null); await load(); }
    catch (err) { setError(err instanceof ApiClientError ? err.message : "Could not disconnect the app."); }
    finally { setBusy(false); }
  }

  if (loading || !user) return null;
  const card = "rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5";
  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">AI apps</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">Connect Claude, ChatGPT or another AI app and ask about your campaigns, contacts and chatbots in plain words.</p>
      </div>
      {error && <div role="alert" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}<button type="button" onClick={() => void load()} className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">Try again</button></div>}
      {!data && !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading AI apps…</p>}
      {data && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section className={card} aria-labelledby="connect-heading">
            <h2 id="connect-heading" className="text-base font-semibold text-[var(--nx-text)]">Connect an app</h2>
            <label className="mt-4 block text-sm font-medium text-[var(--nx-text)]" htmlFor="mcp-address">Your connector address</label>
            <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
              <input id="mcp-address" readOnly value={data.address} onFocus={(event) => event.target.select()} className="nx-workspace-field min-h-10 min-w-0 flex-1 rounded-xl font-mono text-sm" />
              <button type="button" onClick={() => void copy()} className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4">{copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{copied ? "Copied" : "Copy address"}</button>
            </div>
            <ol className="mt-5 list-decimal space-y-2 pl-5 text-sm leading-6 text-[var(--nx-text)]">
              <li><strong>Claude:</strong> open Settings, then Connectors, and add a custom connector with this address.</li>
              <li><strong>ChatGPT:</strong> open Settings, then the apps or connectors section, and add the same address. Some plans need developer mode.</li>
              <li>Sign in here when asked, choose what the app may do and approve it.</li>
            </ol>
            <h3 className="mt-6 text-sm font-semibold text-[var(--nx-text)]">Things to ask</h3>
            <ul className="mt-2 space-y-1.5 text-sm text-[var(--nx-muted)]">{EXAMPLES.map((line) => <li key={line}>“{line}”</li>)}</ul>
          </section>
          <section className={card} aria-labelledby="rules-heading">
            <h2 id="rules-heading" className="text-base font-semibold text-[var(--nx-text)]">What an app can and can&apos;t do</h2>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-[var(--nx-text)]">
              <li>It can see counts, campaign results, chatbots, templates and contact names.</li>
              <li>It never sees chats, email addresses or full phone numbers.</li>
              <li>It can send only approved templates, one person at a time, and only if you allow it.</li>
            </ul>
            <p className="mt-4 text-sm text-[var(--nx-muted)]">Sent by AI apps today: <strong className="text-[var(--nx-text)]">{data.sentToday} of {data.dailyLimit}</strong></p>
          </section>
          <section className={`${card} lg:col-span-2`} aria-labelledby="connected-heading">
            <h2 id="connected-heading" className="text-base font-semibold text-[var(--nx-text)]">Connected apps</h2>
            {data.connections.length === 0 ? <p className="mt-3 text-sm text-[var(--nx-muted)]">No AI app is connected yet.</p> : (
              <ul className="mt-2 divide-y divide-[var(--nx-border)]">
                {data.connections.map((app) => (
                  <li key={app.id} className="flex flex-wrap items-center gap-3 py-3">
                    <Bot size={20} aria-hidden="true" className="shrink-0 text-[var(--nx-muted)]" />
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold text-[var(--nx-text)]">{app.appName}</p>
                      <p className="text-xs text-[var(--nx-muted)]">{app.scopes.includes("send") ? "Can read and send" : "Can only read"} · connected {when(app.createdAt)} · {app.lastUsedAt ? `last used ${when(app.lastUsedAt)}` : "not used yet"}</p>
                    </div>
                    {confirming === app.id ? (
                      <div className="flex gap-2">
                        <button type="button" disabled={busy} onClick={() => void disconnect(app.id)} className="nx-workspace-button nx-action-danger min-h-8 rounded-lg px-3 text-xs">Yes, disconnect</button>
                        <button type="button" disabled={busy} onClick={() => setConfirming(null)} className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">Keep it</button>
                      </div>
                    ) : <button type="button" onClick={() => setConfirming(app.id)} aria-label={`Disconnect ${app.appName}`} className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs">Disconnect</button>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </DashboardShell>
  );
}
