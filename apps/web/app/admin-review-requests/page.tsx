"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Settings, ShieldCheck, Star } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

interface TenantRow {
  tenantId: string; tenantName: string; ownership: string; batches: number;
  sent: number; delivered: number; read: number; failed: number; refundedCredits: number;
}
interface AdminSummary {
  totals: { batches: number; recipients: number; sent: number; delivered: number; read: number; failed: number; refundedCredits: number; scheduled: number };
  costPerMessage: number; tenants: TenantRow[];
}

export default function AdminReviewRequestsPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [data, setData] = useState<AdminSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try { setData(await api.get<AdminSummary>("/api/v1/admin/review-requests")); setErr(null); }
    catch (e) { setErr(e instanceof ApiClientError ? e.message : "Failed to load review-request usage."); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);
  if (loading || !user) return null;
  const cards = [
    ["Campaigns", data?.totals.batches ?? 0], ["Recipients", data?.totals.recipients ?? 0],
    ["Delivered", data?.totals.delivered ?? 0], ["Read", data?.totals.read ?? 0],
    ["Failed", data?.totals.failed ?? 0], ["Credits returned", data?.totals.refundedCredits ?? 0],
  ];
  return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-col justify-between gap-4 rounded-3xl bg-slate-950 p-6 text-white sm:flex-row sm:items-end sm:p-8">
        <div><p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.16em] text-[#25D366]"><Star className="h-4 w-4" /> WhatsApp operations</p><h1 className="mt-2 text-3xl font-bold">Ask for Reviews control centre</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">Monitor every workspace while keeping credentials, templates and wallet reversals centrally controlled.</p></div>
        <div className="flex gap-2"><button onClick={() => void load()} disabled={busy} className="rounded-xl border border-white/20 p-3 hover:bg-white/10"><RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /></button><Link href="/platform-settings" className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-slate-950"><Settings className="h-4 w-4" /> Configure Meta</Link></div>
      </header>
      {err && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{err}</div>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">{cards.map(([label, value]) => <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-xs uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold text-slate-950">{Number(value).toLocaleString()}</p></div>)}</div>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-slate-200 p-5"><div><h2 className="font-semibold text-slate-950">Workspace usage</h2><p className="mt-1 text-sm text-slate-500">Provider ownership decides whether the platform or customer WABA sends.</p></div><span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700"><ShieldCheck className="h-4 w-4" /> Tenant scoped</span></div>
        <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-3">Workspace</th><th className="px-5 py-3">Sender</th><th className="px-5 py-3">Batches</th><th className="px-5 py-3">Sent</th><th className="px-5 py-3">Delivered</th><th className="px-5 py-3">Read</th><th className="px-5 py-3">Failed</th><th className="px-5 py-3">Credits returned</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{data?.tenants.map((row) => <tr key={row.tenantId}><td className="px-5 py-4 font-semibold text-slate-900">{row.tenantName}</td><td className="px-5 py-4"><span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">{row.ownership.replaceAll("_", " ")}</span></td><td className="px-5 py-4">{row.batches}</td><td className="px-5 py-4">{row.sent}</td><td className="px-5 py-4 text-emerald-600">{row.delivered}</td><td className="px-5 py-4 text-indigo-600">{row.read}</td><td className="px-5 py-4 text-red-600">{row.failed}</td><td className="px-5 py-4 font-semibold text-indigo-600">{row.refundedCredits}</td></tr>)}</tbody></table></div>
        {data?.tenants.length === 0 && <p className="p-10 text-center text-sm text-slate-500">No customer has sent a review request yet.</p>}
      </section>
    </div>
  </DashboardShell>;
}
