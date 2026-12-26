"use client";

import { useState, type FormEvent } from "react";
import { api, ApiClientError } from "../../lib/api";
import { modalProps } from "../../lib/modalProps";
import type { CompanyDetails } from "./types";

const FIELDS = [
  { key: "phoneNumber", label: "Phone", type: "tel", max: 40 },
  { key: "email", label: "Email", type: "email", max: 200 },
  { key: "website", label: "Website", type: "text", max: 300 },
  { key: "industry", label: "Industry", type: "text", max: 80 },
  { key: "gstin", label: "GSTIN", type: "text", max: 15 },
] as const;

/** Add a company, or edit one. */
export function CompanyForm({ company, onClose, onSaved }: { company?: CompanyDetails; onClose: () => void; onSaved: (id: string) => void }) {
  const [form, setForm] = useState<Record<string, string>>(() => ({
    name: company?.name ?? "", address: company?.address ?? "", notes: company?.notes ?? "",
    ...Object.fromEntries(FIELDS.map((f) => [f.key, company?.[f.key] ?? ""])),
  }));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const title = company ? "Edit company" : "New company";
  const set = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const label = "block text-xs font-semibold text-[var(--nx-muted)]";
  const input = "nx-workspace-field mt-2 min-h-11 w-full rounded-lg";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setErr(null);
    // A masked phone number is only a display value, so leave it unchanged.
    const body: Record<string, string> = { ...form };
    if (body.phoneNumber.includes("•")) delete body.phoneNumber;
    try {
      const saved = company
        ? await api.patch<{ id: string }>(`/api/v1/companies/${company.id}`, body)
        : await api.post<{ id: string }>("/api/v1/companies", body);
      onSaved(saved.id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the company.");
      setBusy(false);
    }
  }

  return (
    <div {...modalProps(title, onClose)} className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/40 p-4">
      <form onSubmit={submit} className="w-full max-w-lg rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 shadow-2xl">
        <h2 className="text-base font-semibold text-[var(--nx-text)]">{title}</h2>
        {err && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className={`${label} sm:col-span-2`}>Company name<input required maxLength={160} value={form.name} onChange={(e) => set("name", e.target.value)} className={input} /></label>
          {FIELDS.map((f) => (
            <label key={f.key} className={label}>{f.label}<input type={f.type} maxLength={f.max} value={form[f.key]} onChange={(e) => set(f.key, e.target.value)} className={input} /></label>
          ))}
          <label className={`${label} sm:col-span-2`}>Address<input maxLength={400} value={form.address} onChange={(e) => set("address", e.target.value)} className={input} /></label>
          <label className={`${label} sm:col-span-2`}>Notes<textarea rows={3} maxLength={4000} value={form.notes} onChange={(e) => set("notes", e.target.value)} className={input} /></label>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="nx-workspace-button min-h-10 px-4">Cancel</button>
          <button type="submit" disabled={busy || !form.name.trim()} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">{busy ? "Saving…" : company ? "Save" : "Add company"}</button>
        </div>
      </form>
    </div>
  );
}
