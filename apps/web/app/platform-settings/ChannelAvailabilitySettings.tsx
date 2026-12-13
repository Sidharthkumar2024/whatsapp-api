"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
import { SUPPORTED_CHANNELS, type ChannelAvailability, type SupportedChannel } from "../../src/lib/channelAvailability";

const button = "nx-workspace-button min-h-11 px-4";
export function ChannelAvailabilitySettings({ canEdit }: { canEdit: boolean }) {
  const [saved, setSaved] = useState<ChannelAvailability | null>(null);
  const [draft, setDraft] = useState<ChannelAvailability["channels"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [stale, setStale] = useState(false);
  const [changedAccount, setChangedAccount] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const dirty = saved && draft ? SUPPORTED_CHANNELS.some(channel => saved.channels[channel.key] !== draft[channel.key]) : false;
  const invalidate = useCallback(() => {
    controller.current?.abort(); setSaved(null); setDraft(null); setChangedAccount(true); setBusy(false); setLoading(false);
  }, []);
  const load = useCallback(async () => {
    controller.current?.abort(); const request = new AbortController(); controller.current = request;
    const session = captureBrowserSession(); setLoading(true); setError(""); setNotice("");
    try {
      const result = await api.get<ChannelAvailability>("/api/v1/admin/channel-availability", { signal: request.signal });
      if (request.signal.aborted) return;
      if (!browserSessionIsCurrent(session)) return invalidate();
      setSaved(result); setDraft({ ...result.channels }); setStale(false);
    } catch (e) {
      if (!request.signal.aborted) {
        if (!browserSessionIsCurrent(session)) return invalidate();
        setError(e instanceof ApiClientError ? e.message : "Channel availability could not load.");
      }
    } finally { if (!request.signal.aborted) setLoading(false); }
  }, [invalidate]);
  useEffect(() => {
    const session = captureBrowserSession(); const check = () => { if (!browserSessionIsCurrent(session)) invalidate(); };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, check); window.addEventListener("storage", check);
    void load();
    return () => { controller.current?.abort(); window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, check); window.removeEventListener("storage", check); };
  }, [load, invalidate]);
  async function save() {
    if (!canEdit || !saved || !draft || !dirty || busy || loading || stale) return;
    const channels = Object.fromEntries(SUPPORTED_CHANNELS.filter(channel => saved.channels[channel.key] !== draft[channel.key]).map(channel => [channel.key, draft[channel.key]])) as Partial<Record<SupportedChannel, boolean>>;
    const session = captureBrowserSession(); const request = new AbortController(); controller.current?.abort(); controller.current = request;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api.patch<ChannelAvailability>("/api/v1/admin/channel-availability", { channels, expectedUpdatedAt: saved.updatedAt }, { signal: request.signal });
      if (request.signal.aborted) return;
      if (!browserSessionIsCurrent(session)) return invalidate();
      setSaved(result); setDraft({ ...result.channels }); setNotice("Channel availability saved. Accounts receive the new menu choices when they reload; server restrictions apply to subsequent requests.");
    } catch (e) {
      if (!request.signal.aborted) {
        if (!browserSessionIsCurrent(session)) return invalidate();
        setStale(e instanceof ApiClientError && e.status === 409);
        setError(e instanceof ApiClientError ? e.message : "Availability could not save. Your choices are still here.");
      }
    } finally { if (!request.signal.aborted) setBusy(false); }
  }
  function refresh() {
    if (dirty && !window.confirm("Discard unsaved channel choices and load the current settings?")) return;
    void load();
  }
  return <section aria-labelledby="channel-availability-heading" className="nx-surface my-6 space-y-4 p-4 sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 id="channel-availability-heading" className="text-lg font-semibold text-[var(--nx-text)]">Channel availability</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">Choose which messaging channels accounts can use. Global restrictions also apply to partners and their customers. Turning a channel off keeps its saved data.</p></div><button type="button" className={button} disabled={busy || loading || changedAccount} onClick={refresh}>{stale ? "Reload current settings" : "Refresh availability"}</button></div>
    {loading && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading channel availability…</p>}
    {changedAccount && <p role="alert" className="text-sm text-[var(--nx-text)]">Your browser account changed. Reload this page to review the current account’s settings.</p>}
    {error && <p role="alert" className="rounded-xl border border-red-500 p-3 text-sm text-[var(--nx-text)]">{error}</p>}
    {notice && <p role="status" className="rounded-xl border border-[var(--nx-border-strong)] p-3 text-sm text-[var(--nx-text)]">{notice}</p>}
    {draft && <fieldset disabled={!canEdit || loading || busy || stale || changedAccount} className="grid gap-3 sm:grid-cols-2">{SUPPORTED_CHANNELS.map(channel => <label key={channel.key} className="flex min-h-16 items-center gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 text-sm text-[var(--nx-text)]"><input type="checkbox" className="size-5 shrink-0 accent-[#15803d]" checked={draft[channel.key]} onChange={event => { setDraft(current => current ? { ...current, [channel.key]: event.target.checked } : current); setNotice(""); }} /><span className="flex-1 font-medium">{channel.label}</span><span className="text-xs text-[var(--nx-muted)]">{draft[channel.key] ? "Available" : "Disabled"}</span></label>)}</fieldset>}
    <p className="text-xs text-[var(--nx-muted)]">Telegram starts excluded and also needs an explicitly included workspace plan, a verified bot and an installed webhook. Initial Telegram support is private plain text. Enabling a channel does not connect a provider, approve an API or change plan prices.</p>
    {canEdit && <button type="button" className={`${button} nx-workspace-button-primary`} disabled={!dirty || busy || loading || stale || changedAccount} onClick={() => void save()}>{busy ? "Saving…" : "Save channel availability"}</button>}
    {!canEdit && <p className="text-xs text-[var(--nx-muted)]">Platform Owner or Operations access is required to change channel availability.</p>}
  </section>;
}
