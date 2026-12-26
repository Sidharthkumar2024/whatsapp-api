"use client";

// Companies: the businesses the team sells to, with people and open deals.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Plus, Search } from "lucide-react";
import { CompanyForm } from "../../src/components/crm/CompanyForm";
import type { CompanyRow, Paged } from "../../src/components/crm/types";
import { DashboardShell } from "../../src/components/DashboardShell";
import { inr } from "../../src/components/pipeline/types";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

export default function CompaniesPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] });
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<CompanyRow> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const signedIn = Boolean(user);

  const load = useCallback(async (signal: AbortSignal) => {
    const query = new URLSearchParams({ page: String(page), ...(search.trim() ? { search: search.trim() } : {}) });
    try {
      const next = await api.get<Paged<CompanyRow>>(`/api/v1/companies?${query}`, { signal });
      if (!signal.aborted) { setData(next); setErr(null); }
    } catch (e) {
      if (!signal.aborted) setErr(e instanceof ApiClientError ? e.message : "Unable to load companies.");
    }
  }, [page, search]);

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    const timer = setTimeout(() => void load(controller.signal), 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [signedIn, load]);

  if (loading || !user) return <PortalLoading />;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Companies</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Keep the people, chats and deals of one business together.</p>
        </div>
        <button type="button" onClick={() => setAdding(true)} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4"><Plus size={16} aria-hidden="true" /> New company</button>
      </div>
      <label className="relative mb-4 block max-w-md">
        <span className="sr-only">Search companies</span>
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--nx-muted)]" />
        <input type="search" value={search} maxLength={80} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search companies" className="nx-workspace-field min-h-11 w-full !ps-9" />
      </label>
      {err && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {!data ? !err && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading companies…</p> : data.items.length === 0 ? (
        <div className="nx-surface grid justify-items-center gap-2 px-5 py-12 text-center">
          <Building2 size={28} aria-hidden="true" className="text-[var(--nx-muted)]" />
          <p className="font-semibold text-[var(--nx-text)]">{search.trim() ? "No company matches your search." : "No companies yet"}</p>
          {!search.trim() && <p className="max-w-sm text-sm text-[var(--nx-muted)]">Add a business, then link the people you chat with on WhatsApp.</p>}
        </div>
      ) : (
        <>
          <ul className="nx-surface divide-y divide-[var(--nx-border)] overflow-hidden">
            {data.items.map((company) => (
              <li key={company.id}>
                <Link href={`/companies/${company.id}`} className="grid min-h-16 gap-x-6 gap-y-1 px-4 py-3 hover:bg-[var(--nx-surface-raised)] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-[var(--nx-text)]">{company.name}</span>
                    {company.industry && <span className="block truncate text-xs text-[var(--nx-muted)]">{company.industry}</span>}
                  </span>
                  <span className="flex flex-wrap gap-x-5 text-xs tabular-nums text-[var(--nx-muted)]">
                    <span>{company.contacts} {company.contacts === 1 ? "person" : "people"}</span>
                    <span>{company.openDeals} open {company.openDeals === 1 ? "deal" : "deals"}</span>
                    <span className="font-semibold text-[var(--nx-text)]">{inr(company.openValue)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav aria-label="Company pages" className="mt-4 flex items-center justify-end gap-3 text-sm text-[var(--nx-muted)]">
              <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="nx-workspace-button min-h-10 px-4">Previous</button>
              <span>Page {page} of {pages}</span>
              <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="nx-workspace-button min-h-10 px-4">Next</button>
            </nav>
          )}
        </>
      )}
      {adding && <CompanyForm onClose={() => setAdding(false)} onSaved={(id) => router.push(`/companies/${id}`)} />}
    </DashboardShell>
  );
}
