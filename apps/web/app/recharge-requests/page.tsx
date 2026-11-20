"use client";

import Link from "next/link";
import { ArrowUpRight, ClipboardCheck, RefreshCw, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";

type Status = "PENDING" | "APPROVED" | "REJECTED";
type Decision = "approve" | "reject";

interface RechargeRequest {
  id: string;
  tenantId: string;
  tenantName?: string | null;
  amount: number;
  currency: string;
  status: Status;
  proofUrl: string | null;
  reference: string | null;
  customerNote: string | null;
  adminNotes: string | null;
  createdAt: string;
  approvedAt: string | null;
  rejectedAt: string | null;
  ledgerTransactionId: string | null;
}

const STATUS_META = {
  PENDING: { label: "Pending", tone: "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200" },
  APPROVED: { label: "Approved", tone: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" },
  REJECTED: { label: "Rejected", tone: "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-200" },
} as const;
const STATUS_FILTERS: Status[] = ["PENDING", "APPROVED", "REJECTED"];
const requestPath = "/api/v1/admin/recharge-requests";
const dateTime = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" });
const button = "nx-workspace-button min-h-11 px-4";

type QueueResult = { key: string } & ({ requests: RechargeRequest[] } | { error: string });

function money(amount: number, currency: string): string {
  const major = amount / 100;
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(major);
  } catch {
    return `${currency} ${major.toFixed(2)}`;
  }
}

function WorkspaceLink({ request }: { request: RechargeRequest }) {
  return (
    <Link href={`/tenants/${encodeURIComponent(request.tenantId)}`} className="inline-flex max-w-full items-center gap-1.5 font-medium underline-offset-4 hover:underline">
      <span className="break-all">{request.tenantName ?? request.tenantId}</span>
      <ArrowUpRight aria-hidden="true" className="h-4 w-4 shrink-0" />
    </Link>
  );
}

function RequestReview({ request, canReview, onClose, onDecision }: {
  request: RechargeRequest;
  canReview: boolean;
  onClose: () => void;
  onDecision: (decision: Decision) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const titleId = useId();
  const noteId = useId();
  const [session] = useState(captureBrowserSession);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<Decision | null>(null);
  const [error, setError] = useState("");
  const settledAt = request.approvedAt ?? request.rejectedAt;
  const pending = request.status === "PENDING";

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  async function decide(decision: Decision) {
    if (!canReview || !pending || inFlight.current || !browserSessionIsCurrent(session)) return;
    inFlight.current = true;
    setError("");
    setBusy(decision);
    const adminNotes = note.trim();
    try {
      await api.post(`${requestPath}/${encodeURIComponent(request.id)}/${decision}`, adminNotes ? { adminNotes } : {});
      if (browserSessionIsCurrent(session)) onDecision(decision);
    } catch (cause) {
      if (browserSessionIsCurrent(session)) {
        setError(cause instanceof ApiClientError ? cause.message : "Could not confirm this decision. Check the request before retrying.");
      }
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!inFlight.current) onClose(); }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-0 text-[var(--nx-text)] shadow-2xl backdrop:bg-black/55">
      <header className="flex items-start justify-between gap-4 border-b border-[var(--nx-border)] p-5 sm:p-6">
        <div>
          <h2 id={titleId} className="text-xl font-semibold">Recharge request</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">{dateTime.format(new Date(request.createdAt))}</p>
        </div>
        <button type="button" aria-label="Close recharge request" disabled={Boolean(busy)} onClick={onClose} className={`${button} min-w-11 px-2`}>
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      </header>

      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
          <div className="min-w-0 space-y-1">
            <p className="text-xl font-semibold tabular-nums">{money(request.amount, request.currency)}</p>
            <WorkspaceLink request={request} />
          </div>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_META[request.status].tone}`}>{STATUS_META[request.status].label}</span>
        </div>
        <dl className="grid gap-4 text-sm">
          <div>
            <dt className="text-[var(--nx-muted)]">Transfer reference</dt>
            <dd className="mt-1 break-all font-medium">{request.reference ?? "No reference provided"}</dd>
          </div>
          <div>
            <dt className="text-[var(--nx-muted)]">Proof of transfer</dt>
            <dd className="mt-1">
              {request.proofUrl ? (
                <a href={request.proofUrl} target="_blank" rel="noopener noreferrer" className={button}>
                  Open proof <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                </a>
              ) : "No proof attached"}
            </dd>
          </div>
          {request.customerNote && <div><dt className="text-[var(--nx-muted)]">Customer note</dt><dd className="mt-1 whitespace-pre-wrap break-words">{request.customerNote}</dd></div>}
          {request.adminNotes && <div><dt className="text-[var(--nx-muted)]">Review note</dt><dd className="mt-1 whitespace-pre-wrap break-words">{request.adminNotes}</dd></div>}
          {settledAt && <div><dt className="text-[var(--nx-muted)]">Reviewed on</dt><dd className="mt-1">{dateTime.format(new Date(settledAt))}</dd></div>}
          {request.ledgerTransactionId && <div><dt className="text-[var(--nx-muted)]">Ledger transaction</dt><dd className="mt-1 break-all font-mono text-xs">{request.ledgerTransactionId}</dd></div>}
        </dl>
        {pending && canReview && (
          <div>
            <label htmlFor={noteId} className="block text-sm font-medium">Review note <span className="text-[var(--nx-muted)]">(optional)</span></label>
            <textarea id={noteId} value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={1024} disabled={Boolean(busy)}
              className="nx-workspace-field mt-2 w-full py-2" />
            <p className="mt-2 text-sm text-[var(--nx-muted)]">Approving credits this amount to the customer wallet. Verify the transfer before approving.</p>
          </div>
        )}
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950 dark:text-rose-200">{error}</p>}
      </div>
      {pending && canReview && (
        <footer className="flex flex-wrap justify-end gap-3 border-t border-[var(--nx-border)] p-5 sm:p-6">
          <button type="button" onClick={() => void decide("reject")} disabled={Boolean(busy)} className="nx-button nx-button-danger min-h-11 px-4">
            {busy === "reject" ? "Rejecting…" : "Reject request"}
          </button>
          <button type="button" onClick={() => void decide("approve")} disabled={Boolean(busy)} className={`${button} nx-workspace-button-primary`}>
            {busy === "approve" ? "Approving…" : "Approve and credit"}
          </button>
        </footer>
      )}
    </dialog>
  );
}

export default function RechargeRequestsPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [status, setStatus] = useState<Status>("PENDING");
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<QueueResult | null>(null);
  const [selected, setSelected] = useState<RechargeRequest | null>(null);
  const [notice, setNotice] = useState("");
  const userId = user?.id;
  const requestKey = `${userId}:${status}:${revision}`;
  const current = result?.key === requestKey ? result : null;
  const canReview = !user?.platformRole || user.platformRole === "OWNER" || user.platformRole === "FINANCE";

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    void api.get<RechargeRequest[]>(`${requestPath}?status=${status}`, { signal: controller.signal }).then((requests) => {
      if (!controller.signal.aborted) setResult({ key: requestKey, requests });
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) {
        setResult({ key: requestKey, error: cause instanceof ApiClientError ? cause.message : "Unable to load recharge requests." });
      }
    });
    return () => controller.abort();
  }, [userId, status, requestKey]);

  if (loading || !user) return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-7 flex flex-wrap items-start justify-between gap-5">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Recharge requests</h1>
          <p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">Review customer bank transfers and track wallet credits.</p>
        </div>
        <button type="button" onClick={() => setRevision((version) => version + 1)} disabled={!current} className={button}>
          <RefreshCw aria-hidden="true" className="h-4 w-4" /> Refresh
        </button>
      </header>

      {notice && <p role="status" className="mb-5 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{notice}</p>}
      <section aria-label="Recharge request queue" className="nx-surface overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--nx-border)] p-4 sm:p-5" role="group" aria-label="Request status">
          {STATUS_FILTERS.map((filter) => (
            <button key={filter} type="button" onClick={() => setStatus(filter)} aria-pressed={status === filter}
              className={`${button} ${status === filter ? "nx-workspace-button-primary" : ""}`}>
              {STATUS_META[filter].label}
            </button>
          ))}
        </div>

        {!current ? <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">Loading requests…</p> :
          "error" in current ? <p role="alert" className="p-6 text-sm text-rose-700 dark:text-rose-300">{current.error}</p> :
          current.requests.length === 0 ? (
            <div className="grid justify-items-center gap-2 p-8 text-center text-[var(--nx-muted)]" role="status">
              <ClipboardCheck aria-hidden="true" className="mb-1 h-7 w-7" />
              <p className="font-medium text-[var(--nx-text)]">{status === "PENDING" ? "No requests awaiting review" : `No ${STATUS_META[status].label.toLowerCase()} requests`}</p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--nx-border)]">
              {current.requests.map((request) => (
                <li key={request.id} className="grid gap-4 p-4 sm:p-5 md:grid-cols-[minmax(0,1.25fr)_minmax(8rem,1fr)_auto] md:items-center">
                  <div className="min-w-0">
                    <p className="text-sm text-[var(--nx-muted)]">Workspace</p>
                    <WorkspaceLink request={request} />
                    {request.reference && <p className="mt-1 break-all text-xs text-[var(--nx-muted)]">Ref {request.reference}</p>}
                  </div>
                  <div>
                    <p className="font-semibold tabular-nums text-[var(--nx-text)]">{money(request.amount, request.currency)}</p>
                    <p className="mt-1 text-xs text-[var(--nx-muted)]">{dateTime.format(new Date(request.createdAt))}</p>
                  </div>
                  <button type="button" onClick={() => setSelected(request)} className={`${button} justify-self-start`}>
                    {status === "PENDING" && canReview ? "Review transfer" : "View details"}
                  </button>
                </li>
              ))}
            </ul>
          )}
      </section>
      {selected && (
        <RequestReview key={selected.id} request={selected} canReview={canReview} onClose={() => setSelected(null)}
          onDecision={(decision) => {
            setSelected(null);
            setNotice(decision === "approve" ? "Request approved and wallet credited." : "Request rejected.");
            setRevision((version) => version + 1);
          }} />
      )}
    </DashboardShell>
  );
}
