"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";

type TopicStatus = "READY" | "MISSING" | "MISSING_SCOPE" | "UNVERIFIED" | "CREATED" | "ERROR" | "THROTTLED" | "SKIPPED";
interface WebhookReadiness {
  integrationId: string; shopDomain: string | null; connected: boolean; callbackUrl: string | null; canSetup: boolean; checkedAt: string;
  state: "READY" | "ACTION_REQUIRED" | "PARTIAL" | "UNAVAILABLE";
  issues: Array<{ code: string; message: string }>;
  topics: Array<{ topic: string; status: TopicStatus; message?: string; subscriptionId?: string }>;
  grantedScopes: string[];
}

const button = "nx-workspace-button min-h-11 px-4";
const topicLabels: Record<TopicStatus, string> = {
  READY: "Registered", CREATED: "Created", MISSING: "Not registered", MISSING_SCOPE: "Permission needed",
  UNVERIFIED: "Not verified", ERROR: "Setup failed", THROTTLED: "Try again later", SKIPPED: "Not available",
};
const stateLabels: Record<WebhookReadiness["state"], string> = {
  READY: "Supported webhooks are registered", ACTION_REQUIRED: "Webhook setup needs attention",
  PARTIAL: "Some webhook topics still need attention", UNAVAILABLE: "Webhook setup is unavailable",
};

function httpsUrl(value: string | null) {
  if (!value) return null;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password ? url.href : null; }
  catch { return null; }
}

