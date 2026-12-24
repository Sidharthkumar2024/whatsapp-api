"use client";

// Super Admin → WhatsApp numbers: quality, limits, failures and template
// results for every customer's number, so trouble is seen before they call.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { plainWords } from "../../src/lib/utils";

interface Row {
  id: string; displayPhoneNumber: string | null; label: string | null; qualityRating: string | null; messagingLimitTier: string | null; accountStatus: string | null;
  updatedAt: string; reasons: string[]; tenantId: string; tenantName: string; partnerName: string | null; sent7d: number; failed7d: number; templatesApproved30d: number; templatesRejected30d: number;
}
interface Result { total: number; needAttention: number; matching: number; pageSize: number; rows: Row[] }

const QUALITY: Record<string, [string, string]> = {
  GREEN: ["High", "bg-emerald-600"], HIGH: ["High", "bg-emerald-600"], YELLOW: ["Medium", "bg-amber-500"], MEDIUM: ["Medium", "bg-amber-500"], RED: ["Low", "bg-red-600"], LOW: ["Low", "bg-red-600"],
};
const count = new Intl.NumberFormat("en-IN");
const share = (part: number, whole: number) => whole ? `${Math.round((part / whole) * 100)}%` : "–";
const limit = (tier: string | null) => {
  const size = tier?.match(/TIER_(.+)/)?.[1];
  return size ? size === "UNLIMITED" ? "No limit" : `${size.replace("K", ",000")} a day` : "Not reported";
};

export default function NumberHealthPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const version = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => { setQuery(text.trim()); setPage(0); }, 300);
    return () => window.clearTimeout(timer);
  }, [text]);

  const load = useCallback(async () => {
    const current = ++version.current;
    setError(null);
    try {
      const params = new URLSearchParams({ attention: String(onlyAttention), q: query, page: String(page) });
      const data = await api.get<Result>(`/api/v1/admin/number-health?${params}`);
      if (current === version.current) setResult(data);
    } catch (e) {
      if (current === version.current) setError(e instanceof ApiClientError ? e.message : "WhatsApp numbers could not be loaded.");
    }
  }, [onlyAttention, query, page]);
  useEffect(() => { if (user) void load(); }, [user, load]);

  if (loading || !user) return <PortalLoading />;
  const pages = result ? Math.ceil(result.matching / result.pageSize) : 0;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">WhatsApp numbers</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">Quality, sending limits and failures for every customer’s number.</p>
      </header>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="group" aria-label="Show" className="nx-workspace-tabs max-w-full">
          {([[false, "All", result?.total], [true, "Needs attention", result?.needAttention]] as const).map(([value, label, total]) => (
            <button key={label} type="button" aria-pressed={onlyAttention === value} onClick={() => { setOnlyAttention(value); setPage(0); }} className="nx-workspace-tab min-h-10 px-3">{label}{total === undefined ? "" : ` (${count.format(total)})`}</button>
          ))}
        </div>
        <label className="relative block sm:w-72"><span className="sr-only">Search customer or number</span><Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--nx-muted)]" /><input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Search customer or number" className="nx-workspace-field block min-h-10 w-full rounded-xl pe-3 ps-9 text-sm" /></label>
      </div>
      {error && <div role="alert" className="nx-surface mb-4 flex flex-wrap items-center justify-between gap-3 p-4 text-sm">{error}<button type="button" className="nx-workspace-button min-h-10 px-4" onClick={() => void load()}>Try again</button></div>}
      <div className="nx-surface overflow-x-auto">
        <table className="w-full min-w-[880px] text-sm">
          <thead><tr>{["Customer", "Quality", "Sending limit", "Meta status", "Sent, 7 days", "Failed", "Templates rejected, 30 days"].map((name) => <th key={name} className="px-4 py-3 text-start text-xs font-medium text-[var(--nx-muted)]">{name}</th>)}</tr></thead>
          <tbody className="divide-y divide-[var(--nx-border)] text-[var(--nx-text)]">
            {result?.rows.map((row) => {
              const quality = QUALITY[row.qualityRating ?? ""];
              const templates = row.templatesApproved30d + row.templatesRejected30d;
              return (
                <tr key={row.id} className="align-top">
                  <td className="px-4 py-3"><Link href={`/tenants/${encodeURIComponent(row.tenantId)}`} className="font-medium hover:underline">{row.tenantName}</Link><div className="text-xs text-[var(--nx-muted)]">{[row.displayPhoneNumber ?? "Number not reported", row.label, row.partnerName && `via ${row.partnerName}`].filter(Boolean).join(" · ")}</div></td>
                  <td className="px-4 py-3">{quality ? <span className="inline-flex items-center gap-2"><span aria-hidden="true" className={`size-2.5 rounded-full ${quality[1]}`} />{quality[0]}</span> : <span className="text-[var(--nx-muted)]">Not rated yet</span>}</td>
                  <td className="px-4 py-3">{limit(row.messagingLimitTier)}</td>
                  <td className="px-4 py-3">{row.accountStatus ? plainWords(row.accountStatus) : <span className="text-[var(--nx-muted)]">Not reported</span>}{row.reasons.includes("Not fully connected at Meta") && <div className="text-xs font-medium text-[var(--nx-danger-text)]">Needs a look</div>}</td>
                  <td className="px-4 py-3 tabular-nums">{count.format(row.sent7d)}</td>
                  <td className="px-4 py-3 tabular-nums">{count.format(row.failed7d)} <span className="text-[var(--nx-muted)]">({share(row.failed7d, row.sent7d)})</span></td>
                  <td className="px-4 py-3 tabular-nums">{row.templatesRejected30d} of {templates}</td>
                </tr>
              );
            })}
            {result && !result.rows.length && <tr><td colSpan={7} className="px-4 py-12 text-center text-[var(--nx-muted)]">{query ? "No number matches your search." : onlyAttention ? "Every number looks healthy." : "No customer has connected a WhatsApp number yet."}</td></tr>}
            {!result && !error && <tr><td colSpan={7} role="status" className="px-4 py-12 text-center text-[var(--nx-muted)]">Loading numbers…</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 && <nav aria-label="Pages" className="mt-4 flex items-center justify-end gap-3 text-sm"><button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className="nx-workspace-button min-h-10 px-4 disabled:opacity-50">Previous</button><span>Page {page + 1} of {pages}</span><button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className="nx-workspace-button min-h-10 px-4 disabled:opacity-50">Next</button></nav>}
    </DashboardShell>
  );
}
