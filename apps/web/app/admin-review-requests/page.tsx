"use client";

import { useEffect, useState } from "react";
import { RefreshCw, ShieldCheck, Star } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

interface TenantDelivery {
  tenantId: string; tenantName: string; batches: number;
  sent: number; delivered: number; read: number; failed: number;
}
interface DeliveryReport {
  totals: { batches: number; recipients: number; sent: number; delivered: number; read: number; failed: number };
  tenants: TenantDelivery[];
}

export default function AdminReviewRequestsPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [data, setData] = useState<DeliveryReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [revision, setRevision] = useState(0);
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    setBusy(true); setError(null);
    void api.get<DeliveryReport>("/api/v1/admin/review-requests", { signal: controller.signal, cache: "no-store" }).then(report => {
      if (!controller.signal.aborted) setData(report);
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof ApiClientError ? failure.message : "Failed to load review-request delivery.");
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [userId, revision]);
  if (loading || !user) return null;
  const cards = [
    ["Campaigns", data?.totals.batches], ["Recipients", data?.totals.recipients],
    ["Sent", data?.totals.sent], ["Delivered", data?.totals.delivered],
    ["Read", data?.totals.read], ["Failed", data?.totals.failed],
  ] as const;
  return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    <div className="mx-auto min-w-0 max-w-7xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]"><Star aria-hidden="true" className="size-5" /></span>
          <div className="min-w-0"><h1 className="text-2xl font-semibold text-[var(--nx-text)]">Ask for Reviews</h1><p className="mt-1 text-sm text-[var(--nx-muted)]">Read-only delivery reporting across customer accounts.</p></div>
        </div>
        <button type="button" aria-label="Refresh review delivery" onClick={() => setRevision(value => value + 1)} disabled={busy} className="nx-workspace-button min-h-10 gap-2 disabled:opacity-60"><RefreshCw aria-hidden="true" className={`size-4 ${busy ? "motion-safe:animate-spin" : ""}`} />{busy ? "Refreshing…" : "Refresh"}</button>
      </header>
      <section aria-labelledby="customer-review-setup" className="nx-card min-w-0 p-4 sm:p-5">
        <h2 id="customer-review-setup" className="flex items-center gap-2 font-semibold text-[var(--nx-text)]"><ShieldCheck aria-hidden="true" className="size-5 shrink-0 text-[var(--ag-green-strong)]" />Customer-owned Meta setup</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">Each customer connects their own WhatsApp Business account and approved templates from WhatsApp setup in their workspace. They manage their payment method and pay WhatsApp message charges directly in Meta.</p>
        <p className="mt-2 text-sm leading-6 text-[var(--nx-muted)]">This report shows recorded delivery results. Review requests are managed inside the customer workspace.</p>
      </section>
      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nx-danger-border)] bg-[var(--nx-danger-surface)] p-4 text-sm text-[var(--nx-danger-text)]"><p>{error}{data && " Previously loaded results are shown below."}</p><button type="button" onClick={() => setRevision(value => value + 1)} disabled={busy} className="nx-workspace-button min-h-10">Retry delivery report</button></div>}
      <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">{cards.map(([label, value]) => <div key={label} className="nx-card min-w-0 p-4"><p className="text-xs font-medium text-[var(--nx-muted)]">{label}</p><p className="mt-2 break-words text-2xl font-semibold tabular-nums text-[var(--nx-text)]">{value === undefined ? "—" : value.toLocaleString()}</p></div>)}</div>
      <section aria-labelledby="tenant-delivery-heading" aria-busy={busy} className="nx-card min-w-0 overflow-hidden">
        <div className="border-b border-[var(--nx-border)] p-4 sm:p-5"><h2 id="tenant-delivery-heading" className="font-semibold text-[var(--nx-text)]">Customer delivery</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Saved campaign totals for each account, including retained history.</p></div>
        {busy && !data ? <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">Loading delivery report…</p> : data ? <>
          <div role="region" aria-label="Customer review delivery table" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ag-green-strong)]"><table className="w-full min-w-[38rem] text-left text-sm">
            <caption className="sr-only">Review request delivery by customer</caption>
            <thead className="bg-[var(--nx-surface-raised)] text-xs text-[var(--nx-muted)]"><tr>{["Customer", "Campaigns", "Sent", "Delivered", "Read", "Failed"].map(label => <th key={label} scope="col" className="px-4 py-3">{label}</th>)}</tr></thead>
            <tbody className="divide-y divide-[var(--nx-border)]">{data.tenants.map(row => <tr key={row.tenantId}><th scope="row" className="max-w-64 break-words px-4 py-4 font-semibold text-[var(--nx-text)]">{row.tenantName}</th>{[row.batches, row.sent, row.delivered, row.read, row.failed].map((value, index) => <td key={index} className="px-4 py-4 tabular-nums text-[var(--nx-text)]">{value.toLocaleString()}</td>)}</tr>)}</tbody>
          </table></div>
          {data.tenants.length === 0 && <p className="p-8 text-center text-sm text-[var(--nx-muted)]">No review-request delivery has been recorded yet.</p>}
        </> : !busy && <p className="p-6 text-sm text-[var(--nx-muted)]">Delivery results are unavailable. Retry to load the report.</p>}
      </section>
    </div>
  </DashboardShell>;
}
