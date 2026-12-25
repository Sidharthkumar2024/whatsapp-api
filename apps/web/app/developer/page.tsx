"use client";

import { FormEvent, useEffect, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { ArrowUpRight, BookOpen, Webhook } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { API_BASE, api, ApiClientError } from "../../src/lib/api";
import { ApiExplorer, CopyButton } from "./ApiExplorer";
import { DEFAULT_API_KEY_RATE_LIMIT } from "@nexaflow/shared";
import { ApiUsageMeter } from "../../src/components/ApiUsageMeter";

interface WaNumber { id: string; label: string | null; displayPhoneNumber: string | null; isPrimary: boolean }
const numberName = (n: WaNumber) => `${n.label || n.displayPhoneNumber || "WhatsApp number"}${n.isPrimary ? " (main)" : ""}`;

interface ApiKeyItem {
  id: string;
  name: string;
  rateLimit: number;
  /** ADR-088: the only number this key sends from; null = any (main by default). */
  wabaNumberId?: string | null;
  readOnly?: boolean;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  user?: {
    name: string;
    email: string;
  };
}

interface CreatedApiKey extends ApiKeyItem {
  secret: string;
}

interface ApiRequestLog {
  id: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  ipAddress: string | null;
  createdAt: string;
}

interface ApiUsageSummary {
  totalLast7Days: number;
  byDay: Array<{ date: string; count: number; errors: number }>;
}

function formatDate(value: string | null): string {
  if (!value) return "Never";
  return new Date(value).toLocaleString();
}

const DEVELOPER_RESOURCES = [
  { href: "/api-docs", title: "API reference", description: "Browse endpoints, parameters and request examples.", icon: BookOpen },
  { href: "/docs#api", title: "Integration quickstart", description: "Authenticate and verify a key before sending.", icon: ArrowUpRight },
  { href: "/docs#channel-workflows", title: "Channel workflow guides", description: "SMS, email, Instagram and YouTube setup and public API scope.", icon: BookOpen },
  { href: "/docs#meta-connections", title: "Meta connection setup", description: "Home connection, customer Meta billing and separate publishing or messaging setup.", icon: BookOpen },
  { href: "/docs#youtube-authorization", title: "YouTube authorization", description: "Publishing, comment and live-chat consent, with External Testing limits.", icon: BookOpen },
  { href: "/webhooks", title: "Outgoing webhooks", description: "Subscribe to events and inspect deliveries.", icon: Webhook },
];

export default function DeveloperPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [items, setItems] = useState<ApiKeyItem[]>([]);
  const [name, setName] = useState("");
  const [rateLimit, setRateLimit] = useState(String(DEFAULT_API_KEY_RATE_LIMIT));
  const [numbers, setNumbers] = useState<WaNumber[]>([]);
  const [readOnly, setReadOnly] = useState(false);
  const [keyNumberId, setKeyNumberId] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [createError, setCreateError] = useState("");
  const [keyNotice, setKeyNotice] = useState("");
  const [createdSecret, setCreatedSecret] = useState<CreatedApiKey | null>(null);
  const [selectedKeyId, setSelectedKeyId] = useState<string | null>(null);
  const [logs, setLogs] = useState<ApiRequestLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState("");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [usage, setUsage] = useState<ApiUsageSummary | null>(null);

  async function refresh() {
    try {
      setErr(null);
      const data = await api.get<ApiKeyItem[]>("/api/v1/api-keys");
      setItems(data);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load API keys.");
    }
  }

  useEffect(() => {
    if (user) {
      void refresh();
      api
        .get<ApiUsageSummary>("/api/v1/api-keys/usage-summary")
        .then(setUsage)
        .catch(() => setUsage(null));
      api
        .get<WaNumber[]>("/api/v1/api-keys/numbers")
        .then(setNumbers)
        .catch(() => setNumbers([]));
    }
  }, [user]);

  useEffect(() => {
    setLogs([]);
    setLogsError("");
    if (!selectedKeyId) {
      setLogsLoading(false);
      return;
    }
    const controller = new AbortController();
    setLogsLoading(true);
    api
      .get<ApiRequestLog[]>(`/api/v1/api-keys/${selectedKeyId}/logs`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setLogs(result); })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLogsError(error instanceof ApiClientError ? error.message : "Unable to load API calls.");
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLogsLoading(false); });
    return () => controller.abort();
  }, [selectedKeyId]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || createdSecret) return;
    const keyName = name.trim();
    const limit = Number(rateLimit);
    const expiry = expiresAt ? new Date(expiresAt) : null;
    if (keyName.length < 2 || keyName.length > 80) {
      setCreateError("Enter a name between 2 and 80 characters.");
      return;
    }
    if (!Number.isInteger(limit) || limit < 60 || limit > 10000) {
      setCreateError("Choose a whole number from 60 to 10,000 for the rate limit.");
      return;
    }
    if (expiry && !(expiry.getTime() > Date.now())) {
      setCreateError("Choose an expiry date and time in the future.");
      return;
    }
    setBusy(true);
    setCreateError("");
    setKeyNotice("");
    try {
      const created = await api.post<CreatedApiKey>("/api/v1/api-keys", {
        name: keyName,
        rateLimit: limit,
        expiresAt: expiry?.toISOString() ?? null,
        wabaNumberId: keyNumberId || null,
        readOnly,
      });
      setCreatedSecret(created);
      setName("");
      setRateLimit(String(DEFAULT_API_KEY_RATE_LIMIT));
      setKeyNumberId("");
      setExpiresAt("");
      await refresh();
    } catch (e) {
      setCreateError(e instanceof ApiClientError ? e.message : "Unable to create API key.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(item: ApiKeyItem) {
    if (!window.confirm("Revoke this API key? Existing integrations using it will stop working.")) {
      return;
    }
    try {
      setErr(null);
      setKeyNotice("");
      await api.delete(`/api/v1/api-keys/${item.id}`);
      setItems((current) => current.filter((key) => key.id !== item.id));
      setSelectedKeyId((current) => current === item.id ? null : current);
      setCreatedSecret((current) => current?.id === item.id ? null : current);
      setKeyNotice(`Revoked ${item.name}.`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to revoke API key.");
    }
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  const now = Date.now();
  const activeKeys = items.filter((key) => !key.expiresAt || Date.parse(key.expiresAt) > now).length;
  const displayedLogs = errorsOnly ? logs.filter((log) => log.statusCode >= 400) : logs;
  const peakRequests = Math.max(1, ...(usage?.byDay.map((day) => day.count) ?? []));
  const selectedNumber = numbers.find((number) => number.id === keyNumberId);

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-medium text-[var(--ag-green-strong)]">Developer</p>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">API keys</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2 text-xs text-[var(--nx-muted)]">
            {activeKeys} active {activeKeys === 1 ? "key" : "keys"}
          </div>
          <a href="#api-explorer-heading" className="nx-workspace-button min-h-10">Explore API</a>
        </div>
      </div>

      <nav aria-label="Developer resources" className="mb-5 grid gap-3 md:grid-cols-3">
        {DEVELOPER_RESOURCES.map(({ href, title, description, icon: Icon }) => (
          <Link key={href} href={href} className="flex min-w-0 items-start gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 hover:border-[var(--nx-border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0b8560]">
            <Icon aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-[var(--ag-green-strong)]" />
            <div>
              <p className="text-sm font-semibold text-[var(--nx-text)]">{title}</p>
              <p className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">{description}</p>
            </div>
          </Link>
        ))}
      </nav>

      {err && (
        <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {err}
        </div>
      )}
      {keyNotice && <p role="status" className="mb-4 text-sm text-[var(--nx-text)]">{keyNotice}</p>}

      <div className="grid grid-cols-1 items-start gap-6 min-[1440px]:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <form
          onSubmit={submit}
          aria-labelledby="developer-create-key"
          className="h-fit min-w-0 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm sm:p-6"
        >
          <h2 id="developer-create-key" className="text-lg font-semibold text-[var(--nx-text)]">Create key</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Issue a separate key for each integration.</p>
          <div className="grid gap-x-4 sm:grid-cols-2 min-[1440px]:grid-cols-1">
          <label className="mt-4 block text-sm font-medium text-[var(--nx-text)]">
            Key name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Order sync"
              minLength={2}
              maxLength={80}
              required
              className="nx-workspace-field mt-1.5 min-h-10 w-full"
            />
          </label>
          <label className="mt-4 block text-sm font-medium text-[var(--nx-text)]">
            Rate limit / minute
            <input
              type="number"
              value={rateLimit}
              onChange={(e) => setRateLimit(e.target.value)}
              min={60}
              max={10000}
              required
              className="nx-workspace-field mt-1.5 min-h-10 w-full"
            />
          </label>
          <label className="mt-4 block text-sm font-medium text-[var(--nx-text)]">
            Access
            <select value={readOnly ? "read" : "write"} onChange={(e) => setReadOnly(e.target.value === "read")} className="nx-workspace-field nx-workspace-select mt-1.5 min-h-10 w-full">
              <option value="write">Read and send</option>
              <option value="read">Read only</option>
            </select>
          </label>
          <label className="mt-4 block text-sm font-medium text-[var(--nx-text)]">
            WhatsApp number scope
            <select
              value={keyNumberId}
              onChange={(e) => setKeyNumberId(e.target.value)}
              aria-describedby="developer-number-scope"
              className="nx-workspace-field nx-workspace-select mt-1.5 min-h-10 w-full"
            >
              <option value="">Any connected number</option>
              {numbers.map((n) => <option key={n.id} value={n.id}>{numberName(n)}</option>)}
            </select>
          </label>
          </div>
          <p id="developer-number-scope" className="mt-2 rounded-xl bg-[var(--nx-surface-raised)] p-3 text-xs leading-relaxed text-[var(--nx-muted)]">
            {readOnly ? "A read-only key can't send messages or change anything. " : ""}{selectedNumber ? `${readOnly ? "Can read chats" : "Can send messages and read chats"} for ${numberName(selectedNumber)} only. ` : readOnly ? "Can read all connected numbers. " : "Can access all connected numbers. Sends use the main number unless the request names another. "}
            This scope limits WhatsApp messaging and chats. CRM access is workspace-wide.
          </p>
          <label className="mt-4 block text-sm font-medium text-[var(--nx-text)]">
            Expiry (optional)
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              aria-describedby="developer-key-expiry"
              className="nx-workspace-field mt-1.5 min-h-10 w-full"
            />
          </label>
          <p id="developer-key-expiry" className="mt-1.5 text-xs text-[var(--nx-muted)]">Your local time. Leave blank for no expiry.</p>
          {createError && <p role="alert" className="mt-3 text-sm text-red-600">{createError}</p>}
          <button
            type="submit"
            disabled={busy || Boolean(createdSecret)}
            className="nx-workspace-button nx-workspace-button-primary mt-5 min-h-10 w-full font-semibold sm:w-auto sm:px-6 min-[1440px]:w-full"
          >
            {busy ? "Creating..." : "Create API key"}
          </button>
          {createdSecret && <div className="mt-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
            <p role="status" className="text-sm font-semibold text-[var(--nx-text)]">New key created: {createdSecret.name}</p>
            <p className="mt-1 text-xs text-[var(--nx-muted)]">Save the secret now. It is shown once.</p>
            <code className="mt-3 block select-all break-all rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 text-xs text-[var(--nx-text)]">{createdSecret.secret}</code>
            <div className="mt-3 flex flex-wrap gap-2">
              <CopyButton value={createdSecret.secret} label="Copy new key" />
              <button type="button" className="nx-workspace-button min-h-10" onClick={() => setCreatedSecret(null)}>Dismiss</button>
            </div>
          </div>}
        </form>

        <section aria-labelledby="developer-saved-keys" className="min-w-0 overflow-hidden rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-sm">
          <h2 id="developer-saved-keys" className="border-b border-[var(--nx-border)] px-4 py-3 text-base font-semibold text-[var(--nx-text)]">Saved keys</h2>
          {items.length === 0 ? (
            <div className="p-8 text-center">
              <h2 className="text-base font-semibold text-[var(--nx-text)]">
                No API keys yet
              </h2>
              <p className="mt-1 text-sm text-[var(--nx-muted)]">
                Create the first key for this tenant.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Saved API key details">
              <table className="min-w-full divide-y divide-[var(--nx-border)] text-sm">
                <thead className="bg-[var(--nx-surface-raised)] text-left text-xs uppercase tracking-wide text-[var(--nx-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Name</th>
                    <th className="px-4 py-3 font-semibold">Rate</th>
                    <th className="px-4 py-3 font-semibold">Sends from</th>
                    <th className="px-4 py-3 font-semibold">Key activity</th>
                    <th className="px-4 py-3 font-semibold">Status / expiry</th>
                    <th className="sticky right-0 border-l border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-3 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--nx-border)]">
                  {items.map((item) => (
                    <tr key={item.id} className="align-top">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[var(--nx-text)]">{item.name}</div>
                        {item.readOnly && <div className="mt-1 text-xs text-[var(--nx-muted)]">Read only</div>}
                        {item.user && (
                          <div className="mt-1 text-xs text-[var(--nx-muted)]">
                            {item.user.name} - {item.user.email}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[var(--nx-text)]">
                        {item.rateLimit.toLocaleString()}/min
                      </td>
                      <td className="px-4 py-3 text-[var(--nx-text)]">
                        {item.wabaNumberId
                          ? (() => { const n = numbers.find((x) => x.id === item.wabaNumberId); return n ? numberName(n) : "A removed number (key can't send)"; })()
                          : "Any number"}
                      </td>
                      <td className="px-4 py-3 text-[var(--nx-muted)]">
                        <span className="block text-xs">Created {formatDate(item.createdAt)}</span>
                        <span className="mt-1 block text-xs">Last used {item.lastUsedAt ? formatDate(item.lastUsedAt) : "—"}</span>
                      </td>
                      <td className="px-4 py-3 text-[var(--nx-muted)]">
                        <span className="block font-semibold text-[var(--nx-text)]">
                          {item.expiresAt && Date.parse(item.expiresAt) <= now ? "Expired" : "Active"}
                        </span>
                        {item.expiresAt ? formatDate(item.expiresAt) : "No expiry"}
                      </td>
                      <td className="sticky right-0 border-l border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-3 text-right">
                        <div className="flex flex-col items-stretch gap-1.5">
                          <button type="button" aria-controls="developer-recent-api-calls" onClick={() => { setSelectedKeyId(item.id); setErrorsOnly(false); }} className="nx-workspace-button min-h-9 text-xs">Logs</button>
                          <button type="button" onClick={() => void revoke(item)} className="min-h-9 rounded-xl border border-red-200 px-3 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-400/40 dark:text-red-300 dark:hover:bg-red-950">Revoke</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section id="developer-recent-api-calls" className="mt-6 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--nx-border)] px-4 py-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--nx-text)]">Recent API calls</h2>
            <p className="text-xs text-[var(--nx-muted)]">
              {selectedKeyId
                ? items.find((item) => item.id === selectedKeyId)?.name ?? "Selected key"
                : "Select a key to inspect usage."}
            </p>
          </div>
          {selectedKeyId && (
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Filter API calls" value={errorsOnly ? "errors" : "all"} onChange={(event) => setErrorsOnly(event.target.value === "errors")} className="nx-workspace-field nx-workspace-select min-h-10">
                <option value="all">All statuses</option>
                <option value="errors">Errors only (4xx and 5xx)</option>
              </select>
              <button type="button" onClick={() => setSelectedKeyId(null)} className="nx-workspace-button min-h-10">Clear</button>
            </div>
          )}
        </div>
        {!selectedKeyId ? (
          <div className="p-6 text-sm text-[var(--nx-muted)]">No API key selected.</div>
        ) : logsLoading ? (
          <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">Loading API calls…</p>
        ) : logsError ? (
          <p role="alert" className="p-6 text-sm text-[var(--nx-muted)]">{logsError}</p>
        ) : displayedLogs.length === 0 ? (
          <div className="p-6 text-sm text-[var(--nx-muted)]">
            {logs.length ? "No errors in the recent calls for this key." : "No calls logged for this key yet."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-[var(--nx-surface-raised)] text-left text-xs uppercase tracking-wide text-[var(--nx-muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Time</th>
                  <th className="px-4 py-3 font-semibold">Request</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Latency</th>
                  <th className="px-4 py-3 font-semibold">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--nx-border)]">
                {displayedLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-3 text-[var(--nx-muted)]">
                      {formatDate(log.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-[var(--nx-text)]">
                        {log.method}
                      </span>{" "}
                      <span className="font-mono text-xs text-[var(--nx-muted)]">
                          {log.path.split("?", 1)[0]}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-semibold ${
                          log.statusCode >= 500
                            ? "bg-red-50 text-red-700"
                            : log.statusCode >= 400
                              ? "bg-amber-50 text-amber-700"
                              : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {log.statusCode}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[var(--nx-muted)]">
                      {log.durationMs}ms
                    </td>
                    <td className="px-4 py-3 text-[var(--nx-muted)]">
                      {log.ipAddress ?? "unknown"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <div className="mt-6">
        <ApiUsageMeter />
        {usage && (
          <div className="mb-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-sm shadow-sm sm:p-6">
            <h2 className="text-lg font-semibold text-[var(--nx-text)]">API usage (7 days)</h2>
            <p className="mt-1 text-xs text-[var(--nx-muted)]">
              {usage.totalLast7Days} requests across all keys · {usage.byDay.reduce((sum, day) => sum + day.errors, 0)} errors
            </p>
            <div className="mt-3 flex items-end gap-1 h-24">
              {usage.byDay.map((d) => {
                return (
                  <div key={d.date} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1" title={`${d.date} · ${d.count} requests · ${d.errors} errors`}>
                    <div className="flex w-full max-w-12 flex-1 items-end" aria-hidden="true">
                      <div className="w-full rounded-t bg-emerald-500" style={{ height: `${(d.count / peakRequests) * 100}%` }} />
                    </div>
                    <span className="text-[10px] text-[var(--nx-muted)]">
                      {d.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <ApiExplorer key={user.id} />

        <div className="mb-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-sm shadow-sm sm:p-6">
          <h2 className="text-lg font-semibold text-[var(--nx-text)]">Incoming automation webhook</h2>
          <div className="mt-2 min-w-0 overflow-x-auto rounded-md bg-slate-950 p-3 font-mono text-xs text-white">
            <code className="break-all">POST {API_BASE}/api/public/v1/flows/webhook</code>
          </div>
          <p className="mt-2 text-xs text-[var(--nx-muted)]">
            Use an API key set to Any number. Send a stable <code>eventId</code>, an existing <code>contactId</code>, and either <code>triggerName</code> or <code>flowId</code>.
            A first acceptance returns <code>202</code>. A replay returns <code>200</code> with the original run ID.
          </p>
          <Link href="/docs#incoming-webhook" className="mt-3 nx-workspace-button min-h-10 max-w-full whitespace-normal text-center">
            Incoming webhook setup and response guide
          </Link>
        </div>

      </div>
    </DashboardShell>
  );
}