export function ShopifyWebhookSetup({ integrationId, connected, onSessionChanged }: {
  integrationId: string; connected: boolean; onSessionChanged: () => void;
}) {
  const [data, setData] = useState<WebhookReadiness | null>(null);
  const [loading, setLoading] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copyNotice, setCopyNotice] = useState<string | null>(null);
  const [lastSetup, setLastSetup] = useState(false);
  const request = useRef<AbortController | null>(null);
  const writePending = useRef(false);
  const path = `/api/v1/integrations/${encodeURIComponent(integrationId)}/shopify/webhooks`;

  const run = useCallback(async (setup: boolean) => {
    if (!connected || writePending.current) return;
    if (setup) writePending.current = true;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const session = captureBrowserSession();
    setError(null); setCopyNotice(null);
    if (setup) setSettingUp(true);
    else setLoading(true);
    try {
      const value = setup
        ? await api.post<WebhookReadiness>(`${path}/setup`, {}, { signal: controller.signal })
        : await api.get<WebhookReadiness>(path, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!browserSessionIsCurrent(session)) return onSessionChanged();
      if (!value || value.integrationId !== integrationId || !Array.isArray(value.topics) || !Array.isArray(value.issues)) throw new Error("Store mismatch");
      setData(value); setLastSetup(setup);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (!browserSessionIsCurrent(session)) return onSessionChanged();
      setData(null);
      setError(cause instanceof ApiClientError ? cause.message : "Webhook readiness could not be verified. Refresh to try again.");
    } finally {
      if (setup) writePending.current = false;
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) { setLoading(false); setSettingUp(false); }
    }
  }, [connected, path, integrationId, onSessionChanged]);

  useEffect(() => {
    void run(false);
    return () => request.current?.abort();
  }, [run]);

  const callbackUrl = httpsUrl(data?.callbackUrl ?? null);
  const readyCount = data?.topics.filter(topic => topic.status === "READY" || topic.status === "CREATED").length ?? 0;
  const setupLabel = settingUp ? "Setting up…" : data?.state === "READY" ? "Check and repair webhooks" : lastSetup || data?.state === "PARTIAL" ? "Retry webhook setup" : "Set up webhooks";

  async function copyCallback() {
    if (!callbackUrl) return;
    try { await navigator.clipboard.writeText(callbackUrl); setCopyNotice("Webhook URL copied."); }
    catch { setCopyNotice("Clipboard access failed. Select the webhook URL to copy it."); }
  }

  return <section aria-labelledby="shopify-webhook-heading" className="nx-surface space-y-4 p-4 sm:p-5" aria-busy={loading || settingUp}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="max-w-3xl"><h2 id="shopify-webhook-heading" className="text-lg font-semibold text-[var(--nx-text)]">Webhook readiness</h2><p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">Check the connected app’s supported subscriptions. Setup registers missing topics at this store’s destination and preserves matching subscriptions.</p></div>
      {connected && <button type="button" className={button} disabled={loading || settingUp} onClick={() => void run(false)}>Refresh webhook readiness</button>}
    </div>
    {!connected && <div role="status" className="space-y-3 rounded-xl border border-amber-500 p-3 text-sm text-[var(--nx-text)]"><p>Enable or reconnect this store before checking or setting up webhooks.</p><Link href="/integrations#shopify" className={button}>Manage Shopify connection</Link></div>}
    {loading && <p role="status" className="text-sm text-[var(--nx-muted)]">Checking Shopify webhook subscriptions…</p>}
    {settingUp && <p role="status" className="text-sm text-[var(--nx-muted)]">Checking existing subscriptions and registering missing supported topics…</p>}
    {error && <div role="alert" className="space-y-3 rounded-xl border border-red-500 p-3 text-sm text-[var(--nx-text)]"><p>{error}</p><button type="button" className={button} disabled={loading || settingUp} onClick={() => void run(false)}>Retry webhook readiness</button></div>}
    {data && !loading && <>
      <div role="status" className={`rounded-xl border bg-[var(--nx-surface-raised)] p-4 text-sm text-[var(--nx-text)] ${data.state === "READY" ? "border-[var(--nx-control-selected-border)]" : "border-amber-500"}`}>
        <h3 className="font-semibold">{stateLabels[data.state]}</h3>
        <p className="mt-1">{readyCount} of {data.topics.length} reported topics registered. Registration does not confirm live event or WhatsApp delivery.</p>
        {data.shopDomain && <p className="mt-1 break-words text-[var(--nx-muted)]">Store checked: {data.shopDomain}</p>}
        <p className="mt-1 text-xs text-[var(--nx-muted)]">Checked {Number.isNaN(Date.parse(data.checkedAt)) ? "time not reported" : new Date(data.checkedAt).toLocaleString()}</p>
      </div>
      {data.issues.length > 0 && <ul aria-label="Webhook setup issues" className="list-disc space-y-2 ps-5 text-sm leading-6 text-[var(--nx-text)]">{data.issues.map((issue, index) => <li key={`${issue.code}:${index}`}>{issue.message}</li>)}</ul>}
      <ul aria-label="Webhook topics" className="divide-y divide-[var(--nx-border)] rounded-xl border border-[var(--nx-border)] px-3">
        {data.topics.map(topic => <li key={topic.topic} className="flex flex-wrap items-start justify-between gap-2 py-3"><div className="min-w-0 flex-1"><code className="break-all text-sm text-[var(--nx-text)]">{topic.topic}</code>{topic.message && <p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">{topic.message}</p>}</div><span className={`max-w-full rounded-full border px-2.5 py-1 text-xs font-medium text-[var(--nx-text)] ${topic.status === "READY" || topic.status === "CREATED" ? "border-[var(--nx-control-selected-border)]" : "border-amber-500"}`}>{topicLabels[topic.status]}</span></li>)}
      </ul>
      {!data.topics.length && <p className="text-sm text-[var(--nx-muted)]">No topic results were returned.</p>}
      <div className="flex flex-wrap items-center gap-3"><button type="button" className={`${button} nx-workspace-button-primary`} disabled={!data.canSetup || !data.connected || loading || settingUp} onClick={() => void run(true)}>{setupLabel}</button><p className="max-w-2xl text-sm text-[var(--nx-muted)]">This action sets up subscriptions only. Chatbots and reminders keep their current activation state.</p></div>
      {!data.canSetup && <p className="text-sm text-[var(--nx-muted)]">Resolve the connection or permission issues above before running setup.</p>}
      <details className="rounded-xl border border-[var(--nx-border)] p-3 text-sm text-[var(--nx-text)]"><summary className="min-h-11 cursor-pointer py-2 font-medium">Connection details and manual setup</summary><div className="mt-2 space-y-3"><p className="text-[var(--nx-muted)]">Granted app permissions: {data.grantedScopes.length ? data.grantedScopes.join(", ") : "Not reported"}.</p>{callbackUrl ? <><code className="block break-all rounded-md bg-[var(--nx-surface-raised)] p-3 text-xs">{callbackUrl}</code><button type="button" className={button} onClick={() => void copyCallback()}>Copy webhook URL</button>{copyNotice && <p role="status" className="text-[var(--nx-muted)]">{copyNotice}</p>}</> : <p className="text-[var(--nx-muted)]">A verified HTTPS webhook destination is not available.</p>}</div></details>
    </>}
  </section>;
}
