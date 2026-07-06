"use client";

// Partner → Commissions (T-031). The partner's earnings ledger: every
// child-customer recharge accrues `commissionPercent`% for the partner.
// SuperAdmin marks accrued rows PAID with a payout reference; this page
// is the partner-side report.

import { useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface CommissionRow {
  id: string;
  customerName: string;
  sourceType: string;
  amount: number;
  currency: string;
  commissionPercent: number;
  commissionAmount: number;
  status: string;
  paidAt: string | null;
  payoutRef: string | null;
  createdAt: string;
}

interface CommissionsResponse {
  partner: { id: string; name: string | null; commissionPercent: number };
  summary: {
    accruedAmount: number;
    paidAmount: number;
    accruedCount: number;
    paidCount: number;
    currency: string | null;
  };
  items: CommissionRow[];
  total: number;
  page: number;
  limit: number;
}

function money(amountSmallest: number, currency: string | null): string {
  const v = (amountSmallest / 100).toFixed(2);
  return currency === "INR" ? `₹${v}` : `${currency ?? ""} ${v}`.trim();
}

export default function PartnerCommissionsPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });
  const [data, setData] = useState<CommissionsResponse | null>(null);
  const [status, setStatus] = useState<"" | "ACCRUED" | "PAID">("");
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    api
      .get<CommissionsResponse>(
        `/api/v1/partner-commissions${params.size ? `?${params}` : ""}`,
      )
      .then(setData)
      .catch((e) =>
        setErr(e instanceof ApiClientError ? e.message : "Unable to load commissions."),
      );
  }, [user, status]);

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6">
        <p className="text-sm font-medium text-emerald-700">Partner</p>
        <h1 className="text-2xl font-semibold">Commissions</h1>
        <p className="text-sm text-slate-500">
          You earn {data?.partner.commissionPercent ?? 0}% of every customer
          recharge. Accrued amounts are paid out by the platform with a payout
          reference.
        </p>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      {data && (
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-md border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Awaiting payout
            </p>
            <p className="mt-1 text-2xl font-semibold text-amber-600">
              {money(data.summary.accruedAmount, data.summary.currency)}
            </p>
            <p className="text-xs text-slate-500">{data.summary.accruedCount} accrual(s)</p>
          </div>
          <div className="rounded-md border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Paid out
            </p>
            <p className="mt-1 text-2xl font-semibold text-emerald-600">
              {money(data.summary.paidAmount, data.summary.currency)}
            </p>
            <p className="text-xs text-slate-500">{data.summary.paidCount} accrual(s)</p>
          </div>
          <div className="rounded-md border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Commission rate
            </p>
            <p className="mt-1 text-2xl font-semibold text-slate-950">
              {data.partner.commissionPercent}%
            </p>
            <p className="text-xs text-slate-500">of customer recharges</p>
          </div>
        </div>
      )}

      <div className="mb-3 flex items-center gap-2">
        {(["", "ACCRUED", "PAID"] as const).map((s) => (
          <button
            key={s || "all"}
            onClick={() => setStatus(s)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              status === s
                ? "bg-slate-900 text-white"
                : "border border-slate-300 text-slate-600 hover:bg-slate-50"
            }`}
          >
            {s === "" ? "All" : s === "ACCRUED" ? "Awaiting payout" : "Paid"}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3 text-right">Recharge</th>
              <th className="px-4 py-3 text-right">Rate</th>
              <th className="px-4 py-3 text-right">Commission</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {(data?.items ?? []).map((row) => (
              <tr key={row.id}>
                <td className="px-4 py-3 font-medium">{row.customerName}</td>
                <td className="px-4 py-3 text-slate-500">{row.sourceType}</td>
                <td className="px-4 py-3 text-right">{money(row.amount, row.currency)}</td>
                <td className="px-4 py-3 text-right">{row.commissionPercent}%</td>
                <td className="px-4 py-3 text-right font-semibold">
                  {money(row.commissionAmount, row.currency)}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      row.status === "PAID"
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-700"
                    }`}
                    title={row.payoutRef ? `Payout ${row.payoutRef}` : undefined}
                  >
                    {row.status === "PAID" ? "Paid" : "Accrued"}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-slate-500">
                  {new Date(row.createdAt).toLocaleDateString()}
                </td>
              </tr>
            ))}
            {data && data.items.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                  No commissions yet. They accrue automatically when your
                  customers recharge their wallets.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
