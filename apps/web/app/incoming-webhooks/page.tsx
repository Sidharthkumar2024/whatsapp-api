"use client";

// Incoming webhooks → WhatsApp template (ADR-082). A tool such as Zapier,
// Make, Pabbly or n8n POSTs JSON to the webhook URL with the secret token in
// the X-Webhook-Token header; we send the chosen approved template.

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

interface Webhook {
  id: string; label: string; status: string; url: string; templateId: string; phonePath: string; namePath: string | null;
  paramPaths: string[]; idPath: string | null; tokenHint: string; lastDeliveryAt: string | null; lastError: string | null;
}
interface Template { id: string; name: string; language: string; status: string; bodyText: string; templateType?: string | null }
interface Event { id: string; ok: boolean; outcome: string; phone: string | null; messageId: string | null; detail: string | null; createdAt: string }
interface Draft { id?: string; label: string; templateId: string; phonePath: string; namePath: string; paramPaths: string[]; idPath: string; enabled: boolean }

const OUTCOME: Record<string, string> = { sent: "Sent", duplicate: "Duplicate, not sent again", invalid_payload: "Missing data", opted_out: "Contact opted out", not_sent: "Not sent" };
const varCount = (body: string) => new Set([...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => m[1])).size;
const empty: Draft = { label: "", templateId: "", phonePath: "phone", namePath: "name", paramPaths: [], idPath: "", enabled: true };

