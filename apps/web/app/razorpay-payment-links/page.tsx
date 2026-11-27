"use client";

// Razorpay payment links (ADR-083): connect the business's own Razorpay
// webhook so orders paid by payment link update by themselves and start the
// "payment confirmed" / "payment failed" flows.

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

interface State {
  connected: boolean;
  razorpayKeyConnected: boolean;
  url?: string;
  secretHint?: string;
  status?: string;
  lastEventAt?: string | null;
  lastError?: string | null;
  events: string[];
}

export default function RazorpayPaymentLinksPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [state, setState] = useState<State | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await api.get<State>("/api/v1/payment-link-webhook"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load.");
    }
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  async function saveRazorpayKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !keyId.trim() || !keySecret.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/secret-vault", {
        provider: "RAZORPAY",
        label: "Razorpay payment links",
        value: keySecret.trim(),
        metadata: { keyId: keyId.trim() },
      });
      setKeyId("");
      setKeySecret("");
      await load();
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Unable to save Razorpay credentials.");
    } finally {
      setBusy(false);
    }
  }

  async function setup() {
    if (state?.connected && !window.confirm("Make a new secret? The current one stops working until you update it in Razorpay.")) return;
    setBusy(true); setErr(null);
    try {
      const out = await api.post<{ secret: string }>("/api/v1/payment-link-webhook", {});
      setSecret(out.secret);
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to set up.");
    } finally { setBusy(false); }
  }

  async function disconnect() {
    if (!window.confirm("Disconnect? Orders will only update when someone refreshes them in the chat.")) return;
    setBusy(true); setErr(null);
    try {
      await api.delete("/api/v1/payment-link-webhook");
      setSecret(null);
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to disconnect.");
    } finally { setBusy(false); }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <p className="mb-2 text-sm"><Link href="/commerce/payments" className="nx-workspace-button">← Payments</Link></p>
      <header className="mb-5">
        <h1 className="text-2xl font-semibold text-slate-950">Razorpay payment links</h1>
        <p className="max-w-2xl text-sm text-slate-500">
          When a customer pays, or a link is cancelled or expires, Razorpay tells NexaFlow. The order updates by itself and your
          &quot;Payment confirmed&quot; or &quot;Payment failed&quot; flows start. In a failed flow, the reason (expired or cancelled) is available for branching.
        </p>
      </header>
      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {!state ? <p className="text-sm text-slate-500">Loading…</p> : (
        <div className="max-w-3xl space-y-4">
          {!state.razorpayKeyConnected && (
            <form onSubmit={saveRazorpayKey} className="grid gap-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
              <h2 className="font-semibold text-[var(--nx-text)]">Connect your Razorpay account</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-sm">Razorpay Key ID
                  <input className="nx-workspace-field min-h-11" value={keyId} onChange={event => setKeyId(event.target.value)} placeholder="rzp_live_…" required maxLength={120} autoComplete="off" />
                </label>
                <label className="grid gap-1.5 text-sm">Razorpay Key Secret
                  <input className="nx-workspace-field min-h-11" type="password" value={keySecret} onChange={event => setKeySecret(event.target.value)} required maxLength={200} autoComplete="new-password" />
                </label>
              </div>
              <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary w-fit">Save Razorpay credentials</button>
            </form>
          )}

          {secret && (
            <section className="rounded-lg border border-amber-300 bg-amber-50 p-4">
              <h2 className="text-sm font-semibold text-slate-900">Webhook secret</h2>
              <p className="mt-1 text-xs text-slate-700">Paste it in Razorpay as the webhook&apos;s secret. It is shown only now.</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <code className="break-all rounded bg-white px-2 py-1.5 text-sm">{secret}</code>
                <button type="button" onClick={() => void navigator.clipboard?.writeText(secret)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Copy</button>
                <button type="button" onClick={() => setSecret(null)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">I&apos;ve saved it</button>
              </div>
            </section>
          )}

          {!state.connected ? (
            <section className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-sm text-slate-700">Not connected. Orders update only when someone presses refresh in the chat.</p>
              <button type="button" disabled={busy} onClick={() => void setup()} className="mt-3 rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Connect Razorpay webhook</button>
            </section>
          ) : (
            <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 text-sm">
              <div>
                <p className="text-xs font-semibold text-slate-600">Webhook URL</p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <code className="break-all rounded bg-slate-100 px-2 py-1.5">{state.url}</code>
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(state.url ?? "")} className="rounded-md border border-slate-300 px-3 py-1.5">Copy</button>
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-600">In Razorpay → Settings → Webhooks, add this URL, the secret, and these events:</p>
                <ul className="mt-1 list-inside list-disc font-mono text-xs text-slate-700">{state.events.map((e) => <li key={e}>{e}</li>)}</ul>
              </div>
              <p className="text-xs text-slate-600">
                Secret ends …{state.secretHint}. Last event: {state.lastEventAt ? new Date(state.lastEventAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "none yet"}.
              </p>
              {state.lastError && <p className="text-xs text-red-700">Last problem: {state.lastError}</p>}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => void setup()} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-50">New secret</button>
                <button type="button" disabled={busy} onClick={() => void disconnect()} className="rounded-md border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 disabled:opacity-50">Disconnect</button>
              </div>
            </section>
          )}
        </div>
      )}
    </DashboardShell>
  );
}
