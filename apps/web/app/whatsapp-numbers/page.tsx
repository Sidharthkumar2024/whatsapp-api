"use client";

// WhatsApp numbers: one card per number with its quality, limit and status.
// Numbers that need attention come first. Adding a number stays on
// WhatsApp setup.

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { Activity, ChevronRight, ExternalLink, FileText, Inbox, LayoutGrid, List, MoreVertical, Plus, QrCode, RefreshCw, Search, Settings2, Smartphone, User } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { QUALITY, limitLabel, numberConnectionStatus, qualityRank as rank } from "../../src/components/numbers/labels";
import { SecondaryNumberSignup } from "../../src/components/numbers/SecondaryNumberSignup";

import { inboxDefaultNumberKey, readInboxDefaultNumber, saveInboxDefaultNumber } from "../../src/lib/inboxDefaultNumber";

interface NumberCard {
  id: string; phoneNumberId?: string; label: string | null; displayPhoneNumber: string | null; isPrimary: boolean; status: string;
  qualityRating: string | null; messagingLimitTier: string | null; wabaId?: string | null;
}

const HEALTH_ENTITY_LABELS = { PHONE_NUMBER: "Phone number", WABA: "WhatsApp account", BUSINESS: "Business portfolio", APP: "Meta app" };
type HealthResult = {
  status: "available" | "unavailable";
  qualityRating: string | null;
  messagingLimit: string | null;
  phoneStatus?: string | null;
  nameStatus?: string | null;
  verificationStatus?: string | null;
  messagingStatus?: string | null;
  entities?: Array<{ type: keyof typeof HEALTH_ENTITY_LABELS; messagingStatus: string }>;
  reason?: string | null;
};
type NumberInspection = {
  title: "Health check" | "Business verification status";
  name: string;
  loading: boolean;
  status?: string;
  health?: HealthResult;
};
const NUMBER_SORTS = [
  ["default", "Inbox default first"], ["name", "Name"], ["phone", "Number"],
  ["quality", "Quality (worst first)"], ["attention", "Status (problems first)"],
] as const;
type NumberSort = (typeof NUMBER_SORTS)[number][0];
const iconAction = "inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-[var(--nx-text)] hover:bg-[var(--nx-control-selected)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-50 sm:size-8";
const plainAction = "inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-1.5 text-sm font-medium hover:bg-[var(--nx-control-selected)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] sm:min-h-9 sm:gap-2 sm:px-2";
const formatStatus = (value?: string | null) => value ? value.toLowerCase().replace(/_/g, " ") : "Unavailable";

function needsAttention(number: Pick<NumberCard, "status" | "qualityRating"> & { phoneStatus?: string | null; messagingStatus?: string | null; healthUnavailable: boolean }) {
  const status = number.phoneStatus?.toUpperCase();
  return number.status !== "ACTIVE" || number.healthUnavailable || number.qualityRating?.toUpperCase() === "RED"
    || ["BLOCKED", "LIMITED"].includes(number.messagingStatus?.toUpperCase() ?? "")
    || (status != null && ["PENDING", "FLAGGED", "RESTRICTED", "DISCONNECTED", "BANNED"].includes(status));
}

