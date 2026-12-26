"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { CrmShell } from "../../src/components/crm/CrmShell";
import { QuotationSettings } from "../../src/components/crm/QuotationSettings";
import type { Paged } from "../../src/components/crm/types";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { lastDay, paise, QUOTATION_STATUS, type QuotationStatus } from "../../src/lib/quotation";

interface Row { id: string; number: string; status: QuotationStatus; totalPaise: number; validUntil: string | null; createdAt: string; contact: { name: string }; company: { name: string } | null; lead: { title: string } | null }

export default function QuotationsPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paged<Row> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const signedIn = Boolean(user);

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ page: String(page), ...(search.trim() ? { search: search.trim() } : {}), ...(status ? { status } : {}) });
    const timer = setTimeout(() => {
      api.get<Paged<Row>>(`/api/v1/quotations?${query}`, { signal: controller.signal })
        .then((next) => { setData(next); setErr(null); })
        .catch((e) => { if (!controller.signal.aborted) setErr(e instanceof ApiClientError ? e.message : "Unable to load quotations."); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [signedIn, search, status, page]);

  if (loading || !user) return <PortalLoading />;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  return (
    <CrmShell user={user} features={features} signOut={signOut}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Quotations</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Send a price in the chat. The customer accepts it with one tap.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {user.role === "BUSINESS_ADMIN" && <button type="button" onClick={() => setSettings(true)} className="nx-workspace-button min-h-11 px-4">Your details</button>}
          <Link href="/quotations/new" className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4"><Plus size={16} aria-hidden="true" /> New quotation</Link>
        </div>
      </div>
      <div className="mb-4 flex flex-wrap gap-3">
        <label className="relative block min-w-52 max-w-md flex-1">
          <span className="sr-only">Search quotations</span>
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--nx-muted)]" />
          <input type="search" value={search} maxLength={80} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Number, customer or company" className="nx-workspace-field min-h-11 w-full !ps-9" />
        </label>
        <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="nx-workspace-field nx-workspace-select min-h-11">
          <option value="">Any status</option>
          {Object.entries(QUOTATION_STATUS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      {err && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {!data ? !err && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading quotations…</p> : data.items.length === 0 ? (
        <p className="nx-surface px-5 py-12 text-center text-sm text-[var(--nx-muted)]">{search || status ? "No quotation matches these filters." : "No quotations yet. Make one here or from a deal."}</p>
      ) : (
        <ul className="nx-surface divide-y divide-[var(--nx-border)] overflow-hidden">
          {data.items.map((row) => (
            <li key={row.id}><Link href={`/quotations/${row.id}`} className="flex min-h-16 flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 hover:bg-[var(--nx-surface-raised)]">
              <span className="min-w-0">
                <span className="block break-words text-sm font-semibold text-[var(--nx-text)]">{row.number} · {row.contact.name}</span>
                <span className="block break-words text-xs text-[var(--nx-muted)]">{[row.company?.name, row.lead?.title, row.validUntil ? `valid until ${lastDay(row.validUntil)}` : null].filter(Boolean).join(" · ") || lastDay(row.createdAt)}</span>
              </span>
              <span className="flex flex-wrap items-center gap-3">
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${QUOTATION_STATUS[row.status].className}`}>{QUOTATION_STATUS[row.status].label}</span>
                <span className="text-sm font-semibold tabular-nums text-[var(--nx-text)]">{paise(row.totalPaise)}</span>
              </span>
            </Link></li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <nav aria-label="Quotation pages" className="mt-4 flex items-center justify-end gap-3 text-sm text-[var(--nx-muted)]">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="nx-workspace-button min-h-10 px-4">Previous</button>
          <span>Page {page} of {pages}</span>
          <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="nx-workspace-button min-h-10 px-4">Next</button>
        </nav>
      )}
      {settings && <QuotationSettings onClose={() => setSettings(false)} />}
    </CrmShell>
  );
}
