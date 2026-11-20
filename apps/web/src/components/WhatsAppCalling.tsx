"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { io, type Socket } from "socket.io-client";
import { Phone, PhoneOff, Mic, MicOff, X, Volume2, VolumeX } from "lucide-react";
import { API_BASE, AUTH_TOKEN_CHANGED_EVENT, getBrowserAccessToken, type MeResponse } from "../lib/api";
import { callTokenAccount, callAccountIsCurrent, callAccountRequest, type CallAccount } from "../lib/whatsappCallAccount";
import { CallingNumberSettings } from "./CallingNumberSettings";
import { useCallRingtone } from "../hooks/useCallRingtone";
import { WhatsAppCallRtc, type CallPhase } from "../lib/whatsappCallRtc";

interface CallItem { id: string; numberId: string | null; conversationId: string | null; caller: string; status: string; claimedByMe: boolean; createdAt: string; connectedAt: string | null; endedAt: string | null; endReason: string | null; durationSeconds: number | null; expiresAt: string; answerAvailable?: boolean; ringForMe?: boolean }
interface NumberItem { id: string; label: string; phone?: string; ringEnabled?: boolean }
interface Binding { account: CallAccount; generation: number }
const active = ["RINGING", "CLAIMED", "PRE_ACCEPTING", "PRE_ACCEPTED", "ACCEPTING", "CONNECTED"];
const path = "/api/v1/whatsapp-calls";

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
  const [dismissed, setDismissed] = useState<string[]>([]), [clock, setClock] = useState(Date.now());
  const ice = useRef<RTCIceServer[]>([]), rtc = useRef<WhatsAppCallRtc | undefined>(undefined), audio = useRef<HTMLAudioElement>(null);
  const busy = useRef(false), selected = useRef<string | undefined>(undefined), mounted = useRef(true);
  const refreshSequence = useRef(0), appliedSequence = useRef(0);
  const panelId = useRef<string | undefined>(undefined);
  const generation = useRef(0), binding = useRef<Binding | null>(null);
  const valid = useCallback((session: Binding) => mounted.current && binding.current === session && generation.current === session.generation && callAccountIsCurrent(session.account), []);
  const request = useCallback(<T,>(session: Binding, method: "get" | "post" | "put", target: string, body?: unknown) => callAccountRequest<T>(session.account, () => valid(session), method, target, body), [valid]);
  const reset = useCallback(() => {
    generation.current += 1; binding.current = null;
    // Stops tracks synchronously; old-account network cleanup is deliberately not replayed.
    rtc.current?.closeLocal(); rtc.current = undefined; selected.current = undefined; busy.current = false;
    setEnabled(false); setCalls([]); setNumbers([]); setNumberStatus({}); setDismissed([]); setOpen(false); setError(""); setPhase(undefined); setCallId(undefined); setSettingsNumber(undefined); setRingSaving([]); setNumberFilter(""); setStateFilter(""); setCanConfigure(false); setMuted(false);
  }, []);
  const refresh = useCallback(async (session = binding.current) => {
    if (!session || !valid(session)) return;
    const sequence = ++refreshSequence.current;
    const data = await request<{ calls: CallItem[]; numbers: NumberItem[] }>(session,"get",path);
    // History is bounded. A legitimately ongoing call can be older than that window.
    if (selected.current && !data.calls.some(call => call.id === selected.current)) {
      try {
        const current = await request<CallItem>(session,"get",`${path}/${encodeURIComponent(selected.current)}`);
        if (current?.claimedByMe && ["CLAIMED","PRE_ACCEPTING","PRE_ACCEPTED","ACCEPTING","CONNECTED"].includes(current.status)) data.calls = [...data.calls,current];
      } catch { /* Missing scope or failed verification closes local media below. */ }
    }
    if (!valid(session) || sequence < appliedSequence.current) return;
    appliedSequence.current = sequence;
    setCalls(data.calls); setNumbers(data.numbers);
    const current = selected.current && data.calls.find(call => call.id === selected.current);
    if (selected.current && (!current || !active.includes(current.status))) rtc.current?.closeLocal();
  }, [request,valid]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; void rtc.current?.end(); }; }, []);
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()),1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (calls.some(call => call.status === "RINGING" && call.answerAvailable !== false && call.ringForMe !== false && !dismissed.includes(call.id) && new Date(call.expiresAt).getTime() > clock)) setOpen(true);
  },[calls,dismissed,clock]);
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
          reset(); session = { account, generation: generation.current }; binding.current = session;
        }
        const me = await request<MeResponse>(session,"get","/api/v1/auth/me");
        if (cancelled || !valid(session)) return;
        if (me.user.id !== account.userId || me.user.tenantId !== account.tenantId || me.user.role !== account.role) { reset(); return; }
        const discovery = await request<{ enabled: boolean; iceServers?: RTCIceServer[] }>(session,"get",`${path}/discovery`);
        if (cancelled || !valid(session)) return;
        if (!discovery.enabled) { reset(); unavailableUntil = Date.now()+60000; return; }
        ice.current = discovery.iceServers ?? []; setCanConfigure(me.user.role === "BUSINESS_ADMIN"); setEnabled(true);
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
    const openSettings = (event: Event) => { const id=(event as CustomEvent<{numberId?:string}>).detail?.numberId; if (enabled&&canConfigure&&typeof id === "string"&&numbers.some(number=>number.id===id)) setSettingsNumber(id); };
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
  const decline = async (id: string) => {
    const session = binding.current; if (!session || !valid(session)) return;
    setError("");
    try { const result = await request<{ ended: boolean }>(session,"post",`${path}/${id}/end`,{}); if (valid(session) && !result.ended) setError("Meta has not confirmed the end yet; the server will retry."); await refresh(session); }
    catch (reason) { if (valid(session)) setError(reason instanceof Error ? reason.message : "Call could not be declined."); }
  };
  const checkNumber = async (id: string) => {
    const session = binding.current; if (!session || !valid(session)) return;
    try { const result = await request<{ enabled: boolean }>(session,"get",`${path}/numbers/${id}/status`); if (valid(session)) setNumberStatus(old => ({ ...old,[id]: result.enabled ? "Enabled at Meta" : "Disabled at Meta" })); }
    catch { if (valid(session)) setNumberStatus(old => ({ ...old,[id]: "Unavailable — check number eligibility" })); }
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
  const ringtone=useCallRingtone(enabled&&calls.some(call=>call.status==="RINGING"&&call.answerAvailable!==false&&call.ringForMe!==false&&!dismissed.includes(call.id)&&new Date(call.expiresAt).getTime()>clock),binding.current?.account.key);
  if (!enabled) return null;
  const ringing = calls.filter(call => call.status === "RINGING" && call.answerAvailable !== false && new Date(call.expiresAt).getTime() > clock && !dismissed.includes(call.id));
  const current = calls.find(call => call.id === callId);
  return <div data-portal-appearance-overlay>
    <audio ref={audio} autoPlay playsInline />
    <button type="button" onClick={() => setOpen(true)} className="nx-button nx-button-primary border-[#126641] bg-[#126641] text-white hover:bg-[#0b5133] fixed bottom-24 right-4 z-40 min-h-12 shadow-lg md:bottom-6" aria-label="Open WhatsApp calls">
      <Phone className="h-4 w-4" /> {phase === "connected" ? `${muted ? "Muted call" : "On call"} · ${Math.max(0,Math.floor((clock-new Date(calls.find(call=>call.id===callId)?.connectedAt??clock).getTime())/1000))}s` : phase && phase !== "ended" ? "Connecting call" : "WhatsApp calls"} {ringing.length > 0 && <span aria-label={`${ringing.length} incoming calls`}>({ringing.length})</span>}
    </button>
    {open && <section aria-label="WhatsApp calls" className="fixed bottom-4 right-4 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-2xl">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--nx-border)] p-4"><div><h2 className="text-lg font-bold">WhatsApp calls</h2><p className="text-sm text-[var(--nx-muted)]">Incoming audio · calls on your accessible numbers</p></div><button className="nx-button nx-workspace-button min-h-11" aria-label="Close calls panel" onClick={() => setOpen(false)}><X className="h-4 w-4" /></button></header>
      <div className="space-y-4 overflow-y-auto p-4">
        <button type="button" className="nx-button nx-workspace-button min-h-11" onClick={()=>{if(ringtone.enabled)ringtone.disable();else void ringtone.enable();}}>{ringtone.enabled?<Volume2 className="h-4 w-4"/>:<VolumeX className="h-4 w-4"/>}{ringtone.enabled?"Ringtone on — mute":"Enable ringtone in this tab"}</button>
        {ringtone.error&&<p role="alert" className="text-sm">{ringtone.error}</p>}
        {error && <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm">{error}</p>}
        {phase && phase !== "ended" && <div role="status" className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
          <p className="font-semibold">{current?.caller ?? "WhatsApp caller"}</p><p className="mt-1 text-sm">{phase === "microphone" ? "Waiting for microphone permission" : phase === "connecting" ? "Connecting audio — microphone muted" : `Connected · ${Math.max(0,Math.floor((clock - new Date(current?.connectedAt ?? clock).getTime())/1000))}s`}</p>
          {current?.conversationId && <Link target="_blank" rel="noopener noreferrer" className="nx-button nx-workspace-button mt-3 min-h-11" href={`${binding.current?.account.role === "AGENT" ? "/agent/inbox" : "/inbox"}?conversation=${encodeURIComponent(current.conversationId)}`}>Open chat</Link>}
          <div className="mt-3 flex flex-wrap gap-2">
            {phase === "connected" && <><button className="nx-button nx-workspace-button min-h-12" onClick={() => { rtc.current?.mute(!muted); setMuted(!muted); }}>{muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}{muted ? "Unmute" : "Mute"}</button><button className="nx-button nx-workspace-button min-h-12" onClick={() => { void audio.current?.play().catch(() => setError("Allow audio playback in this browser.")); }}>Play call audio</button></>}
            <button className="nx-button nx-workspace-button min-h-12" onClick={() => { void hangup(); }}><PhoneOff className="h-4 w-4" />Hang up</button>
          </div>
        </div>}
        {ringing.map(call => <div key={call.id} role="alert" className="rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] p-4">
          <p className="font-semibold">Incoming call · {call.caller}</p><p className="mt-1 text-sm text-[var(--nx-muted)]">{numbers.find(n => n.id === call.numberId)?.label ?? "WhatsApp number"}</p>
          <div className="mt-3 flex gap-2"><button disabled={Boolean(phase && phase !== "ended")} className="nx-button nx-button-primary border-[#126641] bg-[#126641] text-white hover:bg-[#0b5133] min-h-12" onClick={() => { void answer(call); }}><Phone className="h-4 w-4" />Answer</button><button className="nx-button nx-workspace-button min-h-12" onClick={() => { void decline(call.id); }}>Decline</button><button className="nx-button nx-workspace-button min-h-12" onClick={() => { setDismissed(old => [...old,call.id]); setOpen(false); }}>Not now</button></div>
        </div>)}
        <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium">WhatsApp number<select value={numberFilter} onChange={event => setNumberFilter(event.target.value)} className="nx-input mt-1 min-h-12 w-full"><option value="">All accessible numbers</option>{numbers.map(number => <option value={number.id} key={number.id}>{number.label}{number.phone ? ` · ${number.phone}` : ""}</option>)}</select></label><label className="text-sm font-medium">Call status<select className="nx-input mt-1 min-h-12 w-full" value={stateFilter} onChange={event => setStateFilter(event.target.value)}><option value="">All statuses</option>{["RINGING", "CONNECTED", "ENDED", "MISSED", "FAILED", "REJECTED"].map(status => <option key={status}>{status}</option>)}</select></label></div>
        <div className="space-y-3">{numbers.map(number=><div className="rounded-xl border border-[var(--nx-border)] p-3 text-sm" key={number.id}><strong>{number.label}</strong><label className="mt-2 flex min-h-11 items-center gap-2"><input type="checkbox" className="h-5 w-5" disabled={ringSaving.includes(number.id)} checked={number.ringEnabled!==false} onChange={event=>void setPanelRing(number.id,event.target.checked)}/>Ring my panel for {number.label}</label>{canConfigure&&<><p className="mt-1 text-[var(--nx-muted)]">{numberStatus[number.id]??"Not checked at Meta"}</p><div className="mt-2 flex flex-wrap gap-2"><button className="nx-button nx-workspace-button min-h-11" onClick={()=>void checkNumber(number.id)}>Check calling status</button><button className="nx-button nx-workspace-button min-h-11" onClick={()=>setSettingsNumber(number.id)}>Calling settings</button></div></>}</div>)}</div>
        <div><h3 className="font-semibold">Recent calls</h3><p className="mt-1 text-xs text-[var(--nx-muted)]">Latest 50 calls plus up to 10 of your ongoing calls. No calls are recorded.</p>{calls.filter(call => (!numberFilter || call.numberId === numberFilter) && (!stateFilter || call.status === stateFilter)).map(call => <div className="mt-2 rounded-xl border border-[var(--nx-border)] p-3 text-sm" key={call.id}><div className="flex flex-wrap justify-between gap-2"><strong>{call.caller}</strong><span>{call.status === "ENDING" ? "End confirmation pending" : call.endReason === "termination_unconfirmed" ? "End unconfirmed" : call.status}</span></div><p className="mt-1 text-[var(--nx-muted)]">{new Date(call.createdAt).toLocaleString()}{call.durationSeconds !== null ? ` · ${call.durationSeconds}s` : ""}</p></div>)}{calls.length === 0 && <p className="py-5 text-sm text-[var(--nx-muted)]">No incoming calls yet.</p>}</div>
      </div>
    </section>}
    {settingsNumber&&binding.current&&<CallingNumberSettings numberId={settingsNumber} label={numbers.find(number=>number.id===settingsNumber)?.label??"WhatsApp number"} request={settingsRequest} onClose={()=>setSettingsNumber(undefined)} onSaved={()=>{void refresh().catch(()=>undefined);}}/>}
  </div>;
}
