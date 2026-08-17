"use client";

import { useEffect, useState } from "react";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

interface Invoice {
  id: string;
  invoiceNumber: string;
  amountInCents: number;
  currency: string;
  status: string;
  dueAt: string;
  paidAt: string | null;
  createdAt: string;
}

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-slate-50 text-slate-700 border-slate-200",
  sent: "bg-blue-50 text-blue-700 border-blue-200",
  paid: "bg-green-50 text-green-700 border-green-200",
  failed: "bg-red-50 text-red-700 border-red-200",
};

function formatCurrency(cents: number, currency: string): string {
  const amount = (cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} ${amount}`;
}

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function PartnerInvoicesPage() {
  // Partner-scoped wholesale invoices, listed newest-first.
  const { user, loading, signOut } = useAuth({ required: true });
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    if (!user) return;
    setBusy(true);
    setError(null);
    api
      .get<Invoice[]>("/api/v1/partner/invoices")
      .then((data) => setInvoices(data))
      .catch((e) => setError(e instanceof ApiClientError ? e.message : "Could not load invoices."))
      .finally(() => setBusy(false));
  }, [user]);

  if (loading || !user) {
    return <div className="p-8 text-sm text-slate-500">Loading...</div>;
  }

  function downloadCsv() {
    if (invoices.length === 0) return;
    const csv = [
      ["Invoice #", "Period", "Amount", "Status", "Due Date", "Paid Date"],
      ...invoices.map((inv) => [
        inv.invoiceNumber,
        formatDate(inv.createdAt),
        formatCurrency(inv.amountInCents, inv.currency),
        inv.status.toUpperCase(),
        formatDate(inv.dueAt),
        inv.paidAt ? formatDate(inv.paidAt) : "—",
      ]),
    ]
      .map((row) => row.map((cell) => `"${cell}"`).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "invoices.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-slate-950">Invoices</h1>
        <p className="mt-1 text-sm text-slate-500">
          Wholesale invoices billed to you by NexaFlow, monthly per active tenant.
        </p>
      </div>

      {error && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {busy && <p className="text-sm text-slate-500">Loading invoices…</p>}

      {!busy && invoices.length === 0 && (
        <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-6 text-center">
          <p className="text-sm text-slate-600">No invoices yet.</p>
        </div>
      )}

      {!busy && invoices.length > 0 && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={downloadCsv}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Export CSV
            </button>
          </div>

          <div className="overflow-x-auto rounded-md border border-slate-200 bg-white shadow-sm">
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50">
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-700">Invoice #</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-700">Period</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-700">Amount</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-700">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-700">Due Date</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-700">Paid Date</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id} className="border-b border-slate-200 hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-sm text-slate-900">{inv.invoiceNumber}</td>
                    <td className="px-4 py-3 text-sm text-slate-600">{formatDate(inv.createdAt)}</td>
                    <td className="px-4 py-3 font-mono text-sm text-slate-900">
                      {formatCurrency(inv.amountInCents, inv.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-full border px-2 py-1 text-xs font-medium ${STATUS_COLORS[inv.status] || "bg-slate-50 text-slate-700 border-slate-200"}`}
                      >
                        {inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-600">{formatDate(inv.dueAt)}</td>
                    <td className="px-4 py-3 text-sm text-slate-600">
                      {inv.paidAt ? formatDate(inv.paidAt) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </PartnerShell>
  );
}
