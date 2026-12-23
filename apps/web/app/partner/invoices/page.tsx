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
  draft: "bg-[var(--nx-surface-raised)] text-[var(--nx-text)] border-[var(--nx-border)]",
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
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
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
    return <div className="p-8 text-sm text-[var(--nx-muted)]">Loading...</div>;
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
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Invoices</h1>
        <p className="mt-1 text-sm text-[var(--nx-muted)]">
          Wholesale invoices billed to you by Nexadly, monthly per active tenant.
        </p>
      </div>

      {error && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {busy && <p className="text-sm text-[var(--nx-muted)]">Loading invoices…</p>}

      {!busy && invoices.length === 0 && (
        <div className="rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-4 py-6 text-center">
          <p className="text-sm text-[var(--nx-muted)]">No invoices yet.</p>
        </div>
      )}

      {!busy && invoices.length > 0 && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={downloadCsv}
              className="rounded-md border border-[var(--nx-border)] px-3 py-2 text-sm font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]"
            >
              Export CSV
            </button>
          </div>

          <div className="overflow-x-auto rounded-md border border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-sm">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)]">
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[var(--nx-text)]">Invoice #</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[var(--nx-text)]">Period</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[var(--nx-text)]">Amount</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[var(--nx-text)]">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[var(--nx-text)]">Due Date</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-[var(--nx-text)]">Paid Date</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id} className="border-b border-[var(--nx-border)] hover:bg-[var(--nx-surface-raised)]">
                    <td className="px-4 py-3 font-mono text-sm text-[var(--nx-text)]">{inv.invoiceNumber}</td>
                    <td className="px-4 py-3 text-sm text-[var(--nx-muted)]">{formatDate(inv.createdAt)}</td>
                    <td className="px-4 py-3 font-mono text-sm text-[var(--nx-text)]">
                      {formatCurrency(inv.amountInCents, inv.currency)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block rounded-full border px-2 py-1 text-xs font-medium ${STATUS_COLORS[inv.status] || "bg-[var(--nx-surface-raised)] text-[var(--nx-text)] border-[var(--nx-border)]"}`}
                      >
                        {inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-[var(--nx-muted)]">{formatDate(inv.dueAt)}</td>
                    <td className="px-4 py-3 text-sm text-[var(--nx-muted)]">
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
