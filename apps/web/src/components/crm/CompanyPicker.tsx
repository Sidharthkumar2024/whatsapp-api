"use client";

// Choose the company for a deal: search, pick one, or add the typed name.

import { useEffect, useState } from "react";
import { Building2, Plus, X } from "lucide-react";
import { api, ApiClientError } from "../../lib/api";
import type { CompanyRow, Paged } from "./types";

export interface CompanyRef { id: string; name: string }

export function CompanyPicker({ value, onChange, disabled = false }: { value: CompanyRef | null; onChange: (company: CompanyRef | null) => void; disabled?: boolean }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<CompanyRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const term = query.trim();

  useEffect(() => {
    if (!term) { setFound(null); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.get<Paged<CompanyRow>>(`/api/v1/companies?limit=6&search=${encodeURIComponent(term)}`, { signal: controller.signal })
        .then((data) => setFound(data.items))
        .catch(() => { if (!controller.signal.aborted) setFound([]); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term]);

  function choose(company: CompanyRef | null) { setQuery(""); setErr(null); onChange(company); }

  async function add() {
    setBusy(true); setErr(null);
    try {
      const company = await api.post<CompanyRef>("/api/v1/companies", { name: term });
      choose({ id: company.id, name: company.name });
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to add the company.");
    } finally { setBusy(false); }
  }

  if (value) {
    return (
      <div className="mt-2 flex min-h-11 items-center gap-2 rounded-lg border border-[var(--nx-border)] ps-3 text-sm text-[var(--nx-text)]">
        <Building2 size={16} aria-hidden="true" className="shrink-0 text-[var(--nx-muted)]" />
        <span className="min-w-0 flex-1 truncate font-medium">{value.name}</span>
        <button type="button" disabled={disabled} onClick={() => choose(null)} aria-label={`Remove ${value.name}`} className="grid size-11 shrink-0 place-items-center text-[var(--nx-muted)]"><X size={16} aria-hidden="true" /></button>
      </div>
    );
  }
  const exact = found?.some((company) => company.name.toLowerCase() === term.toLowerCase());
  return (
    <div>
      <input type="search" value={query} disabled={disabled} maxLength={80} onChange={(e) => setQuery(e.target.value)} aria-label="Company" placeholder="Search or add a company" className="nx-workspace-field mt-2 min-h-11 w-full rounded-lg" />
      {term && found && (
        <ul className="mt-1 overflow-hidden rounded-lg border border-[var(--nx-border)]">
          {found.map((company) => (
            <li key={company.id}><button type="button" onClick={() => choose({ id: company.id, name: company.name })} className="block min-h-11 w-full px-3 text-start text-sm text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]">{company.name}</button></li>
          ))}
          {!exact && <li><button type="button" disabled={busy} onClick={() => void add()} className="flex min-h-11 w-full items-center gap-2 px-3 text-start text-sm font-semibold text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]"><Plus size={16} aria-hidden="true" /> Add “{term}”</button></li>}
        </ul>
      )}
      {err && <p role="alert" className="mt-1 text-xs text-red-700">{err}</p>}
    </div>
  );
}