export default function WhatsAppNumbersPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [defaultNumber, setDefaultNumber] = useState<string | null>(null);
  const preferenceKey = user?.tenantId ? inboxDefaultNumberKey(user.id, user.tenantId) : null;
  useEffect(() => {
    setDefaultNumber(null);
    if (!preferenceKey) return;
    try { setDefaultNumber(user?.tenantId ? readInboxDefaultNumber(user.id, user.tenantId) : null); } catch { /* Storage can be disabled. */ }
  }, [preferenceKey, user?.id, user?.tenantId]);

  function makeDefault(numberId: string) {
    if (!preferenceKey) return;
    try {
      if (!user?.tenantId) return;
      saveInboxDefaultNumber(user.id, user.tenantId, numberId);
      setDefaultNumber(numberId);
      setOpenMenuId(null);
      setRefreshNotice("Default Inbox number saved for this browser.");
    } catch (error) {
      setRefreshNotice(error instanceof Error ? error.message : "This browser could not save the default Inbox number.");
    }
  }

  const [numbers, setNumbers] = useState<NumberCard[] | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const openMenuRef = useRef<HTMLDetailsElement | null>(null);
  const inspectionDialog = useRef<HTMLDialogElement>(null);
  const inspectionRequest = useRef<AbortController | null>(null);
  const [inspection, setInspection] = useState<NumberInspection | null>(null);
  const renameDialog = useRef<HTMLDialogElement>(null);
  const [renameTarget, setRenameTarget] = useState<NumberCard | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [query, setQuery] = useState("");
  const [attentionOnly, setAttentionOnly] = useState(false);
  const [view, setView] = useState<"grid" | "list">("grid");
  const viewKey = preferenceKey ? `${preferenceKey}:view` : null;
  useEffect(() => {
    try { setView(viewKey && localStorage.getItem(viewKey) === "list" ? "list" : "grid"); }
    catch { setView("grid"); }
  }, [viewKey]);

  function changeView(mode: "grid" | "list") {
    setView(mode);
    try { if (viewKey) localStorage.setItem(viewKey, mode); } catch { /* The view still works in this session. */ }
  }

  const [capacity, setCapacity] = useState<{ used: number; limit: number | null } | null>(null);
  const [sort, setSort] = useState<NumberSort>("default");
  const [err, setErr] = useState<string | null>(null);
  const [health, setHealth] = useState<Record<string, HealthResult>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState("");
  const refreshRequest = useRef<AbortController | null>(null);

  const loadNumbers = useCallback(async (signal: AbortSignal) => {
    setErr(null);
    try {
      const list = await api.get<NumberCard[]>("/api/v1/whatsapp/numbers", { signal });
      if (!signal.aborted) setNumbers(list);
    } catch (error) {
      if (!signal.aborted) setErr(error instanceof ApiClientError ? error.message : "Unable to load numbers.");
    }
  }, []);

  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void loadNumbers(controller.signal);
    void api.get<{ used: number; limit: number | null }>("/api/v1/whatsapp/numbers/capacity", { signal: controller.signal })
      .then(value => { if (!controller.signal.aborted) setCapacity(value); }).catch(() => {});
    return () => controller.abort();
  }, [user, retry, loadNumbers]);

  useEffect(() => () => {
    refreshRequest.current?.abort();
    inspectionRequest.current?.abort();
  }, []);

  useEffect(() => {
    if (!openMenuId) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !openMenuRef.current?.contains(event.target)) {
        setOpenMenuId(null);
      }
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      openMenuRef.current?.querySelector("summary")?.focus();
      setOpenMenuId(null);
    }
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [openMenuId]);

  const activeNumbers = useMemo(() => (numbers ?? []).filter((n) => n.status === "ACTIVE"), [numbers]);

  function openRename(number: NumberCard) {
    setOpenMenuId(null);
    setRenameTarget(number);
    setRenameValue(number.label ?? "");
    setRenameError("");
    renameDialog.current?.showModal();
  }

  async function saveRename(event: FormEvent) {
    event.preventDefault();
    if (!renameTarget || renaming) return;
    setRenaming(true);
    setRenameError("");
    const label = renameValue.trim() || null;
    try {
      await api.patch(`/api/v1/whatsapp/numbers/${encodeURIComponent(renameTarget.id)}`, { label });
      setNumbers(previous => previous?.map(number => number.id === renameTarget.id ? { ...number, label } : number) ?? null);
      renameDialog.current?.close();
    } catch (error) {
      setRenameError(error instanceof ApiClientError ? error.message : "Could not save the number name.");
    } finally {
      setRenaming(false);
    }
  }

  async function inspectNumber(number: NumberCard, title: NumberInspection["title"]) {
    inspectionRequest.current?.abort();
    const request = new AbortController();
    inspectionRequest.current = request;
    const name = number.label || number.displayPhoneNumber || "WhatsApp number";
    setOpenMenuId(null);
    setInspection({ title, name, loading: true });
    inspectionDialog.current?.showModal();
    try {
      const result = await api.get<{ businessVerification?: string | null; health: HealthResult }>(
        `/api/v1/whatsapp/numbers/${encodeURIComponent(number.id)}/overview`,
        { signal: request.signal },
      );
      if (request.signal.aborted) return;
      const status = result.businessVerification ? formatStatus(result.businessVerification) : "Status unavailable from Meta.";
      if (title === "Health check") {
        setHealth(previous => ({ ...previous, [number.id]: result.health }));
      }
      setInspection({ title, name, status, health: title === "Health check" ? result.health : undefined, loading: false });
    } catch (error) {
      if (!request.signal.aborted) setInspection({ title, name, status: error instanceof ApiClientError ? error.message : title === "Health check" ? "Could not check this number with Meta." : "Could not check Meta business verification.", loading: false });
    }
  }

  async function refreshHealth(selectedId?: string) {
    const targets = selectedId ? activeNumbers.filter(({ id }) => id === selectedId) : activeNumbers;
    if (!targets.length || refreshRequest.current) return;
    const request = new AbortController();
    refreshRequest.current = request;
    setRefreshing(true);
    setRefreshNotice("");
    const updated: Record<string, HealthResult> = {};
    let checked = 0;
    try {
      for (let offset = 0; offset < targets.length && !request.signal.aborted; offset += 3) {
        await Promise.all(targets.slice(offset, offset + 3).map(async ({ id }) => {
          try {
            updated[id] = await api.get<HealthResult>(`/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/health`, { signal: request.signal });
            if (updated[id].status === "available") checked += 1;
          } catch {
            updated[id] = { status: "unavailable", qualityRating: null, messagingLimit: null };
          }
        }));
      }
      if (!request.signal.aborted) {
        setHealth((previous) => ({ ...previous, ...updated }));
        const unavailable = targets.length - checked;
        setRefreshNotice(`Checked ${checked} of ${targets.length} active numbers.${unavailable ? ` Health unavailable for ${unavailable}.` : ""}`);
      }
    } finally {
      if (refreshRequest.current === request) {
        refreshRequest.current = null;
        if (!request.signal.aborted) setRefreshing(false);
      }
    }
  }

  const sorted = useMemo(() => (numbers ?? []).map((number) => {
    const result = health[number.id];
    return { ...number, qualityRating: result?.qualityRating ?? number.qualityRating,
      messagingLimitTier: result?.messagingLimit ?? number.messagingLimitTier,
      phoneStatus: result?.phoneStatus, nameStatus: result?.nameStatus, messagingStatus: result?.messagingStatus,
      healthUnavailable: result?.status === "unavailable" };
  }).sort((a, b) => {
    if (sort === "name") return (a.label ?? a.displayPhoneNumber ?? "").localeCompare(b.label ?? b.displayPhoneNumber ?? "");
    if (sort === "phone") return (a.displayPhoneNumber ?? a.phoneNumberId ?? "").localeCompare(b.displayPhoneNumber ?? b.phoneNumberId ?? "");
    if (sort === "quality") return rank(a.qualityRating) - rank(b.qualityRating);
    if (sort === "attention") {
      return Number(needsAttention(b)) - Number(needsAttention(a))
        || rank(a.qualityRating) - rank(b.qualityRating);
    }
    return Number(b.id === defaultNumber && b.status === "ACTIVE") - Number(a.id === defaultNumber && a.status === "ACTIVE")
      || Number(b.isPrimary) - Number(a.isPrimary);
  }), [numbers, sort, health, defaultNumber]);

  const search = query.trim().toLowerCase();
  const searchDigits = /^[+\d\s().-]+$/.test(search) ? search.replace(/\D/g, "") : "";
  const attentionCount = sorted.filter(needsAttention).length;
  const visible = sorted.filter(number => (!attentionOnly || needsAttention(number)) &&
    (!search || [number.label, number.displayPhoneNumber, number.wabaId].some(value => value?.toLowerCase().includes(search)) ||
      (searchDigits && number.displayPhoneNumber?.replace(/\D/g, "").includes(searchDigits))));
  const atLimit = capacity?.limit != null && capacity.used >= capacity.limit;

  if (loading || !user) return <PortalLoading />;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mx-auto max-w-5xl">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">WhatsApp Numbers</h1>
          <p className="text-sm text-[var(--nx-muted)]">View each saved connection and check its current Meta status.</p>
        </div>
        {Boolean(numbers?.length) && <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void refreshHealth()} disabled={refreshing || activeNumbers.length === 0} className="nx-workspace-button min-h-10 sm:min-h-9"><RefreshCw size={16} aria-hidden="true" /> {refreshing ? "Refreshing…" : "Refresh from Meta"}</button>
          {atLimit ? <button type="button" disabled className="inline-flex min-h-10 cursor-not-allowed items-center gap-2 rounded-xl bg-[#9bc6b5] px-3 text-sm font-medium text-[#173a2d] dark:bg-[var(--nx-control-selected)] dark:text-[var(--nx-muted)] sm:min-h-9"><Plus size={16} aria-hidden="true" /> Plan limit reached</button>
            : !numbers?.some(number => number.isPrimary && number.status === "ACTIVE") && <Link href="/whatsapp-settings#number-setup-options" className="nx-workspace-button nx-workspace-button-primary min-h-10 sm:min-h-9"><Plus size={16} aria-hidden="true" /> Add number</Link>}
          {!atLimit && numbers?.some((number) => number.isPrimary && number.status === "ACTIVE") && <SecondaryNumberSignup triggerLabel="Add number" onConnected={({ id, webhookSubscribed, registered }) => {
            setRetry((value) => value + 1);
            setRefreshNotice(`${registered ? "Number connected and registered at Meta." : "Number access saved, but it stays pending at Meta until you finish registration."}${webhookSubscribed ? "" : " Open the number to retry the webhook subscription."}`);
            void api.get<HealthResult>(`/api/v1/whatsapp/numbers/${encodeURIComponent(id)}/health`)
              .then((result) => setHealth((previous) => ({ ...previous, [id]: result }))).catch(() => undefined);
          }} />}
        </div>}
      </header>
      {capacity && Boolean(numbers?.length) && <div className="nx-surface mb-4 flex flex-wrap items-center gap-4 border-[var(--nx-border)] px-4 py-2 text-sm">
        <span><strong>{capacity.used}{capacity.limit == null ? "" : ` of ${capacity.limit}`}</strong> numbers on your plan</span>
        {capacity.limit != null && <progress aria-label="Plan number usage" className="h-2 min-w-24 flex-1 appearance-none overflow-hidden rounded-full bg-[var(--nx-live-soft)] [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-[#16c08c] [&::-webkit-progress-bar]:bg-[var(--nx-live-soft)] [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-[#16c08c]" max={Math.max(capacity.limit, 1)} value={capacity.used} />}
        {atLimit && <Link href="/dashboard/billing" className="rounded text-sm font-medium underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]">Add more numbers</Link>}
      </div>}
      {err && <div className="mb-3 flex flex-wrap items-center gap-3"><p role="alert" className="text-sm text-red-700 dark:text-red-300">{err}</p><button type="button" className="nx-workspace-button" onClick={() => setRetry((n) => n + 1)}>Retry loading numbers</button></div>}
      {(attentionCount > 0 || attentionOnly) && <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
        <span>{attentionCount} {attentionCount === 1 ? "number needs" : "numbers need"} attention</span>
        <button type="button" aria-pressed={attentionOnly} className="nx-workspace-button" onClick={() => setAttentionOnly(value => !value)}>
          {attentionOnly ? "Show all" : "Show them"}
        </button>
      </div>}
      <p role="status" className={refreshNotice ? "mb-3 text-sm text-[var(--nx-muted)]" : "sr-only"}>{refreshNotice}</p>
      {!numbers ? !err && <p className="text-sm text-[var(--nx-muted)]">Loading…</p> : sorted.length === 0 ? (
        <section className="grid justify-items-center gap-3 rounded-2xl border border-dashed border-[var(--nx-border-strong)] bg-[var(--nx-surface)] px-5 py-12 text-center">
          <span className="grid size-12 place-items-center rounded-xl bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"><Smartphone size={24} aria-hidden="true" /></span>
          <h2 className="text-lg font-semibold text-[var(--nx-text)]">Connect a WhatsApp number</h2>
          <p className="max-w-sm text-sm text-[var(--nx-muted)]">Sign in with Facebook to connect your WhatsApp Business number.</p>
          <Link href="/whatsapp-settings#number-setup-options" className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">Connect a number</Link>
        </section>
      ) : (
        <section className="nx-surface border-[var(--nx-border)] p-4 sm:p-6">
          <div className="mb-6 flex flex-wrap items-center gap-2 sm:mb-10">
            <div className="relative min-w-0 flex-[1_1_12rem]">
              <Search aria-hidden="true" size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--nx-muted)]" />
              <input type="search" aria-label="Search numbers" placeholder="Search name, number or WhatsApp account ID" value={query} onChange={event => setQuery(event.target.value)} className="nx-workspace-field min-h-10 w-full ps-9 sm:min-h-9" />
            </div>
          <select aria-label="Sort" value={sort} onChange={(event) => {
            const selected = NUMBER_SORTS.find(([value]) => value === event.target.value);
            if (selected) setSort(selected[0]);
          }} className="nx-workspace-field nx-workspace-select min-h-10 max-w-full bg-[var(--nx-surface-raised)] text-base">
            {NUMBER_SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
            <div role="group" aria-label="Number view" className="flex rounded-xl border border-[var(--nx-border)] p-0.5">
              {([["grid", "Grid view", LayoutGrid], ["list", "List view", List]] as const).map(([mode, label, Icon]) => (
                <button key={mode} type="button" aria-label={label} title={label} aria-pressed={view === mode}
                  className={`${iconAction} ${view === mode ? "bg-[var(--nx-surface-raised)] dark:bg-[var(--nx-control-selected)]" : ""}`}
                  onClick={() => changeView(mode)}><Icon size={16} aria-hidden="true" /></button>
              ))}
            </div>
          </div>
        <ul className={view === "grid" ? "grid gap-5 md:grid-cols-2" : "grid gap-3"}>
          {visible.length === 0 && <li className="nx-surface p-4 text-sm text-[var(--nx-muted)]">{search ? "No numbers match your search." : "No numbers need attention."}</li>}
          {visible.map((n) => {
            const q = n.qualityRating ? QUALITY[n.qualityRating.toUpperCase()] : null;
            const detail = `/whatsapp-numbers/${encodeURIComponent(n.id)}`;
            const active = n.status === "ACTIVE";
            const connection = numberConnectionStatus(n.status, health[n.id]);
            const managerUrl = n.wabaId && /^\d+$/.test(n.wabaId)
              ? `https://business.facebook.com/wa/manage/phone-numbers/?waba_id=${n.wabaId}`
              : null;
            return (
              <li key={n.id} className={`flex min-w-0 flex-col rounded-xl border p-3.5 ${connection.tone === "success" ? "border-[#a8e3ce] bg-[#f6fcf9] dark:border-[var(--nx-control-selected-border)] dark:bg-[var(--nx-live-soft)]" : connection.tone === "warning" ? "border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950" : "border-[var(--nx-border)] bg-[var(--nx-surface)]"}`}>
                  <div className="flex items-start gap-2">
                    <span aria-hidden="true" className={`mt-2 size-2.5 shrink-0 rounded-full ${connection.tone === "success" ? "bg-emerald-500" : connection.tone === "warning" ? "bg-amber-500" : "bg-slate-400"}`} />
                    <div className="min-w-0 flex-1">
                      <Link href={detail} className="block truncate font-semibold text-[var(--nx-text)] hover:underline">{n.label || n.displayPhoneNumber || "WhatsApp number"}</Link>
                      <p className="text-sm text-[var(--nx-muted)]">{n.displayPhoneNumber ?? "Phone number not saved"}{n.isPrimary ? " · Primary" : ""}{active && defaultNumber === n.id ? " · Default for Inbox" : ""}</p>
                    </div>
                    <details className="relative" open={openMenuId === n.id} ref={openMenuId === n.id ? openMenuRef : null}>
                      <summary onClick={event => { event.preventDefault(); setOpenMenuId(current => current === n.id ? null : n.id); }} className={`${iconAction} cursor-pointer list-none [&::-webkit-details-marker]:hidden`} aria-label={`More actions for ${n.label ?? n.displayPhoneNumber ?? "number"}`}><MoreVertical size={17} aria-hidden="true" /></summary>
                      <div onClick={event => { if (event.target instanceof Element && event.target.closest("a")) setOpenMenuId(null); }} className="fixed inset-x-4 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 grid max-h-[min(65dvh,32rem)] gap-1.5 overflow-y-auto overscroll-contain rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 shadow-lg md:absolute md:inset-x-auto md:end-0 md:bottom-auto md:mt-2 md:w-72 md:max-w-[calc(100vw-3rem)]">
                        <Link href={detail} className="nx-workspace-button min-h-10 justify-start">Open this number <ChevronRight size={16} className="ml-auto" aria-hidden="true" /></Link>
                        <Link href={`${detail}?tab=settings&section=pin#two-step-pin`} className="nx-workspace-button justify-start">Two-step verification (PIN)</Link>
                        <button type="button" disabled={!active || refreshing} onClick={() => void inspectNumber(n, "Health check")} className="nx-workspace-button justify-start">Health check</button>
                        <button type="button" onClick={() => void inspectNumber(n, "Business verification status")} className="nx-workspace-button justify-start">Business verification status</button>
                        <Link href={`${detail}?tab=settings#read-receipts`} className="nx-workspace-button justify-start">Blue ticks and typing</Link>
                        <Link href={`${detail}?tab=settings&section=flows-key#flows-key`} className="nx-workspace-button justify-start">Upload the Flows encryption key</Link>
                        <Link href={`${detail}?tab=settings#conversions-dataset`} className="nx-workspace-button justify-start">Conversions API dataset</Link>
                        <button type="button" onClick={() => openRename(n)} className="nx-workspace-button justify-start">Rename</button>
                        <button type="button" disabled={!active || !preferenceKey || defaultNumber === n.id}
                          onClick={() => makeDefault(n.id)} className="nx-workspace-button justify-start">
                          {defaultNumber === n.id ? "Inbox default" : "Make Inbox default"}
                        </button>
                        <Link href={`${detail}?tab=connection#reconnect-number`} className="nx-workspace-button justify-start border-emerald-300 text-emerald-800 dark:border-emerald-800 dark:text-emerald-300"><RefreshCw size={15} aria-hidden="true" /> Reconnect</Link>
                        {managerUrl && <Link href={`${detail}?tab=move#move-number`} className="nx-workspace-button justify-start">Move to another provider</Link>}
                        {active && <Link href={`${detail}?tab=move&section=disconnect#disconnect-number`} className="nx-workspace-button justify-start border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">Disconnect this number</Link>}
                      </div>
                    </details>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                    <dt className="text-[var(--nx-muted)]">Meta connection</dt>
                    <dd className="capitalize">{connection.label}</dd>
                    <dt className="text-[var(--nx-muted)]">Quality</dt>
                    <dd>{active && <span className={`rounded-full px-2 py-0.5 text-xs ${q?.tone ?? "bg-[var(--nx-control-selected)]"}`}>{q?.label ?? "Not checked"}</span>}{!active && "—"}</dd>
                    <dt className="text-[var(--nx-muted)]">Messaging limit</dt><dd>{limitLabel(n.messagingLimitTier)}</dd>
                    <dt className="text-[var(--nx-muted)]">Display name</dt><dd className="capitalize">{n.nameStatus?.toLowerCase().replace(/_/g, " ") ?? "Not checked"}</dd>
                    {n.healthUnavailable && <dd className="col-span-2 text-amber-700 dark:text-amber-300">Live health unavailable</dd>}
                  </dl>
                  <p className="mt-2 text-xs text-[var(--nx-muted)]">{connection.detail}</p>
                  {active && n.phoneStatus?.toUpperCase() === "PENDING" && <Link href={n.isPrimary ? "/whatsapp-settings#number-registration" : `${detail}?tab=connection#register-number`} className="nx-workspace-button nx-workspace-button-primary mt-2 min-h-10 self-start">Finish registration</Link>}
                  <div className="mt-2 flex flex-wrap gap-0.5" aria-label="Number shortcuts" role="group">
                    {n.isPrimary && <Link href="/dashboard/templates" aria-label="Templates" title="Templates" className={iconAction}><FileText size={16} aria-hidden="true" /></Link>}
                    {active && <Link href={`/inbox?number=${encodeURIComponent(n.id)}`} aria-label="Inbox" title="Inbox" className={iconAction}><Inbox size={16} aria-hidden="true" /></Link>}
                    <Link href={`${detail}?tab=profile`} aria-label="Profile" title="Profile" className={iconAction}><User size={16} aria-hidden="true" /></Link>
                    <Link href={`${detail}?tab=links`} aria-label="QR code" title="QR code" className={iconAction}><QrCode size={16} aria-hidden="true" /></Link>
                    <Link href={`${detail}?tab=settings`} aria-label="Settings" title="Settings" className={iconAction}><Settings2 size={16} aria-hidden="true" /></Link>
                    {active && <button type="button" aria-label="Health check" title="Health check" className={iconAction} disabled={refreshing} onClick={() => void inspectNumber(n, "Health check")}><Activity size={16} aria-hidden="true" /></button>}
                    {managerUrl && <a href={managerUrl} target="_blank" rel="noreferrer" aria-label="Open in WhatsApp Manager" title="Open in WhatsApp Manager" className={iconAction}><ExternalLink size={16} aria-hidden="true" /></a>}
                  </div>
                  <div className="mt-auto flex flex-wrap items-center gap-1 pt-2 sm:gap-1.5">
                    <button type="button" disabled={!active || refreshing} onClick={() => void inspectNumber(n, "Health check")} className="nx-workspace-button min-h-10 px-1.5 sm:min-h-8 sm:px-2.5"><Activity size={15} aria-hidden="true" /> View health details</button>
                    {active && <Link href={`${detail}?tab=connection#reconnect-number`} className={`${plainAction} text-[var(--ag-green-strong)]`}><RefreshCw size={15} aria-hidden="true" /> Reconnect</Link>}
                    <Link href={active ? detail : `${detail}?tab=connection#reconnect-number`} aria-label={active ? "Open number" : undefined} className={`${plainAction} text-[var(--nx-text)]`}>
                      {active ? "Open" : "Reconnect options"} <ChevronRight size={14} aria-hidden="true" className="rtl:rotate-180" />
                    </Link>

                  </div>
              </li>
            );
          })}
        </ul>
        </section>
      )}
      </div>
      <dialog ref={renameDialog} aria-labelledby="rename-number-title"
        onCancel={event => { if (renaming) event.preventDefault(); }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] backdrop:bg-slate-950/50">
        <h2 id="rename-number-title" className="text-lg font-semibold">Rename number</h2>
        <form onSubmit={saveRename} className="mt-4 grid gap-4">
          <label className="grid gap-2 text-sm">Name shown to your team
            <input className="nx-workspace-field min-h-11" value={renameValue} maxLength={60}
              onChange={event => setRenameValue(event.target.value)} disabled={renaming} />
          </label>
          {renameError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{renameError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={renaming} onClick={() => renameDialog.current?.close()} className="nx-workspace-button">Cancel</button>
            <button type="submit" disabled={renaming} className="nx-workspace-button nx-workspace-button-primary">{renaming ? "Saving…" : "Save name"}</button>
          </div>
        </form>
      </dialog>
      <dialog ref={inspectionDialog} aria-labelledby="number-inspection-title"
        onClose={() => inspectionRequest.current?.abort()}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] backdrop:bg-slate-950/50">
        <h2 id="number-inspection-title" className="text-lg font-semibold">{inspection?.title}</h2>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">{inspection?.name}</p>
        {inspection?.health ? <>
          {inspection.health.status === "unavailable" && <p role="status" className="mt-4 text-sm text-[var(--nx-muted)]">
            {inspection.health.reason === "missing_credentials" ? "Connect this number to Meta to check its health." : "Meta health is unavailable for this number."}
          </p>}
          <dl className="mt-4 divide-y divide-[var(--nx-border)] text-sm" aria-live="polite">
            {[
              ["Business verification", inspection.status],
              ["Phone verification", formatStatus(inspection.health.verificationStatus)],
              ["Messaging", formatStatus(inspection.health.messagingStatus)],
              ["Quality", QUALITY[inspection.health.qualityRating ?? ""]?.label ?? "Unavailable"],
              ...(inspection.health.entities ?? []).map(entity => [HEALTH_ENTITY_LABELS[entity.type], formatStatus(entity.messagingStatus)]),
            ].map(([label, value]) => <div key={label} className="flex justify-between gap-3 py-2">
              <dt className="text-[var(--nx-muted)]">{label}</dt><dd className="text-end first-letter:uppercase">{value}</dd>
            </div>)}
          </dl>
        </> : <p role="status" className="mt-4 text-sm first-letter:uppercase">{inspection?.loading ? "Checking with Meta…" : inspection?.status}</p>}
        <form method="dialog" className="mt-5 flex justify-end"><button className="nx-workspace-button">Close</button></form>
      </dialog>
    </DashboardShell>
  );
}
