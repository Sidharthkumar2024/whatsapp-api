"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { io, type Socket } from "socket.io-client";
import { Phone, PhoneOff, Mic, MicOff, X, Volume2, VolumeX, RefreshCw, Settings2 } from "lucide-react";
import { Permissions } from "@nexaflow/shared";
import { API_BASE, AUTH_TOKEN_CHANGED_EVENT, captureBrowserSession, getBrowserAccessToken, type MeResponse } from "../lib/api";
import { callTokenAccount, callAccountIsCurrent, callAccountRequest, type CallAccount } from "../lib/whatsappCallAccount";
import { CallingNumberSettings } from "./CallingNumberSettings";
import { useCallRingtone } from "../hooks/useCallRingtone";
import { OWNED_CALL_ACTIVITY_EVENT } from "../lib/browserIdle";
import { WhatsAppCallRtc, type CallPhase } from "../lib/whatsappCallRtc";

import { START_WHATSAPP_CALL_EVENT, setWhatsAppCallsEnabled, type StartWhatsAppCall } from "../lib/whatsappCallUi";

interface CallItem { id: string; direction?: string; numberId: string | null; conversationId: string | null; caller: string; status: string; claimedByMe: boolean; createdAt: string; connectedAt: string | null; endedAt: string | null; endReason: string | null; durationSeconds: number | null; expiresAt: string; answerAvailable?: boolean; ringForMe?: boolean }
interface Outgoing extends StartWhatsAppCall { checking: boolean; busy: boolean; asked?: boolean; permission?: { canCall: boolean; canAsk: boolean; expiresAt: string | null; message: string } }
interface NumberItem { id: string; label: string; phone?: string; ringEnabled?: boolean }
interface Binding { account: CallAccount; generation: number }
const active = ["DIALING", "RINGING", "CLAIMED", "PRE_ACCEPTING", "PRE_ACCEPTED", "ACCEPTING", "CONNECTED"];
const path = "/api/v1/whatsapp-calls";
const CALL_STATUS_LABELS: Record<string, string> = { DIALING: "Calling", RINGING: "Ringing", CLAIMED: "Claimed", PRE_ACCEPTING: "Preparing audio", PRE_ACCEPTED: "Audio prepared", ACCEPTING: "Connecting", CONNECTED: "Connected", ENDING: "End confirmation pending", ENDED: "Ended", MISSED: "Missed", FAILED: "Failed", REJECTED: "Declined" };
const callStatusLabel = (call: CallItem) => call.endReason === "termination_unconfirmed" ? "End unconfirmed" : call.direction === "OUTBOUND" && call.status === "MISSED" ? "No answer" : CALL_STATUS_LABELS[call.status] ?? call.status.replaceAll("_", " ");
const callStatusTone = (call: CallItem) => call.endReason === "termination_unconfirmed" || call.status === "ENDING" ? "nx-status-warning" : call.status === "FAILED" ? "nx-status-danger" : call.status === "CONNECTED" ? "nx-status-success" : active.includes(call.status) ? "nx-status-info" : call.status === "MISSED" ? "nx-status-warning" : "nx-status-neutral";

