"use client";

import { type FormEvent, useEffect, useState } from "react";
import { api, ApiClientError } from "../../src/lib/api";

type CreditLineSetup = { businessPortfolioId: string | null; creditLineId: string | null };

const endpoint = "/api/v1/admin/platform-settings/meta-credit-line";
const inputClass = "nx-workspace-field min-h-11 w-full";
const buttonClass = "nx-workspace-button min-h-10 px-4";

export function MetaCreditLineSetup() {
  const [saved, setSaved] = useState<CreditLineSetup | null>(null);
  const [businessId, setBusinessId] = useState("");
  const [lineId, setLineId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    void api.get<CreditLineSetup>(endpoint, { signal }).then((setup) => {
      if (signal.aborted) return;
      setSaved(setup);
      setBusinessId(setup.businessPortfolioId ?? "");
      setLineId(setup.creditLineId ?? "");
    }).catch((cause) => {
      if (!signal.aborted) {
        setError(cause instanceof ApiClientError ? cause.message : "Unable to load Meta credit line details.");
      }
    }).finally(() => {
      if (!signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [loadAttempt]);

  const prepared = Boolean(saved?.businessPortfolioId && saved.creditLineId);
  const disabled = loading || saving || !saved;
  const dirty = businessId.trim() !== (saved?.businessPortfolioId ?? "") || lineId.trim() !== (saved?.creditLineId ?? "");

  async function save(setup: CreditLineSetup) {
    if (disabled) return;
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const next = await api.put<CreditLineSetup>(endpoint, setup);
      setSaved(next);
      setBusinessId(next.businessPortfolioId ?? "");
      setLineId(next.creditLineId ?? "");
      setNotice(next.creditLineId ? "Meta credit line details saved for future setup." : "Saved Meta credit line details cleared.");
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "Unable to save Meta credit line details.");
    } finally {
      setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dirty || !businessId.trim() || !lineId.trim()) return;
    void save({ businessPortfolioId: businessId.trim(), creditLineId: lineId.trim() });
  }

  return (
    <section aria-labelledby="meta-billing-heading" className="nx-surface border-[var(--nx-border)] p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="meta-billing-heading" className="text-lg font-semibold text-[var(--nx-text)]">Meta message billing</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Customers pay Meta directly using their payment method in WhatsApp Manager.</p>
        </div>
        <span className="rounded-full border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] px-3 py-1 text-sm font-semibold text-[var(--nx-text)]">
          Direct Meta billing
        </span>
      </div>

      <form onSubmit={submit} aria-busy={loading || saving} className="mt-5 border-t border-[var(--nx-border)] pt-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold text-[var(--nx-text)]">Meta credit line setup</h3>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">Save the IDs after Meta approves your credit line. Saving prepares the details for future setup.</p>
          </div>
          {!loading && saved && (
            <span className="rounded-full bg-[var(--nx-surface-raised)] px-3 py-1 text-sm font-medium text-[var(--nx-text)]">
              {prepared ? "Saved for setup" : "Not configured"}
            </span>
          )}
        </div>
        <fieldset disabled={disabled} className="mt-4 grid min-w-0 max-w-3xl gap-4 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1.5 text-sm font-medium text-[var(--nx-text)]">
            Meta Business Portfolio ID
            <input className={inputClass} autoComplete="off" inputMode="numeric" required value={businessId} onChange={(event) => setBusinessId(event.target.value)} />
          </label>
          <label className="grid min-w-0 gap-1.5 text-sm font-medium text-[var(--nx-text)]">
            Meta credit line ID
            <input className={inputClass} autoComplete="off" inputMode="numeric" required value={lineId} onChange={(event) => setLineId(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" disabled={!dirty || !businessId.trim() || !lineId.trim()} className={`${buttonClass} nx-workspace-button-primary`}>
              {saving ? "Saving…" : "Save setup"}
            </button>
            {prepared && (
              <button type="button" className={`${buttonClass} nx-action-danger`} onClick={() => void save({ businessPortfolioId: null, creditLineId: null })}>
                Clear saved details
              </button>
            )}
          </div>
        </fieldset>
        {loading && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading Meta credit line setup…</p>}
        {error && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
        {notice && <p role="status" className="mt-3 text-sm text-[var(--ag-green-strong)]">{notice}</p>}
        {!loading && !saved && (
          <button type="button" className={`mt-3 ${buttonClass}`} onClick={() => {
            setError(null);
            setLoading(true);
            setLoadAttempt((attempt) => attempt + 1);
          }}>
            Retry
          </button>
        )}
      </form>
    </section>
  );
}
