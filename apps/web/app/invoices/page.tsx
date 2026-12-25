"use client";

import Link from "next/link";
import { PortalLoading } from "../../src/components/PortalLoading";
import { Download, FileText, RefreshCw, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, API_BASE, ApiClientError, getBrowserAccessToken } from "../../src/lib/api";
import { invoicePdfFileName } from "../../src/lib/invoiceDownload";
import { showPlatformLink } from "../../src/lib/platformNavigation";

const PAYMENTS = "/api/v1/admin/payments";
const RECORDS = `${PAYMENTS}/invoices`;
const TEMPLATE = `${PAYMENTS}/invoice-template`;
const PAGE_SIZE = 50;
const button = "nx-workspace-button min-h-10 px-3 font-semibold";
const field = "nx-workspace-field mt-2 min-h-10 w-full";

const INVOICE_STATUS = {
  draft: "Draft",
  sent: "Sent",
  paid: "Paid",
  failed: "Failed",
} as const;

type StatusFilter = keyof typeof INVOICE_STATUS | "";

type InvoiceRecord = {
  id: string;
  tenantId: string;
  tenant: { name: string; type: string; status: string };
  invoiceNumber: string;
  amountInPaisa: number;
  subtotalInPaisa: number;
  taxInPaisa: number;
  currency: string;
  status: string;
  subscriptionId?: string | null;
  paymentOrderId: string | null;
  rechargeRequestId: string | null;
  autoRechargeTransactionId?: string | null;
  planCheckoutId?: string | null;
  dueAt: string;
  paidAt: string | null;
  createdAt: string;
};

type TemplateSettings = { issuerName: string; footerText: string; issuerAddress?: string; issuerCin?: string; issuerGstin?: string };
const COMPANY_FIELDS = ["issuerAddress", "issuerCin", "issuerGstin"] as const;

function formatAmount(minor: number, currency: string) {
  return `${currency} ${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(minor / 100)}`;
}

function formatDate(value: string | null) {
  return value ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(value)) : "—";
}

function invoiceStatus(value: string) {
  const key = value.toLowerCase();
  return INVOICE_STATUS[key as keyof typeof INVOICE_STATUS] ?? value;
}

async function fetchPdf(path: string) {
  const token = await getBrowserAccessToken();
  if (!token) throw new Error("Sign in again to download the PDF.");
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message ?? "Unable to download the PDF.");
  }
  const pdf = await response.blob();
  if (pdf.size === 0 || pdf.type !== "application/pdf") throw new Error("The server did not return an invoice PDF.");
  return pdf;
}

function downloadFile(file: Blob, fileName: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function InvoicesPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [section, setSection] = useState<"records" | "template">("records");
  if (loading || !user) return <PortalLoading />;
  const canReadInvoices = showPlatformLink(user.platformRole, "/invoices");
  const canEditTemplate = !user.platformRole || user.platformRole === "OWNER" || user.platformRole === "FINANCE";

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Invoices</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Review platform invoice records and manage the PDF template.</p>
        </div>
        <Link href="/billing" className={button}>Plans &amp; billing</Link>
      </header>
      {canReadInvoices ? <>
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Invoice sections">
          <button type="button" aria-pressed={section === "records"} onClick={() => setSection("records")} className={`${button} ${section === "records" ? "nx-workspace-button-primary" : ""}`}>
            <FileText aria-hidden="true" size={16} /> Invoice records
          </button>
          <button type="button" aria-pressed={section === "template"} onClick={() => setSection("template")} className={`${button} ${section === "template" ? "nx-workspace-button-primary" : ""}`}>
            Invoice template
          </button>
        </div>
        {section === "records" ? <InvoiceRecords /> : <InvoiceTemplate canEdit={canEditTemplate} />}
      </> : <p role="alert" className="nx-surface p-5 text-sm text-[var(--nx-text)]">Your platform role cannot view invoice records.</p>}
    </DashboardShell>
  );
}

