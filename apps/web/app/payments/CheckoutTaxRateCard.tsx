import { useEffect, useState, type FormEvent } from "react";
import { api, ApiClientError } from "../../src/lib/api";

const route = "/api/v1/admin/payments/settings/checkout-tax";
type CheckoutTax = {
  taxBps: number | null;
  source: "saved" | "deployment" | "unset";
  canManage: boolean;
};

export function CheckoutTaxRateCard() {
  const [tax, setTax] = useState<CheckoutTax | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    void api.get<CheckoutTax>(route, { signal: abort.signal }).then(current => {
      if (!abort.signal.aborted) setTax(current);
    }).catch(err => {
      if (!abort.signal.aborted) setError(err instanceof ApiClientError ? err.message : "Could not load checkout tax.");
    });
    return () => abort.abort();
  }, [retry]);

  const savedRate = tax?.taxBps != null ? String(tax.taxBps / 100) : "";
  const value = draft ?? savedRate;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tax?.canManage || saving) return;
    setSaved(false);
    setError(null);
    const percent = value.trim();
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(percent) || Number(percent) > 100) {
      setError("Enter a rate from 0 to 100 with up to two decimal places.");
      return;
    }

    setSaving(true);
    try {
      const current = await api.patch<CheckoutTax>(route, { taxBps: Math.round(Number(percent) * 100) });
      setTax(current);
      setDraft(null);
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not save checkout tax.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5" aria-labelledby="checkout-tax-heading">
      <h2 id="checkout-tax-heading" className="text-base font-semibold text-slate-950">Checkout tax rate</h2>
      <p id="checkout-tax-help" className="mt-1 text-sm leading-6 text-slate-600">
        Set the approved tax percentage for new direct paid-plan orders. Existing checkout totals are preserved.
      </p>
      {tax !== null ? (
        <>
          <p className="mt-3 text-sm font-medium text-slate-950">
            {tax.taxBps == null ? "No rate configured. Direct checkout is unavailable." : `Current rate ${savedRate}%`}
            {tax.source === "deployment" && <span className="ml-2 font-normal text-slate-600">From deployment settings</span>}
          </p>
          {tax.canManage && (
            <form onSubmit={submit} className="mt-4 flex flex-wrap items-end gap-3" noValidate>
              <label className="flex flex-col gap-1 text-sm font-medium text-slate-900">
                Tax (%)
                <input
                  type="text"
                  inputMode="decimal"
                  aria-describedby="checkout-tax-help"
                  autoComplete="off"
                  maxLength={6}
                  value={value}
                  onChange={event => { setDraft(event.target.value); setError(null); setSaved(false); }}
                  disabled={saving}
                  className="min-h-11 w-32 rounded-lg border border-slate-300 px-3"
                />
              </label>
              <button type="submit" disabled={saving || (tax.source === "saved" && value.trim() === savedRate)} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4">
                {saving ? "Saving…" : "Save checkout tax"}
              </button>
            </form>
          )}
        </>
      ) : !error ? <p className="mt-3 text-sm text-slate-600">Loading checkout tax…</p> : null}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {error && !tax && (
        <button type="button" className="nx-workspace-button mt-3 min-h-11 px-4" onClick={() => { setError(null); setRetry(attempt => attempt + 1); }}>
          Retry checkout tax
        </button>
      )}
      {saved && <p role="status" className="mt-3 text-sm text-emerald-700">Checkout tax saved.</p>}
    </section>
  );
}
