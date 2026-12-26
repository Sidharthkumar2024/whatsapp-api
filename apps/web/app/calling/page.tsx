"use client";

// Persisted call snapshots and existing Twilio click-to-call controls.

import { CopyButton } from "../../src/components/CopyButton";
import { PortalLoading } from "../../src/components/PortalLoading";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Download, History, Radio, RefreshCw, Settings } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";
import { CallRecords } from "./CallRecords";
import { ACTIVE_CALL_STATUSES, CALL_STATUSES, callsCsv, filterCalls, type CallRecord } from "./call-log-view";
import { plainWords } from "../../src/lib/utils";
import { reportConnected } from "../../src/lib/saveSignal";

const VIEWS = [
  { id: "monitor", label: "Live Monitor", icon: Radio },
  { id: "logs", label: "Call Logs", icon: History },
  { id: "setup", label: "Provider setup", icon: Settings },
] as const;
type View = (typeof VIEWS)[number]["id"];
const PAGE_SIZE = 20;

interface VirtualNumber {
  id: string;
  phoneNumber: string;
  label: string | null;
  capabilities: string[];
  status: string;
  provider: string | null;
  hasCredential: boolean;
}

interface CallFlow {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  assistantId: string | null;
  nodeCount: number;
}

export default function CallingPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN", "BUSINESS_ADMIN"] });
  if (loading || !user) return <PortalLoading />;
  return <DashboardShell user={user} features={features} signOut={signOut}>
    <CallingWorkspace key={`${user.tenantId}:${user.id}`} />
  </DashboardShell>;
}

