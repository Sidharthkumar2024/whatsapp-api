"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { Activity, Inbox, LayoutGrid, List, Plus, RefreshCw, Search } from "lucide-react";
import { api, ApiClientError } from "../lib/api";
import { platformAppHref } from "../lib/platformOrigins";
import { isWorkspaceNumberId, numberHealthReportParam } from "../lib/whatsappNumberSupport";
import { SecondaryNumberSignup } from "./numbers/SecondaryNumberSignup";

interface WabaNumber {
  id: string;
  phoneNumberId: string;
  displayPhoneNumber: string | null;
  label: string | null;
  wabaId: string | null;
  isPrimary: boolean;
  status: string;
  hasOwnToken: boolean;
}

interface NumberCapacity {
  limit: number | null;
  used: number;
}

interface NumberHealth {
  status: "available" | "unavailable";
  checkedAt: string;
  qualityRating: string | null;
  messagingLimit: string | null;
  phoneStatus: string | null;
  nameStatus: string | null;
  verificationStatus: string | null;
  messagingStatus: "AVAILABLE" | "LIMITED" | "BLOCKED" | null;
  reason: "missing_credentials" | "invalid_credentials" | "meta_unavailable" | "disabled" | null;
}

export type HealthCheck =
  | { state: "checking" }
  | { state: "result"; data: NumberHealth }
  | { state: "error"; message: string };

interface PrimaryHealthTarget {
  connection: string;
  wabaId: string;
  phoneNumberId: string;
}