function InvoiceRecords() {
  const [rows, setRows] = useState<InvoiceRecord[]>([]);
  const [status, setStatus] = useState<StatusFilter>("");
  const [tenantId, setTenantId] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState({ status: "", tenantId: "" });
  const [pageCursors, setPageCursors] = useState<Array<string | null>>([null]);
  const [selected, setSelected] = useState<InvoiceRecord | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [pdfError, setPdfError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [revision, setRevision] = useState(0);
  const cursor = pageCursors[pageCursors.length - 1];

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (filters.status) query.set("status", filters.status);
    if (filters.tenantId) query.set("tenantId", filters.tenantId);
    if (cursor) query.set("cursor", cursor);
    setBusy(true);
    setError("");
    void api.get<InvoiceRecord[]>(`${RECORDS}?${query}`, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setRows(data); })
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof ApiClientError ? err.message : "Unable to load invoices."); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [cursor, filters, revision]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPageCursors([null]);
    setFilters({ status, tenantId: tenantId.trim() });
  }

  async function download(invoice: InvoiceRecord) {
    setPdfError("");
    setDownloading(true);
    try {
      downloadFile(await fetchPdf(`${RECORDS}/${encodeURIComponent(invoice.id)}/pdf`), invoicePdfFileName(invoice.invoiceNumber));
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : "Unable to download the PDF.");
    } finally {
      setDownloading(false);
    }
  }

  const term = search.trim().toLowerCase();
  const visible = term ? rows.filter(row => `${row.invoiceNumber} ${row.tenant.name}`.toLowerCase().includes(term)) : rows;
  return (
    <section aria-labelledby="invoice-records-heading" className="nx-surface min-w-0 p-4 sm:p-5">
      <h2 id="invoice-records-heading" className="text-base font-semibold text-[var(--nx-text)]">Invoice records</h2>
      <form onSubmit={applyFilters} className="my-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-end">
        <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">Search this page
          <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Invoice number or workspace" className={field} />
        </label>
        <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">Status
          <select value={status} onChange={event => setStatus(event.target.value as StatusFilter)} className={`${field} nx-workspace-select`}>
            <option value="">All statuses</option>
            {Object.entries(INVOICE_STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="block min-w-0 text-sm font-medium text-[var(--nx-text)]">Workspace ID
          <input value={tenantId} maxLength={128} onChange={event => setTenantId(event.target.value)} placeholder="All workspaces" className={field} />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <button type="submit" disabled={busy} className={`${button} nx-workspace-button-primary`}>Apply filters</button>
          <button type="button" disabled={busy} onClick={() => setRevision(value => value + 1)} className={button} aria-label="Refresh invoices"><RefreshCw size={16} aria-hidden="true" /></button>
        </div>
      </form>
      {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-200">{error}</p> : busy ? (
        <p role="status" className="py-6 text-sm text-[var(--nx-muted)]">Loading invoices…</p>
      ) : visible.length === 0 ? (
        <p role="status" className="rounded-lg border border-dashed border-[var(--nx-border-strong)] p-5 text-sm text-[var(--nx-muted)]">No invoices match these filters.</p>
      ) : (
        <div role="region" aria-label="Invoice table" tabIndex={0} className="overflow-x-auto rounded-xl border border-[var(--nx-border)]">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="bg-[var(--nx-surface-raised)] text-[var(--nx-text)]">
              <tr>{["Invoice number", "Workspace", "Issued (UTC)", "Status", "Total"].map(label => <th key={label} scope="col" className="px-4 py-3 font-semibold">{label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {visible.map(invoice => (
                <tr key={invoice.id} className="text-[var(--nx-text)]">
                  <td className="px-4 py-2">
                    <button type="button" className="min-h-11 font-semibold text-[var(--ag-green-strong)] underline decoration-[var(--nx-border-strong)] underline-offset-4 hover:decoration-current" aria-haspopup="dialog" onClick={() => {
                      setSelected(invoice);
                      setPdfError("");
                      dialog.current?.showModal();
                    }}>{invoice.invoiceNumber}</button>
                  </td>
                  <td className="max-w-56 break-words px-4 py-3">{invoice.tenant.name}</td>
                  <td className="whitespace-nowrap px-4 py-3">{formatDate(invoice.createdAt)}</td>
                  <td className="px-4 py-3"><span className={invoice.status.toLowerCase() === "paid" ? "font-medium text-[var(--ag-green-strong)]" : "text-[var(--nx-muted)]"}>{invoiceStatus(invoice.status)}</span></td>
                  <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums">{formatAmount(invoice.amountInPaisa, invoice.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!error && (pageCursors.length > 1 || rows.length === PAGE_SIZE) && (
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2" aria-label="Invoice pages" role="group">
          <span className="mr-2 text-sm text-[var(--nx-muted)]">Page {pageCursors.length}</span>
          <button type="button" disabled={busy || pageCursors.length === 1} onClick={() => setPageCursors(pageCursors.slice(0, -1))} className={button}>Previous</button>
          <button type="button" disabled={busy || rows.length < PAGE_SIZE} onClick={() => setPageCursors([...pageCursors, rows[rows.length - 1].id])} className={button}>Next</button>
        </div>
      )}
      <dialog ref={dialog} aria-labelledby="invoice-dialog-heading" onCancel={event => { if (downloading) event.preventDefault(); }} className="nx-surface m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-auto p-5 text-[var(--nx-text)] backdrop:bg-slate-950/55">
        {selected && <>
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="invoice-dialog-heading" className="break-all text-lg font-semibold">{selected.invoiceNumber}</h2>
              <p className="mt-1 text-sm text-[var(--nx-muted)]">{selected.tenant.name} · {invoiceStatus(selected.status)}</p>
            </div>
            <button type="button" aria-label="Close" disabled={downloading} className={button} onClick={() => dialog.current?.close()}><X size={18} aria-hidden="true" /></button>
          </div>
          <dl className="grid grid-cols-1 gap-3 rounded-lg bg-[var(--nx-surface-raised)] p-4 sm:grid-cols-2">
            {[
              ["Issued (UTC)", formatDate(selected.createdAt)], ["Due (UTC)", formatDate(selected.dueAt)], ["Paid (UTC)", formatDate(selected.paidAt)],
              ["Subtotal", formatAmount(selected.subtotalInPaisa, selected.currency)], ["Tax recorded", formatAmount(selected.taxInPaisa, selected.currency)], ["Total", formatAmount(selected.amountInPaisa, selected.currency)],
              ["Workspace ID", selected.tenantId], ["Subscription", selected.subscriptionId], ["Payment order", selected.paymentOrderId], ["Recharge request", selected.rechargeRequestId], ["Automatic recharge", selected.autoRechargeTransactionId], ["Plan checkout", selected.planCheckoutId],
            ].filter(([, value]) => value != null).map(([label, value]) => (
              <div key={label} className="min-w-0"><dt className="text-xs text-[var(--nx-muted)]">{label}</dt><dd className="mt-1 break-all text-sm font-semibold">{value}</dd></div>
            ))}
          </dl>
          {pdfError && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-200">{pdfError}</p>}
          <button type="button" disabled={downloading} onClick={() => void download(selected)} className={`${button} nx-workspace-button-primary mt-4`}>
            <Download size={16} aria-hidden="true" /> {downloading ? "Preparing PDF…" : "Download invoice PDF"}
          </button>
        </>}
      </dialog>
    </section>
  );
}

function InvoiceTemplate({ canEdit }: { canEdit: boolean }) {
  const [saved, setSaved] = useState<TemplateSettings | null>(null);
  const [draft, setDraft] = useState<TemplateSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void api.get<TemplateSettings>(TEMPLATE, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) { setSaved(data); setDraft(data); } })
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof ApiClientError ? err.message : "Unable to load the invoice template."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);

  const changes: Partial<TemplateSettings> = {};
  if (draft && saved) {
    const issuerName = draft.issuerName.trim();
    const footerText = draft.footerText.trim();
    if (issuerName !== saved.issuerName) changes.issuerName = issuerName;
    if (footerText !== saved.footerText) changes.footerText = footerText;
    for (const key of COMPANY_FIELDS) {
      const value = (draft[key] ?? "").trim();
      if (value !== (saved[key] ?? "")) changes[key] = value;
    }
  }
  const changed = Object.keys(changes).length > 0;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || !draft?.issuerName.trim() || saving || !changed) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const data = await api.patch<TemplateSettings>(TEMPLATE, changes);
      setSaved(data);
      setDraft(data);
      setNotice("Invoice template saved.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Unable to save the invoice template.");
    } finally {
      setSaving(false);
    }
  }

  async function preview() {
    setPreviewing(true);
    setError("");
    try {
      downloadFile(await fetchPdf(`${TEMPLATE}/pdf`), "invoice-template-sample.pdf");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to open the sample PDF.");
    } finally {
      setPreviewing(false);
    }
  }

  return (
    <section aria-labelledby="invoice-template-heading" className="nx-surface p-4 text-[var(--nx-text)] sm:p-5">
      <h2 id="invoice-template-heading" className="text-base font-semibold">Invoice template</h2>
      <p className="mt-1 text-sm text-[var(--nx-muted)]">Your company details appear on newly issued invoice PDFs.</p>
      {loading && <p className="mt-4 text-sm text-[var(--nx-muted)]" role="status">Loading template…</p>}
      {error && <p className="mt-4 text-sm text-red-700 dark:text-red-200" role="alert">{error}</p>}
      {notice && <p className="mt-4 text-sm text-[var(--ag-green-strong)]" role="status">{notice}</p>}
      {!draft && !loading && <button type="button" className={`${button} mt-4`} onClick={() => setRevision(value => value + 1)}>Retry</button>}
      {draft && <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <form onSubmit={save} className="min-w-0 space-y-4">
          <label className="block text-sm font-medium">Issuer name
            <input required maxLength={120} readOnly={!canEdit || saving} value={draft.issuerName} onChange={event => setDraft({ ...draft, issuerName: event.target.value })} className={field} />
          </label>
          <label className="block text-sm font-medium">Registered address
            <textarea maxLength={300} rows={3} readOnly={!canEdit || saving} value={draft.issuerAddress ?? ""} onChange={event => setDraft({ ...draft, issuerAddress: event.target.value })} className={`${field} py-2.5`} />
          </label>
          <label className="block text-sm font-medium">Company number (CIN)
            <input maxLength={21} readOnly={!canEdit || saving} value={draft.issuerCin ?? ""} onChange={event => setDraft({ ...draft, issuerCin: event.target.value.toUpperCase() })} className={field} />
          </label>
          <label className="block text-sm font-medium">GSTIN
            <input maxLength={15} aria-describedby="issuer-gstin-help" readOnly={!canEdit || saving} value={draft.issuerGstin ?? ""} onChange={event => setDraft({ ...draft, issuerGstin: event.target.value.toUpperCase() })} className={field} />
            <span id="issuer-gstin-help" className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">Leave blank until your company is registered for GST. Without it, set the checkout tax rate to 0%.</span>
          </label>
          <label className="block text-sm font-medium">Footer text
            <textarea maxLength={400} rows={4} readOnly={!canEdit || saving} value={draft.footerText} onChange={event => setDraft({ ...draft, footerText: event.target.value })} className={`${field} py-2.5`} />
          </label>
          <div className="flex flex-wrap gap-2">
            {canEdit && <button type="submit" disabled={saving || !changed || !draft.issuerName.trim()} className={`${button} nx-workspace-button-primary`}>{saving ? "Saving…" : "Save template"}</button>}
            <button type="button" disabled={previewing || saving} onClick={() => void preview()} className={button}><Download size={16} aria-hidden="true" /> {previewing ? "Preparing sample…" : "Download saved sample PDF"}</button>
          </div>
        </form>
        <article aria-label="Invoice preview" className="min-w-0 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3 border-b border-[var(--nx-border)] pb-4">
            <div className="min-w-0"><p className="text-xs font-semibold text-[var(--nx-muted)]">Sample invoice</p><h3 className="mt-1 [overflow-wrap:anywhere] text-lg font-semibold">{draft.issuerName || "Issuer name"}</h3>
              <div className="mt-1 space-y-0.5 text-xs text-[var(--nx-muted)] [overflow-wrap:anywhere]">
                {draft.issuerAddress && <p className="whitespace-pre-wrap">{draft.issuerAddress}</p>}
                {draft.issuerCin && <p>CIN: {draft.issuerCin}</p>}
                {draft.issuerGstin && <p>GSTIN: {draft.issuerGstin}</p>}
              </div>
            </div>
            <FileText aria-hidden="true" className="size-6 shrink-0 text-[var(--ag-green-strong)]" />
          </div>
          <dl className="space-y-2 py-4 text-sm">
            <div className="flex justify-between gap-3"><dt>Subtotal</dt><dd>INR 500.00</dd></div>
            <div className="flex justify-between gap-3 border-t border-[var(--nx-border)] pt-2 font-semibold"><dt>Total</dt><dd>INR 500.00</dd></div>
          </dl>
          {draft.footerText && <p className="whitespace-pre-wrap border-t border-[var(--nx-border)] pt-3 text-sm text-[var(--nx-muted)] [overflow-wrap:anywhere]">{draft.footerText}</p>}
        </article>
      </div>}
    </section>
  );
}