function CallingWorkspace() {
  const [workspaceSession] = useState(captureBrowserSession);
  const [sessionChanged, setSessionChanged] = useState(false);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [view, setView] = useState<View>("monitor");
  const [callsLoaded, setCallsLoaded] = useState(false);
  const [callsRefreshing, setCallsRefreshing] = useState(false);
  const [callsError, setCallsError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [directionFilter, setDirectionFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [cancellingCall, setCancellingCall] = useState<string | null>(null);
  const callRequest = useRef<AbortController | null>(null);
  const [numbers, setNumbers] = useState<VirtualNumber[]>([]);
  const [flows, setFlows] = useState<CallFlow[]>([]);
  const [flowName, setFlowName] = useState("");
  const [phone, setPhone] = useState("");
  const [numLabel, setNumLabel] = useState("");
  const [direction, setDirection] = useState("OUTBOUND");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [duration, setDuration] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [twilioNumber, setTwilioNumber] = useState("");
  const [twilioLabel, setTwilioLabel] = useState("");
  const [twilioSid, setTwilioSid] = useState("");
  const [twilioToken, setTwilioToken] = useState("");
  const [twilioBusy, setTwilioBusy] = useState(false);
  const [liveNumberId, setLiveNumberId] = useState("");
  const [agentNumber, setAgentNumber] = useState("");
  const [customerNumber, setCustomerNumber] = useState("");
  const [liveBusy, setLiveBusy] = useState(false);
  const [providerSetup, setProviderSetup] = useState<string | null>(null);

  // Missed-call → WhatsApp text-back (T-036) config.
  const [textBack, setTextBack] = useState<{
    enabled: boolean;
    message: string;
    cooldownMinutes: number;
  }>({ enabled: false, message: "", cooldownMinutes: 60 });
  const [savingTextBack, setSavingTextBack] = useState(false);

  const refreshCalls = useCallback(async () => {
    if (!browserSessionIsCurrent(workspaceSession)) { setSessionChanged(true); return; }
    callRequest.current?.abort();
    const controller = new AbortController();
    callRequest.current = controller;
    setCallsRefreshing(true);
    setCallsError(null);
    try {
      const result = await api.get<CallRecord[]>("/api/v1/calling/calls", { signal: controller.signal });
      if (!controller.signal.aborted && browserSessionIsCurrent(workspaceSession)) {
        setCalls(result);
        setCallsLoaded(true);
        setUpdatedAt(new Date());
      }
    } catch (error) {
      if (!controller.signal.aborted) setCallsError(error instanceof ApiClientError ? error.message : "Unable to refresh call records. Try again.");
    } finally {
      if (!controller.signal.aborted) setCallsRefreshing(false);
    }
  }, [workspaceSession]);

  const refreshSettings = useCallback(async (signal?: AbortSignal) => {
    if (!browserSessionIsCurrent(workspaceSession)) { setSessionChanged(true); return; }
    try {
      setErr(null);
      const [nextNumbers, nextFlows, nextTextBack] = await Promise.all([
        api.get<VirtualNumber[]>("/api/v1/calling/numbers", { signal }),
        api.get<CallFlow[]>("/api/v1/calling/flows", { signal }),
        api.get<{ enabled: boolean; message: string; cooldownMinutes: number }>("/api/v1/calling/text-back-config", { signal }),
      ]);
      if (signal?.aborted || !browserSessionIsCurrent(workspaceSession)) return;
      setNumbers(nextNumbers);
      setFlows(nextFlows);
      setTextBack(nextTextBack);
    } catch (e) {
      if (!signal?.aborted) setErr(e instanceof ApiClientError ? e.message : "Unable to load calling settings.");
    }
  }, [workspaceSession]);

  async function refresh() {
    await Promise.all([refreshCalls(), refreshSettings()]);
  }

  async function saveTextBack(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    setSavingTextBack(true);
    try {
      const saved = await api.put<{
        enabled: boolean;
        message: string;
        cooldownMinutes: number;
      }>("/api/v1/calling/text-back-config", {
        enabled: textBack.enabled,
        message: textBack.message.trim() || undefined,
        cooldownMinutes: textBack.cooldownMinutes,
      });
      setTextBack(saved);
      setNotice("Missed-call text-back saved.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save text-back.");
    } finally {
      setSavingTextBack(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    const checkSession = () => {
      if (!browserSessionIsCurrent(workspaceSession)) {
        controller.abort(); callRequest.current?.abort(); setSessionChanged(true);
      }
    };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession);
    window.addEventListener("storage", checkSession);
    void refreshCalls();
    void refreshSettings(controller.signal);
    return () => {
      controller.abort(); callRequest.current?.abort();
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession);
      window.removeEventListener("storage", checkSession);
    };
  }, [refreshCalls, refreshSettings, workspaceSession]);

  async function addNumber(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/calling/numbers", { phoneNumber: phone.trim(), label: numLabel.trim() || undefined });
      setPhone("");
      setNumLabel("");
      setNotice("Number added.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to add number.");
    }
  }

  async function configureTwilio(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    setTwilioBusy(true);
    try {
      const configured = await api.post<{
        id: string;
        setup: { inboundVoiceUrl: string };
      }>("/api/v1/calling/providers/twilio/configure", {
        phoneNumber: twilioNumber.trim(),
        label: twilioLabel.trim() || undefined,
        accountSid: twilioSid.trim(),
        authToken: twilioToken.trim(),
      });
      setProviderSetup(configured.setup.inboundVoiceUrl);
      setLiveNumberId(configured.id);
      setTwilioNumber("");
      setTwilioLabel("");
      setTwilioSid("");
      setTwilioToken("");
      reportConnected("Twilio Voice", "Add the inbound URL shown on this page in Twilio Console.");
      setNotice("Twilio Voice connected. Add the shown inbound URL in Twilio Console.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to configure Twilio Voice.");
    } finally {
      setTwilioBusy(false);
    }
  }

  async function placeLiveCall(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    setLiveBusy(true);
    try {
      await api.post("/api/v1/calling/calls/place", {
        numberId: liveNumberId,
        agentNumber: agentNumber.trim(),
        toNumber: customerNumber.trim(),
        idempotencyKey: crypto.randomUUID(),
      });
      setNotice("Twilio is ringing the agent; answering bridges the customer.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to place live call.");
    } finally {
      setLiveBusy(false);
    }
  }

  async function showProviderSetup(number: VirtualNumber) {
    try {
      const result = await api.get<{ inboundVoiceUrl: string }>(
        `/api/v1/calling/numbers/${number.id}/provider-setup`,
      );
      setProviderSetup(result.inboundVoiceUrl);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load provider setup.");
    }
  }

  async function testProvider(number: VirtualNumber) {
    try {
      const result = await api.post<{ accountStatus: string }>(
        `/api/v1/calling/numbers/${number.id}/test`,
      );
      setNotice(`Twilio connection is ${result.accountStatus}.`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Twilio connection test failed.");
    }
  }

  async function cancelLiveCall(id: string) {
    setCancellingCall(id);
    try {
      await api.post(`/api/v1/calling/calls/${id}/cancel`);
      setNotice("Live call cancelled.");
      await refreshCalls();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to cancel call.");
    } finally {
      setCancellingCall(null);
    }
  }

  async function logCall(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    try {
      await api.post("/api/v1/calling/calls", {
        direction,
        fromNumber: from.trim(),
        toNumber: to.trim(),
        durationSeconds: duration,
      });
      setFrom("");
      setTo("");
      setDuration(0);
      setNotice("Call logged.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to log call.");
    }
  }

  async function releaseNumber(id: string) {
    try {
      await api.post(`/api/v1/calling/numbers/${id}/release`, {});
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to release number.");
    }
  }

  async function createFlow(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    try {
      // No nodes → service seeds a greeting → menu → forward/voicemail starter.
      await api.post("/api/v1/calling/flows", { name: flowName.trim() });
      setFlowName("");
      setNotice("Call flow created.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create call flow.");
    }
  }

  async function toggleFlow(f: CallFlow) {
    try {
      await api.patch(`/api/v1/calling/flows/${f.id}`, { isActive: !f.isActive });
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update call flow.");
    }
  }

  async function removeFlow(id: string) {
    if (!confirm("Delete this call flow?")) return;
    try {
      await api.delete(`/api/v1/calling/flows/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete call flow.");
    }
  }

  const liveCalls = calls.filter(call => call.provider === "TWILIO" && ACTIVE_CALL_STATUSES.has(call.status));
  const invalidDates = !!dateFrom && !!dateTo && dateFrom > dateTo;
  const filteredCalls = invalidDates ? [] : filterCalls(calls, { search, status: statusFilter, direction: directionFilter, dateFrom, dateTo });
  const pages = Math.max(1, Math.ceil(filteredCalls.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visibleCalls = filteredCalls.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const filtersActive = !!(search || statusFilter || directionFilter || dateFrom || dateTo);

  function downloadCsv() {
    if (!browserSessionIsCurrent(workspaceSession)) { setSessionChanged(true); return; }
    const url = URL.createObjectURL(new Blob([callsCsv(filteredCalls)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "call-logs.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function clearFilters() {
    setSearch(""); setStatusFilter(""); setDirectionFilter(""); setDateFrom(""); setDateTo(""); setPage(1);
  }

  if (sessionChanged) return <div role="alert" className="nx-surface p-5 text-sm">The browser account changed. Reopen Calling to load the current workspace.</div>;

  return (
    <div className="min-w-0" onClickCapture={event => {
      if (!browserSessionIsCurrent(workspaceSession)) { event.preventDefault(); event.stopPropagation(); setSessionChanged(true); }
    }} onSubmitCapture={event => {
      if (!browserSessionIsCurrent(workspaceSession)) { event.preventDefault(); event.stopPropagation(); setSessionChanged(true); }
    }}>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[var(--nx-muted)]">Voice workspace</p>
          <h1 className="mt-1 text-2xl font-semibold">Calls &amp; numbers</h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--nx-muted)]">Review recorded call activity, place agent-assisted calls and manage your voice connection.</p>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <button type="button" onClick={() => void refreshCalls()} disabled={callsRefreshing} className="nx-workspace-button min-h-10 gap-2">
            <RefreshCw className={`size-4 ${callsRefreshing ? "animate-spin" : ""}`} aria-hidden="true" />
            {callsRefreshing ? "Refreshing calls…" : "Refresh calls"}
          </button>
          <p className="text-xs text-[var(--nx-muted)]">{updatedAt ? `Snapshot updated ${updatedAt.toLocaleTimeString()}` : "Call snapshot not loaded"}</p>
        </div>
      </header>
      <div role="tablist" aria-label="Calling workspace" className="nx-workspace-tabs mb-5 max-w-full">
        {VIEWS.map(({ id, label, icon: Icon }, index) => <button key={id} id={`calling-tab-${id}`} type="button" role="tab" aria-selected={view === id} aria-controls={`calling-panel-${id}`} tabIndex={view === id ? 0 : -1}
          onClick={() => setView(id)} onKeyDown={event => {
            let next = index;
            if (event.key === "ArrowRight") next = (index + 1) % VIEWS.length;
            else if (event.key === "ArrowLeft") next = (index + VIEWS.length - 1) % VIEWS.length;
            else if (event.key === "Home") next = 0;
            else if (event.key === "End") next = VIEWS.length - 1;
            else return;
            event.preventDefault(); setView(VIEWS[next].id); document.getElementById(`calling-tab-${VIEWS[next].id}`)?.focus();
          }} className="nx-workspace-tab min-h-10 shrink-0 gap-2 px-3">
          <Icon className="size-4" aria-hidden="true" />{label}
        </button>)}
      </div>
      {err && <div role="alert" className="nx-surface nx-action-danger mb-4 px-4 py-3 text-sm">{err}</div>}
      {notice && <div role="status" className="nx-surface nx-status-success mb-4 px-4 py-3 text-sm">{notice}</div>}
      {callsError && <div role="alert" className="nx-surface nx-action-danger mb-4 px-4 py-3 text-sm">{callsError} {callsLoaded && "The previous snapshot is still shown."}</div>}
      <p className="mb-5 text-xs text-[var(--nx-muted)]">This workspace shows the latest 200 recorded calls. Refresh to check provider updates; filters and totals apply to this snapshot, not the full call history.</p>

      {view === "monitor" && <section id="calling-panel-monitor" role="tabpanel" aria-labelledby="calling-tab-monitor" className="min-w-0 space-y-5">
        <div>
          <h2 className="text-lg font-semibold">Live Monitor</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Active Twilio statuses saved by the provider callbacks. Manual logs are listed in Call Logs.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Recorded active call totals">
          {[{ label: "Active calls", count: liveCalls.length }, ...["QUEUED", "RINGING", "IN_PROGRESS"].map(status => ({ label: status === "IN_PROGRESS" ? "In progress" : status === "QUEUED" ? "Queued" : "Ringing", count: liveCalls.filter(call => call.status === status).length }))].map(metric => <div key={metric.label} className="nx-surface p-4"><p className="text-xs text-[var(--nx-muted)]">{metric.label}</p><p className="mt-2 text-2xl font-semibold">{callsLoaded ? metric.count : "—"}</p></div>)}
        </div>
        <div className="nx-surface min-w-0 p-3" aria-busy={callsRefreshing}>
          {callsLoaded ? <CallRecords calls={liveCalls} emptyMessage="No active Twilio calls in the latest snapshot." cancellingCall={cancellingCall} onCancel={id => void cancelLiveCall(id)} /> : <p role="status" className="p-4 text-sm text-[var(--nx-muted)]">{callsError ? "Call activity is unavailable. Refresh calls to retry." : "Loading call activity…"}</p>}
        </div>

        <aside className="nx-surface p-4" aria-labelledby="voice-campaign-readiness">
          <h3 id="voice-campaign-readiness" className="font-semibold">Voice campaigns</h3>
          <p className="mt-2 text-sm text-[var(--nx-muted)]">Automated dialling campaigns, answering-machine detection and live AI calling are not available here. The click-to-call form below rings your agent first and may incur your provider’s charges.</p>
          <Link href="/call-assistants" className="mt-3 inline-block text-sm underline underline-offset-2">Open assistant settings and browser voice preview</Link>
        </aside>
        <form onSubmit={placeLiveCall} className="rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-950">Live click-to-call</h2>
          <p className="mt-1 text-xs text-slate-500">The provider rings the agent first, then securely bridges the customer.</p>
          <div className="mt-3 space-y-3">
            <div className="block text-sm text-slate-700"><label htmlFor="calling-number">Calling number</label><select id="calling-number" required value={liveNumberId} onChange={(e) => setLiveNumberId(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2"><option value="">Choose a connected voice number</option>{numbers.filter((number) => number.provider === "TWILIO" && number.status === "ACTIVE").map((number) => <option key={number.id} value={number.id}>{number.phoneNumber} · {number.label ?? "Twilio"}</option>)}</select></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-slate-700">Agent phone<input required value={agentNumber} onChange={(e) => setAgentNumber(e.target.value)} placeholder="+91…" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
              <label className="text-sm text-slate-700">Customer phone<input required value={customerNumber} onChange={(e) => setCustomerNumber(e.target.value)} placeholder="+91…" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
            </div>
          </div>
          <button disabled={liveBusy || !liveNumberId} className="mt-3 nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4">{liveBusy ? "Placing…" : "Call agent & bridge customer"}</button>
        </form>
      </section>}

      {view === "logs" && <section id="calling-panel-logs" role="tabpanel" aria-labelledby="calling-tab-logs" className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="text-lg font-semibold">Call Logs</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Provider calls and manually recorded calls. Summaries use saved call details or transcript excerpts; they are not an AI analysis.</p></div>
          <button type="button" disabled={!callsLoaded || invalidDates || !filteredCalls.length} onClick={downloadCsv} className="nx-workspace-button min-h-10 gap-2"><Download className="size-4" aria-hidden="true" />Export filtered CSV</button>
        </div>
        <div className="nx-surface grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5" aria-label="Call log filters">
          <label className="text-xs font-medium">Search calls<input value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder="Number, provider, summary…" className="nx-workspace-field mt-1 w-full" /></label>
          <div className="text-xs font-medium"><label htmlFor="calling-status">Call status</label><select id="calling-status" value={statusFilter} onChange={event => { setStatusFilter(event.target.value); setPage(1); }} className="nx-workspace-field mt-1 w-full"><option value="">All statuses</option>{CALL_STATUSES.map(status => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select></div>
          <div className="text-xs font-medium"><label htmlFor="calling-direction">Call direction</label><select id="calling-direction" value={directionFilter} onChange={event => { setDirectionFilter(event.target.value); setPage(1); }} className="nx-workspace-field mt-1 w-full"><option value="">All directions</option><option value="INBOUND">Inbound</option><option value="OUTBOUND">Outbound</option></select></div>
          <label className="text-xs font-medium">From date<input type="date" value={dateFrom} max={dateTo || undefined} onChange={event => { setDateFrom(event.target.value); setPage(1); }} className="nx-workspace-field mt-1 w-full" aria-describedby="calling-date-help" /></label>
          <label className="text-xs font-medium">To date<input type="date" value={dateTo} min={dateFrom || undefined} onChange={event => { setDateTo(event.target.value); setPage(1); }} className="nx-workspace-field mt-1 w-full" aria-describedby="calling-date-help" /></label>
          <p id="calling-date-help" className="text-xs text-[var(--nx-muted)] sm:col-span-2 xl:col-span-5">Dates use this browser’s local time. Filters apply to the latest loaded records only.</p>
          {invalidDates && <p role="alert" className="nx-action-danger text-sm sm:col-span-2 xl:col-span-5">From date must be on or before To date.</p>}
          {filtersActive && <button type="button" onClick={clearFilters} className="nx-workspace-button min-h-10 justify-self-start">Clear filters</button>}
        </div>
        <div className="nx-surface min-w-0 p-3" aria-busy={callsRefreshing}>
          {callsLoaded ? <CallRecords calls={visibleCalls} emptyMessage={invalidDates ? "Correct the date range to view call records." : filtersActive ? "No recorded calls match these filters." : "No calls recorded yet."} cancellingCall={cancellingCall} onCancel={id => void cancelLiveCall(id)} /> : <p role="status" className="p-4 text-sm text-[var(--nx-muted)]">{callsError ? "Call records are unavailable. Refresh calls to retry." : "Loading call records…"}</p>}
          {callsLoaded && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nx-border)] px-3 pt-3">
            <p role="status" className="text-xs text-[var(--nx-muted)]">{filteredCalls.length} matching {filteredCalls.length === 1 ? "call" : "calls"} · Page {currentPage} of {pages}</p>
            <nav aria-label="Call log pages" className="flex gap-2"><button type="button" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)} className="nx-workspace-button min-h-10">Previous</button><button type="button" disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)} className="nx-workspace-button min-h-10">Next</button></nav>
          </div>}
        </div>
        <details className="nx-surface p-4"><summary className="cursor-pointer rounded font-medium">Add a manual call record</summary><p className="mt-2 text-xs text-[var(--nx-muted)]">This saves a historical record. It does not dial a number or generate a recording.</p>
        <form onSubmit={logCall} className="mt-3 flex flex-wrap items-end gap-2">
          <div className="text-sm font-medium text-slate-700">
            <label htmlFor="manual-call-direction">Direction</label>
            <select id="manual-call-direction" value={direction} onChange={(e) => setDirection(e.target.value)} className="mt-1 block rounded-xl border border-slate-300 px-3 py-2 text-sm">
              <option value="OUTBOUND">Outbound</option>
              <option value="INBOUND">Inbound</option>
            </select>
          </div>
          <label className="text-sm font-medium text-slate-700">
            From
            <input value={from} onChange={(e) => setFrom(e.target.value)} required className="mt-1 block w-40 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            To
            <input value={to} onChange={(e) => setTo(e.target.value)} required className="mt-1 block w-40 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Duration (s)
            <input type="number" min={0} value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="mt-1 block w-24 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <button type="submit" className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4">Log call</button>
        </form>
        </details>
      </section>}

      {view === "setup" && <section id="calling-panel-setup" role="tabpanel" aria-labelledby="calling-tab-setup" className="min-w-0 space-y-5">
        <div><h2 className="text-lg font-semibold">Provider setup</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Manage your existing voice numbers, routing and missed-call settings.</p></div>
        <form onSubmit={configureTwilio} className="rounded-xl border border-sky-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-slate-950">Connect Twilio Voice</h2>
          <p className="mt-1 text-xs text-slate-500">Credentials are encrypted in the customer vault and never returned.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-slate-700">Twilio number<input required value={twilioNumber} onChange={(e) => setTwilioNumber(e.target.value)} placeholder="+14155552671" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
            <label className="text-sm text-slate-700">Label<input value={twilioLabel} onChange={(e) => setTwilioLabel(e.target.value)} placeholder="Sales line" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
            <label className="text-sm text-slate-700">Account SID<input required value={twilioSid} onChange={(e) => setTwilioSid(e.target.value)} placeholder="AC…" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono" /></label>
            <label className="text-sm text-slate-700">Auth token<input required type="password" value={twilioToken} onChange={(e) => setTwilioToken(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono" /></label>
          </div>
          <button disabled={twilioBusy} className="mt-3 rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{twilioBusy ? "Connecting…" : "Encrypt & connect"}</button>
        </form>
      {providerSetup && (
        <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Twilio incoming-call webhook · POST</p>
          <div className="mt-2 flex gap-2"><code className="min-w-0 flex-1 break-all rounded bg-white p-2 text-xs text-slate-700">{providerSetup}</code><CopyButton text={providerSetup} /></div>
        </section>
      )}

      <section className="mb-6 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-950">
              Missed-call text-back
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              Send a WhatsApp message to callers when you miss their call.
              Meta allows this only if they messaged you on WhatsApp in the
              last 24 hours; other callers are skipped.
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
              textBack.enabled
                ? "bg-emerald-100 text-emerald-700"
                : "bg-slate-200 text-slate-600"
            }`}
          >
            {textBack.enabled ? "On" : "Off"}
          </span>
        </div>
        <form onSubmit={saveTextBack} className="mt-3 space-y-3">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              checked={textBack.enabled}
              onChange={(e) => setTextBack({ ...textBack, enabled: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300"
            />
            Enable missed-call text-back
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Message
            <textarea
              rows={2}
              value={textBack.message}
              onChange={(e) => setTextBack({ ...textBack, message: e.target.value })}
              placeholder="Sorry we missed your call! How can we help?"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Cooldown (minutes)
            <input
              type="number"
              min={0}
              max={1440}
              value={textBack.cooldownMinutes}
              onChange={(e) =>
                setTextBack({
                  ...textBack,
                  cooldownMinutes: Math.max(0, Math.min(1440, Number(e.target.value) || 0)),
                })
              }
              className="mt-1 w-32 rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <span className="ml-2 text-xs text-slate-400">
              Don&apos;t re-text the same caller within this window.
            </span>
          </label>
          <button
            type="submit"
            disabled={savingTextBack}
            className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4"
          >
            {savingTextBack ? "Saving…" : "Save"}
          </button>
        </form>
      </section>

      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-slate-950">Virtual numbers</h2>
        <form onSubmit={addNumber} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-sm font-medium text-slate-700">
            Number (E.164)
            <input value={phone} onChange={(e) => setPhone(e.target.value)} required placeholder="+14155552671" className="mt-1 block w-48 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Label
            <input value={numLabel} onChange={(e) => setNumLabel(e.target.value)} className="mt-1 block w-44 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <button type="submit" className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4">Add</button>
        </form>
        <ul className="mt-4 divide-y divide-slate-100">
          {numbers.length === 0 ? (
            <li className="py-3 text-sm text-slate-500">No numbers yet.</li>
          ) : numbers.map((n) => (
            <li key={n.id} className="flex items-center justify-between py-2 text-sm">
              <span className="font-mono text-slate-800">{n.phoneNumber}{n.label ? ` · ${n.label}` : ""}</span>
              <span className="flex items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${n.status === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{plainWords(n.status)}</span>
                {n.status === "ACTIVE" && (
                  <>
                    {n.provider === "TWILIO" && <button onClick={() => void testProvider(n)} className="rounded-xl border border-sky-200 px-2 py-0.5 text-xs font-semibold text-sky-700">Test</button>}
                    {n.provider === "TWILIO" && <button onClick={() => void showProviderSetup(n)} className="rounded-xl border border-violet-200 px-2 py-0.5 text-xs font-semibold text-slate-600">Webhook</button>}
                    <button onClick={() => void releaseNumber(n.id)} className="nx-workspace-button min-h-8 rounded-xl px-3 text-xs">Release</button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="text-base font-semibold text-slate-950">Call flows (IVR)</h2>
        <p className="mt-1 text-sm text-slate-500">
          Route inbound calls with a menu — greeting, keypad options, forward to an agent,
          or voicemail. Linked AI assistant preferences do not enable live AI calling.
        </p>
        <form onSubmit={createFlow} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-sm font-medium text-slate-700">
            Flow name
            <input
              value={flowName}
              onChange={(e) => setFlowName(e.target.value)}
              required
              placeholder="Main line IVR"
              className="mt-1 block w-56 rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4"
          >
            New flow
          </button>
        </form>
        <ul className="mt-4 divide-y divide-slate-100">
          {flows.map((f) => (
            <li key={f.id} className="flex items-center justify-between py-2">
              <div>
                <p className="text-sm font-medium text-slate-900">{f.name}</p>
                <p className="text-xs text-slate-400">
                  {f.nodeCount} node{f.nodeCount === 1 ? "" : "s"}
                  {f.assistantId && " · AI assistant linked"}
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span
                  className={`rounded-full px-2 py-0.5 font-medium ${
                    f.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {f.isActive ? "Active" : "Draft"}
                </span>
                <Link href={`/calling/flows/${f.id}`} className="text-slate-600 hover:underline">
                  Edit
                </Link>
                <button onClick={() => toggleFlow(f)} className="text-slate-600 hover:underline">
                  {f.isActive ? "Deactivate" : "Activate"}
                </button>
                <button onClick={() => removeFlow(f.id)} className="text-red-600 hover:underline">
                  Delete
                </button>
              </div>
            </li>
          ))}
          {flows.length === 0 && (
            <li className="py-3 text-sm text-slate-400">
              No call flows yet. Create one to route inbound calls.
            </li>
          )}
        </ul>
      </section>


      </section>}
    </div>
  );
}
