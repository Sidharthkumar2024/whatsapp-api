"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { api, API_BASE, ApiClientError, getBrowserAccessToken } from "../lib/api";
import { buildInvoicePdfDownloadUrl, invoicePdfFileName } from "../lib/invoiceDownload";

interface Invoice {
  id: string;
  invoiceNumber: string;
  status: string;
  currency: string;
  amountInPaisa: number;
  createdAt: string;
  paidAt: string | null;
  subscriptionId?: string | null;
  paymentOrderId?: string | null;
  rechargeRequestId?: string | null;
  autoRechargeTransactionId?: string | null;
  planCheckoutId?: string | null;
}

const invoiceEndpoint = "/api/v1/customer/wallets/invoices";
const invoiceDateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", year: "numeric",
});

function formatInvoiceAmount(invoice: Invoice) {
  const amount = invoice.amountInPaisa / 100;
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: invoice.currency }).format(amount);
  } catch {
    return `${invoice.currency} ${amount.toFixed(2)}`;
  }
}

function purchaseLabel(invoice: Invoice) {
  if (invoice.subscriptionId || invoice.planCheckoutId) return "Subscription";
  if (invoice.paymentOrderId || invoice.rechargeRequestId || invoice.autoRechargeTransactionId) return "Wallet recharge";
  return "Nexa Flow purchase";
}

export function CustomerInvoices({ refreshRevision = 0 }: { refreshRevision?: number }) {
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setListError(null);
    void api.get<Invoice[]>(invoiceEndpoint, { signal: request.signal, cache: "no-store" }).then((result) => {
      if (!request.signal.aborted) setInvoices(result.filter(({ status }) => status.toLowerCase() === "paid"));
    }).catch((error: unknown) => {
      if (!request.signal.aborted) setListError(error instanceof ApiClientError ? error.message : "Could not load invoices.");
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [refreshRevision, retry]);

  async function download(invoice: Invoice) {
    if (downloading) return;
    setDownloading(invoice.id);
    setDownloadError(null);
    try {
      const token = await getBrowserAccessToken();
      if (!token) throw new Error("Sign in again to download this invoice.");
      const response = await fetch(buildInvoicePdfDownloadUrl(API_BASE, invoice.id), {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        throw new Error(error?.error?.message || `Invoice download failed (${response.status}).`);
      }
      const pdf = await response.blob();
      if (pdf.type !== "application/pdf" || !pdf.size) throw new Error("The invoice PDF could not be read.");
      const url = URL.createObjectURL(pdf);
      const link = document.createElement("a");
      link.href = url;
      link.download = invoicePdfFileName(invoice.invoiceNumber);
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : "Invoice download failed.");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <section aria-labelledby="customer-invoices-heading" className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="customer-invoices-heading" className="text-base font-semibold text-[var(--nx-text)]">Purchase invoices</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Download invoices for payments recorded by Nexa Flow. For Meta messaging charges, visit WhatsApp Manager.</p>
        </div>
        <button type="button" onClick={() => setRetry((value) => value + 1)} disabled={loading} className="nx-workspace-button min-h-10">
          {listError ? "Retry invoices" : "Refresh invoices"}
        </button>
      </div>
      {listError && <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{listError}</p>}
      {downloadError && <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">{downloadError}</p>}
      {loading && <p role="status" className="mt-4 text-sm text-[var(--nx-muted)]">Loading invoices…</p>}
      {!loading && !listError && invoices?.length === 0 && (
        <p className="mt-4 rounded-lg bg-[var(--nx-surface-raised)] p-4 text-sm text-[var(--nx-muted)]">No paid invoices are available yet.</p>
      )}
      {!!invoices?.length && (
        <ul className="mt-4 divide-y divide-[var(--nx-border)] border-t border-[var(--nx-border)]">
          {invoices.map((invoice) => {
            const date = new Date(invoice.paidAt ?? invoice.createdAt);
            const dateLabel = Number.isNaN(date.getTime()) ? null : invoiceDateFormat.format(date);
            return (
              <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words font-mono text-sm font-semibold text-[var(--nx-text)]">{invoice.invoiceNumber}</p>
                  <p className="mt-0.5 text-sm text-[var(--nx-muted)]">
                    {purchaseLabel(invoice)}{dateLabel && <> · <time dateTime={date.toISOString()}>{dateLabel}</time></>}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="whitespace-nowrap text-sm font-semibold text-[var(--nx-text)]">{formatInvoiceAmount(invoice)}</span>
                  <button
                    type="button"
                    onClick={() => void download(invoice)}
                    disabled={downloading !== null}
                    aria-label={`Download PDF for invoice ${invoice.invoiceNumber}`}
                    className="nx-workspace-button min-h-10"
                  >
                    <Download aria-hidden="true" className="size-4" />
                    {downloading === invoice.id ? "Preparing…" : "Download PDF"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
