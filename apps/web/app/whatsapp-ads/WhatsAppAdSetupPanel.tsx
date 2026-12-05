"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiClientError, browserSessionIsCurrent, type BrowserSessionSnapshot } from "../../src/lib/api";
import { adPhoneTest, whatsappAdsError, whatsappAdsRequest, type WhatsAppAdsOptions, type WhatsAppAdSetup, type WhatsAppAdSetupList } from "../../src/lib/whatsappAds";

const field = "nx-workspace-field mt-1 block min-h-11 w-full text-base";
const button = "nx-workspace-button inline-flex min-h-11 items-center justify-center rounded-lg border px-4 py-2 text-sm disabled:opacity-60";
const NEW_FLOW = "__new-draft";
const suggestions = ["Hi! I would like to learn more about your services.", "Hello! Can you help me choose the right option?", "Hi! Please share the details and the next steps."];
type Draft = { phoneNumberId: string; adName: string; businessName: string; prefill: string; flowId: string };
const blank = (options: WhatsAppAdsOptions): Draft => ({ phoneNumberId: options.numbers.find(number => number.available)?.phoneNumberId ?? "", adName: "", businessName: "", prefill: "", flowId: "" });
const draftOf = (setup: WhatsAppAdSetup): Draft => ({ phoneNumberId: setup.phoneNumberId, adName: setup.adName, businessName: setup.businessName, prefill: setup.prefill, flowId: setup.flowId ?? "" });

