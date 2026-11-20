"use client";

// SuperAdmin FX / currency-rate control (Claude Corrected Billing §3).
// Platform exchange rates the billing engine uses to convert a send
// priced in the rate row's currency into the customer's wallet currency:
// 1 base = rate quote. Backed by /api/v1/admin/currency-rates
// (GET/POST/PATCH/:id/deactivate).

import { useEffect, useMemo, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { RateEditorDialog } from "../rates/RateEditorDialog";

const fieldClass = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700";
const buttonClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50";


interface CurrencyRateRow {
  id: string;
  baseCurrency: string;
  quoteCurrency: string;
  rateMicros: string;
  source: string | null;
  notes: string | null;
  isActive: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
  createdAt: string;
}

/** micros (string) → human rate (1 base = N quote). */
function microsToRate(micros: string): string {
  const n = Number(micros);
  if (!Number.isFinite(n)) return micros;
  return (n / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 6 });
}

/** human rate → integer micros, or null when blank/invalid/non-positive. */
function rateToMicros(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 1_000_000);
}

interface CreateForm {
  baseCurrency: string;
  quoteCurrency: string;
  rate: string;
  source: string;
  effectiveFrom: string;
  effectiveTo: string;
  notes: string;
  supersedePrevious: boolean;
}

const EMPTY_FORM: CreateForm = {
  baseCurrency: "",
  quoteCurrency: "",
  rate: "",
  source: "manual",
  effectiveFrom: "",
  effectiveTo: "",
  notes: "",
  supersedePrevious: false,
};

