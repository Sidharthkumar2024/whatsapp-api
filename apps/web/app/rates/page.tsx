"use client";

// SuperAdmin WhatsApp rate-table control (Claude Corrected Billing §3).
// CRUD over the rate rows the billing engine reads to price every
// chargeable send: base + provider cost (in micros), tax/gateway bps,
// per country / category / provider, with effective-dating. Backed by
// /api/v1/admin/rates (GET/POST/PATCH/:id/deactivate).

import { useEffect, useMemo, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { RateEditorDialog } from "./RateEditorDialog";

const fieldClass = "mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700";
const buttonClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50";


type Category = "MARKETING" | "UTILITY" | "AUTHENTICATION" | "SERVICE";
type Provider = "META" | "GUPSHUP" | "DIALOG_360" | "TWILIO" | "HAPTIK";

const CATEGORIES: Category[] = ["MARKETING", "UTILITY", "AUTHENTICATION", "SERVICE"];
const PROVIDERS: Provider[] = ["META", "GUPSHUP", "DIALOG_360", "TWILIO", "HAPTIK"];

interface RateRow {
  id: string;
  countryCode: string;
  category: Category;
  providerKey: Provider;
  currency: string;
  baseCostMicros: string;
  providerCostMicros: string;
  taxBps: number;
  gatewayFeeBps: number;
  isActive: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
  notes: string | null;
  createdAt: string;
}

const CATEGORY_TONE: Record<Category, string> = {
  MARKETING: "bg-violet-50 text-violet-700",
  UTILITY: "bg-sky-50 text-sky-700",
  AUTHENTICATION: "bg-amber-50 text-amber-800",
  SERVICE: "bg-emerald-50 text-emerald-700",
};

/** micros (string) → human amount in currency units. */
function microsToAmount(micros: string): string {
  const n = Number(micros);
  if (!Number.isFinite(n)) return micros;
  return (n / 1_000_000).toLocaleString("en-US", { maximumFractionDigits: 6 });
}

function bpsToPct(bps: number): string {
  return `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
}

/** amount in currency units → integer micros, or null when blank/invalid. */
function amountToMicros(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 1_000_000);
}

interface CreateForm {
  countryCode: string;
  category: Category;
  providerKey: Provider;
  currency: string;
  baseCost: string;
  providerCost: string;
  taxBps: string;
  gatewayFeeBps: string;
  effectiveFrom: string;
  effectiveTo: string;
  notes: string;
  supersedePrevious: boolean;
}

const EMPTY_FORM: CreateForm = {
  countryCode: "",
  category: "MARKETING",
  providerKey: "META",
  currency: "INR",
  baseCost: "",
  providerCost: "",
  taxBps: "0",
  gatewayFeeBps: "0",
  effectiveFrom: "",
  effectiveTo: "",
  notes: "",
  supersedePrevious: false,
};

export default function RatesPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });

  const [rows, setRows] = useState<RateRow[]>([]);
  const [country, setCountry] = useState("");
  const [category, setCategory] = useState<Category | "ALL">("ALL");
  const [provider, setProvider] = useState<Provider | "ALL">("ALL");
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
        if (country.trim()) params.set("countryCode", country.trim());
        if (category !== "ALL") params.set("category", category);
        if (provider !== "ALL") params.set("providerKey", provider);
        if (activeOnly) params.set("activeOnly", "true");
        const data = await api.get<RateRow[]>(`/api/v1/admin/rates?${params}`, { signal: controller.signal });
        if (!controller.signal.aborted) setRows(data);
      } catch (e) {
        if (!controller.signal.aborted) setErr(e instanceof ApiClientError ? e.message : "Failed to load rates");
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [user, country, category, provider, activeOnly, reload]);

  const refresh = () => setReload((version) => version + 1);

  const update = <K extends keyof CreateForm>(key: K, value: CreateForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const submitCreate = async () => {
    if (!canManage || saving) return;
    setFormError(null);
    setNotice(null);
    const baseMicros = amountToMicros(form.baseCost);
    if (baseMicros === null) {
      setFormError("Base cost must be a non-negative number.");
      return;
    }
    const providerMicros =
      form.providerCost.trim() === "" ? 0 : amountToMicros(form.providerCost);
    if (providerMicros === null) {
      setFormError("Provider cost must be a non-negative number.");
      return;
    }

    const payload: Record<string, unknown> = {
      countryCode: form.countryCode.trim(),
      category: form.category,
      providerKey: form.providerKey,
      currency: form.currency.trim() || "INR",
      baseCostMicros: baseMicros,
      providerCostMicros: providerMicros,
      taxBps: Number(form.taxBps || "0"),
      gatewayFeeBps: Number(form.gatewayFeeBps || "0"),
      supersedePrevious: form.supersedePrevious,
    };
    if (form.effectiveFrom) payload.effectiveFrom = new Date(form.effectiveFrom).toISOString();
    if (form.effectiveTo) payload.effectiveTo = new Date(form.effectiveTo).toISOString();
    if (form.notes.trim()) payload.notes = form.notes.trim();

    setSaving(true);
    try {
      await api.post<RateRow>("/api/v1/admin/rates", payload);
      setNotice("Rate created.");
      setForm(EMPTY_FORM);
      setShowForm(false);
      refresh();
    } catch (e) {
      setFormError(e instanceof ApiClientError ? e.message : "Failed to create rate");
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
      await api.post<RateRow>(`/api/v1/admin/rates/${id}/deactivate`);
      setNotice("Rate deactivated.");
      refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to deactivate rate");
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
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950">WhatsApp rates</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Manage per-message billing rates by country, category and provider, with effective dates for each entry.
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
          <RateEditorDialog title="New WhatsApp rate" saving={saving} onClose={() => setShowForm(false)}>
            <form onSubmit={(event) => { event.preventDefault(); void submitCreate(); }} className="space-y-5 px-4 pt-4 sm:px-6 sm:pt-6">
              <fieldset disabled={saving} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">Country code</span>
                  <input
                    required
                    value={form.countryCode}
                    onChange={(e) => update("countryCode", e.target.value.toUpperCase())}
                    placeholder="IN, US, or DEFAULT"
                    maxLength={16}
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">Category</span>
                  <select
                    value={form.category}
                    onChange={(e) => update("category", e.target.value as Category)}
                    className={fieldClass}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">Provider</span>
                  <select
                    value={form.providerKey}
                    onChange={(e) => update("providerKey", e.target.value as Provider)}
                    className={fieldClass}
                  >
                    {PROVIDERS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">Currency</span>
                  <input
                    value={form.currency}
                    onChange={(e) => update("currency", e.target.value.toUpperCase())}
                    placeholder="INR"
                    maxLength={3}
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">
                    Base cost / msg
                  </span>
                  <input
                    required
                    value={form.baseCost}
                    onChange={(e) => update("baseCost", e.target.value)}
                    placeholder="0.88"
                    inputMode="decimal"
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">
                    Provider cost / msg
                  </span>
                  <input
                    value={form.providerCost}
                    onChange={(e) => update("providerCost", e.target.value)}
                    placeholder="0 (optional)"
                    inputMode="decimal"
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">Tax (bps)</span>
                  <input
                    value={form.taxBps}
                    onChange={(e) => update("taxBps", e.target.value)}
                    inputMode="numeric"
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">
                    Gateway fee (bps)
                  </span>
                  <input
                    value={form.gatewayFeeBps}
                    onChange={(e) => update("gatewayFeeBps", e.target.value)}
                    inputMode="numeric"
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">
                    Effective from
                  </span>
                  <input
                    type="datetime-local"
                    value={form.effectiveFrom}
                    onChange={(e) => update("effectiveFrom", e.target.value)}
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm">
                  <span className="block font-medium text-slate-700">
                    Effective to
                  </span>
                  <input
                    type="datetime-local"
                    value={form.effectiveTo}
                    onChange={(e) => update("effectiveTo", e.target.value)}
                    className={fieldClass}
                  />
                </label>
                <label className="min-w-0 text-sm sm:col-span-2">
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
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">

            <label className="min-w-0 text-sm font-medium text-slate-700">
              Country code
              <input value={country} onChange={(event) => setCountry(event.target.value.toUpperCase())}
                placeholder="IN or DEFAULT" maxLength={16} className={fieldClass} />
            </label>
            <label className="min-w-0 text-sm font-medium text-slate-700">
              Message category
              <select value={category} onChange={(event) => setCategory(event.target.value as Category | "ALL")} className={fieldClass}>
                <option value="ALL">All categories</option>
                {CATEGORIES.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="min-w-0 text-sm font-medium text-slate-700">
              Provider
              <select value={provider} onChange={(event) => setProvider(event.target.value as Provider | "ALL")} className={fieldClass}>
                <option value="ALL">All providers</option>
                {PROVIDERS.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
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
                <th className="px-4 py-3">Country</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Provider</th>
                <th className="px-4 py-3">Base / msg</th>
                <th className="px-4 py-3">Provider cost</th>
                <th className="px-4 py-3">Tax · Gateway</th>
                <th className="px-4 py-3">Effective</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="block divide-y divide-slate-200 xl:table-row-group">
              {rows.map((r) => (
                <tr key={r.id} className="grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-4 xl:table-row xl:p-0">
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3 font-medium text-slate-900">
                    <span className="mb-1 block text-xs font-medium text-slate-500 xl:hidden">Country</span>{r.countryCode}</td>
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3">
                    <span className="mb-1 block text-xs font-medium text-slate-500 xl:hidden">Category</span>
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${CATEGORY_TONE[r.category]}`}
                    >
                      {r.category}
                    </span>
                  </td>
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3 text-slate-700">
                    <span className="mb-1 block text-xs font-medium text-slate-500 xl:hidden">Provider</span>{r.providerKey}</td>
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3 font-semibold text-slate-900">
                    <span className="mb-1 block text-xs font-medium text-slate-500 xl:hidden">Base per message</span>
                    {microsToAmount(r.baseCostMicros)} {r.currency}
                  </td>
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3 text-slate-700">
                    <span className="mb-1 block text-xs font-medium text-slate-500 xl:hidden">Provider cost</span>
                    {microsToAmount(r.providerCostMicros)} {r.currency}
                  </td>
                  <td className="min-w-0 wrap-break-word xl:px-4 xl:py-3 text-xs text-slate-600">
                    <span className="mb-1 block text-xs font-medium text-slate-500 xl:hidden">Tax and gateway</span>
                    {bpsToPct(r.taxBps)} · {bpsToPct(r.gatewayFeeBps)}
                  </td>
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
                  <td colSpan={9} className="block px-4 py-9 text-center text-slate-600 xl:table-cell">
                    {busy ? "Loading…" : "No rates match these filters."}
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