export function WhatsAppAdSetupPanel({ options, session, refreshOptions, onNumberChange }: {
  options: WhatsAppAdsOptions; session: BrowserSessionSnapshot; refreshOptions: () => void; onNumberChange: (id: string) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => blank(options));
  const [baseline, setBaseline] = useState<Draft>(() => blank(options));
  const [saved, setSaved] = useState<WhatsAppAdSetup | null>(null);
  const [setups, setSetups] = useState<WhatsAppAdSetup[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [listBusy, setListBusy] = useState(false);
  const [detailBusy, setDetailBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const mounted = useRef(false);
  const saveLock = useRef(false);
  const createKey = useRef<string | null>(null);
  const listRequest = useRef<AbortController | null>(null);
  const detailRequest = useRef<AbortController | null>(null);
  const saveRequest = useRef<AbortController | null>(null);
  const current = useCallback(() => mounted.current && browserSessionIsCurrent(session), [session]);
  const number = options.numbers.find(row => row.phoneNumberId === draft.phoneNumberId);
  const selectedFlowAvailable = !draft.flowId || draft.flowId === NEW_FLOW || options.flows.some(row => row.id === draft.flowId);
  const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
  const phoneTest = adPhoneTest(number, draft.prefill);
  const apply = (setup: WhatsAppAdSetup) => { const next = draftOf(setup); setSaved(setup); setDraft(next); setBaseline(next); setConflict(false); createKey.current = null; };

  const loadList = useCallback(async (after?: string) => {
    listRequest.current?.abort(); const request = new AbortController(); listRequest.current = request;
    setListBusy(true);
    try {
      const data = await whatsappAdsRequest<WhatsAppAdSetupList>("get", `/setups${after ? `?cursor=${encodeURIComponent(after)}` : ""}`, session, undefined, request.signal);
      if (!request.signal.aborted && current()) { setSetups(previous => after ? [...previous, ...data.items.filter(item => !previous.some(old => old.id === item.id))] : data.items); setCursor(data.nextCursor); }
    } catch (cause) { if (!request.signal.aborted && current()) setError(whatsappAdsError(cause, "Saved setups could not load.")); }
    finally { if (current() && listRequest.current === request) setListBusy(false); }
  }, [current, session]);

  useEffect(() => {
    mounted.current = true; void loadList();
    return () => { mounted.current = false; listRequest.current?.abort(); detailRequest.current?.abort(); saveRequest.current?.abort(); };
  }, [loadList]);
  useEffect(() => { onNumberChange(number?.id ?? ""); }, [number?.id, onNumberChange]);

  function discardAllowed() { return !dirty || window.confirm("Replace the unsaved ad setup on this page?"); }
  function newSetup() {
    if (saveLock.current || detailBusy || !discardAllowed()) return;
    const next = blank(options); setDraft(next); setBaseline(next); setSaved(null); setError(null); setNotice(null); setConflict(false); createKey.current = null;
  }
  async function openSetup(id: string, force = false) {
    if (saveLock.current || detailBusy || (!force && !discardAllowed())) return;
    detailRequest.current?.abort(); const request = new AbortController(); detailRequest.current = request;
    setDetailBusy(true); setError(null); setNotice(null);
    try {
      const data = await whatsappAdsRequest<WhatsAppAdSetup>("get", `/setups/${encodeURIComponent(id)}`, session, undefined, request.signal);
      if (!request.signal.aborted && current()) apply(data);
    } catch (cause) { if (!request.signal.aborted && current()) setError(whatsappAdsError(cause, "This setup could not load. Your draft is unchanged.")); }
    finally { if (current() && detailRequest.current === request) setDetailBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveLock.current || !options.canManage || detailBusy || !current()) return;
    if (!number?.available || !number.senderRevision) { setError("Choose an available connected WhatsApp number, then refresh the setup options."); return; }
    if (draft.flowId === NEW_FLOW || !selectedFlowAvailable) { setError("Choose None or an available published chatbot before saving."); return; }
    if (!draft.prefill.trim() || draft.prefill.length > 300) { setError("Enter a prefilled message of 1 to 300 characters."); return; }
    const request = new AbortController(); saveRequest.current = request; saveLock.current = true; setSaving(true); setError(null); setNotice(null); setConflict(false);
    const content = { ...draft, flowId: draft.flowId || null, senderRevision: number.senderRevision };
    try {
      createKey.current ??= crypto.randomUUID();
      const data = await whatsappAdsRequest<WhatsAppAdSetup>(saved ? "patch" : "post", saved ? `/setups/${encodeURIComponent(saved.id)}` : "/setups", session,
        saved ? { ...content, expectedRevision: saved.revision } : { ...content, clientRequestKey: createKey.current }, request.signal);
      if (current() && !request.signal.aborted) { listRequest.current?.abort(); setListBusy(false); apply(data); setSetups(previous => [data, ...previous.filter(item => item.id !== data.id)]); setNotice("Ad setup saved. No ad was published and no message was sent."); }
    } catch (cause) {
      if (current() && !request.signal.aborted) { setError(whatsappAdsError(cause, "The setup could not be saved. Your draft is unchanged.")); setConflict(cause instanceof ApiClientError && cause.status === 409); }
    } finally { saveLock.current = false; if (current()) setSaving(false); }
  }
  async function copy() {
    if (!current() || !draft.prefill.trim()) return;
    try { await navigator.clipboard.writeText(draft.prefill); if (current()) setNotice("Prefilled message copied."); }
    catch { if (current()) setError("Clipboard access is unavailable. Select and copy the prefilled message below."); }
  }
  const locked = saving || detailBusy;
  return <section aria-label="WhatsApp ad setup" className="space-y-5">
    {error && <p role="alert" className="nx-status-danger rounded-xl border p-4 text-sm">{error}</p>}
    {notice && <p role="status" className="nx-status-success rounded-xl border p-4 text-sm">{notice}</p>}
    <div className="nx-surface flex flex-wrap items-end gap-3 p-4">
      <label className="min-w-0 flex-1 text-sm font-medium">Saved ad setup<select className={field} value={saved?.id ?? ""} disabled={locked} onChange={event => { if (event.target.value) void openSetup(event.target.value); else newSetup(); }}>
        <option value="">New setup</option>{setups.map(setup => <option key={setup.id} value={setup.id}>{setup.adName || "Untitled setup"}{!setup.numberAvailable ? " · number unavailable" : ""}</option>)}
      </select></label>
      <button type="button" className={button} disabled={locked || listBusy} onClick={() => { setError(null); void loadList(); }}>Refresh saved setups</button>
      {cursor && <button type="button" className={button} disabled={locked || listBusy} onClick={() => void loadList(cursor)}>Load more saved setups</button>}
      {options.canManage && <button type="button" className={button} disabled={locked} onClick={newSetup}>New setup</button>}
    </div>
    {conflict && saved && <button type="button" className={button} disabled={locked} onClick={() => { if (window.confirm("Reload this saved setup and replace your unsaved changes?")) void openSetup(saved.id, true); }}>Reload saved setup</button>}
    {!options.canManage && <p className="text-sm text-[var(--nx-muted)]">You can review saved ad setups. Your role cannot create or change them.</p>}
    {!options.numbers.some(row => row.available) && <div className="nx-status-danger space-y-2 rounded-xl border p-4 text-sm"><p>No connected WhatsApp number is available for a new ad setup.</p>{options.canManage && <Link href="/whatsapp-settings" className="font-semibold underline underline-offset-2">Check WhatsApp setup</Link>}</div>}
    {saved?.warnings.map(warning => <p key={warning} role="status" className="nx-status-danger rounded-lg border p-3 text-sm">{warning}</p>)}
    <form onSubmit={save} className="nx-surface space-y-5 p-5">
      <fieldset disabled={!options.canManage || locked} className="grid min-w-0 gap-5 sm:grid-cols-2">
        <label className="min-w-0 text-sm font-medium sm:col-span-2">WhatsApp number<select required className={field} value={draft.phoneNumberId} onChange={event => { setDraft(previous => ({ ...previous, phoneNumberId: event.target.value })); setNotice(null); }}>
          <option value="">Choose a connected number</option>
          {draft.phoneNumberId && !number && <option value={draft.phoneNumberId} disabled>Previously connected number · unavailable</option>}
          {options.numbers.map(row => <option key={row.id} value={row.phoneNumberId} disabled={!row.available}>{row.label || "WhatsApp number"}{row.displayPhoneNumber ? ` · ${row.displayPhoneNumber}` : ""}{!row.available ? " · unavailable" : ""}</option>)}
        </select>{number?.reason && <span className="mt-1 block text-xs text-[var(--nx-muted)]">{number.reason}</span>}</label>
        <label className="text-sm font-medium">Ad name (optional)<input className={field} value={draft.adName} maxLength={120} onChange={event => setDraft(previous => ({ ...previous, adName: event.target.value }))} /></label>
        <label className="text-sm font-medium">Business name (optional)<input className={field} value={draft.businessName} maxLength={120} onChange={event => setDraft(previous => ({ ...previous, businessName: event.target.value }))} /></label>
        <div className="sm:col-span-2"><label htmlFor="wa-ad-prefill" className="text-sm font-medium">Prefilled WhatsApp message</label><textarea id="wa-ad-prefill" aria-describedby="wa-ad-prefill-help" required className={`${field} min-h-28 resize-y`} value={draft.prefill} maxLength={300} onChange={event => { setDraft(previous => ({ ...previous, prefill: event.target.value })); setNotice(null); }} /><p id="wa-ad-prefill-help" className="mt-1 text-xs text-[var(--nx-muted)]">{draft.prefill.length}/300 characters. Customers can edit this before sending.</p></div>
        <div className="space-y-2 sm:col-span-2"><p className="text-sm font-medium">Try a starting message</p><div className="flex flex-wrap gap-2">{suggestions.map((text, index) => <button key={text} type="button" className={`${button} max-w-full justify-start text-left`} onClick={() => { if (!draft.prefill || window.confirm("Replace the current prefilled message with this suggestion?")) setDraft(previous => ({ ...previous, prefill: text })); }}>Suggestion {index + 1}: {text}</button>)}</div></div>
        <label className="min-w-0 text-sm font-medium sm:col-span-2">Chatbot choice<select className={field} value={draft.flowId} onChange={event => setDraft(previous => ({ ...previous, flowId: event.target.value }))}>
          <option value="">None</option>{!selectedFlowAvailable && <option value={draft.flowId} disabled>Previously selected chatbot · unavailable</option>}
          {options.flows.map(flow => <option key={flow.id} value={flow.id}>{flow.name}</option>)}{options.canCreateFlow && <option value={NEW_FLOW}>New chatbot draft…</option>}
        </select></label>
      </fieldset>
      <p className="text-sm text-[var(--nx-muted)]">This saves your chatbot choice. It does not turn automatic replies on or change an existing chatbot trigger.</p>
      {draft.flowId === NEW_FLOW && <div className="space-y-2 rounded-lg border border-[var(--nx-border)] p-3 text-sm"><p>Open Chatbots and choose New chatbot to create an inactive draft. When you are ready, publish it, refresh the options here and select it. Or choose None to continue without a chatbot.</p><Link href="/chatbot" target="_blank" rel="noopener noreferrer" className={button}>Create a chatbot draft</Link></div>}
      {draft.flowId && draft.flowId !== NEW_FLOW && selectedFlowAvailable && options.canCreateFlow && <Link href={`/flows/${encodeURIComponent(draft.flowId)}/edit`} target="_blank" rel="noopener noreferrer" className={button}>Review selected chatbot</Link>}
      <div className="flex flex-wrap gap-3"><button type="button" className={button} disabled={locked} onClick={refreshOptions}>Refresh numbers and chatbots</button>{options.canManage && <button type="submit" className={`${button} nx-workspace-button-primary`} disabled={locked || !number?.available || !draft.prefill.trim() || draft.flowId === NEW_FLOW || !selectedFlowAvailable}>{saving ? "Saving setup…" : "Save ad setup"}</button>}</div>
      <p className="text-xs text-[var(--nx-muted)]">Save an optional setup to reuse this message and chatbot choice later.</p>
    </form>
    <section aria-label="Ad handoff actions" className="nx-surface space-y-3 p-5"><h2 className="font-semibold">Continue in Meta</h2><p className="text-sm text-[var(--nx-muted)]">Create and review the ad in Meta Ads Manager. You choose the budget there and pay Meta directly. Opening the phone test does not send a message.</p><div className="flex flex-wrap gap-3">
      <button type="button" className={button} disabled={!draft.prefill.trim() || locked} onClick={() => void copy()}>Copy prefilled message</button>
      {phoneTest ? <a href={phoneTest} target="_blank" rel="noopener noreferrer" className={button}>Test on WhatsApp</a> : <button type="button" className={button} disabled>Test on WhatsApp</button>}
      <a href="https://adsmanager.facebook.com/adsmanager/" target="_blank" rel="noopener noreferrer" className={`${button} nx-workspace-button-primary`}>Open Meta Ads Manager</a>
    </div>{!phoneTest && <p className="text-xs text-[var(--nx-muted)]">A phone test needs an available visible telephone number and a prefilled message. Hidden or missing phone numbers stay private.</p>}</section>
  </section>;
}
