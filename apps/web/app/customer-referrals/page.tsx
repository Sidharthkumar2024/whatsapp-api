"use client";

// Super Admin → Refer & earn payouts (ADR-080): businesses with referral
// earnings; pay them as wallet credit (INR) or record a bank transfer, or
// cancel a single unpaid earning (e.g. after a refund).

import { useCallback, useEffect, useRef, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { useScopedUiSession } from "../../src/hooks/useScopedUiSession";
import { canRevealPlatformSecrets, platformActorUiKey } from "../../src/lib/platformNavigation";

type Totals = Record<string, { accrued: number; paid: number; void: number }>;
interface Referrer { tenantId: string; name: string; status: string | null; referred: number; totals: Totals }
interface Earning {
  id: string; referredTenantId: string; amount: number; currency: string; commissionPercent: number; commissionAmount: number;
  status: string; payoutMethod: string | null; payoutRef: string | null; paidAt: string | null; voidReason: string | null; createdAt: string;
}

const money = (minor: number, currency: string) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100);

export default function CustomerReferralsAdminPage() {
  const auth = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  if (auth.loading || !auth.user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  return <CustomerReferralsWorkspace key={platformActorUiKey(auth.user)} auth={{ ...auth, user: auth.user }} />;
}
function CustomerReferralsWorkspace({ auth }: { auth: ReturnType<typeof useAuth> & { user: NonNullable<ReturnType<typeof useAuth>["user"]> } }) {
  const { user, features, signOut } = auth;
  const { isCurrent, invalidated } = useScopedUiSession();
  const [readReady, setReadReady] = useState(false), [earningsReady, setEarningsReady] = useState(false);
  const latestLoad = useRef(0), latestEarnings = useRef(0);
  const canManage = canRevealPlatformSecrets(user.platformRole) && readReady && earningsReady && !invalidated;
  const [rows, setRows] = useState<Referrer[] | null>(null);
  const [open, setOpen] = useState<Referrer | null>(null);
  const [earnings, setEarnings] = useState<Earning[] | null>(null);
  const [bankRef, setBankRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isCurrent()) return;
    const request = ++latestLoad.current; setReadReady(false); setErr(null);
    try {
      const next = await api.get<Referrer[]>("/api/v1/admin/customer-referrals");
      if (!isCurrent() || request !== latestLoad.current) return;
      setRows(next); setOpen(previous => previous ? next.find(item => item.tenantId === previous.tenantId) ?? null : null); setReadReady(true); return next;
    } catch (e) {
      if (!isCurrent() || request !== latestLoad.current) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to load referrers.");
    }
  }, [isCurrent]);
  useEffect(() => { void load(); return () => { latestLoad.current += 1; latestEarnings.current += 1; }; }, [load]);

  async function openReferrer(r: Referrer) {
    if (!isCurrent()) return;
    const request = ++latestEarnings.current; setEarningsReady(false);
    setOpen(r); setEarnings(null); setBankRef("");
    try {
      const next = await api.get<Earning[]>(`/api/v1/admin/customer-referrals/${r.tenantId}/earnings`);
      if (!isCurrent() || request !== latestEarnings.current) return;
      setEarnings(next); setEarningsReady(true);
    } catch (e) {
      if (!isCurrent() || request !== latestEarnings.current) return;
      setErr(e instanceof ApiClientError ? e.message : "Unable to load earnings.");
    }
  }

  async function pay(r: Referrer, currency: string, method: "WALLET_CREDIT" | "BANK") {
    if (!canManage || busy || !isCurrent()) return;
    const due = r.totals[currency]?.accrued ?? 0;
    if (due <= 0 || method === "BANK" && !bankRef.trim()) return;
    const what = method === "WALLET_CREDIT" ? "credit their WhatsApp wallet with" : "record a bank transfer of";
    if (!window.confirm(`${r.name}: ${what} ${money(due, currency)}?`)) return;
    setBusy(true); setErr(null); setNotice(null);
    try {
      const res = await api.post<{ paid: number; total: number }>(`/api/v1/admin/customer-referrals/${r.tenantId}/pay`, { currency, method, payoutRef: method === "BANK" ? bankRef : undefined });
      if (!isCurrent()) return;
      setNotice(`Paid ${res.paid} earning${res.paid === 1 ? "" : "s"} (${money(res.total, currency)}).`);
      const currentRows = await load();
      if (!isCurrent()) return;
      const refreshed = currentRows?.find(item => item.tenantId === r.tenantId);
      if (refreshed) await openReferrer(refreshed);
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Payout failed.");
    } finally { if (isCurrent()) setBusy(false); }
  }

  async function cancel(e: Earning) {
    if (!canManage || busy || !isCurrent()) return;
    const reason = window.prompt("Why cancel this earning? (e.g. payment refunded)");
    if (!reason || reason.trim().length < 3) return;
    setBusy(true); setErr(null); setNotice(null);
    try {
      await api.post(`/api/v1/admin/customer-referrals/earnings/${e.id}/void`, { reason });
      if (!isCurrent()) return;
      setNotice("Earning cancelled.");
      const currentRows = await load();
      if (!isCurrent()) return;
      const refreshed = currentRows?.find(item => item.tenantId === open?.tenantId);
      if (refreshed) await openReferrer(refreshed);
    } catch (e2) {
      if (!isCurrent()) return;
      setErr(e2 instanceof ApiClientError ? e2.message : "Unable to cancel.");
    } finally { if (isCurrent()) setBusy(false); }
  }


  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5">
        <h1 className="text-2xl font-semibold text-slate-950">Refer &amp; earn payouts</h1>
        <p className="max-w-2xl text-sm text-slate-500">Businesses that earned from referrals. Wallet credit is for INR earnings; other currencies are paid by bank transfer.</p>
      </header>
      {!canRevealPlatformSecrets(user.platformRole) && <p role="status" className="mb-4 text-sm text-slate-500">Only a platform owner can record or cancel customer referral payouts.</p>}
      <button type="button" disabled={busy} onClick={() => void load()} className="mb-4 rounded-md border border-slate-300 px-3 py-2 text-sm">Refresh referrers</button>
      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {!rows ? <p className="text-sm text-slate-500">Loading…</p> : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No referral earnings yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">Business</th><th className="px-4 py-2">Referred</th><th className="px-4 py-2">Unpaid</th><th className="px-4 py-2">Paid</th><th className="px-4 py-2" /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.tenantId}>
                  <td className="px-4 py-2 font-medium text-slate-900">{r.name}{r.status && r.status !== "ACTIVE" && <span className="ml-1 text-xs text-amber-800">({r.status.toLowerCase()})</span>}</td>
                  <td className="px-4 py-2">{r.referred}</td>
                  <td className="px-4 py-2">{Object.entries(r.totals).map(([c, t]) => money(t.accrued, c)).join(" · ") || "—"}</td>
                  <td className="px-4 py-2 text-slate-600">{Object.entries(r.totals).map(([c, t]) => money(t.paid, c)).join(" · ") || "—"}</td>
                  <td className="px-4 py-2 text-right"><button type="button" onClick={() => void openReferrer(r)} className="rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold">Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open && (
        <section className="mt-6 rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="font-semibold text-slate-900">{open.name}</h2>
          <button type="button" disabled={busy} onClick={() => void openReferrer(open)} className="mt-2 rounded-md border border-slate-300 px-3 py-1 text-xs">Refresh earnings</button>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            {Object.entries(open.totals).filter(([, t]) => t.accrued > 0).map(([c, t]) => (
              <div key={c} className="rounded-md border border-slate-200 p-3 text-sm">
                <p className="font-semibold">{money(t.accrued, c)} unpaid</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {c === "INR" && <button type="button" disabled={!canManage || busy} onClick={() => void pay(open, c, "WALLET_CREDIT")} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Pay as wallet credit</button>}
                  <input disabled={!canManage || busy} value={bankRef} onChange={(e) => setBankRef(e.target.value)} maxLength={120} placeholder="Bank transfer reference" className="rounded-md border border-slate-300 px-2 py-1 text-xs" />
                  <button type="button" disabled={!canManage || busy || !bankRef.trim()} onClick={() => void pay(open, c, "BANK")} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-50">Mark paid by bank</button>
                </div>
              </div>
            ))}
          </div>
          {!earnings ? <p className="mt-3 text-sm text-slate-500">Loading…</p> : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Payment</th><th className="py-2 pr-3">Earning</th><th className="py-2 pr-3">Status</th><th className="py-2" /></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {earnings.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2 pr-3 text-slate-600">{new Date(e.createdAt).toLocaleDateString("en-IN")}</td>
                      <td className="py-2 pr-3">{money(e.amount, e.currency)}</td>
                      <td className="py-2 pr-3">{money(e.commissionAmount, e.currency)} ({e.commissionPercent}%)</td>
                      <td className="py-2 pr-3 text-xs">
                        {e.status === "PAID" ? `Paid · ${e.payoutMethod === "WALLET_CREDIT" ? "wallet" : `bank ${e.payoutRef ?? ""}`}` : e.status === "VOID" ? `Cancelled · ${e.voidReason ?? ""}` : "Unpaid"}
                      </td>
                      <td className="py-2 text-right">{e.status === "ACCRUED" && <button type="button" disabled={!canManage || busy} onClick={() => void cancel(e)} className="text-xs font-semibold text-red-700 hover:underline">Cancel</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </DashboardShell>
  );
}