export default function IncomingWebhooksPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [hooks, setHooks] = useState<Webhook[] | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [shownToken, setShownToken] = useState<{ id: string; token: string } | null>(null);
  const [events, setEvents] = useState<{ id: string; rows: Event[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [h, t] = await Promise.all([api.get<Webhook[]>("/api/v1/incoming-webhooks"), api.get<Template[]>("/api/v1/templates")]);
      setHooks(h);
      setTemplates(t.filter((x) => x.status === "APPROVED" && x.templateType !== "LIMITED_TIME_OFFER"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load incoming webhooks.");
    }
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  const template = useMemo(() => templates.find((t) => t.id === draft?.templateId), [templates, draft?.templateId]);
  const needed = template ? varCount(template.bodyText) : 0;

  function chooseTemplate(id: string) {
    if (!draft) return;
    const t = templates.find((x) => x.id === id);
    const n = t ? varCount(t.bodyText) : 0;
    setDraft({ ...draft, templateId: id, paramPaths: Array.from({ length: n }, (_, i) => draft.paramPaths[i] ?? "") });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true); setErr(null); setNotice(null);
    const body = {
      label: draft.label, templateId: draft.templateId, phonePath: draft.phonePath.trim(), namePath: draft.namePath.trim() || null,
      paramPaths: draft.paramPaths.map((p) => p.trim()), idPath: draft.idPath.trim() || null,
    };
    try {
      if (draft.id) {
        await api.put(`/api/v1/incoming-webhooks/${draft.id}`, { ...body, enabled: draft.enabled });
        setNotice("Saved.");
      } else {
        const created = await api.post<{ webhook: Webhook; token: string }>("/api/v1/incoming-webhooks", body);
        setShownToken({ id: created.webhook.id, token: created.token });
        setNotice("Created. Copy the token now — it won't be shown again.");
      }
      setDraft(null);
      await load();
    } catch (e2) {
      setErr(e2 instanceof ApiClientError ? e2.message : "Unable to save.");
    } finally { setBusy(false); }
  }

  async function rotate(h: Webhook) {
    if (!window.confirm(`Make a new token for "${h.label}"? The current one stops working right away.`)) return;
    try {
      const out = await api.post<{ token: string }>(`/api/v1/incoming-webhooks/${h.id}/token`, {});
      setShownToken({ id: h.id, token: out.token });
      setNotice("New token made. Update it in your tool.");
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to make a new token.");
    }
  }

  async function remove(h: Webhook) {
    if (!window.confirm(`Delete "${h.label}"? Calls to its URL will stop working.`)) return;
    try {
      await api.delete(`/api/v1/incoming-webhooks/${h.id}`);
      setNotice("Deleted.");
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete.");
    }
  }

  async function showEvents(h: Webhook) {
    if (events?.id === h.id) { setEvents(null); return; }
    try {
      setEvents({ id: h.id, rows: await api.get<Event[]>(`/api/v1/incoming-webhooks/${h.id}/events`) });
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load deliveries.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  const input = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <p className="mb-2 text-sm"><Link href="/dashboard/integrations" className="text-slate-600 hover:underline">← Integrations</Link></p>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Incoming webhooks</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Send an approved WhatsApp template whenever Zapier, Make, Pabbly, n8n or any tool calls your webhook URL with some JSON.
            Opted-out contacts are skipped, and each message is charged like any other template.
          </p>
        </div>
        {!draft && <button type="button" onClick={() => { setDraft({ ...empty }); setErr(null); setNotice(null); }} className="rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white">New incoming webhook</button>}
      </header>
      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {shownToken && (
        <section className="mb-5 rounded-lg border border-amber-300 bg-amber-50 p-4">
          <h2 className="text-sm font-semibold text-slate-900">Secret token</h2>
          <p className="mt-1 text-xs text-slate-700">Send it in the <code>X-Webhook-Token</code> header. It is shown only now.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="break-all rounded bg-white px-2 py-1.5 text-sm">{shownToken.token}</code>
            <button type="button" onClick={() => void navigator.clipboard?.writeText(shownToken.token)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Copy</button>
            <button type="button" onClick={() => setShownToken(null)} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">I&apos;ve saved it</button>
          </div>
        </section>
      )}

      {draft && (
        <form onSubmit={save} className="mb-6 max-w-3xl space-y-3 rounded-lg border border-slate-200 bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-600">Name
              <input required maxLength={120} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="e.g. New Shopify order" className={input} />
            </label>
            <label className="block text-xs font-semibold text-slate-600">Approved template
              <select required value={draft.templateId} onChange={(e) => chooseTemplate(e.target.value)} className={input}>
                <option value="">Choose a template</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.language}</option>)}
              </select>
            </label>
          </div>
          {template && <p className="whitespace-pre-wrap rounded bg-slate-50 p-2 text-xs text-slate-700">{template.bodyText}</p>}
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-semibold text-slate-900">Where to find each value in the JSON</legend>
            <label className="block text-xs font-semibold text-slate-600">Phone number field
              <input required value={draft.phonePath} onChange={(e) => setDraft({ ...draft, phonePath: e.target.value })} placeholder="customer.phone" className={`${input} font-mono`} />
            </label>
            <label className="block text-xs font-semibold text-slate-600">Name field (optional, for new contacts)
              <input value={draft.namePath} onChange={(e) => setDraft({ ...draft, namePath: e.target.value })} placeholder="customer.name" className={`${input} font-mono`} />
            </label>
            {Array.from({ length: needed }, (_, i) => (
              <label key={i} className="block text-xs font-semibold text-slate-600">{`Variable {{${i + 1}}} field`}
                <input required value={draft.paramPaths[i] ?? ""} onChange={(e) => { const p = [...draft.paramPaths]; p[i] = e.target.value; setDraft({ ...draft, paramPaths: p }); }} placeholder="order.id" className={`${input} font-mono`} />
              </label>
            ))}
            <label className="block text-xs font-semibold text-slate-600">Unique id field (optional, stops repeats)
              <input value={draft.idPath} onChange={(e) => setDraft({ ...draft, idPath: e.target.value })} placeholder="order.id" className={`${input} font-mono`} />
            </label>
          </fieldset>
          <p className="text-xs text-slate-500">Use dots for nested fields, e.g. <code>customer.phone</code>, and <code>[0]</code> for lists, e.g. <code>items[0].name</code>. Phone numbers need the country code.</p>
          {draft.id && (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} /> Turned on
            </label>
          )}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : draft.id ? "Save" : "Create"}</button>
            <button type="button" onClick={() => setDraft(null)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          </div>
        </form>
      )}

      {!hooks ? <p className="text-sm text-slate-500">Loading…</p> : hooks.length === 0 ? (
        !draft && <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No incoming webhooks yet.</p>
      ) : (
        <ul className="space-y-3">
          {hooks.map((h) => (
            <li key={h.id} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{h.label} {h.status !== "CONNECTED" && <span className="ml-1 rounded bg-slate-100 px-1.5 text-xs text-slate-600">off</span>}</p>
                  <p className="text-xs text-slate-500">{templates.find((t) => t.id === h.templateId)?.name ?? "Template no longer approved"} · token ends …{h.tokenHint}</p>
                  <code className="mt-1 block break-all text-xs text-slate-700">POST {h.url}</code>
                  {h.lastError && <p className="mt-1 text-xs text-red-700">Last problem: {h.lastError}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(h.url)} className="rounded-md border border-slate-300 px-2.5 py-1 text-xs">Copy URL</button>
                  <button type="button" onClick={() => void showEvents(h)} className="rounded-md border border-slate-300 px-2.5 py-1 text-xs">Deliveries</button>
                  <button type="button" onClick={() => setDraft({ id: h.id, label: h.label, templateId: h.templateId, phonePath: h.phonePath, namePath: h.namePath ?? "", paramPaths: h.paramPaths, idPath: h.idPath ?? "", enabled: h.status === "CONNECTED" })} className="rounded-md border border-slate-300 px-2.5 py-1 text-xs">Edit</button>
                  <button type="button" onClick={() => void rotate(h)} className="rounded-md border border-slate-300 px-2.5 py-1 text-xs">New token</button>
                  <button type="button" onClick={() => void remove(h)} className="rounded-md border border-red-200 px-2.5 py-1 text-xs text-red-700">Delete</button>
                </div>
              </div>
              {events?.id === h.id && (
                events.rows.length === 0 ? <p className="mt-3 text-sm text-slate-500">No deliveries yet.</p> : (
                  <table className="mt-3 w-full text-sm">
                    <thead className="text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="py-1">When</th><th className="py-1">Result</th><th className="py-1">Phone</th><th className="py-1">Details</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {events.rows.map((ev) => (
                        <tr key={ev.id}>
                          <td className="py-1 pr-2 text-xs text-slate-500">{new Date(ev.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</td>
                          <td className={`py-1 pr-2 text-xs font-semibold ${ev.ok ? "text-emerald-700" : "text-red-700"}`}>{OUTCOME[ev.outcome] ?? ev.outcome}</td>
                          <td className="py-1 pr-2 font-mono text-xs">{ev.phone ?? "—"}</td>
                          <td className="py-1 text-xs text-slate-600">{ev.detail ?? ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </DashboardShell>
  );
}