const emptyForm = { phoneNumberId: "", displayPhoneNumber: "", label: "", accessToken: "" };
const numbersPath = "/api/v1/whatsapp/numbers";
const buttonClass = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primaryButtonClass = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-[#34571b] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#274313] disabled:opacity-50";
const fieldClass = "mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";

function numberPath(id: string) {
  return `${numbersPath}/${encodeURIComponent(id)}`;
}

export function fetchNumberHealth(id: string, signal?: AbortSignal) {
  return api.get<NumberHealth>(`${numberPath(id)}/health`, { cache: "no-store", signal });
}

function numberName(number: WabaNumber) {
  return number.label || number.displayPhoneNumber || number.phoneNumberId;
}

function healthKey(number: WabaNumber) {
  return `${number.id}:${number.phoneNumberId}:${number.status}`;
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiClientError ? error.message : fallback;
}

function matchesNumber(number: WabaNumber, query: string) {
  if ([number.label, number.displayPhoneNumber, number.phoneNumberId, number.wabaId]
    .some((value) => value?.toLowerCase().includes(query))) return true;
  const digits = query.replace(/\D/g, "");
  return /^[+\d().\s-]+$/.test(query) && digits.length > 0 &&
    Boolean(number.displayPhoneNumber?.replace(/\D/g, "").includes(digits));
}

export function HealthResult({ check }: { check: HealthCheck }) {
  if (check.state === "checking") return <p role="status" className="text-xs text-slate-600">Checking Meta health…</p>;
  if (check.state === "error") return <p role="alert" className="text-xs text-red-700">{check.message}</p>;

  const { data } = check;
  const available = data.status === "available";
  const details = [
    ["Messaging", data.messagingStatus],
    ["Phone status", data.phoneStatus],
    ["Quality", data.qualityRating],
    ["Messaging limit", data.messagingLimit],
    ["Name status", data.nameStatus],
    ["Phone code verification", data.verificationStatus],
  ];
  const message = data.reason === "missing_credentials"
    ? "Meta health is unavailable because this number has no usable access token."
    : data.reason === "invalid_credentials"
      ? "Meta has rejected this number’s access token. It may have expired or been revoked. Reconnect with Meta or update the connection credentials before checking again."
      : data.reason === "disabled"
        ? "This number is disabled for your account."
        : "Meta health is currently unavailable for this number.";

  return (
    <div role="status" className="space-y-2 text-xs">
      {available ? (
        <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt className="text-slate-600">{label}</dt>
              <dd className="font-medium text-slate-900">{value?.replaceAll("_", " ") ?? "Not reported"}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-amber-800">{message}</p>
      )}
      <p className="text-slate-600">Check business verification separately in Meta Business Settings.</p>
      <p className="text-slate-600">
        Last checked <time dateTime={data.checkedAt}>{new Date(data.checkedAt).toLocaleString()}</time>
      </p>
    </div>
  );
}

export function WabaNumbersPanel({ primaryHealthTarget, onPrimaryHealthChange }: {
  primaryHealthTarget: PrimaryHealthTarget | null;
  onPrimaryHealthChange: (connection: string, check: HealthCheck | undefined) => void;
}) {
  const [numbers, setNumbers] = useState<WabaNumber[] | null>(null);
  const [capacity, setCapacity] = useState<NumberCapacity | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [rename, setRename] = useState<{ id: string; label: string } | null>(null);
  const [search, setSearch] = useState("");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [health, setHealth] = useState<Record<string, HealthCheck>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [data, entitlement] = await Promise.all([
        api.get<WabaNumber[]>(numbersPath),
        api.get<NumberCapacity>(`${numbersPath}/capacity`).catch(() => null),
      ]);
      setNumbers(data);
      setCapacity(entitlement);
    } catch (err) {
      setLoadError(errorMessage(err, "Failed to load numbers."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function onAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const phoneNumberId = form.phoneNumberId.trim();
    if (!phoneNumberId) {
      setError("Enter a Meta phone number ID.");
      return;
    }
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const created = await api.post<WabaNumber>(numbersPath, {
        phoneNumberId,
        displayPhoneNumber: form.displayPhoneNumber.trim() || null,
        label: form.label.trim() || null,
        accessToken: form.accessToken.trim() || null,
      });
      setNumbers((current) => current ? [...current, created] : current);
      setForm(emptyForm);
      setAdding(false);
      setSearch("");
      setNotice(`${numberName(created)} was added to your inbox.`);
      await load();
    } catch (err) {
      setError(errorMessage(err, "Failed to add number."));
    } finally {
      setBusy(false);
    }
  }

  async function updateNumber(number: WabaNumber, patch: { label: string | null } | { status: "ACTIVE" | "DISABLED" }) {
    if (busy) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const updated = await api.patch<WabaNumber>(numberPath(number.id), patch);
      setNumbers((current) => current?.map((item) => item.id === number.id ? updated : item) ?? null);
      if ("label" in patch) {
        setRename(null);
        setNotice(`Number label updated to ${numberName(updated)}.`);
      } else {
        setHealth((current) => {
          const next = { ...current };
          delete next[healthKey(number)];
          return next;
        });
        setNotice(`${numberName(updated)} was ${updated.status === "ACTIVE" ? "enabled" : "disabled"}.`);
        await load();
      }
    } catch (err) {
      setError(errorMessage(err, "Failed to update number."));
    } finally {
      setBusy(false);
    }
  }

  async function remove(number: WabaNumber) {
    if (busy || !window.confirm(`Remove ${numberName(number)} from this account? You can remove a number only if it has no conversation history.`)) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await api.delete(numberPath(number.id));
      setNumbers((current) => current?.filter((item) => item.id !== number.id) ?? null);
      setRename((current) => current?.id === number.id ? null : current);
      setNotice(`${numberName(number)} was removed from your inbox.`);
      await load();
    } catch (err) {
      setError(errorMessage(err, "Failed to remove number."));
    } finally {
      setBusy(false);
    }
  }

  const checkHealth = useCallback(async (id: string, key: string, signal?: AbortSignal) => {
    setHealth((current) => ({ ...current, [key]: { state: "checking" } }));
    try {
      const data = await fetchNumberHealth(id, signal);
      if (!signal?.aborted) setHealth((current) => ({ ...current, [key]: { state: "result", data } }));
    } catch (err) {
      if (signal?.aborted) return;
      setHealth((current) => ({
        ...current,
        [key]: { state: "error", message: errorMessage(err, "Unable to check Meta health.") },
      }));
    }
  }, []);

  const primaryNumber = primaryHealthTarget && numbers?.find((number) =>
    number.isPrimary && number.status === "ACTIVE" &&
    number.wabaId === primaryHealthTarget.wabaId && number.phoneNumberId === primaryHealthTarget.phoneNumberId);
  const primaryId = primaryNumber?.id;
  const primaryConnection = primaryHealthTarget?.connection;
  const primaryKey = primaryNumber ? `${healthKey(primaryNumber)}:${primaryConnection}` : undefined;
  const primaryCheck = primaryKey ? health[primaryKey] : undefined;

  useEffect(() => {
    if (!primaryId || !primaryKey) return;
    const controller = new AbortController();
    void checkHealth(primaryId, primaryKey, controller.signal);
    return () => controller.abort();
  }, [checkHealth, primaryId, primaryKey]);

  useEffect(() => {
    if (primaryConnection) onPrimaryHealthChange(primaryConnection, primaryCheck);
  }, [onPrimaryHealthChange, primaryCheck, primaryConnection]);

  const query = search.trim().toLowerCase();
  const visibleNumbers = numbers?.filter((number) => !query || matchesNumber(number, query));
  const hasPrimary = numbers?.some(number => number.isPrimary && number.status === "ACTIVE");
  const atLimit = capacity?.limit != null && capacity.used >= capacity.limit;
  const slotLabel = (capacity?.limit ?? capacity?.used) === 1 ? "number slot" : "number slots";

  return (
    <section id="whatsapp-numbers" aria-labelledby="inbox-numbers-heading" className="scroll-mt-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="inbox-numbers-heading" className="text-lg font-semibold text-slate-950">WhatsApp numbers</h2>
          <p className="mt-1 max-w-xl text-sm text-slate-600">
            Open the inbox or check Meta health for a specific number.
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
        {hasPrimary && <SecondaryNumberSignup triggerLabel="Add number" disabled={busy || loading || atLimit} onManualSetup={() => { setAdding(true); setError(null); }} onConnected={({ webhookSubscribed }) => {
          setNotice(webhookSubscribed ? "Extra number saved and webhook subscription confirmed." : "Extra number saved. Open it to retry the webhook subscription.");
          void load();
        }} />}
        <button
          type="button"
          aria-expanded={adding}
          aria-controls="add-inbox-number"
          disabled={busy || loading || (!adding && atLimit)}
          onClick={() => {
            if (adding) setForm(emptyForm);
            setAdding(!adding);
            setError(null);
          }}
          className={hasPrimary ? buttonClass : primaryButtonClass}
        >
          {!adding && <Plus aria-hidden="true" className="h-4 w-4" />}
          {adding ? "Close manual setup" : "Add manually"}
        </button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#dce8d3] bg-[#f5f8ef] px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-[#25401c]">Plan usage</h3>
          <p className="mt-1 text-xs text-[#43543b]">
            {capacity
              ? capacity.limit === null
                ? `${capacity.used} ${slotLabel} used · No configured limit`
                : `${capacity.used} of ${capacity.limit} ${slotLabel} used`
              : loading ? "Loading plan usage…" : "Plan usage unavailable."}
          </p>
          {capacity?.limit != null && capacity.used >= capacity.limit && (
            <p className="mt-1 text-xs text-[#43543b]">Your plan has no available number slots.</p>
          )}
        </div>
        <button type="button" onClick={() => void load()} disabled={busy || loading} className={buttonClass}>
          <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" /> {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {loadError && <p role="alert" className="mt-3 text-sm text-red-700">{loadError}</p>}
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {adding && (
        <form id="add-inbox-number" onSubmit={onAdd} className="mt-4 grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
          <h3 className="text-sm font-semibold text-slate-900 sm:col-span-2">Add a number manually</h3>
          <label className="text-xs font-semibold text-slate-700">
            Meta phone number ID
            <input value={form.phoneNumberId} onChange={(e) => setForm({ ...form, phoneNumberId: e.target.value })}
              required maxLength={120} disabled={busy} className={fieldClass} />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Display phone (optional)
            <input value={form.displayPhoneNumber} onChange={(e) => setForm({ ...form, displayPhoneNumber: e.target.value })}
              type="tel" maxLength={40} disabled={busy} placeholder="+91 98765 43210" className={fieldClass} />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Number label (optional)
            <input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })}
              maxLength={60} disabled={busy} placeholder="Sales or Support" className={fieldClass} />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Meta access token
            <input value={form.accessToken} onChange={(e) => setForm({ ...form, accessToken: e.target.value })}
              type="password" autoComplete="off" minLength={10} maxLength={5000} disabled={busy}
              aria-describedby="inbox-number-token-help" className={fieldClass} />
            <span id="inbox-number-token-help" className="mt-1 block font-normal text-slate-600">Leave blank to reuse the primary token.</span>
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" disabled={busy} className={primaryButtonClass}>{busy ? "Saving…" : "Save number"}</button>
            <button type="button" disabled={busy} onClick={() => { setAdding(false); setForm(emptyForm); setError(null); }}
              className={buttonClass}>Cancel</button>
          </div>
        </form>
      )}

      {numbers && (numbers.length > 1 || search) && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <label className="flex w-full max-w-sm items-center gap-2 rounded-lg border border-slate-300 px-3 sm:w-auto">
            <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500" />
            <span className="sr-only">Search numbers</span>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by label, phone or ID" className="min-h-9 w-full min-w-0 bg-transparent text-sm text-slate-900" />
          </label>
          <div role="group" aria-label="Number layout" className="flex gap-1.5">
            <button type="button" aria-pressed={layout === "grid"} onClick={() => setLayout("grid")}
              className={`${buttonClass} aria-pressed:border-[#81a66a] aria-pressed:bg-[#eaf3e0] aria-pressed:text-[#274313]`}>
              <LayoutGrid aria-hidden="true" className="h-4 w-4" /> Grid
            </button>
            <button type="button" aria-pressed={layout === "list"} onClick={() => setLayout("list")}
              className={`${buttonClass} aria-pressed:border-[#81a66a] aria-pressed:bg-[#eaf3e0] aria-pressed:text-[#274313]`}>
              <List aria-hidden="true" className="h-4 w-4" /> List
            </button>
          </div>
        </div>
      )}

      {!numbers && loading && <p role="status" className="mt-4 text-sm text-slate-600">Loading numbers…</p>}
      {numbers?.length === 0 && (
        <p className="mt-4 rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-600">
          No numbers configured. Connect your primary number above or add a number manually.
        </p>
      )}
      {query && visibleNumbers?.length === 0 && (
        <p className="mt-4 text-sm text-slate-600">
          No numbers match your search.{" "}
          <button type="button" onClick={() => setSearch("")} className="font-semibold text-[#34571b] underline underline-offset-4">Clear search</button>
        </p>
      )}
      {visibleNumbers && visibleNumbers.length > 0 && (
        <ul className={`mt-4 grid gap-3 ${layout === "grid" ? "xl:grid-cols-2" : "grid-cols-1"}`}>
          {visibleNumbers.map((number) => {
            const key = number.id === primaryId && primaryKey ? primaryKey : healthKey(number);
            const check = health[key];
            const editingLabel = rename?.id === number.id;
            const active = number.status === "ACTIVE";
            const disabled = number.status === "DISABLED";
            return (
              <li key={number.id} className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
                <div className={`grid gap-3 ${layout === "list" ? "lg:grid-cols-[minmax(0,1fr)_auto]" : ""}`}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-all font-semibold text-slate-950">{numberName(number)}</h3>
                      {number.isPrimary && <span className="rounded-full bg-[#eaf3e0] px-2 py-0.5 text-xs font-semibold text-[#274313]">Primary</span>}
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${active ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>
                        {active ? "Enabled in inbox" : disabled ? "Disabled in inbox" : "Inbox status unknown"}
                      </span>
                    </div>
                    {number.label && number.displayPhoneNumber && <p className="mt-1 text-sm text-slate-700">{number.displayPhoneNumber}</p>}
                  </div>
                  <div className="flex flex-wrap items-start gap-2">
                    <a href={platformAppHref(`/inbox?number=${encodeURIComponent(number.id)}`)} className={buttonClass}>
                      <Inbox aria-hidden="true" className="h-3.5 w-3.5" /> Open inbox
                    </a>
                    <button type="button" onClick={() => void checkHealth(number.id, key)} disabled={busy || check?.state === "checking"} className={buttonClass}>
                      <Activity aria-hidden="true" className="h-3.5 w-3.5" /> {check?.state === "checking" ? "Checking…" : "Health check"}
                    </button>
                    <button type="button" onClick={() => { setRename({ id: number.id, label: number.label ?? "" }); setError(null); }}
                      disabled={busy || editingLabel} className={buttonClass}>Rename</button>
                  </div>
                </div>
                {editingLabel && rename && (
                  <form onSubmit={(e) => { e.preventDefault(); void updateNumber(number, { label: rename.label.trim() || null }); }}
                    className="mt-3 flex flex-wrap items-end gap-2 rounded-lg bg-slate-50 p-3">
                    <label className="min-w-0 flex-1 basis-40 text-xs font-semibold text-slate-700">
                      Number label
                      <input autoFocus value={rename.label} maxLength={60} disabled={busy} onChange={(e) => setRename({ id: number.id, label: e.target.value })}
                        placeholder="Leave blank to use the number" className={fieldClass} />
                    </label>
                    <button type="submit" disabled={busy} className={primaryButtonClass}>Save label</button>
                    <button type="button" disabled={busy} onClick={() => { setRename(null); setError(null); }} className={buttonClass}>Cancel</button>
                  </form>
                )}
                {check && (
                  <div className="mt-3 rounded-lg bg-slate-50 p-3">
                    <HealthResult check={check} />
                    {check.state !== "checking" && isWorkspaceNumberId(number.id) && (
                      <a
                        href={platformAppHref(`/dashboard/support?${numberHealthReportParam}=${number.id}`)}
                        className={`${buttonClass} mt-3`}
                      >
                        Report this
                      </a>
                    )}
                  </div>
                )}
                <details className="mt-3 border-t border-slate-200 pt-3">
                  <summary className="cursor-pointer text-xs font-semibold text-slate-700">Number settings</summary>
                  <dl className="mt-2 space-y-1 text-xs text-slate-600">
                    <div className="flex flex-wrap gap-x-1.5"><dt>Phone number ID</dt><dd className="break-all font-mono text-slate-800">{number.phoneNumberId}</dd></div>
                    {number.wabaId && <div className="flex flex-wrap gap-x-1.5"><dt>WhatsApp Business Account ID</dt><dd className="break-all font-mono text-slate-800">{number.wabaId}</dd></div>}
                    <div className="flex flex-wrap gap-x-1.5"><dt>Credentials</dt><dd className="text-slate-800">{number.isPrimary ? "Primary connection" : number.hasOwnToken ? "Number-specific token" : "Uses primary connection"}</dd></div>
                  </dl>
                  {!number.isPrimary && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {(active || disabled) && (
                        <button type="button" disabled={busy || check?.state === "checking"}
                          onClick={() => void updateNumber(number, { status: active ? "DISABLED" : "ACTIVE" })} className={buttonClass}>
                          {active ? "Disable" : "Enable"}
                        </button>
                      )}
                      <button type="button" disabled={busy || check?.state === "checking"}
                        onClick={() => void remove(number)} className={`${buttonClass} border-red-200 text-red-700 hover:bg-red-50`}>Remove</button>
                    </div>
                  )}
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