/** Root-mounted: client-side navigation does not interrupt a call. All async work is account-bound. */
export function WhatsAppCalling() {
  const pathname = usePathname();
  const [enabled, setEnabled] = useState(false), [open, setOpen] = useState(false);
  const [calls, setCalls] = useState<CallItem[]>([]), [numbers, setNumbers] = useState<NumberItem[]>([]);
  const [numberFilter, setNumberFilter] = useState(""), [stateFilter, setStateFilter] = useState("");
  const [callId, setCallId] = useState<string>(), [phase, setPhase] = useState<CallPhase>();
  const [muted, setMuted] = useState(false), [error, setError] = useState("");
  const [numberStatus, setNumberStatus] = useState<Record<string, string>>({}), [canConfigure, setCanConfigure] = useState(false);
  const [settingsNumber,setSettingsNumber] = useState<string>();
  const [ringSaving,setRingSaving] = useState<string[]>([]);
  const [checkingNumbers, setCheckingNumbers] = useState<string[]>([]), [endingCalls, setEndingCalls] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false), [refreshedAt, setRefreshedAt] = useState<number>();
  const [dismissed, setDismissed] = useState<string[]>([]), [clock, setClock] = useState(Date.now());
  const launcher = useRef<HTMLButtonElement>(null), heading = useRef<HTMLHeadingElement>(null), focusPanel = useRef(false);
  const autoOpenSuppressed = useRef(new Set<string>()), settingsTrigger = useRef<HTMLElement | null>(null);
  const ice = useRef<RTCIceServer[]>([]), rtc = useRef<WhatsAppCallRtc | undefined>(undefined), audio = useRef<HTMLAudioElement>(null);
  const busy = useRef(false), selected = useRef<string | undefined>(undefined), mounted = useRef(true);
  const refreshSequence = useRef(0), appliedSequence = useRef(0);
  const panelId = useRef<string | undefined>(undefined);
  const [outgoing, setOutgoing] = useState<Outgoing | null>(null);
  const generation = useRef(0), binding = useRef<Binding | null>(null);
  // Rendered copy of the bound account; async work keeps checking the ref.
  const [account, setAccount] = useState<CallAccount | null>(null);
  const valid = useCallback((session: Binding) => mounted.current && binding.current === session && generation.current === session.generation && callAccountIsCurrent(session.account), []);
  const request = useCallback(<T,>(session: Binding, method: "get" | "post" | "put", target: string, body?: unknown) => callAccountRequest<T>(session.account, () => valid(session), method, target, body), [valid]);
  const reset = useCallback(() => {
    generation.current += 1; binding.current = null;
    // Stops tracks synchronously; old-account network cleanup is deliberately not replayed.
    rtc.current?.closeLocal(); rtc.current = undefined; selected.current = undefined; busy.current = false;
    setAccount(null); setEnabled(false); setOutgoing(null); setCalls([]); setNumbers([]); setNumberStatus({}); setDismissed([]); setOpen(false); setError(""); setPhase(undefined); setCallId(undefined); setSettingsNumber(undefined); setRingSaving([]); setNumberFilter(""); setStateFilter(""); setCanConfigure(false); setMuted(false);
    setCheckingNumbers([]); setEndingCalls([]); setRefreshing(false); setRefreshedAt(undefined); autoOpenSuppressed.current.clear();
  }, []);
  const refresh = useCallback(async (session = binding.current) => {
    if (!session || !valid(session)) return;
    const sequence = ++refreshSequence.current;
    const data = await request<{ calls: CallItem[]; numbers: NumberItem[] }>(session,"get",path);
    // History is bounded. A legitimately ongoing call can be older than that window.
    if (selected.current && !data.calls.some(call => call.id === selected.current)) {
      try {
        const current = await request<CallItem>(session,"get",`${path}/${encodeURIComponent(selected.current)}`);
        if (current?.claimedByMe && ["DIALING","CLAIMED","PRE_ACCEPTING","PRE_ACCEPTED","ACCEPTING","CONNECTED"].includes(current.status)) data.calls = [...data.calls,current];
      } catch { /* Missing scope or failed verification closes local media below. */ }
    }
    if (!valid(session) || sequence < appliedSequence.current) return;
    appliedSequence.current = sequence;
    setCalls(data.calls); setNumbers(data.numbers); setRefreshedAt(Date.now());
    const current = selected.current && data.calls.find(call => call.id === selected.current);
    if (selected.current && (!current || !active.includes(current.status))) rtc.current?.closeLocal();
  }, [request,valid]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; void rtc.current?.end(); }; }, []);
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()),1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    const session = binding.current;
    const identity = captureBrowserSession().identity;
    const publish = (active: boolean) => window.dispatchEvent(new CustomEvent(OWNED_CALL_ACTIVITY_EVENT, { detail: { identity, active } }));
    // Only this browser's validated, connected media transport counts as work.
    publish(phase === "connected" && Boolean(session && valid(session) && rtc.current));
    return () => { publish(false); };
  }, [phase, valid]);
  useEffect(() => {
    if (calls.some(call => call.status === "RINGING" && call.answerAvailable !== false && call.ringForMe !== false && !dismissed.includes(call.id) && !autoOpenSuppressed.current.has(call.id) && new Date(call.expiresAt).getTime() > clock)) setOpen(true);
  },[calls,dismissed,clock]);
  useEffect(() => { if (open && focusPanel.current) { focusPanel.current = false; heading.current?.focus(); } }, [open]);
  useEffect(() => {
    let cancelled = false, reconciling = false, unavailableUntil = 0;
    let socket: Socket | undefined;
    const reconcile = async () => {
      if (reconciling || cancelled || Date.now() < unavailableUntil) return;
      reconciling = true;
      let session = binding.current;
      try {
        if (!binding.current && !window.localStorage.getItem("nx_access")) { reset(); unavailableUntil = Infinity; return; }
        const token = await getBrowserAccessToken();
        if (cancelled) return;
        const account = callTokenAccount(token);
        if (!account) { reset(); unavailableUntil = Infinity; return; }
        if (!session || session.account.key !== account.key) {
          reset(); session = { account, generation: generation.current }; binding.current = session; setAccount(account);
        }
        const me = await request<MeResponse>(session,"get","/api/v1/auth/me");
        if (cancelled || !valid(session)) return;
        if (me.user.id !== account.userId || me.user.tenantId !== account.tenantId || me.user.role !== account.role) { reset(); return; }
        const discovery = await request<{ enabled: boolean; iceServers?: RTCIceServer[] }>(session,"get",`${path}/discovery`);
        if (cancelled || !valid(session)) return;
        if (!discovery.enabled) { reset(); unavailableUntil = Date.now()+60000; return; }
        ice.current = discovery.iceServers ?? []; setCanConfigure(me.user.role === "BUSINESS_ADMIN" && (!me.access || me.access.permissions.includes(Permissions.WABA_CONFIGURE))); setEnabled(true);
        panelId.current ??= crypto.randomUUID();
        void request(session,"post",`${path}/panel-presence`,{panelId:panelId.current,ready:true}).catch(()=>undefined);
        await refresh(session);
        if (!socket && !cancelled && valid(session)) {
          socket = io(API_BASE,{ path: "/realtime", auth: { token }, transports: ["websocket"], reconnection: true });
          const socketSession = session;
          socket.on("whatsapp-call:refresh",() => { void refresh(socketSession).catch(() => undefined); });
        } else if (socket) { socket.auth = { token }; }
      } catch { if (!cancelled && session && binding.current === session) { reset(); unavailableUntil = Date.now()+15000; } }
      finally { reconciling = false; }
    };
    const authChanged = () => {
      unavailableUntil = 0;
      const account = callTokenAccount(window.localStorage.getItem("nx_access"));
      if (!account || account.key !== binding.current?.account.key) { reset(); socket?.disconnect(); socket = undefined; }
      // Same identity token rotation preserves media; recheck current permissions without reload.
      void reconcile();
    };
    const storage = (event: StorageEvent) => { if (event.key === "nx_access" || event.key === null) authChanged(); };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT,authChanged); window.addEventListener("storage",storage);
    void reconcile();
    const timer = setInterval(() => { void reconcile(); },3000);
    return () => { cancelled = true; clearInterval(timer); socket?.disconnect(); window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT,authChanged); window.removeEventListener("storage",storage); };
  },[pathname,request,refresh,reset,valid]);

  useEffect(() => {
    const openSettings = (event: Event) => { const id=(event as CustomEvent<{numberId?:string}>).detail?.numberId; if (enabled&&canConfigure&&typeof id === "string"&&numbers.some(number=>number.id===id)) { settingsTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setSettingsNumber(id); } };
    window.addEventListener("nexaflow:open-calling-settings",openSettings);
    return()=>window.removeEventListener("nexaflow:open-calling-settings",openSettings);
  },[enabled,canConfigure,numbers]);
  const answer = async (call: CallItem) => {
    const session = binding.current;
    if (busy.current || !audio.current || !session || !valid(session)) return;
    busy.current = true; selected.current = call.id; setCallId(call.id); setError(""); setMuted(false);
    const transport = new WhatsAppCallRtc({
      claim: () => request(session,"post",`${path}/${call.id}/claim`,{}),
      preAccept: (claimToken,answer) => request(session,"post",`${path}/${call.id}/pre-accept`,{ claimToken,answer }),
      accept: claimToken => request(session,"post",`${path}/${call.id}/accept`,{ claimToken }),
      heartbeat: claimToken => request(session,"post",`${path}/${call.id}/heartbeat`,{ claimToken }),
      end: claimToken => request(session,"post",`${path}/${call.id}/end`,{ claimToken }),
    },audio.current,ice.current,next => { if (valid(session)) { setPhase(next); if (next === "ended") busy.current = false; } });
    rtc.current = transport;
    try { await transport.answer(); }
    catch (reason) { if (valid(session)) setError(reason instanceof Error ? reason.message : "Call could not connect."); }
    finally { if (valid(session)) await refresh(session).catch(() => undefined); }
  };
  const checkPermission = async (target: StartWhatsAppCall) => {
    const session = binding.current; if (!session || !valid(session)) return;
    setOutgoing({ ...target, checking: true, busy: false }); setError("");
    const mine = (old: Outgoing | null) => old?.conversationId === target.conversationId;
    try {
      const permission = await request<Outgoing["permission"]>(session,"get",`${path}/conversations/${encodeURIComponent(target.conversationId)}/permission`);
      if (valid(session)) setOutgoing(old => mine(old) ? { ...old!, checking: false, permission } : old);
    } catch (reason) {
      if (valid(session)) { setOutgoing(old => mine(old) ? { ...old!, checking: false } : old); setError(reason instanceof Error ? reason.message : "Calling could not be checked for this customer."); }
    }
  };
  const askPermission = async () => {
    const session = binding.current, target = outgoing; if (!session || !valid(session) || !target || target.busy) return;
    setOutgoing({ ...target, busy: true }); setError("");
    try { await request(session,"post",`${path}/conversations/${encodeURIComponent(target.conversationId)}/permission`,{}); if (valid(session)) setOutgoing({ ...target, busy: false, asked: true }); }
    catch (reason) { if (valid(session)) { setOutgoing({ ...target, busy: false }); setError(reason instanceof Error ? reason.message : "The request was not sent."); } }
  };
  const dial = async () => {
    const session = binding.current, target = outgoing;
    if (busy.current || !audio.current || !session || !valid(session) || !target) return;
    busy.current = true; selected.current = undefined; setCallId(undefined); setError(""); setMuted(false);
    let id = "";
    const transport = new WhatsAppCallRtc({
      claim: () => Promise.reject(new Error("This is an outgoing call.")),
      preAccept: () => Promise.reject(new Error("This is an outgoing call.")),
      accept: () => Promise.reject(new Error("This is an outgoing call.")),
      start: async offer => {
        const started = await request<{ id: string; claimToken: string }>(session,"post",`${path}/conversations/${encodeURIComponent(target.conversationId)}/start`,{ offer });
        id = started.id;
        // Select it only once it is in the list, or a slower refresh would close the new audio.
        await refresh(session).catch(() => undefined);
        if (valid(session)) { selected.current = id; setCallId(id); }
        return started;
      },
      progress: claimToken => request(session,"post",`${path}/${id}/progress`,{ claimToken }),
      heartbeat: claimToken => request(session,"post",`${path}/${id}/heartbeat`,{ claimToken }),
      end: claimToken => request(session,"post",`${path}/${id}/end`,{ claimToken }),
    },audio.current,ice.current,next => { if (valid(session)) { setPhase(next); if (next === "ended") busy.current = false; } });
    rtc.current = transport;
    try { await transport.dial(); if (valid(session)) setOutgoing(null); }
    catch (reason) {
      const last = id ? await request<CallItem>(session,"get",`${path}/${id}`).catch(() => null) : null;
      if (valid(session)) setError(last?.endReason === "customer_declined" ? `${target.name} declined the call.`
        : last?.endReason === "operator_hangup" ? "" : last ? `${target.name} did not answer.`
          : reason instanceof Error ? reason.message : "The call could not start.");
    }
    finally { if (valid(session)) await refresh(session).catch(() => undefined); }
  };
  const decline = async (id: string) => {
    const session = binding.current; if (!session || !valid(session) || endingCalls.includes(id)) return;
    setEndingCalls(old => [...old, id]);
    setError("");
    try { const result = await request<{ ended: boolean }>(session,"post",`${path}/${id}/end`,{}); if (valid(session) && !result.ended) setError("Meta has not confirmed the end yet; the server will retry."); await refresh(session); }
    catch (reason) { if (valid(session)) setError(reason instanceof Error ? reason.message : "Call could not be declined."); }
    finally { if (valid(session)) setEndingCalls(old => old.filter(call => call !== id)); }
  };
  const checkNumber = async (id: string) => {
    const session = binding.current; if (!session || !valid(session) || checkingNumbers.includes(id)) return;
    setCheckingNumbers(old => [...old, id]);
    try { const result = await request<{ enabled: boolean }>(session,"get",`${path}/numbers/${id}/status`); if (valid(session)) setNumberStatus(old => ({ ...old,[id]: result.enabled ? "Enabled at Meta" : "Disabled at Meta" })); }
    catch { if (valid(session)) setNumberStatus(old => ({ ...old,[id]: "Unavailable — check number eligibility" })); }
    finally { if (valid(session)) setCheckingNumbers(old => old.filter(number => number !== id)); }
  };
  const hangup = async () => {
    const session = binding.current;
    const confirmed = await rtc.current?.end();
    if (session && valid(session)) { if (!confirmed) setError("Microphone stopped. End confirmation is pending; the server will retry."); await refresh(session).catch(() => undefined); }
  };
  const settingsRequest = useCallback(<T,>(method:"get"|"post"|"put",target:string,body?:unknown):Promise<T> => { const session=binding.current;if(!session)return Promise.reject(new Error("Call account changed."));return request<T>(session,method,target,body); },[request]);
  const setPanelRing = async(id:string,value:boolean) => {
    const session=binding.current;if(!session||!valid(session)||ringSaving.includes(id))return;
    const before=numbers.find(number=>number.id===id)?.ringEnabled??true;
    setRingSaving(old=>[...old,id]);setNumbers(old=>old.map(number=>number.id===id?{...number,ringEnabled:value}:number));setCalls(old=>old.map(call=>call.numberId===id?{...call,ringForMe:value}:call));
    try{await request(session,"post",`${path}/numbers/${id}/ring-preference`,{enabled:value});await refresh(session);}
    catch(reason){if(valid(session)){setNumbers(old=>old.map(number=>number.id===id?{...number,ringEnabled:before}:number));setCalls(old=>old.map(call=>call.numberId===id?{...call,ringForMe:before}:call));setError(reason instanceof Error?reason.message:"Ring preference was not saved.");}}
    finally{if(valid(session))setRingSaving(old=>old.filter(item=>item!==id));}
  };
  const ringtone=useCallRingtone(enabled&&calls.some(call=>call.status==="RINGING"&&call.answerAvailable!==false&&call.ringForMe!==false&&!dismissed.includes(call.id)&&new Date(call.expiresAt).getTime()>clock),account?.key);
  const openPanel = () => {
    focusPanel.current = true;
    if (open) { focusPanel.current = false; heading.current?.focus(); }
    setOpen(true);
  };
  useEffect(() => {
    const show = () => { if (enabled) { focusPanel.current = true; setOpen(true); heading.current?.focus(); } };
    window.addEventListener("nexaflow:open-whatsapp-calls", show);
    return () => window.removeEventListener("nexaflow:open-whatsapp-calls", show);
  }, [enabled]);
  useEffect(() => { setWhatsAppCallsEnabled(enabled); return () => setWhatsAppCallsEnabled(false); }, [enabled]);
  const check = useRef(checkPermission);
  useEffect(() => { check.current = checkPermission; });
  useEffect(() => {
    const start = (event: Event) => {
      const detail = (event as CustomEvent<StartWhatsAppCall>).detail;
      if (!enabled || typeof detail?.conversationId !== "string") return;
      focusPanel.current = true; setOpen(true); heading.current?.focus();
      if (!busy.current) void check.current(detail);
    };
    window.addEventListener(START_WHATSAPP_CALL_EVENT, start);
    return () => window.removeEventListener(START_WHATSAPP_CALL_EVENT, start);
  }, [enabled]);
  const closePanel = () => {
    calls.filter(call => call.status === "RINGING").forEach(call => autoOpenSuppressed.current.add(call.id));
    setOpen(false);
    launcher.current?.focus();
  };
  const refreshPanel = async () => {
    const session = binding.current;
    if (!session || !valid(session) || refreshing) return;
    setRefreshing(true); setError("");
    try { await refresh(session); }
    catch (reason) { if (valid(session)) setError(reason instanceof Error ? reason.message : "Calls could not refresh. Try again."); }
    finally { if (valid(session)) setRefreshing(false); }
  };
  const closeSettings = () => {
    setSettingsNumber(undefined);
    requestAnimationFrame(() => { if (settingsTrigger.current?.isConnected) settingsTrigger.current.focus(); });
  };
  if (!enabled) return null;
  const ringing = calls.filter(call => call.status === "RINGING" && call.answerAvailable !== false && new Date(call.expiresAt).getTime() > clock && !dismissed.includes(call.id));
  const current = calls.find(call => call.id === callId);
  const connectedTime = new Date(current?.connectedAt ?? clock).getTime();
  const elapsed = Number.isFinite(connectedTime) ? Math.max(0, Math.floor((clock - connectedTime) / 1000)) : 0;
  const filteredCalls = calls.filter(call => (!numberFilter || call.numberId === numberFilter) && (!stateFilter || call.status === stateFilter));
  return <div data-portal-appearance-overlay>
    <audio ref={audio} autoPlay playsInline />
    <button ref={launcher} type="button" onClick={openPanel} className="nx-button nx-button-primary border-[#126641] bg-[#126641] text-white hover:bg-[#0b5133] fixed bottom-24 right-4 z-40 min-h-12 shadow-lg md:bottom-6" aria-label="Open WhatsApp calls" aria-expanded={open} aria-controls="whatsapp-calls-panel">
      <Phone className="h-4 w-4" aria-hidden="true" /> {phase === "connected" ? `${muted ? "Muted call" : "On call"} · ${elapsed}s` : phase && phase !== "ended" ? "Connecting call" : "WhatsApp calls"} {ringing.length > 0 && <span aria-label={`${ringing.length} incoming calls`}>({ringing.length})</span>}
    </button>
    {open && <section id="whatsapp-calls-panel" aria-label="WhatsApp calls" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closePanel(); } }} className="fixed bottom-4 right-4 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-2xl">
      <header className="flex items-start justify-between gap-3 border-b border-[var(--nx-border)] p-4">
        <div className="min-w-0"><h2 ref={heading} tabIndex={-1} className="rounded text-lg font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-focus-ring)]">WhatsApp calls</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Answer customers, or call them from their chat</p><Link href="/whatsapp-calls" className="mt-2 inline-flex min-h-10 items-center text-sm font-semibold text-[var(--nx-text)] underline underline-offset-4">View call history</Link></div>
        <button type="button" className="nx-button nx-workspace-button min-h-10 shrink-0" aria-label="Close calls panel" onClick={closePanel}><X className="h-4 w-4" aria-hidden="true" /></button>
      </header>
      <div className="min-w-0 space-y-4 overflow-y-auto p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="nx-button nx-workspace-button min-h-10" aria-pressed={ringtone.enabled} onClick={()=>{if(ringtone.enabled)ringtone.disable();else void ringtone.enable();}}>{ringtone.enabled?<Volume2 className="h-4 w-4" aria-hidden="true"/>:<VolumeX className="h-4 w-4" aria-hidden="true"/>}{ringtone.enabled?"Ringtone on — mute":"Enable ringtone in this tab"}</button>
          <button type="button" disabled={refreshing} className="nx-button nx-workspace-button min-h-10" onClick={() => void refreshPanel()}><RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />{refreshing ? "Refreshing…" : "Refresh WhatsApp calls"}</button>
        </div>
        <p className="text-xs text-[var(--nx-muted)]">Ringtone requires sound enabled in this browser tab. Microphone access is requested only when you answer or call.{refreshedAt && ` Last checked ${new Date(refreshedAt).toLocaleTimeString()}.`}</p>
        {ringtone.error&&<p role="alert" className="nx-status-danger rounded-xl border p-3 text-sm">{ringtone.error}</p>}
        {error && <p role="alert" className="nx-status-danger rounded-xl border p-3 text-sm">{error}</p>}
        {outgoing && (!phase || phase === "ended") && <section aria-label={`Call ${outgoing.name}`} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
          <p className="break-words font-semibold">Call {outgoing.name}</p>
          <p role="status" className="mt-1 text-sm text-[var(--nx-muted)]">{outgoing.checking ? "Checking with Meta…" : outgoing.asked ? "Request sent. You can call once they allow it." : outgoing.permission ? `${outgoing.permission.message}${outgoing.permission.canCall && outgoing.permission.expiresAt ? ` Allowed until ${new Date(outgoing.permission.expiresAt).toLocaleDateString()}.` : ""}` : "Calling is not available right now."}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {outgoing.permission?.canCall && <button type="button" className="nx-button nx-button-primary border-[#126641] bg-[#126641] text-white hover:bg-[#0b5133] min-h-10" onClick={() => { void dial(); }}><Phone className="h-4 w-4" aria-hidden="true" />Call now</button>}
            {outgoing.permission?.canAsk && !outgoing.asked && <button type="button" disabled={outgoing.busy} className="nx-button nx-button-primary border-[#126641] bg-[#126641] text-white hover:bg-[#0b5133] min-h-10" onClick={() => { void askPermission(); }}>{outgoing.busy ? "Sending…" : "Ask permission"}</button>}
            {!outgoing.checking && !outgoing.permission?.canCall && <button type="button" className="nx-button nx-workspace-button min-h-10" onClick={() => { void checkPermission(outgoing); }}>Check again</button>}
            <button type="button" className="nx-button nx-workspace-button min-h-10" onClick={() => { setOutgoing(null); setError(""); }}>Close</button>
          </div>
        </section>}
        {phase && phase !== "ended" && <div role="status" className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
          <p className="break-words font-semibold">{current?.caller ?? outgoing?.name ?? "WhatsApp caller"}</p><p className="mt-1 text-sm">{phase === "microphone" ? "Waiting for microphone permission" : phase === "ringing" ? "Ringing — waiting for them to answer" : phase === "connecting" ? "Connecting audio — microphone muted" : `Connected · ${elapsed}s`}</p>
          {current?.conversationId && <Link target="_blank" rel="noopener noreferrer" className="nx-button nx-workspace-button mt-3 min-h-10" href={`${account?.role === "AGENT" ? "/agent/inbox" : "/inbox"}?conversation=${encodeURIComponent(current.conversationId)}`}>Open chat</Link>}
          <div className="mt-3 flex flex-wrap gap-2">
            {phase === "connected" && <><button type="button" className="nx-button nx-workspace-button min-h-10" aria-pressed={muted} onClick={() => { rtc.current?.mute(!muted); setMuted(!muted); }}>{muted ? <MicOff className="h-4 w-4" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}{muted ? "Unmute" : "Mute"}</button><button type="button" className="nx-button nx-workspace-button min-h-10" onClick={() => { void audio.current?.play().catch(() => setError("Allow audio playback in this browser.")); }}>Play call audio</button></>}
            <button type="button" className="nx-button nx-workspace-button nx-button-danger min-h-12" style={{ minHeight: 48 }} onClick={() => { void hangup(); }}><PhoneOff className="h-4 w-4" aria-hidden="true" />Hang up</button>
          </div>
        </div>}
        {ringing.map(call => <div key={call.id} role="alert" className="rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] p-4">
          <p className="break-words font-semibold">Incoming call · {call.caller}</p><p className="mt-1 break-words text-sm text-[var(--nx-muted)]">{numbers.find(n => n.id === call.numberId)?.label ?? "WhatsApp number"}</p>
          <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={Boolean(phase && phase !== "ended") || endingCalls.includes(call.id)} className="nx-button nx-button-primary border-[#126641] bg-[#126641] text-white hover:bg-[#0b5133] min-h-10" onClick={() => { void answer(call); }}><Phone className="h-4 w-4" aria-hidden="true" />Answer</button><button type="button" disabled={endingCalls.includes(call.id)} className="nx-button nx-workspace-button nx-button-danger min-h-10" onClick={() => { void decline(call.id); }}>{endingCalls.includes(call.id) ? "Declining…" : "Decline"}</button><button type="button" className="nx-button nx-workspace-button min-h-10" onClick={() => { setDismissed(old => [...old,call.id]); closePanel(); }}>Not now</button></div>
        </div>)}
        <section aria-labelledby="whatsapp-call-history-title" className="min-w-0 space-y-3">
          <div><h3 id="whatsapp-call-history-title" className="font-semibold">Recent calls</h3><p className="mt-1 text-xs text-[var(--nx-muted)]">Latest 50 calls plus up to 10 of your ongoing calls. No calls are recorded.</p></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0"><label htmlFor="whatsapp-call-number-filter" className="text-sm font-medium">WhatsApp number</label><select id="whatsapp-call-number-filter" value={numberFilter} onChange={event => setNumberFilter(event.target.value)} className="nx-input mt-1 min-h-10 w-full"><option value="">All accessible numbers</option>{numbers.map(number => <option value={number.id} key={number.id}>{number.label}{number.phone ? ` · ${number.phone}` : ""}</option>)}</select></div>
            <div className="min-w-0"><label htmlFor="whatsapp-call-status-filter" className="text-sm font-medium">Call status</label><select id="whatsapp-call-status-filter" className="nx-input mt-1 min-h-10 w-full" value={stateFilter} onChange={event => setStateFilter(event.target.value)}><option value="">All statuses</option>{Object.entries(CALL_STATUS_LABELS).map(([status,label]) => <option key={status} value={status}>{label}</option>)}</select></div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-[var(--nx-muted)]">{filteredCalls.length} {filteredCalls.length === 1 ? "call" : "calls"} in this view</p>{(numberFilter || stateFilter) && <button type="button" className="nx-workspace-button min-h-10" onClick={() => { setNumberFilter(""); setStateFilter(""); }}>Clear call filters</button>}</div>
          {filteredCalls.map(call => <article className="rounded-xl border border-[var(--nx-border)] p-3 text-sm" key={call.id}><div className="flex flex-wrap items-start justify-between gap-2"><strong className="min-w-0 break-words">{call.caller}</strong><span className={`rounded-full border px-2 py-1 text-xs ${callStatusTone(call)}`}>{callStatusLabel(call)}</span></div><p className="mt-2 break-words text-xs text-[var(--nx-muted)]">{call.direction === "OUTBOUND" ? "Outgoing" : "Incoming"} · {numbers.find(number => number.id === call.numberId)?.label ?? "WhatsApp number"} · {new Date(call.createdAt).toLocaleString()}{call.durationSeconds !== null ? ` · ${call.durationSeconds}s` : ""}</p></article>)}
          {!filteredCalls.length && <p className="rounded-xl border border-dashed border-[var(--nx-border)] p-5 text-sm text-[var(--nx-muted)]">{calls.length ? "No calls match these filters." : "No calls yet."}</p>}
        </section>
        <section aria-labelledby="whatsapp-call-number-title" className="space-y-3 border-t border-[var(--nx-border)] pt-4">
          <div><h3 id="whatsapp-call-number-title" className="font-semibold">Numbers &amp; personal ringing</h3><p className="mt-1 text-xs text-[var(--nx-muted)]">Your ring preference affects this member’s panels. It does not change number access or team routing.</p></div>
          {!numbers.length && <p className="text-sm text-[var(--nx-muted)]">No accessible active numbers were returned.</p>}
          {numbers.map(number=><div className="min-w-0 rounded-xl border border-[var(--nx-border)] p-3 text-sm" key={number.id}><strong className="break-words">{number.label}</strong>{number.phone && <p className="mt-1 break-all text-xs text-[var(--nx-muted)]">{number.phone}</p>}<label className="mt-2 flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5 shrink-0" disabled={ringSaving.includes(number.id)} checked={number.ringEnabled!==false} onChange={event=>void setPanelRing(number.id,event.target.checked)}/>Ring my panel for {number.label}</label>{ringSaving.includes(number.id) && <p className="text-xs text-[var(--nx-muted)]">Saving ring preference…</p>}{canConfigure&&<><p className="mt-2 text-xs text-[var(--nx-muted)]">{numberStatus[number.id]??"Not checked at Meta"}</p><div className="mt-2 flex flex-wrap gap-2"><button type="button" disabled={checkingNumbers.includes(number.id)} className="nx-button nx-workspace-button min-h-10" onClick={()=>void checkNumber(number.id)}>{checkingNumbers.includes(number.id) ? "Checking status…" : "Check calling status"}</button><button type="button" className="nx-button nx-workspace-button min-h-10" onClick={event=>{ settingsTrigger.current = event.currentTarget; setSettingsNumber(number.id); }}><Settings2 className="h-4 w-4" aria-hidden="true" />Calling settings</button></div></>}</div>)}
        </section>
      </div>
    </section>}
    {settingsNumber&&account&&<CallingNumberSettings key={settingsNumber} numberId={settingsNumber} label={numbers.find(number=>number.id===settingsNumber)?.label??"WhatsApp number"} request={settingsRequest} onClose={closeSettings} onSaved={()=>{void refresh().catch(()=>undefined);}}/>}
  </div>;
}
