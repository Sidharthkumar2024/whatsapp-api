"use client";

// Calling (Complete Planning PDF §2.21). Virtual-number registry + call log
// with AI summaries. Live placement/transcription via a telephony provider
// is a follow-up; this surfaces logging + numbers.

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

interface CallLog {
  id: string;
  direction: string;
  status: string;
  fromNumber: string;
  toNumber: string;
  durationLabel: string;
  aiSummary: string | null;
  startedAt: string | null;
  provider: string | null;
  providerCallId: string | null;
  providerError: string | null;
}

interface VirtualNumber {
  id: string;
  phoneNumber: string;
  label: string | null;
  capabilities: string[];
  status: string;
  provider: string | null;
  hasCredential: boolean;
}

interface CallFlow {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  assistantId: string | null;
  nodeCount: number;
}

export default function CallingPage() {
  const { user, features, loading, signOut } = useAuth({ required: true });
  const [calls, setCalls] = useState<CallLog[]>([]);
  const [numbers, setNumbers] = useState<VirtualNumber[]>([]);
  const [flows, setFlows] = useState<CallFlow[]>([]);
  const [flowName, setFlowName] = useState("");
  const [phone, setPhone] = useState("");
  const [numLabel, setNumLabel] = useState("");
  const [direction, setDirection] = useState("OUTBOUND");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [duration, setDuration] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [twilioNumber, setTwilioNumber] = useState("");
  const [twilioLabel, setTwilioLabel] = useState("");
  const [twilioSid, setTwilioSid] = useState("");
  const [twilioToken, setTwilioToken] = useState("");
  const [twilioBusy, setTwilioBusy] = useState(false);
  const [liveNumberId, setLiveNumberId] = useState("");
  const [agentNumber, setAgentNumber] = useState("");
  const [customerNumber, setCustomerNumber] = useState("");
  const [liveBusy, setLiveBusy] = useState(false);
  const [providerSetup, setProviderSetup] = useState<string | null>(null);

  // Missed-call → WhatsApp text-back (T-036) config.
  const [textBack, setTextBack] = useState<{
    enabled: boolean;
    message: string;
    cooldownMinutes: number;
  }>({ enabled: false, message: "", cooldownMinutes: 60 });
  const [savingTextBack, setSavingTextBack] = useState(false);

  async function refresh() {
    try {
      setErr(null);
      setCalls(await api.get<CallLog[]>("/api/v1/calling/calls"));
      setNumbers(await api.get<VirtualNumber[]>("/api/v1/calling/numbers"));
      setFlows(await api.get<CallFlow[]>("/api/v1/calling/flows"));
      setTextBack(
        await api.get<{ enabled: boolean; message: string; cooldownMinutes: number }>(
          "/api/v1/calling/text-back-config",
        ),
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load calling data.");
    }
  }

  async function saveTextBack(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    setSavingTextBack(true);
    try {
      const saved = await api.put<{
        enabled: boolean;
        message: string;
        cooldownMinutes: number;
      }>("/api/v1/calling/text-back-config", {
        enabled: textBack.enabled,
        message: textBack.message.trim() || undefined,
        cooldownMinutes: textBack.cooldownMinutes,
      });
      setTextBack(saved);
      setNotice("Missed-call text-back saved.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save text-back.");
    } finally {
      setSavingTextBack(false);
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  async function addNumber(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/calling/numbers", { phoneNumber: phone.trim(), label: numLabel.trim() || undefined });
      setPhone("");
      setNumLabel("");
      setNotice("Number added.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to add number.");
    }
  }

  async function configureTwilio(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    setTwilioBusy(true);
    try {
      const configured = await api.post<{
        id: string;
        setup: { inboundVoiceUrl: string };
      }>("/api/v1/calling/providers/twilio/configure", {
        phoneNumber: twilioNumber.trim(),
        label: twilioLabel.trim() || undefined,
        accountSid: twilioSid.trim(),
        authToken: twilioToken.trim(),
      });
      setProviderSetup(configured.setup.inboundVoiceUrl);
      setLiveNumberId(configured.id);
      setTwilioNumber("");
      setTwilioLabel("");
      setTwilioSid("");
      setTwilioToken("");
      setNotice("Twilio Voice connected. Add the shown inbound URL in Twilio Console.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to configure Twilio Voice.");
    } finally {
      setTwilioBusy(false);
    }
  }

  async function placeLiveCall(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    setLiveBusy(true);
    try {
      await api.post("/api/v1/calling/calls/place", {
        numberId: liveNumberId,
        agentNumber: agentNumber.trim(),
        toNumber: customerNumber.trim(),
        idempotencyKey: crypto.randomUUID(),
      });
      setNotice("Twilio is ringing the agent; answering bridges the customer.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to place live call.");
    } finally {
      setLiveBusy(false);
    }
  }

  async function showProviderSetup(number: VirtualNumber) {
    try {
      const result = await api.get<{ inboundVoiceUrl: string }>(
        `/api/v1/calling/numbers/${number.id}/provider-setup`,
      );
      setProviderSetup(result.inboundVoiceUrl);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load provider setup.");
    }
  }

  async function testProvider(number: VirtualNumber) {
    try {
      const result = await api.post<{ accountStatus: string }>(
        `/api/v1/calling/numbers/${number.id}/test`,
      );
      setNotice(`Twilio connection is ${result.accountStatus}.`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Twilio connection test failed.");
    }
  }

  async function cancelLiveCall(id: string) {
    try {
      await api.post(`/api/v1/calling/calls/${id}/cancel`);
      setNotice("Live call cancelled.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to cancel call.");
    }
  }

  async function logCall(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/calling/calls", {
        direction,
        fromNumber: from.trim(),
        toNumber: to.trim(),
        durationSeconds: duration,
      });
      setFrom("");
      setTo("");
      setDuration(0);
      setNotice("Call logged.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to log call.");
    }
  }

  async function releaseNumber(id: string) {
    try {
      await api.post(`/api/v1/calling/numbers/${id}/release`, {});
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to release number.");
    }
  }

  async function createFlow(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    try {
      // No nodes → service seeds a greeting → menu → forward/voicemail starter.
      await api.post("/api/v1/calling/flows", { name: flowName.trim() });
      setFlowName("");
      setNotice("Call flow created.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create call flow.");
    }
  }

  async function toggleFlow(f: CallFlow) {
    try {
      await api.patch(`/api/v1/calling/flows/${f.id}`, { isActive: !f.isActive });
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update call flow.");
    }
  }

  async function removeFlow(id: string) {
    if (!confirm("Delete this call flow?")) return;
    try {
      await api.delete(`/api/v1/calling/flows/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete call flow.");
    }
  }

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Calling</p>
        <h1 className="text-2xl font-semibold text-slate-950">Calls &amp; numbers</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          Manage your virtual numbers and review call history with AI summaries.
        </p>
      </div>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{err}</div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</div>
      )}

      <section className="mb-6 grid gap-4 xl:grid-cols-2">
        <form onSubmit={configureTwilio} className="rounded-xl border border-sky-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-950">Connect Twilio Voice</h2>
          <p className="mt-1 text-xs text-slate-500">Credentials are encrypted in the customer vault and never returned.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-slate-700">Twilio number<input required value={twilioNumber} onChange={(e) => setTwilioNumber(e.target.value)} placeholder="+14155552671" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" /></label>
            <label className="text-sm text-slate-700">Label<input value={twilioLabel} onChange={(e) => setTwilioLabel(e.target.value)} placeholder="Sales line" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" /></label>
            <label className="text-sm text-slate-700">Account SID<input required value={twilioSid} onChange={(e) => setTwilioSid(e.target.value)} placeholder="AC…" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono" /></label>
            <label className="text-sm text-slate-700">Auth token<input required type="password" value={twilioToken} onChange={(e) => setTwilioToken(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono" /></label>
          </div>
          <button disabled={twilioBusy} className="mt-3 rounded-md bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{twilioBusy ? "Connecting…" : "Encrypt & connect"}</button>
        </form>

        <form onSubmit={placeLiveCall} className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-950">Live click-to-call</h2>
          <p className="mt-1 text-xs text-slate-500">The provider rings the agent first, then securely bridges the customer.</p>
          <div className="mt-3 space-y-3">
            <label className="block text-sm text-slate-700">Calling number<select required value={liveNumberId} onChange={(e) => setLiveNumberId(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2"><option value="">Choose a connected voice number</option>{numbers.filter((number) => number.provider === "TWILIO" && number.status === "ACTIVE").map((number) => <option key={number.id} value={number.id}>{number.phoneNumber} · {number.label ?? "Twilio"}</option>)}</select></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-slate-700">Agent phone<input required value={agentNumber} onChange={(e) => setAgentNumber(e.target.value)} placeholder="+91…" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" /></label>
              <label className="text-sm text-slate-700">Customer phone<input required value={customerNumber} onChange={(e) => setCustomerNumber(e.target.value)} placeholder="+91…" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2" /></label>
            </div>
          </div>
          <button disabled={liveBusy || !liveNumberId} className="mt-3 rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{liveBusy ? "Placing…" : "Call agent & bridge customer"}</button>
        </form>
      </section>

      {providerSetup && (
        <section className="mb-6 rounded-xl border border-violet-200 bg-violet-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">Twilio incoming-call webhook · POST</p>
          <div className="mt-2 flex gap-2"><code className="min-w-0 flex-1 break-all rounded bg-white p-2 text-xs text-slate-700">{providerSetup}</code><button onClick={() => void navigator.clipboard.writeText(providerSetup)} className="rounded-md bg-violet-700 px-3 py-2 text-xs font-semibold text-white">Copy</button></div>
        </section>
      )}

      <section className="mb-6 rounded-md border border-indigo-200 bg-indigo-50/40 p-4 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-950">
              Missed-call text-back
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              Automatically send a WhatsApp message to callers when you miss
              their call — turn missed calls into conversations.
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
              textBack.enabled
                ? "bg-emerald-100 text-emerald-700"
                : "bg-slate-200 text-slate-600"
            }`}
          >
            {textBack.enabled ? "On" : "Off"}
          </span>
        </div>
        <form onSubmit={saveTextBack} className="mt-3 space-y-3">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              checked={textBack.enabled}
              onChange={(e) => setTextBack({ ...textBack, enabled: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300"
            />
            Enable missed-call text-back
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Message
            <textarea
              rows={2}
              value={textBack.message}
              onChange={(e) => setTextBack({ ...textBack, message: e.target.value })}
              placeholder="Sorry we missed your call! How can we help?"
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Cooldown (minutes)
            <input
              type="number"
              min={0}
              max={1440}
              value={textBack.cooldownMinutes}
              onChange={(e) =>
                setTextBack({
                  ...textBack,
                  cooldownMinutes: Math.max(0, Math.min(1440, Number(e.target.value) || 0)),
                })
              }
              className="mt-1 w-32 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <span className="ml-2 text-xs text-slate-400">
              Don&apos;t re-text the same caller within this window.
            </span>
          </label>
          <button
            type="submit"
            disabled={savingTextBack}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {savingTextBack ? "Saving…" : "Save"}
          </button>
        </form>
      </section>

      <section className="mb-6 rounded-md border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-slate-950">Virtual numbers</h2>
        <form onSubmit={addNumber} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-sm font-medium text-slate-700">
            Number (E.164)
            <input value={phone} onChange={(e) => setPhone(e.target.value)} required placeholder="+14155552671" className="mt-1 block w-48 rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Label
            <input value={numLabel} onChange={(e) => setNumLabel(e.target.value)} className="mt-1 block w-44 rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <button type="submit" className="rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white">Add</button>
        </form>
        <ul className="mt-4 divide-y divide-slate-100">
          {numbers.length === 0 ? (
            <li className="py-3 text-sm text-slate-500">No numbers yet.</li>
          ) : numbers.map((n) => (
            <li key={n.id} className="flex items-center justify-between py-2 text-sm">
              <span className="font-mono text-slate-800">{n.phoneNumber}{n.label ? ` · ${n.label}` : ""}</span>
              <span className="flex items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${n.status === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{n.status}</span>
                {n.status === "ACTIVE" && (
                  <>
                    {n.provider === "TWILIO" && <button onClick={() => void testProvider(n)} className="rounded-md border border-sky-200 px-2 py-0.5 text-xs font-semibold text-sky-700">Test</button>}
                    {n.provider === "TWILIO" && <button onClick={() => void showProviderSetup(n)} className="rounded-md border border-violet-200 px-2 py-0.5 text-xs font-semibold text-violet-700">Webhook</button>}
                    <button onClick={() => void releaseNumber(n.id)} className="rounded-md border border-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">Release</button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mb-6 rounded-md border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-slate-950">Call flows (IVR)</h2>
        <p className="mt-1 text-sm text-slate-500">
          Route inbound calls with a menu — greeting, keypad options, forward to an agent,
          voicemail, or an AI assistant.
        </p>
        <form onSubmit={createFlow} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-sm font-medium text-slate-700">
            Flow name
            <input
              value={flowName}
              onChange={(e) => setFlowName(e.target.value)}
              required
              placeholder="Main line IVR"
              className="mt-1 block w-56 rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            New flow
          </button>
        </form>
        <ul className="mt-4 divide-y divide-slate-100">
          {flows.map((f) => (
            <li key={f.id} className="flex items-center justify-between py-2">
              <div>
                <p className="text-sm font-medium text-slate-900">{f.name}</p>
                <p className="text-xs text-slate-400">
                  {f.nodeCount} node{f.nodeCount === 1 ? "" : "s"}
                  {f.assistantId && " · AI assistant linked"}
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span
                  className={`rounded-full px-2 py-0.5 font-medium ${
                    f.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {f.isActive ? "Active" : "Draft"}
                </span>
                <Link href={`/calling/flows/${f.id}`} className="text-slate-600 hover:underline">
                  Edit
                </Link>
                <button onClick={() => toggleFlow(f)} className="text-slate-600 hover:underline">
                  {f.isActive ? "Deactivate" : "Activate"}
                </button>
                <button onClick={() => removeFlow(f.id)} className="text-red-600 hover:underline">
                  Delete
                </button>
              </div>
            </li>
          ))}
          {flows.length === 0 && (
            <li className="py-3 text-sm text-slate-400">
              No call flows yet. Create one to route inbound calls.
            </li>
          )}
        </ul>
      </section>

      <section className="rounded-md border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-slate-950">Call log</h2>
        <form onSubmit={logCall} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-sm font-medium text-slate-700">
            Direction
            <select value={direction} onChange={(e) => setDirection(e.target.value)} className="mt-1 block rounded-md border border-slate-300 px-3 py-2 text-sm">
              <option value="OUTBOUND">OUTBOUND</option>
              <option value="INBOUND">INBOUND</option>
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            From
            <input value={from} onChange={(e) => setFrom(e.target.value)} required className="mt-1 block w-40 rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            To
            <input value={to} onChange={(e) => setTo(e.target.value)} required className="mt-1 block w-40 rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Duration (s)
            <input type="number" min={0} value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="mt-1 block w-24 rounded-md border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <button type="submit" className="rounded-md bg-slate-950 px-4 py-2 text-sm font-semibold text-white">Log call</button>
        </form>
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2 font-semibold">When</th>
                <th className="px-3 py-2 font-semibold">Direction</th>
                <th className="px-3 py-2 font-semibold">Parties</th>
                <th className="px-3 py-2 font-semibold">Duration</th>
                <th className="px-3 py-2 font-semibold">Status</th>
                <th className="px-3 py-2 font-semibold">Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {calls.length === 0 ? (
                <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-500">No calls logged yet.</td></tr>
              ) : calls.map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-2 text-slate-600">{c.startedAt ? new Date(c.startedAt).toLocaleString() : "—"}</td>
                  <td className="px-3 py-2 text-slate-700">{c.direction}</td>
                  <td className="px-3 py-2 font-mono text-xs text-slate-600">{c.fromNumber} → {c.toNumber}</td>
                  <td className="px-3 py-2 text-slate-600">{c.durationLabel}</td>
                  <td className="px-3 py-2 text-slate-600">{c.status}</td>
                  <td className="px-3 py-2">{c.provider === "TWILIO" && ["QUEUED", "RINGING", "IN_PROGRESS"].includes(c.status) ? <button onClick={() => void cancelLiveCall(c.id)} className="text-xs font-semibold text-rose-600">Cancel</button> : <span className="text-xs text-slate-400">{c.providerCallId ? `Twilio · ${c.providerCallId.slice(-8)}` : "Manual"}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </DashboardShell>
  );
}
