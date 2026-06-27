const INVOICE_PDF_PATH_PREFIX = "/api/v1/customer/wallets/invoices";

export function buildInvoicePdfDownloadUrl(
  apiBase: string,
  invoiceId: string,
): string {
  const normalizedBase = apiBase.replace(/\/+$/, "");
  return `${normalizedBase}${INVOICE_PDF_PATH_PREFIX}/${encodeURIComponent(
    invoiceId,
  )}/pdf`;
}

export function invoicePdfFileName(invoiceNumber: string | null | undefined): string {
  const base = (invoiceNumber?.trim() || "invoice").replace(
    /[^A-Za-z0-9._-]+/g,
    "_",
  );
  return `${base || "invoice"}.pdf`;
}
