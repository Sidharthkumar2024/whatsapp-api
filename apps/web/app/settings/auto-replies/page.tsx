"use client";

// Automation → Welcome & away. Built-in messages that answer when no chatbot or
// AI agent did: a welcome for a contact's very first message, and an away
// message outside business hours.

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface Settings {
  welcomeEnabled: boolean;
  welcomeText: string;
  welcomeFlowId: string | null;
  awayEnabled: boolean;
  awayText: string;
  awayEveryHours: number;
}
interface FlowOption {
  id: string;
  name: string;
}
interface Hours {
  enabled: boolean;
  openNow: boolean;
}

const MAX = 1024;
const field = "mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm";

export default function AutoRepliesPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [flows, setFlows] = useState<FlowOption[]>([]);
  const [hours, setHours] = useState<Hours | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      try {
        const [s, f] = await Promise.all([
          api.get<Settings>("/api/v1/inbox-auto-reply"),
          api.get<FlowOption[]>("/api/v1/flows").catch(() => [] as FlowOption[]),
        ]);
        setSettings(s);
        setFlows(f);
        setHours(await api.get<Hours>("/api/v1/business-hours").catch(() => null));
      } catch (e) {
        setErr(e instanceof ApiClientError ? e.message : "Unable to load welcome and away messages.");
      }
    })();
  }, [user]);

  function patch(change: Partial<Settings>) {
    setOk(null);
    setSettings((s) => (s ? { ...s, ...change } : s));
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!settings) return;
    setErr(null);
    setOk(null);
    setBusy(true);
    try {
      setSettings(await api.put<Settings>("/api/v1/inbox-auto-reply", settings));
      setOk("Saved.");
    } catch (e2) {
      setErr(e2 instanceof ApiClientError ? e2.message : "Unable to save.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">Welcome &amp; away messages</h1>
        <p className="max-w-2xl text-sm text-slate-500">
          Automatic replies for when no chatbot or AI agent answers. Use <code>{"{{name}}"}</code> for the customer&apos;s name.
        </p>
      </header>

      {err && <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}
      {ok && <div role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{ok}</div>}

      {!settings ? (
        !err && <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <form onSubmit={save} className="max-w-2xl space-y-6">
          <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Welcome message</h2>
                <p className="text-sm text-slate-500">Sent once, to a customer&apos;s very first message. Skipped when a first-message chatbot answers.</p>
              </div>
              <label className="flex shrink-0 items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={settings.welcomeEnabled} onChange={(e) => patch({ welcomeEnabled: e.target.checked })} />
                On
              </label>
            </div>
            <label className="block text-sm font-medium text-slate-700">Message
              <textarea rows={4} maxLength={MAX} value={settings.welcomeText} onChange={(e) => patch({ welcomeText: e.target.value })}
                placeholder="Hi {{name}}, thanks for messaging us! How can we help?" className={field} />
              <span className="mt-1 block text-right text-xs text-slate-400">{settings.welcomeText.length}/{MAX}</span>
            </label>
            <label className="block text-sm font-medium text-slate-700">Then continue in (optional)
              <select value={settings.welcomeFlowId ?? ""} onChange={(e) => patch({ welcomeFlowId: e.target.value || null })} className={field}>
                <option value="">Nothing — just the message</option>
                {flows.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </label>
          </section>

          <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Away message</h2>
                <p className="text-sm text-slate-500">Sent outside business hours when nothing else answered.</p>
              </div>
              <label className="flex shrink-0 items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={settings.awayEnabled} onChange={(e) => patch({ awayEnabled: e.target.checked })} />
                On
              </label>
            </div>
            {hours && !hours.enabled && (
              <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">
                Business hours are off, so the workspace counts as always open and this never sends.{" "}
                <Link href="/settings/business-hours" className="font-semibold underline">Set business hours</Link>
              </p>
            )}
            {hours?.enabled && (
              <p className="text-xs text-slate-500">Right now you are <strong>{hours.openNow ? "open" : "closed"}</strong>. <Link href="/settings/business-hours" className="underline">Edit hours and holidays</Link></p>
            )}
            <label className="block text-sm font-medium text-slate-700">Message
              <textarea rows={4} maxLength={MAX} value={settings.awayText} onChange={(e) => patch({ awayText: e.target.value })}
                placeholder="Hi {{name}}, we're closed right now and will reply when we open." className={field} />
              <span className="mt-1 block text-right text-xs text-slate-400">{settings.awayText.length}/{MAX}</span>
            </label>
            <label className="block text-sm font-medium text-slate-700">At most once every
              <span className="mt-1 flex items-center gap-2">
                <input type="number" min={1} max={168} value={settings.awayEveryHours}
                  onChange={(e) => patch({ awayEveryHours: Math.min(168, Math.max(1, Number(e.target.value) || 1)) })}
                  className="w-24 rounded-md border border-slate-300 px-3 py-2 text-sm" />
                <span className="text-sm font-normal text-slate-600">hours per chat</span>
              </span>
            </label>
          </section>

          <button type="submit" disabled={busy} className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60">
            {busy ? "Saving…" : "Save"}
          </button>
        </form>
      )}
    </DashboardShell>
  );
}
