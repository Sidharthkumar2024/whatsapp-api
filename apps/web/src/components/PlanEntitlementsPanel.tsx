"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../lib/api";

type Channel = "WHATSAPP" | "INSTAGRAM" | "FACEBOOK" | "WEBCHAT" | "TELEGRAM";
interface Policy { version: 1; channels?: Partial<Record<Channel, { enabled?: boolean; connectionLimit?: number | null }>>; integrations?: { allowedTypes?: string[] | null; connectionLimit?: number | null } }
interface View { planId: string; entitlements: Policy | null; invalid: boolean; revision: string; channels: Channel[]; connectors: Array<{ provider: string; name: string }> }
const names: Record<Channel, string> = { WHATSAPP: "WhatsApp", INSTAGRAM: "Instagram", FACEBOOK: "Messenger", WEBCHAT: "Website chat", TELEGRAM: "Telegram" };
const capName = (channel: Channel) => channel === "TELEGRAM" ? "Telegram connected bot cap" : `${names[channel]} connected account cap`;
const field = "mt-1 block w-full rounded-lg border border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-3 py-2 text-sm text-[var(--nx-text)]";
const errorText = (error: unknown) => error instanceof ApiClientError ? error.message : "Plan policy could not be loaded or saved. Your selection is kept.";

/** Plan policy is saved independently, so changing access never submits prices. */
export function PlanEntitlementsPanel({ planId, canManage, onDirtyChange }: { planId: string; canManage: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const [session] = useState(captureBrowserSession);
  const [saved, setSaved] = useState<View | null>(null);
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [accountChanged, setAccountChanged] = useState(false);
  const [invalidFields, setInvalidFields] = useState<string[]>([]);
  const [conflict, setConflict] = useState(false);
  const generation = useRef(0), mounted = useRef(false), savingRef = useRef(false);
  const current = useCallback((request: number) => mounted.current && generation.current === request && browserSessionIsCurrent(session), [session]);
  const dirty = Boolean(saved && (saved.invalid || JSON.stringify(saved.entitlements) !== JSON.stringify(policy)));
  useEffect(() => { onDirtyChange?.(dirty); return () => onDirtyChange?.(false); }, [dirty, onDirtyChange]);
  const load = useCallback(async () => {
    if (!browserSessionIsCurrent(session)) { setAccountChanged(true); return; }
    const request = ++generation.current; setLoading(true); setError(null); setNotice(null);
    try {
      const data = await api.get<View>(`/api/v1/admin/plans/${planId}/entitlements`);
      if (current(request)) { setSaved(data); setPolicy(data.entitlements); setInvalidFields([]); setConflict(false); }
    } catch (caught) { if (current(request)) setError(errorText(caught)); }
    finally { if (current(request)) setLoading(false); }
  }, [current, planId, session]);
  useEffect(() => {
    mounted.current = true;
    const checkSession = () => { if (!browserSessionIsCurrent(session)) { generation.current += 1; setAccountChanged(true); setSaved(null); setPolicy(null); } };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession); window.addEventListener("storage", checkSession);
    void load();
    return () => { mounted.current = false; generation.current += 1; window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession); window.removeEventListener("storage", checkSession); };
  }, [load, session]);
  function changeChannel(channel: Channel, values: { enabled?: boolean; connectionLimit?: number | null }) {
    setNotice(null); setPolicy(previous => ({ ...(previous ?? { version: 1 }), channels: { ...previous?.channels, [channel]: { ...previous?.channels?.[channel], ...values } } }));
  }
  function changeIntegrations(values: NonNullable<Policy["integrations"]>) {
    setNotice(null); setPolicy(previous => ({ ...(previous ?? { version: 1 }), integrations: { ...previous?.integrations, ...values } }));
  }
  function changeLimit(key: string, value: string, update: (limit: number | null) => void) {
    const parsed = value === "" ? null : Number(value);
    const valid = parsed === null || Number.isInteger(parsed) && parsed >= 0 && parsed <= 2147483647;
    setInvalidFields(previous => valid ? previous.filter(item => item !== key) : [...new Set([...previous, key])]);
    update(parsed);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!saved || !canManage || !dirty || invalidFields.length || savingRef.current) return;
    if (!browserSessionIsCurrent(session)) { setAccountChanged(true); return; }
    const request = ++generation.current; savingRef.current = true; setSaving(true); setError(null); setNotice(null);
    try {
      const data = await api.put<View>(`/api/v1/admin/plans/${planId}/entitlements`, { entitlements: policy, expectedRevision: saved.revision });
      if (current(request)) { setSaved(data); setPolicy(data.entitlements); setConflict(false); setNotice("Channel and connector policy saved."); }
    } catch (caught) { if (current(request)) { setError(errorText(caught)); setConflict(caught instanceof ApiClientError && caught.status === 409); } }
    finally { savingRef.current = false; if (current(request)) setSaving(false); }
  }
  return <section aria-label="Plan channel and connector policy" className="min-w-0 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-[var(--nx-text)]">
    <h2 className="text-sm font-semibold">Channels &amp; integrations</h2>
    <p className="mt-1 text-xs text-[var(--nx-muted)]">Set access for this plan. Blank caps keep existing limits; zero prevents new connections and reactivation. Existing active connections can refresh their credentials.</p>
    {accountChanged ? <p role="alert" className="nx-status-danger mt-3 rounded-lg border p-3 text-sm">The browser account changed. Reopen Billing before changing plan policy.</p> : <>
      {loading && <p role="status" className="mt-3 text-sm">Loading plan policy…</p>}
      {error && <p role="alert" className="nx-status-danger mt-3 rounded-lg border p-3 text-sm">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-lg bg-[var(--nx-live-soft)] p-3 text-sm">{notice}</p>}
      {saved?.invalid && <p role="alert" className="nx-status-danger mt-3 rounded-lg border p-3 text-sm">The stored policy is invalid and cannot grant access. A platform owner can correct it or restore the legacy defaults below.</p>}
      {!canManage && <p className="mt-3 text-xs text-[var(--nx-muted)]">Only a platform owner can change plan access.</p>}
      {saved && !loading && <form onSubmit={event => void save(event)} className="mt-3 min-w-0">
        <fieldset disabled={!canManage || saving} className="min-w-0 space-y-3">
          <legend className="sr-only">Supported channels and connectors</legend>
          {saved.channels.map(channel => <div key={channel} className="grid min-w-0 gap-3 rounded-lg border border-[var(--nx-border)] p-3 sm:grid-cols-2">
            <label className="min-w-0 text-xs font-medium">{names[channel]} access
              <select aria-label={`${names[channel]} plan access`} value={policy?.channels?.[channel]?.enabled === undefined ? "default" : policy.channels[channel]?.enabled ? "on" : "off"} onChange={event => changeChannel(channel, { enabled: event.target.value === "default" ? undefined : event.target.value === "on" })} className={field}>
                <option value="default">{channel === "TELEGRAM" ? "Not included (default)" : "Use current defaults"}</option><option value="on">Included</option><option value="off">Excluded</option>
              </select>
            </label>
            {channel === "WEBCHAT" ? <p className="self-center text-xs text-[var(--nx-muted)]">One website chat account per workspace. Visitor sessions and chatbot assignments are separate.</p> : <label className="min-w-0 text-xs font-medium">{capName(channel)}
              <input aria-label={capName(channel)} type="number" min={0} max={2147483647} step={1} value={policy?.channels?.[channel]?.connectionLimit ?? ""} onChange={event => changeLimit(channel, event.target.value, connectionLimit => changeChannel(channel, { connectionLimit }))} className={field} />
            </label>}
            {channel === "TELEGRAM" && <p className="text-xs text-[var(--nx-muted)] sm:col-span-2">Telegram is not included by legacy or current defaults. Select Included to grant plan access; platform and workspace switches must also allow it. This does not connect a bot or enable automatic replies.</p>}
          </div>)}
          <p className="text-xs text-[var(--nx-muted)]">WhatsApp also follows the connected-number limit in the plan editor. The stricter cap applies. Excluding a channel stops its sends; reaching a cap alone preserves existing active sends and history.</p>
          <p className="text-xs text-[var(--nx-muted)]">Restoring legacy defaults keeps Telegram excluded.</p>
          <label className="block text-xs font-medium">Active catalog integration cap
            <input aria-label="Active catalog integration cap" type="number" min={0} max={2147483647} step={1} value={policy?.integrations?.connectionLimit ?? ""} onChange={event => changeLimit("integrations", event.target.value, connectionLimit => changeIntegrations({ connectionLimit }))} className={field} />
          </label>
          <p className="text-xs text-[var(--nx-muted)]">Applies to the connectors listed here. Dedicated payment and incoming webhook setup keep their existing controls.</p>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={policy?.integrations?.allowedTypes != null} onChange={event => changeIntegrations({ allowedTypes: event.target.checked ? [] : null })} className="mt-1 size-4 shrink-0 accent-emerald-700" /><span>Choose included integrations</span></label>
          {policy?.integrations?.allowedTypes != null && <div className="grid min-w-0 gap-2 sm:grid-cols-2">{saved.connectors.map(connector => <label key={connector.provider} className="flex min-w-0 items-start gap-2 rounded-lg border border-[var(--nx-border)] p-2 text-sm"><input type="checkbox" checked={policy.integrations?.allowedTypes?.includes(connector.provider) ?? false} onChange={event => changeIntegrations({ allowedTypes: event.target.checked ? [...policy.integrations?.allowedTypes ?? [], connector.provider] : policy.integrations?.allowedTypes?.filter(value => value !== connector.provider) })} className="mt-1 size-4 shrink-0 accent-emerald-700" /><span className="break-words">{connector.name}</span></label>)}</div>}
          {policy?.integrations?.allowedTypes?.length === 0 && <p className="nx-status-danger text-xs">No integrations selected. Connecting or using these connectors will be blocked until you select one or turn off the restriction.</p>}
          {invalidFields.length > 0 && <p role="alert" className="nx-status-danger text-sm">Caps must be whole numbers from 0 to 2,147,483,647.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={!dirty || invalidFields.length > 0} className="nx-workspace-button nx-workspace-button-primary min-h-11">{saving ? "Saving policy…" : "Save channel policy"}</button>
            <button type="button" disabled={policy === null && !saved.invalid} onClick={() => { setPolicy(null); setInvalidFields([]); setNotice(null); }} className="nx-workspace-button min-h-11">Use legacy defaults</button>
            {dirty && <button type="button" onClick={() => { setPolicy(saved.entitlements); setInvalidFields([]); setError(null); setNotice(null); }} className="nx-workspace-button min-h-11">Discard policy changes</button>}
          </div>
        </fieldset>
      </form>}
      <button type="button" disabled={loading || saving || dirty} onClick={() => void load()} className="nx-workspace-button mt-3 min-h-11">Refresh policy</button>
      {conflict && <button type="button" disabled={loading || saving} onClick={() => {
        if (window.confirm("Replace your unsaved policy selection with the latest saved policy?")) void load();
      }} className="nx-workspace-button ms-2 mt-3 min-h-11">Reload latest policy</button>}
      {dirty && <p className="mt-2 text-xs text-[var(--nx-muted)]">Unsaved policy changes</p>}
    </>}
  </section>;
}
