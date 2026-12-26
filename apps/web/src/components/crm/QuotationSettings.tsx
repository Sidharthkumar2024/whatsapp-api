"use client";

// The seller details printed on every quotation.
import { useEffect, useState, type FormEvent } from "react";
import { api, ApiClientError } from "../../lib/api";
import { modalProps } from "../../lib/modalProps";

export function QuotationSettings({ onClose }: { onClose: () => void }) {
  const [form, setForm] = useState<Record<"sellerName" | "address" | "gstin" | "terms" | "prefix", string> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get<Record<string, string | null>>("/api/v1/quotations/settings")
      .then((d) => setForm({ sellerName: d.sellerName ?? "", address: d.address ?? "", gstin: d.gstin ?? "", terms: d.terms ?? "", prefix: d.prefix ?? "" }))
      .catch((e) => setErr(e instanceof ApiClientError ? e.message : "Unable to load your details."));
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setErr(null);
    try { await api.put("/api/v1/quotations/settings", form); onClose(); }
    catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to save your details."); setBusy(false); }
  }
  const label = "block text-xs font-semibold text-[var(--nx-muted)]";
  const input = "nx-workspace-field mt-2 min-h-11 w-full rounded-lg";
  return (
    <div {...modalProps("Your details", onClose)} className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/40 p-4">
      <form onSubmit={submit} className="w-full max-w-lg rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-2xl">
        <h2 className="text-base font-semibold text-[var(--nx-text)]">Your details</h2>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">Printed on new quotations. Sent ones keep the details they had.</p>
        {err && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        {!form ? !err && <p role="status" className="mt-4 text-sm text-[var(--nx-muted)]">Loading…</p> : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className={`${label} sm:col-span-2`}>Business name<input required maxLength={160} value={form.sellerName} onChange={(e) => setForm({ ...form, sellerName: e.target.value })} className={input} /></label>
            <label className={label}>GSTIN<input maxLength={15} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} className={input} /></label>
            <label className={label}>Number starts with<input maxLength={12} value={form.prefix} onChange={(e) => setForm({ ...form, prefix: e.target.value })} className={input} /></label>
            <label className={`${label} sm:col-span-2`}>Address<textarea rows={2} maxLength={400} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={input} /></label>
            <label className={`${label} sm:col-span-2`}>Usual terms<textarea rows={3} maxLength={4000} value={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.value })} className={input} /></label>
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="nx-workspace-button min-h-10 px-4">Cancel</button>
          <button type="submit" disabled={busy || !form?.sellerName.trim()} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </div>
  );
}
