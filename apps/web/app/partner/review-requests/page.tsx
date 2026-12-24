"use client";

import { useCallback, useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { RefreshCw } from "lucide-react";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";

interface Counts {
  batches: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
}

interface CustomerRow extends Counts {
  tenantId: string;
  tenantName: string;
}

interface PartnerData {
  totals: Counts & { customers: number };
  customers: CustomerRow[];
}

const metrics = [
  ["batches", "Batches"], ["sent", "Sent"], ["delivered", "Delivered"], ["read", "Read"], ["failed", "Failed"],
] as const;

export default function PartnerReviewRequestsPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["WHITE_LABEL_ADMIN"] });
  if (loading || !user) return <PortalLoading />;
  return (
    <PartnerShell user={user} signOut={signOut}>
      <ReviewUsage key={user.tenantId + ":" + user.id} />
    </PartnerShell>
  );
}

function ReviewUsage() {
  const [data, setData] = useState<PartnerData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [session] = useState(captureBrowserSession);
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await api.get<PartnerData>("/api/v1/partner/review-requests", { signal });
      if (!signal?.aborted && browserSessionIsCurrent(session)) {
        setData(result);
        setError(null);
      }
    } catch (err) {
      if (!signal?.aborted && browserSessionIsCurrent(session)) {
        setError(err instanceof ApiClientError ? err.message : "Failed to load customer delivery results.");
      }
    } finally {
      if (!signal?.aborted && browserSessionIsCurrent(session)) setBusy(false);
    }
  }, [session]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Ask for Reviews usage</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Delivery results for your customer accounts. Customers send from their connected WhatsApp numbers.</p>
        </div>
        <button type="button" disabled={busy} onClick={() => {
          setBusy(true);
          void load();
        }} className="nx-button nx-button-secondary min-h-11">
          <RefreshCw aria-hidden="true" className={busy ? "size-4 motion-safe:animate-spin" : "size-4"} /> Refresh usage
        </button>
      </header>
      {error && <p role="alert" className="nx-action-danger rounded-lg p-3 text-sm">{error}</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        {([["customers", "Customers"], ...metrics] as const).map(([key, label]) => (
          <div key={key} className="nx-surface rounded-lg border border-[var(--nx-border)] p-3">
            <p className="text-xs text-[var(--nx-muted)]">{label}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums text-[var(--nx-text)]">{data?.totals[key]?.toLocaleString() ?? "—"}</p>
          </div>
        ))}
      </div>
      <section className="nx-surface min-w-0 rounded-xl border border-[var(--nx-border)]" aria-labelledby="review-accounts-heading">
        <h2 id="review-accounts-heading" className="px-4 py-3 font-semibold text-[var(--nx-text)]">Customer accounts</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[31rem] text-left text-sm">
            <thead className="bg-[var(--nx-surface-raised)] text-xs text-[var(--nx-muted)]">
              <tr><th scope="col" className="px-4 py-3">Customer</th>
                {metrics.map(([key, label]) => <th key={key} scope="col" className="px-3 py-3">{label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)] text-[var(--nx-text)]">
              {!data && busy && <tr><td colSpan={6} role="status" className="px-4 py-6 text-[var(--nx-muted)]">Loading customer delivery results…</td></tr>}
              {data?.customers.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-[var(--nx-muted)]">Customer results will appear when review requests are sent.</td></tr>}
              {data?.customers.map(row => <tr key={row.tenantId}>
                <th scope="row" className="px-4 py-3 font-semibold">{row.tenantName}</th>
                {metrics.map(([key]) => <td key={key} className="px-3 py-3 tabular-nums">{row[key]}</td>)}
              </tr>)}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
