"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Star } from "lucide-react";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface PartnerData {
  totals: { customers: number; batches: number; sent: number; delivered: number; read: number; failed: number; refundedCredits: number };
  customers: Array<{ tenantId: string; tenantName: string; ownership: string; batches: number; sent: number; delivered: number; read: number; failed: number; refundedCredits: number }>;
}

export default function PartnerReviewRequestsPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  const [data, setData] = useState<PartnerData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const load = useCallback(async () => { setBusy(true); try { setData(await api.get<PartnerData>("/api/v1/partner/review-requests")); setErr(null); } catch (e) { setErr(e instanceof ApiClientError ? e.message : "Failed to load customer usage."); } finally { setBusy(false); } }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);
  if (loading || !user) return null;
  return <PartnerShell user={user} signOut={signOut}>
    <div className="space-y-6"><header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-emerald-800"><Star className="h-4 w-4" /> Customer reputation</p><h1 className="mt-2 text-3xl font-bold text-[var(--nx-text)]">Ask for Reviews usage</h1><p className="mt-2 text-sm text-[var(--nx-muted)]">Read-only delivery health across your customer accounts.</p></div><button type="button" aria-label="Refresh customer review usage" disabled={busy} onClick={() => void load()} className="nx-button nx-button-secondary min-h-12 self-start"><RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /></button></header>
      {err && <div role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-700">{err}</div>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-7">{Object.entries(data?.totals ?? { customers: 0, batches: 0, sent: 0, delivered: 0, read: 0, failed: 0, refundedCredits: 0 }).map(([label, value]) => <div key={label} className="rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4"><p className="text-xs uppercase tracking-wide text-[var(--nx-muted)]">{label}</p><p className="mt-2 text-2xl font-bold text-[var(--nx-text)]">{data ? value.toLocaleString() : "—"}</p></div>)}</div>
      <section className="overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)]"><div className="border-b border-[var(--nx-border)] p-5"><h2 className="font-semibold text-[var(--nx-text)]">Customer accounts</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">No cross-partner data is included.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[840px] text-left text-sm"><thead className="bg-[var(--nx-surface)] text-xs uppercase text-[var(--nx-muted)]"><tr><th className="px-5 py-3">Customer</th><th className="px-5 py-3">Sender</th><th className="px-5 py-3">Batches</th><th className="px-5 py-3">Sent</th><th className="px-5 py-3">Delivered</th><th className="px-5 py-3">Read</th><th className="px-5 py-3">Failed</th><th className="px-5 py-3">Credits returned</th></tr></thead><tbody className="divide-y divide-[var(--nx-border)]">{!data && busy && <tr><td colSpan={8} className="px-5 py-10 text-center text-[var(--nx-muted)]" role="status">Loading customer review usage…</td></tr>}{data && data.customers.length === 0 && <tr><td colSpan={8} className="px-5 py-10 text-center text-[var(--nx-muted)]">Customer review activity will appear here after your customers start sending review requests.</td></tr>}{data?.customers.map((row) => <tr key={row.tenantId} className="text-[var(--nx-text)]"><td className="px-5 py-4 font-semibold text-[var(--nx-text)]">{row.tenantName}</td><td className="px-5 py-4 text-xs">{row.ownership.replaceAll("_", " ")}</td><td className="px-5 py-4">{row.batches}</td><td className="px-5 py-4">{row.sent}</td><td className="px-5 py-4 text-emerald-800">{row.delivered}</td><td className="px-5 py-4 text-indigo-700">{row.read}</td><td className="px-5 py-4 text-red-700">{row.failed}</td><td className="px-5 py-4 font-semibold text-indigo-700">{row.refundedCredits}</td></tr>)}</tbody></table></div></section>
    </div>
  </PartnerShell>;
}
