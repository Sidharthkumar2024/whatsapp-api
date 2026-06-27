"use client";

// SMS gateway — configure a provider, send a test SMS, and review the send log.

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

const PROVIDERS = ["GENERIC", "TWILIO", "MSG91"];
const GSM7 = /^[A-Za-z0-9 \r\n@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!"#¤%&'()*+,\-./:;<=>?¡ÄÖÑÜ§¿äöñüà€[\]{}\\^|~]*$/;

function segments(body: string): number {
  if (!body) return 0;
  const unicode = !GSM7.test(body);
  const single = unicode ? 70 : 160;
  const multi = unicode ? 67 : 153;
  return body.length <= single ? 1 : Math.ceil(body.length / multi);
}

interface Config {
  provider: string;
  senderId: string | null;
  baseUrl: string | null;
  enabled: boolean;
  hasApiKey: boolean;
  hasApiSecret: boolean;
}
interface Message {
  id: string;
  to: string;
  body: string;
  segments: number;
  status: string;
  error: string | null;
  createdAt: string;
}

export default function SmsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [config, setConfig] = useState<Config | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // editable config fields
  const [provider, setProvider] = useState("GENERIC");
  const [senderId, setSenderId] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [enabled, setEnabled] = useState(false);

  // send test
  const [to, setTo] = useState("");
  const [body, setBody] = useState("");

  // broadcast to segment (note: `segments()` is the segment-count helper above)
  const [segmentList, setSegmentList] = useState<{ id: string; name: string; matchCount: number }[]>([]);
  const [broadcastSegment, setBroadcastSegment] = useState("");
  const [broadcastBody, setBroadcastBody] = useState("");
  const [broadcastResult, setBroadcastResult] = useState<string | null>(null);

  async function refresh() {
    try {
      setErr(null);
      const [c, m, segs] = await Promise.all([
        api.get<Config>("/api/v1/sms/config"),
        api.get<Message[]>("/api/v1/sms/messages"),
        api.get<{ id: string; name: string; matchCount: number }[]>("/api/v1/segments").catch(() => []),
      ]);
      setSegmentList(segs);
      setConfig(c);
      setProvider(c.provider);
      setSenderId(c.senderId ?? "");
      setBaseUrl(c.baseUrl ?? "");
      setEnabled(c.enabled);
      setMessages(m);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load SMS settings.");
    }
  }
  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  async function saveConfig() {
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await api.put("/api/v1/sms/config", {
        provider,
        senderId: senderId || null,
        baseUrl: baseUrl || null,
        apiKey: apiKey || undefined,
        apiSecret: apiSecret || undefined,
        enabled,
      });
      setApiKey("");
      setApiSecret("");
      setOk("Settings saved.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save settings.");
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!to.trim() || !body.trim()) {
      setErr("Recipient and message are required.");
      return;
    }
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await api.post("/api/v1/sms/send", { to: to.trim(), body });
      setOk("SMS queued.");
      setBody("");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to send SMS.");
    } finally {
      setBusy(false);
    }
  }

  async function broadcast() {
    if (!broadcastSegment || !broadcastBody.trim()) {
      setErr("Pick a segment and write a message.");
      return;
    }
    setBusy(true);
    setErr(null);
    setOk(null);
    setBroadcastResult(null);
    try {
      const res = await api.post<{ total: number; sent: number; failed: number }>(
        "/api/v1/sms/broadcast",
        { segmentId: broadcastSegment, body: broadcastBody },
      );
      setBroadcastResult(`${res.total} recipients · ${res.sent} sent · ${res.failed} failed`);
      setBroadcastBody("");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Broadcast failed.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  const seg = segments(body);

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">SMS Gateway</h1>
        <p className="text-sm text-slate-500">
          Connect an SMS provider and send text messages alongside WhatsApp.
        </p>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}
      {ok && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {ok}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* config */}
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="mb-3 font-medium text-slate-900">Provider settings</h2>
          <div className="space-y-3">
            <label className="block text-sm">
              <span className="mb-1 block text-slate-600">Provider</span>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                {PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <input
              value={senderId}
              onChange={(e) => setSenderId(e.target.value)}
              placeholder="Sender ID (e.g. MYBRAND)"
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="Gateway URL (https://…)"
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={config?.hasApiKey ? "API key (saved — leave blank to keep)" : "API key"}
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={apiSecret}
              onChange={(e) => setApiSecret(e.target.value)}
              placeholder={config?.hasApiSecret ? "API secret (saved — leave blank to keep)" : "API secret"}
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="rounded border-slate-300"
              />
              Enabled
            </label>
            <button
              onClick={saveConfig}
              disabled={busy}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              Save settings
            </button>
          </div>
        </div>

        {/* send test */}
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="mb-3 font-medium text-slate-900">Send a test SMS</h2>
          <div className="space-y-3">
            <input
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="Recipient (e.g. +919876543210)"
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Message…"
              rows={4}
              className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>
                {body.length} chars · {seg} segment{seg === 1 ? "" : "s"}
              </span>
              <span>{GSM7.test(body) ? "GSM-7" : "Unicode"}</span>
            </div>
            <button
              onClick={send}
              disabled={busy || !config?.enabled}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              Send SMS
            </button>
            {!config?.enabled && (
              <p className="text-xs text-amber-600">Enable the gateway above before sending.</p>
            )}
          </div>
        </div>
      </div>

      {/* broadcast to a segment */}
      <div className="mt-6 rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="mb-1 font-medium text-slate-900">Broadcast to a segment</h2>
        <p className="mb-3 text-sm text-slate-500">Send this message to every contact in a lead-source segment.</p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <select
            value={broadcastSegment}
            onChange={(e) => setBroadcastSegment(e.target.value)}
            className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:w-64"
          >
            <option value="">Select a segment…</option>
            {segmentList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.matchCount})
              </option>
            ))}
          </select>
          <textarea
            value={broadcastBody}
            onChange={(e) => setBroadcastBody(e.target.value)}
            placeholder="Message…"
            rows={2}
            className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div className="mt-3 flex items-center gap-3">
          <button
            onClick={broadcast}
            disabled={busy || !config?.enabled}
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            Send broadcast
          </button>
          {broadcastResult && <span className="text-sm text-slate-600">{broadcastResult}</span>}
        </div>
      </div>

      {/* log */}
      <div className="mt-6 rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="font-medium text-slate-900">Recent messages</h2>
        </div>
        <div className="divide-y divide-slate-100">
          {messages.map((m) => (
            <div key={m.id} className="flex items-center justify-between px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-slate-800">{m.to}</p>
                <p className="truncate text-slate-500">{m.body}</p>
                {m.error && <p className="text-xs text-red-600">{m.error}</p>}
              </div>
              <div className="ml-3 shrink-0 text-right">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${
                    m.status === "SENT"
                      ? "bg-emerald-100 text-emerald-700"
                      : m.status === "FAILED"
                        ? "bg-red-100 text-red-700"
                        : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {m.status}
                </span>
                <p className="mt-1 text-xs text-slate-400">{m.segments} seg</p>
              </div>
            </div>
          ))}
          {messages.length === 0 && (
            <div className="px-4 py-8 text-center text-sm text-slate-400">No messages sent yet.</div>
          )}
        </div>
      </div>
    </DashboardShell>
  );
}
