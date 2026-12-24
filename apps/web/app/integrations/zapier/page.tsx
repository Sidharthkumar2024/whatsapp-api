"use client";

import Link from "next/link";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { resolveApiBase } from "../../../src/lib/apiBase";
import { plainWords } from "../../../src/lib/utils";

type Connection = { id: string; provider: string; label: string; status: string; hasCredential: boolean };
type VaultSecret = { id: string; label: string };

export default function ZapierIntegrationPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [connections, setConnections] = useState<Connection[]>([]);
  const [secrets, setSecrets] = useState<VaultSecret[]>([]);
  const [secretId, setSecretId] = useState("");
  const [label, setLabel] = useState("");
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function refresh() {
    const [integrations, vault] = await Promise.all([
      api.get<Connection[]>("/api/v1/integrations"),
      api.get<VaultSecret[]>("/api/v1/secret-vault"),
    ]);
    setConnections(integrations.filter((connection) => connection.provider === "ZAPIER"));
    setSecrets(vault);
  }

  useEffect(() => {
    if (user) void refresh().catch(() => setError("Unable to load your Zapier settings."));
  }, [user]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setWorking(true);
    setNotice("");
    setError("");
    try {
      await api.post("/api/v1/integrations", { provider: "ZAPIER", label: label.trim(), secretId, syncMode: "EXPORT" });
      setLabel("");
      setSecretId("");
      await refresh();
      setNotice("Zapier hook saved. Send a test to verify it reaches your Zap.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Unable to save the Zapier hook.");
    } finally {
      setWorking(false);
    }
  }

  async function test(connection: Connection) {
    setWorking(true);
    setNotice("");
    setError("");
    try {
      await api.post(`/api/v1/integrations/${connection.id}/sync`, { direction: "EXPORT" });
      setNotice("Zapier accepted the test. Check the sample event in your Zap editor.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "The Zapier test failed.");
    } finally {
      await refresh().catch(() => undefined);
      setWorking(false);
    }
  }

  if (loading || !user) return <PortalLoading />;
  const apiBase = resolveApiBase();

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <Link href="/integrations" className="text-sm font-medium text-emerald-700">Back to integrations</Link>
      <h1 className="mt-3 text-2xl font-semibold text-slate-950">Zapier</h1>
      <p className="mt-2 text-sm text-slate-600">Connect a Zapier webhook or call Nexadly from a Zap.</p>
      {error && <p role="alert" className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <section className="mt-6 rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-950">Nexadly to Zapier</h2>
        <p className="mt-2 text-sm text-slate-600">
          Create a Catch Hook in your Zap and store its URL as a secret in the <Link href="/secret-vault" className="font-medium text-emerald-700 underline">Secret Vault</Link>. Select that entry below and send a sample event.
        </p>
        <form onSubmit={save} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm text-slate-700">
            Label
            <input value={label} onChange={(event) => setLabel(event.target.value)} required maxLength={120} className="rounded-md border border-slate-300 px-3 py-2" />
          </label>
          <label className="grid gap-1 text-sm text-slate-700">
            Catch Hook secret
            <select value={secretId} onChange={(event) => setSecretId(event.target.value)} required className="rounded-md border border-slate-300 px-3 py-2">
              <option value="">Choose a vault entry</option>
              {secrets.map((secret) => <option key={secret.id} value={secret.id}>{secret.label}</option>)}
            </select>
          </label>
          <button type="submit" disabled={working || !label.trim() || !secretId} className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4">Save hook</button>
        </form>
        <ul className="mt-4 divide-y divide-slate-100">
          {connections.map((connection) => (
            <li key={connection.id} className="flex items-center justify-between gap-4 py-3 text-sm">
              <span>{connection.label} <span className="text-xs text-slate-500">{plainWords(connection.status)}</span></span>
              <button onClick={() => void test(connection)} disabled={working || connection.status === "DISABLED"} className="font-semibold text-emerald-700 disabled:opacity-50">Send test event</button>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-slate-600">Leads, bookings, form answers and other events start your Zap by themselves. Choose them under this connection in <Link href="/dashboard/integrations" className="font-medium text-emerald-700 underline">Integrations</Link>.</p>
      </section>

      <section className="mt-4 rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-950">Zapier to Nexadly</h2>
        <p className="mt-2 text-sm text-slate-600">Use a JSON POST action with an API key from <Link href="/developer" className="font-medium text-emerald-700 underline">Developer</Link>. Add the key as a bearer Authorization header in Zapier.</p>
        <dl className="mt-3 grid gap-3 text-sm">
          <div><dt>Send an approved WhatsApp template</dt><dd className="break-all font-mono text-xs text-slate-600">POST {apiBase}/api/public/v1/messages/template</dd></div>
          <div><dt>Start a chatbot flow</dt><dd className="break-all font-mono text-xs text-slate-600">POST {apiBase}/api/public/v1/flows/trigger</dd></div>
          <div>
            <dt>Start a flow once per Zapier or Make event</dt>
            <dd className="break-all font-mono text-xs text-slate-600">POST {apiBase}/api/public/v1/flows/webhook</dd>
            <dd className="mt-1 text-xs text-slate-600">
              Send <code>eventId</code>, an existing <code>contactId</code>, and one of <code>flowId</code> or <code>triggerName</code>.
              For a named trigger, choose Incoming webhook in the flow builder and use that name. Reuse the same event ID for retries.
            </dd>
          </div>
        </dl>
      </section>
    </DashboardShell>
  );
}
