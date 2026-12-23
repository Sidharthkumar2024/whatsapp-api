"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../lib/api";

type Channel = "INSTAGRAM" | "FACEBOOK" | "WEBCHAT" | "TELEGRAM";
type Binding = { id?: string; channel: Channel; accountId: string; enabled: boolean };
type Connection = { channel: Channel; accountId: string; label: string; available: boolean; boundAgentId: string | null };
const LABELS: Record<Channel, string> = { INSTAGRAM: "Instagram", FACEBOOK: "Messenger", WEBCHAT: "Website chat", TELEGRAM: "Telegram" };
const keyFor = (row: Pick<Binding, "channel" | "accountId">) => `${row.channel}:${row.accountId}`;
const sameKeys = (a: string[], b: string[]) => a.length === b.length && a.every(key => b.includes(key));

/** Native AI bindings are independent of the existing WhatsApp default bot. */
export function AiAgentChannelBindings({ agentId, agentName, status }: {
  agentId: string; agentName: string; status: "DRAFT" | "ACTIVE" | "DISABLED" | "ARCHIVED";
}) {
  const [session] = useState(captureBrowserSession);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [bindings, setBindings] = useState<Binding[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [accountChanged, setAccountChanged] = useState(false);
  const sequence = useRef(0);
  const mounted = useRef(true);
  const inFlightSave = useRef(false);

  const load = useCallback(async () => {
    const request = ++sequence.current;
    if (!browserSessionIsCurrent(session)) { setAccountChanged(true); return; }
    setState("loading"); setError(null); setNotice(null);
    try {
      const [choices, saved] = await Promise.all([
        api.get<{ options: Connection[] }>("/api/v1/ai-agents/channel-options"),
        api.get<{ bindings: Binding[] }>(`/api/v1/ai-agents/${agentId}/channel-bindings`),
      ]);
      if (!mounted.current || request !== sequence.current || !browserSessionIsCurrent(session)) return;
      setConnections(choices.options); setBindings(saved.bindings);
      setSelected(saved.bindings.filter(row => row.enabled).map(keyFor));
      setState("ready");
    } catch (err) {
      if (!mounted.current || request !== sequence.current || !browserSessionIsCurrent(session)) return;
      setError(err instanceof ApiClientError ? err.message : "Reply channels could not load.");
      setConnections([]); setBindings([]); setSelected([]); setState("error");
    }
  }, [agentId, session]);

  useEffect(() => {
    mounted.current = true;
    const checkSession = () => {
      if (browserSessionIsCurrent(session)) return;
      sequence.current += 1; setAccountChanged(true);
      setConnections([]); setBindings([]); setSelected([]); setError(null); setNotice(null);
    };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession);
    window.addEventListener("storage", checkSession);
    void load();
    return () => {
      mounted.current = false; sequence.current += 1;
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession);
      window.removeEventListener("storage", checkSession);
    };
  }, [load, session]);

  if (accountChanged) return <p role="status" className="nx-status-danger rounded-xl border p-4 text-sm">The browser account changed. Reopen Bots &amp; playground before changing reply channels.</p>;

  const rows = [...connections];
  for (const binding of bindings) {
    if (!rows.some(row => keyFor(row) === keyFor(binding))) {
      rows.push({ ...binding, label: `Saved ${LABELS[binding.channel]} connection`, available: false, boundAgentId: agentId });
    }
  }
  const savedKeys = bindings.filter(row => row.enabled).map(keyFor);
  const dirty = !sameKeys(selected, savedKeys);

  async function save() {
    if (inFlightSave.current || state !== "ready" || !dirty) return;
    if (!browserSessionIsCurrent(session)) { setAccountChanged(true); return; }
    const request = ++sequence.current;
    const payload = rows.filter(row => selected.includes(keyFor(row))).map(({ channel, accountId }) => ({ channel, accountId, enabled: true }));
    inFlightSave.current = true; setSaving(true); setError(null); setNotice(null);
    try {
      const result = await api.put<{ bindings: Binding[] }>(`/api/v1/ai-agents/${agentId}/channel-bindings`, { bindings: payload });
      if (!mounted.current || request !== sequence.current || !browserSessionIsCurrent(session)) return;
      setBindings(result.bindings); setSelected(result.bindings.filter(row => row.enabled).map(keyFor));
      setNotice(status === "ACTIVE" ? "Reply channels saved. Use Test bot to check its answers." : "Reply channels saved. Publish the bot before it can answer customers.");
    } catch (err) {
      if (!mounted.current || request !== sequence.current || !browserSessionIsCurrent(session)) return;
      setError(err instanceof ApiClientError ? err.message : "Reply channels could not save. Your selection is kept; retry when ready.");
    } finally {
      inFlightSave.current = false;
      if (mounted.current && request === sequence.current) setSaving(false);
    }
  }

  return <section aria-label={`Reply channels for ${agentName}`} className="min-w-0 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-base font-semibold">Reply channels</h2>
        <p className="mt-1 break-words text-sm text-[var(--nx-muted)]">Choose where {agentName} answers incoming messages. New connections stay off until you select and save them.</p>
      </div>
      <button type="button" aria-label="Reload channel connections" disabled={saving || state === "loading"} onClick={() => void load()} className="nx-workspace-button min-h-10 gap-2 px-3"><RefreshCw size={16} aria-hidden="true" />Refresh</button>
    </div>
    <p className="mt-2 text-xs text-[var(--nx-muted)]">Instagram, Messenger and Website chat support AI answers from your knowledge base and handoff to your team. Assign visual chatbot channels separately in Automation.</p>
    {rows.some(row => row.channel === "TELEGRAM") && <p className="mt-2 text-xs text-[var(--nx-muted)]">Telegram supports plain-text AI answers in observed private bot chats, with the same human handoff controls. Media, groups and channels are unavailable. Selecting a bot here does not send a message.</p>}
    {status !== "ACTIVE" && <p className="mt-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm">This bot is {status.toLowerCase()}. Publish it before enabling reply channels. You can remove existing assignments.</p>}
    {error && <p role="alert" className="nx-status-danger mt-3 rounded-xl border p-3 text-sm">{error}</p>}
    {notice && <p role="status" className="mt-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-live-soft)] p-3 text-sm text-[var(--nx-text)]">{notice}</p>}
    {state === "loading" && <p role="status" className="mt-4 text-sm text-[var(--nx-muted)]">Loading reply channels…</p>}
    {state === "ready" && <>
      <fieldset disabled={saving} className="mt-4 min-w-0 space-y-2">
        <legend className="sr-only">Connections for this bot</legend>
        {rows.map(row => {
          const key = keyFor(row), checked = selected.includes(key);
          const ownedElsewhere = Boolean(row.boundAgentId && row.boundAgentId !== agentId);
          const unavailable = !row.available || ownedElsewhere || status !== "ACTIVE";
          return <label key={key} className="flex min-w-0 items-start gap-3 rounded-xl border border-[var(--nx-border)] p-3">
            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-emerald-700" aria-label={`${LABELS[row.channel]} — ${row.label}`} checked={checked} disabled={unavailable && !checked} onChange={event => {
              setSelected(current => event.target.checked ? [...current, key] : current.filter(value => value !== key));
              setError(null); setNotice(null);
            }} />
            <span className="min-w-0 text-sm"><span className="block font-medium">{LABELS[row.channel]}</span><span className="mt-0.5 block break-words text-[var(--nx-muted)]">{row.label}</span>
              {ownedElsewhere ? <span className="mt-1 block text-xs text-[var(--nx-muted)]">Assigned to another bot. Remove that assignment before choosing this connection.</span> : !row.available ? <span className="nx-status-danger mt-1 block rounded px-2 py-1 text-xs">Connection unavailable. Check Connected channels and workspace access. You can remove its saved assignment.</span> : <span className="mt-1 block text-xs text-[var(--nx-muted)]">{checked ? "Selected" : "Off"}</span>}
            </span>
          </label>;
        })}
        {rows.length === 0 && <p className="text-sm text-[var(--nx-muted)]">No supported connections are available yet.</p>}
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4" disabled={saving || !dirty} onClick={() => void save()}>{saving ? "Saving…" : "Save reply channels"}</button>
        <Link className="nx-workspace-button min-h-10 px-3" href="/channels">Connected channels</Link>
        {dirty && <span className="text-xs text-[var(--nx-muted)]">Unsaved changes</span>}
      </div>
    </>}
  </section>;
}
