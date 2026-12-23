"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../lib/api";

type Channel = "INSTAGRAM" | "FACEBOOK" | "WEBCHAT" | "TELEGRAM";
type Binding = { channel: Channel; accountId: string; enabled: boolean; priority: number };
type Connection = { channel: Channel; accountId: string; label: string; available: boolean };
type Saved = { whatsappEnabled: boolean; bindings: Binding[]; revision: string };
type Capability = { channel: Channel; textLimit: number; replyButtonLimit: number; media: string[]; sessionHours: number | null; nodeTypes: string[]; triggers: string[] };
const labels: Record<Channel, string> = { INSTAGRAM: "Instagram", FACEBOOK: "Messenger", WEBCHAT: "Website chat", TELEGRAM: "Telegram" };
const rowKey = (row: Pick<Binding, "channel" | "accountId">) => `${row.channel}:${row.accountId}`;
const signature = (whatsapp: boolean, rows: Binding[]) => JSON.stringify([whatsapp, rows.filter(row => row.enabled).map(row => [rowKey(row), row.priority]).sort()]);

/** Explicit assignments reuse the server's versioned native flow runtime. */
export function FlowChannelBindings({ flowId, published, active, embedded = false }: { flowId: string; published: boolean; active: boolean; embedded?: boolean }) {
  const [session] = useState(captureBrowserSession);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [capabilities, setCapabilities] = useState<Capability[]>([]);
  const [bindings, setBindings] = useState<Binding[]>([]);
  const [whatsapp, setWhatsapp] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [accountChanged, setAccountChanged] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const generation = useRef(0);
  const mounted = useRef(false);
  const savingRef = useRef(false);
  const current = useCallback((request: number) => mounted.current && request === generation.current && browserSessionIsCurrent(session), [session]);
  const apply = (data: Saved) => { setSaved(data); setWhatsapp(data.whatsappEnabled); setBindings(data.bindings); };

  const load = useCallback(async () => {
    if (!browserSessionIsCurrent(session)) { setAccountChanged(true); return; }
    const request = ++generation.current;
    setLoading(true); setError(null); setNotice(null);
    try {
      const [choices, data, supported] = await Promise.all([
        api.get<{ options: Connection[] }>("/api/v1/flows/channel-options"),
        api.get<Saved>(`/api/v1/flows/${flowId}/channel-bindings`),
        api.get<{ channels: Capability[] }>("/api/v1/flows/channel-capabilities"),
      ]);
      if (!current(request)) return;
      setConnections(choices.options); setCapabilities(supported.channels);
      setSaved(data); setWhatsapp(data.whatsappEnabled); setBindings(data.bindings);
    } catch (err) {
      if (current(request)) setError(err instanceof ApiClientError ? err.message : "Reply channels could not load. Refresh to try again.");
    } finally { if (current(request)) setLoading(false); }
  }, [current, flowId, session]);

  useEffect(() => {
    mounted.current = true;
    const openFromHash = () => { if (window.location.hash === "#reply-channels") setExpanded(true); };
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    const checkSession = () => {
      if (browserSessionIsCurrent(session)) return;
      generation.current += 1; setAccountChanged(true); setSaved(null); setConnections([]); setBindings([]);
    };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession);
    window.addEventListener("storage", checkSession);
    void load();
    return () => {
      mounted.current = false; generation.current += 1;
      window.removeEventListener("hashchange", openFromHash);
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession);
      window.removeEventListener("storage", checkSession);
    };
  }, [load, session]);

  const dirty = saved !== null && signature(whatsapp, bindings) !== signature(saved.whatsappEnabled, saved.bindings);
  const invalidPriority = bindings.some(row => row.enabled && (!Number.isInteger(row.priority) || row.priority < 0 || row.priority > 1000));
  const rows = [...connections];
  for (const row of bindings) if (!rows.some(item => rowKey(item) === rowKey(row))) rows.push({ ...row, label: `Saved ${labels[row.channel]} connection`, available: false });

  async function save() {
    if (!saved || !dirty || invalidPriority || savingRef.current) return;
    if (!browserSessionIsCurrent(session)) { setAccountChanged(true); return; }
    const request = ++generation.current;
    savingRef.current = true; setSaving(true); setError(null); setNotice(null);
    try {
      const data = await api.put<Saved>(`/api/v1/flows/${flowId}/channel-bindings`, {
        whatsappEnabled: whatsapp, bindings: bindings.filter(row => row.enabled), expectedRevision: saved.revision,
      });
      if (current(request)) { apply(data); setNotice("Reply channels saved."); }
    } catch (err) {
      if (current(request)) setError(err instanceof ApiClientError ? err.message : "Reply channels could not save. Your selection is kept.");
    } finally { savingRef.current = false; if (current(request)) setSaving(false); }
  }

  return <details id="reply-channels" open={embedded || expanded} onToggle={event => setExpanded(event.currentTarget.open)} className={embedded ? "text-[var(--nx-text)]" : "mb-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 text-[var(--nx-text)]"}>
    <summary className={embedded ? "hidden" : "cursor-pointer text-sm font-semibold"}>Reply channels</summary>
    {accountChanged ? <p role="alert" className="nx-status-danger mt-3 rounded-lg border p-3 text-sm">The browser account changed. Reopen this chatbot before changing channels.</p> : <>
      <p className="mt-3 text-sm text-[var(--nx-muted)]">Choose where this chatbot answers. Save channel settings separately from the canvas. New native connections stay off until you select them.</p>
      {!published || !active ? <p className="mt-3 rounded-lg border border-[var(--nx-border)] p-3 text-sm">Publish and activate this chatbot before enabling a native reply channel. You can remove existing assignments.</p> : null}
      {error && <p role="alert" className="nx-status-danger mt-3 rounded-lg border p-3 text-sm">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-lg bg-[var(--nx-live-soft)] p-3 text-sm">{notice}</p>}
      {loading && <p role="status" className="mt-3 text-sm">Loading reply channels…</p>}
      {saved && !loading && <fieldset disabled={saving} className="mt-3 space-y-2">
        <legend className="sr-only">Chatbot channels</legend>
        <label className="flex items-start gap-3 rounded-lg border border-[var(--nx-border)] p-3 text-sm">
          <input type="checkbox" aria-label="WhatsApp" checked={whatsapp} onChange={event => { setWhatsapp(event.target.checked); setNotice(null); }} className="mt-1 size-4 shrink-0 accent-emerald-700" />
          <span><span className="font-medium">WhatsApp</span><span className="block text-[var(--nx-muted)]">Use the existing WhatsApp triggers and number rules. Turn off explicitly for a native-only chatbot.</span></span>
        </label>
        {rows.map(row => {
          const binding = bindings.find(item => rowKey(item) === rowKey(row));
          const checked = binding?.enabled === true;
          return <div key={rowKey(row)} className="flex flex-wrap items-start gap-3 rounded-lg border border-[var(--nx-border)] p-3 text-sm">
            <label className="flex min-w-0 flex-1 items-start gap-3">
              <input type="checkbox" checked={checked} disabled={!checked && (!row.available || !published || !active)} aria-label={`${labels[row.channel]} — ${row.label}`}
                onChange={event => { const enabled = event.target.checked; setNotice(null); setBindings(previous => [...previous.filter(item => rowKey(item) !== rowKey(row)), { channel: row.channel, accountId: row.accountId, enabled, priority: binding?.priority ?? 100 }]); }} className="mt-1 size-4 shrink-0 accent-emerald-700" />
              <span className="min-w-0"><span className="font-medium">{labels[row.channel]}</span><span className="block break-words text-[var(--nx-muted)]">{row.label}</span>
                {!row.available && <span className="nx-status-danger mt-1 block">Connection unavailable. Check Connected channels, or remove this assignment.</span>}</span>
            </label>
            <label className="text-xs text-[var(--nx-muted)]">Priority for {labels[row.channel]}
              <input aria-label={`Priority for ${labels[row.channel]} — ${row.label}`} type="number" min={0} max={1000} step={1} disabled={!checked} value={binding && !Number.isFinite(binding.priority) ? "" : binding?.priority ?? 100}
                onChange={event => { const priority = event.target.value === "" ? Number.NaN : Number(event.target.value); setNotice(null); setBindings(previous => previous.map(item => rowKey(item) === rowKey(row) ? { ...item, priority } : item)); }}
                className="mt-1 block w-24 rounded-xl border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] p-2 text-sm text-[var(--nx-text)]" />
            </label>
          </div>;
        })}
        {rows.length === 0 && <p className="text-sm text-[var(--nx-muted)]">Connect an available messaging account in Connected channels to use native replies.</p>}
        <p className="text-xs text-[var(--nx-muted)]">Lower priority runs first when several chatbots match the same connection. The server checks the published graph before enabling a channel.</p>
        {invalidPriority && <p role="alert" className="nx-status-danger text-sm">Use a whole-number priority from 0 to 1000.</p>}
      </fieldset>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={loading || saving || !dirty || invalidPriority} className="nx-workspace-button nx-workspace-button-primary min-h-10">{saving ? "Saving…" : "Save reply channels"}</button>
        <button type="button" disabled={loading || saving || dirty} onClick={() => void load()} className="nx-workspace-button min-h-10">Refresh channels</button>
        {dirty && <button type="button" disabled={saving} onClick={() => { if (saved) apply(saved); setError(null); setNotice(null); }} className="nx-workspace-button min-h-10">Discard channel changes</button>}
        <Link href="/channels" className="nx-workspace-button min-h-10">Connected channels</Link>
        {dirty && <span className="text-xs text-[var(--nx-muted)]">Unsaved channel changes</span>}
      </div>
      {capabilities.length > 0 && <details className="mt-3 text-xs text-[var(--nx-muted)]"><summary className="cursor-pointer">Supported native content</summary>
        {capabilities.map(item => <p key={item.channel} className="mt-2">{labels[item.channel]}: up to {item.textLimit} text characters, {item.replyButtonLimit} reply buttons, {item.media.length ? item.media.join(", ") : "no media"}. {item.channel === "TELEGRAM" ? "Observed authorized private chat and active bot required. Telegram has no Meta service-window countdown." : item.sessionHours === null ? "Active website session required." : `Reply window: ${item.sessionHours} hours.`} WhatsApp templates, forms and catalogs stay on WhatsApp.</p>)}
      </details>}
    </>}
  </details>;
}
