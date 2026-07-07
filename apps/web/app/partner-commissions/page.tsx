"use client";

// SuperAdmin → Partner commissions payout console (T-031). Lists every
// white-label partner with rate + accrued/paid totals; set the rate and
// record payouts against the built partner-commissions APIs.

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { NxPageHeader, NxTable } from "../../src/components/ui/Nexa";

interface PartnerRow {
  partnerTenantId: string;
  name: string;
  commissionPercent: number;
  accruedAmount: number;
  paidAmount: number;
  currency: string | null;
}

function money(amountSmallest: number, currency: string | null): string {
  const v = (amountSmallest / 100).toFixed(2);
  return currency === "USD" ? `$${v}` : `₹${v}`;
}

export default function PartnerCommissionsConsolePage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });
  const [rows, setRows] = useState<PartnerRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rateDraft, setRateDraft] = useState<Record<string, string>>({});
  const [payoutRef, setPayoutRef] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    try {
      setErr(null);
      const data = await api.get<PartnerRow[]>(
        "/api/v1/partner-commissions/partners",
      );
      setRows(data);
      setRateDraft(
        Object.fromEntries(data.map((r) => [r.partnerTenantId, String(r.commissionPercent)])),
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load partners.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  async function saveRate(partnerId: string) {
    const percent = Number(rateDraft[partnerId]);
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
      setErr("Rate must be between 0 and 100.");
      return;
    }
    setBusy(partnerId);
    setErr(null);
    setNotice(null);
    try {
      await api.patch(`/api/v1/partner-commissions/${partnerId}/rate`, { percent });
      setNotice("Commission rate updated.");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Rate update failed.");
    } finally {
      setBusy(null);
    }
  }

  async function markPaid(partnerId: string) {
    const ref = (payoutRef[partnerId] ?? "").trim();
    if (ref.length < 3) {
      setErr("Enter a payout reference (min 3 chars) before recording a payout.");
      return;
    }
    if (!window.confirm("Record payout for all accrued commissions of this partner?")) return;
    setBusy(partnerId);
    setErr(null);
    setNotice(null);
    try {
      const result = await api.post<{ count: number; totalAmount: number }>(
        `/api/v1/partner-commissions/${partnerId}/mark-paid`,
        { payoutRef: ref },
      );
      setNotice(
        `Recorded payout ${ref}: ${result.count} commission(s) marked paid.`,
      );
      setPayoutRef((p) => ({ ...p, [partnerId]: "" }));
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Payout failed.");
    } finally {
      setBusy(null);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  const totalAccrued = rows.reduce((s, r) => s + r.accruedAmount, 0);
  const totalPaid = rows.reduce((s, r) => s + r.paidAmount, 0);
  const currency = rows.find((r) => r.currency)?.currency ?? "INR";

  return (
    <DashboardShell user={user} signOut={signOut}>
      <NxPageHeader
        kicker="Platform"
        title="Partner commissions"
        subtitle="Set each white-label partner's commission rate and record payouts. Commissions accrue automatically on customer recharges."
      />

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-soft">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Total awaiting payout</p>
          <p className="mt-1 text-2xl font-bold text-amber-600">{money(totalAccrued, currency)}</p>
        </div>
        <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-soft">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-400">Total paid out</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">{money(totalPaid, currency)}</p>
        </div>
      </div>

      <NxTable
        headers={[
          "Partner",
          { label: "Rate", align: "center" },
          { label: "Accrued", align: "right" },
          { label: "Paid", align: "right" },
          { label: "Payout", align: "right" },
        ]}
        isEmpty={rows.length === 0}
        empty="No white-label partners yet."
      >
        {rows.map((r) => (
          <tr key={r.partnerTenantId}>
            <td className="px-4 py-3 font-medium">{r.name}</td>
            <td className="px-4 py-3">
              <div className="flex items-center justify-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={rateDraft[r.partnerTenantId] ?? ""}
                  onChange={(e) =>
                    setRateDraft((d) => ({ ...d, [r.partnerTenantId]: e.target.value }))
                  }
                  className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-right text-sm"
                />
                <span className="text-xs text-slate-400">%</span>
                <button
                  onClick={() => void saveRate(r.partnerTenantId)}
                  disabled={busy === r.partnerTenantId}
                  className="ml-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </td>
            <td className="px-4 py-3 text-right font-semibold text-amber-600">
              {money(r.accruedAmount, r.currency)}
            </td>
            <td className="px-4 py-3 text-right text-slate-500">
              {money(r.paidAmount, r.currency)}
            </td>
            <td className="px-4 py-3">
              <div className="flex items-center justify-end gap-1">
                <input
                  placeholder="Payout ref"
                  value={payoutRef[r.partnerTenantId] ?? ""}
                  onChange={(e) =>
                    setPayoutRef((p) => ({ ...p, [r.partnerTenantId]: e.target.value }))
                  }
                  className="w-28 rounded-lg border border-slate-200 px-2 py-1 text-sm"
                />
                <button
                  onClick={() => void markPaid(r.partnerTenantId)}
                  disabled={busy === r.partnerTenantId || r.accruedAmount === 0}
                  className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  Mark paid
                </button>
              </div>
            </td>
          </tr>
        ))}
      </NxTable>
    </DashboardShell>
  );
}