export default function CurrencyRatesPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });

  const [rows, setRows] = useState<CurrencyRateRow[]>([]);
  const [base, setBase] = useState("");
  const [quote, setQuote] = useState("");
  const [activeOnly, setActiveOnly] = useState(false);

  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<CreateForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deactivatingId, setDeactivatingId] = useState<string | null>(null);
  const canManage = user?.platformRole == null || user.platformRole === "OWNER" || user.platformRole === "FINANCE";

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    async function load() {
      setBusy(true);
      setErr(null);
      try {
        const params = new URLSearchParams();
        if (base.trim()) params.set("baseCurrency", base.trim());
        if (quote.trim()) params.set("quoteCurrency", quote.trim());
        if (activeOnly) params.set("activeOnly", "true");
        const data = await api.get<CurrencyRateRow[]>(
          `/api/v1/admin/currency-rates?${params}`, { signal: controller.signal },
        );
        if (!controller.signal.aborted) setRows(data);
      } catch (e) {
        if (!controller.signal.aborted) setErr(e instanceof ApiClientError ? e.message : "Failed to load currency rates");
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [user, base, quote, activeOnly, reload]);

  const refresh = () => setReload((version) => version + 1);

  const update = <K extends keyof CreateForm>(key: K, value: CreateForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const submitCreate = async () => {
    if (!canManage || saving) return;
    setFormError(null);
    setNotice(null);
    const rateMicros = rateToMicros(form.rate);
    if (rateMicros === null) {
      setFormError("Rate must be a positive number.");
      return;
    }
    const payload: Record<string, unknown> = {
      baseCurrency: form.baseCurrency.trim(),
      quoteCurrency: form.quoteCurrency.trim(),
      rateMicros,
      supersedePrevious: form.supersedePrevious,
    };
    if (form.source.trim()) payload.source = form.source.trim();
    if (form.effectiveFrom) payload.effectiveFrom = new Date(form.effectiveFrom).toISOString();
    if (form.effectiveTo) payload.effectiveTo = new Date(form.effectiveTo).toISOString();
    if (form.notes.trim()) payload.notes = form.notes.trim();

    setSaving(true);
    try {
      await api.post<CurrencyRateRow>("/api/v1/admin/currency-rates", payload);
      setNotice("Currency rate created.");
      setForm(EMPTY_FORM);
      setShowForm(false);
      refresh();
    } catch (e) {
      setFormError(e instanceof ApiClientError ? e.message : "Failed to create currency rate");
    } finally {
      setSaving(false);
    }
  };

  const deactivate = async (id: string) => {
    if (!canManage || deactivatingId) return;
    setDeactivatingId(id);
    setErr(null);
    setNotice(null);
    try {
      await api.post<CurrencyRateRow>(`/api/v1/admin/currency-rates/${id}/deactivate`);
      setNotice("Currency rate deactivated.");
      refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to deactivate currency rate");
    } finally {
      setDeactivatingId(null);
    }
  };

  const activeCount = useMemo(() => rows.filter((r) => r.isActive).length, [rows]);

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mx-auto w-full min-w-0 max-w-7xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Currency rates</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Manage effective-dated exchange rates for customer wallet conversions. A rate reads “1 base = N quote”.
            </p>
          </div>
          {canManage && (
            <button type="button" onClick={() => { setFormError(null); setShowForm(true); }}
              className={`${buttonClass} bg-emerald-800 text-white hover:bg-emerald-900`}>
              <Plus aria-hidden="true" className="size-4" /> Add rate
            </button>
          )}
        </header>

        {showForm && canManage && (
          <RateEditorDialog title="New currency rate" saving={saving} onClose={() => setShowForm(false)}>
            <form onSubmit={(event) => { event.preventDefault(); void submitCreate(); }} className="space-y-5 px-4 pt-4 sm:px-6 sm:pt-6">
              <fieldset disabled={saving} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">Base currency</span>
                  <input
                    required
                    value={form.baseCurrency}
                    onChange={(e) => update("baseCurrency", e.target.value.toUpperCase())}
                    placeholder="USD"
                    maxLength={3}
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">Quote currency</span>
                  <input
                    required
                    value={form.quoteCurrency}
                    onChange={(e) => update("quoteCurrency", e.target.value.toUpperCase())}
                    placeholder="INR"
                    maxLength={3}
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">
                    Rate (1 base = ? quote)
                  </span>
                  <input
                    required
                    value={form.rate}
                    onChange={(e) => update("rate", e.target.value)}
                    placeholder="83.25"
                    inputMode="decimal"
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">Source</span>
                  <input
                    value={form.source}
                    onChange={(e) => update("source", e.target.value)}
                    placeholder="manual"
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">Effective from</span>
                  <input
                    type="datetime-local"
                    value={form.effectiveFrom}
                    onChange={(e) => update("effectiveFrom", e.target.value)}
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">Effective to</span>
                  <input
                    type="datetime-local"
                    value={form.effectiveTo}
                    onChange={(e) => update("effectiveTo", e.target.value)}
                    className={fieldClass}
                  />
                </label>
                <label className="col-span-full min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">Notes</span>
                  <input
                    value={form.notes}
                    onChange={(e) => update("notes", e.target.value)}
                    placeholder="optional"
                    className={fieldClass}
                  />
                </label>
              </fieldset>
              <label className="flex min-h-11 items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                <input type="checkbox" checked={form.supersedePrevious} disabled={saving}
                  onChange={(event) => update("supersedePrevious", event.target.checked)} className="size-4 shrink-0 accent-emerald-700" />
                Supersede any overlapping active rate
              </label>
              {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
              <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap justify-end gap-3 border-t border-slate-200 bg-white px-4 py-3 sm:-mx-6 sm:px-6">
                <button type="button" disabled={saving} onClick={() => setShowForm(false)}
                  className={`${buttonClass} border border-slate-300 bg-white text-slate-800 hover:bg-slate-50`}>Cancel</button>
                <button type="submit" disabled={saving}
                  className={`${buttonClass} bg-emerald-800 text-white hover:bg-emerald-900`}>
                  {saving ? "Saving…" : "Create rate"}
                </button>
              </div>
            </form>
          </RateEditorDialog>
        )}

        <section aria-label="Rate filters" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-950">Filter rates</h2>
            <p aria-live="polite" className="text-sm text-slate-600">{rows.length} rates · {activeCount} active</p>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-2">

            <label className="min-w-0 text-sm font-medium text-slate-700">
              Base currency
              <input value={base} onChange={(event) => setBase(event.target.value.toUpperCase())}
                placeholder="USD" maxLength={3} className={fieldClass} />
            </label>
            <label className="min-w-0 text-sm font-medium text-slate-700">
              Quote currency
              <input value={quote} onChange={(event) => setQuote(event.target.value.toUpperCase())}
                placeholder="INR" maxLength={3} className={fieldClass} />
            </label>
           </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={activeOnly} onChange={(event) => setActiveOnly(event.target.checked)}
                className="size-4 accent-emerald-700" /> Active only
            </label>
            <button type="button" onClick={refresh} disabled={busy}
              className={`${buttonClass} border border-slate-300 bg-white text-slate-800 hover:bg-slate-50`}>
              <RefreshCw aria-hidden="true" className="size-4" /> {busy ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </section>

        {err && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {err}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {notice}
          </div>
        )}

        <section aria-label="Rate results" aria-busy={busy} className="min-w-0 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="block w-full text-sm xl:table">
            <thead className="hidden bg-slate-50 text-left text-xs font-semibold text-slate-600 xl:table-header-group">
              <tr>
                <th className="px-4 py-3">Pair</th>
                <th className="px-4 py-3">Rate</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Effective</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="block divide-y divide-slate-200 xl:table-row-group">
              {rows.map((r) => (
                <tr key={r.id} className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-4 xl:table-row xl:p-0">
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3 font-medium text-slate-900">
                    <span className="mb-1 block text-xs font-medium text-slate-500 xl:hidden">Currency pair</span>
                    {r.baseCurrency} → {r.quoteCurrency}
                  </td>
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3 font-semibold text-slate-900">
                    <span className="mb-1 block text-xs font-medium text-slate-500 xl:hidden">Exchange rate</span>
                    1 {r.baseCurrency} = {microsToRate(r.rateMicros)} {r.quoteCurrency}
                  </td>
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3 text-xs text-slate-500">
                    <span className="mb-1 block text-xs font-medium text-slate-500 xl:hidden">Source</span>{r.source ?? "—"}</td>
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3 text-xs text-slate-500">
                    <span className="mb-1 block text-xs font-medium text-slate-500 xl:hidden">Effective dates</span>
                    {new Date(r.effectiveFrom).toLocaleDateString()}
                    {" → "}
                    {r.effectiveTo ? new Date(r.effectiveTo).toLocaleDateString() : "open"}
                  </td>
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3">
                    <span className="mb-1 block text-xs font-medium text-slate-500 xl:hidden">Status</span>
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
                        r.isActive
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {r.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3 col-span-2 xl:text-right">
                    {r.isActive && canManage && (
                      <button
                        onClick={() => void deactivate(r.id)}
                        disabled={busy || Boolean(deactivatingId)} type="button"
                        className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 xl:min-h-9"
                      >
                        {deactivatingId === r.id ? "Deactivating…" : "Deactivate"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr className="block xl:table-row">
                  <td colSpan={6} className="block px-4 py-9 text-center text-slate-600 xl:table-cell">
                    {busy ? "Loading…" : "No currency rates match these filters."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>
    </DashboardShell>
  );
}
