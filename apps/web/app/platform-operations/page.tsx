"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { canEditPlatformOperations } from "../../src/lib/platformNavigation";

type OperationType = "BACKUP" | "RESTORE" | "DR_DRILL" | "DEPLOY";
type OperationMode = "DRY_RUN" | "LIVE";
type OperationStatus =
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "DISPATCHING"
  | "DISPATCHED"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED";

interface PlatformOperation {
  id: string;
  idempotencyKey: string;
  type: OperationType;
  mode: OperationMode;
  environment: "staging" | "production";
  reason: string;
  targetVersion: string | null;
  backupRef: string | null;
  plan: { safeguards?: string[]; steps?: string[] };
  result: unknown;
  status: OperationStatus;
  requestedByUserId: string;
  approvedByUserId: string | null;
  approvedAt: string | null;
  dispatchedAt: string | null;
  externalRunId: string | null;
  completedAt: string | null;
  error: string | null;
  createdAt: string;
}

const TYPE_LABELS: Record<OperationType, string> = {
  BACKUP: "Backup",
  RESTORE: "Restore",
  DR_DRILL: "DR drill",
  DEPLOY: "Deploy",
};

const STATUS_CLASS: Record<OperationStatus, string> = {
  PENDING_APPROVAL: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200",
  APPROVED: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-200",
  DISPATCHING: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-200",
  DISPATCHED: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-200",
  RUNNING: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-200",
  SUCCEEDED: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200",
  FAILED: "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-200",
  CANCELLED: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200",
};

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString();
}

export default function PlatformOperationsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });
  const [operations, setOperations] = useState<PlatformOperation[]>([]);
  const [type, setType] = useState<OperationType>("BACKUP");
  const [mode, setMode] = useState<OperationMode>("DRY_RUN");
  const [environment, setEnvironment] = useState<"staging" | "production">("staging");
  const [reason, setReason] = useState("");
  const [targetVersion, setTargetVersion] = useState("");
  const [backupRef, setBackupRef] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const latestLoad = useRef(0);
  const submission = useRef<{ payload: string; key: string } | null>(null);

  const load = useCallback(async () => {
    const request = ++latestLoad.current;
    setRefreshing(true);
    try {
      const rows = await api.get<PlatformOperation[]>(
        "/api/v1/admin/platform-operations",
      );
      if (latestLoad.current === request) {
        setOperations(rows);
        setLoadError(null);
      }
    } catch (err) {
      if (latestLoad.current === request) setLoadError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load production operations.",
      );
    } finally {
      if (latestLoad.current === request) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void load();
    const timer = window.setInterval(() => void load(), 12_000);
    return () => window.clearInterval(timer);
  }, [user, load]);

  const platformRole = user?.platformRole ?? "OWNER";
  const canOperate = canEditPlatformOperations(platformRole);
  const typedConfirmation =
    mode === "LIVE" &&
    environment === "production" &&
    (type === "RESTORE" || type === "DEPLOY")
      ? `${type} production`
      : null;
  const missingRequestDetails = reason.trim().length < 10 ||
    (type === "DEPLOY" && !targetVersion.trim()) ||
    ((type === "RESTORE" || type === "DR_DRILL") && !backupRef.trim()) ||
    (typedConfirmation !== null && confirmation.trim() !== typedConfirmation);

  const activeCount = useMemo(
    () =>
      operations.filter(
        (operation) =>
          !["SUCCEEDED", "FAILED", "CANCELLED"].includes(operation.status),
      ).length,
    [operations],
  );

  async function createOperation(event: FormEvent) {
    event.preventDefault();
    if (!canOperate || busy || missingRequestDetails) return;
    setBusy("create");
    setError(null);
    setNotice(null);
    try {
      const body = {
        type,
        mode,
        environment,
        reason: reason.trim(),
        targetVersion: type === "DEPLOY" ? targetVersion.trim() : undefined,
        backupRef: type === "RESTORE" || type === "DR_DRILL" ? backupRef.trim() : undefined,
        confirmation: typedConfirmation ?? undefined,
      };
      const payload = JSON.stringify(body);
      if (submission.current?.payload !== payload) submission.current = { payload, key: crypto.randomUUID() };
      const operation = await api.post<PlatformOperation>("/api/v1/admin/platform-operations", {
        ...body,
        idempotencyKey: submission.current.key,
      });
      submission.current = null;
      setReason("");
      setTargetVersion("");
      setBackupRef("");
      setConfirmation("");
      setNotice(
        `${TYPE_LABELS[operation.type]} request created. A different operator must approve it.`,
      );
      await load();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to create operation.",
      );
    } finally {
      setBusy(null);
    }
  }

  async function act(operation: PlatformOperation, action: "approve" | "dispatch" | "cancel") {
    if (!canOperate || busy) return;
    setBusy(`${operation.id}:${action}`);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.post<PlatformOperation>(
        `/api/v1/admin/platform-operations/${operation.id}/${action}`,
      );
      setNotice(
        action === "approve"
          ? "Second-person approval recorded."
          : action === "dispatch"
            ? updated.mode === "DRY_RUN"
              ? "Dry-run safeguards validated; no infrastructure command executed."
              : "Signed request dispatched to the configured orchestrator."
            : "Operation cancelled before dispatch.",
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : `Failed to ${action}.`);
    } finally {
      setBusy(null);
    }
  }

  if (loading || !user) return null;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-slate-950">
              Backup, recovery & deployment
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-500 dark:text-slate-400">
              A second operator must approve each request before it can run.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-right dark:border-slate-800 dark:bg-slate-900">
            <p className="text-2xl font-semibold text-slate-950">{activeCount}</p>
            <p className="text-xs text-slate-500">Active in recent operations</p>
          </div>
        </header>

        {error && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            {notice}
          </div>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4">
            <h2 className="font-semibold text-slate-950 dark:text-white">Request an operation</h2>
          </div>
          <form onSubmit={createOperation} className="grid gap-4 md:grid-cols-2">
            <label className="text-sm text-slate-600 dark:text-slate-300">
              Operation
              <select value={type} onChange={(event) => setType(event.target.value as OperationType)} disabled={!canOperate} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm text-slate-600 dark:text-slate-300">
                Mode
                <select value={mode} onChange={(event) => setMode(event.target.value as OperationMode)} disabled={!canOperate} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                  <option value="DRY_RUN">Dry-run</option><option value="LIVE">Live</option>
                </select>
              </label>
              <label className="text-sm text-slate-600 dark:text-slate-300">
                Environment
                <select value={environment} onChange={(event) => setEnvironment(event.target.value as "staging" | "production")} disabled={!canOperate} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                  <option value="staging">Staging</option><option value="production">Production</option>
                </select>
              </label>
            </div>
            {type === "DEPLOY" && (
              <label className="text-sm text-slate-600 dark:text-slate-300">
                Release / commit SHA
                <input required value={targetVersion} onChange={(event) => setTargetVersion(event.target.value)} disabled={!canOperate} placeholder="v1.8.0 or immutable SHA" className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
              </label>
            )}
            {(type === "RESTORE" || type === "DR_DRILL") && (
              <label className="text-sm text-slate-600 dark:text-slate-300">
                Verified backup reference
                <input required value={backupRef} onChange={(event) => setBackupRef(event.target.value)} disabled={!canOperate} placeholder="backup://immutable-reference" className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
              </label>
            )}
            <label className="text-sm text-slate-600 dark:text-slate-300 md:col-span-2">
              Business reason
              <textarea required minLength={10} value={reason} onChange={(event) => setReason(event.target.value)} disabled={!canOperate} rows={3} placeholder="Why is this operation needed, what change window applies, and who owns verification?" className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
            </label>
            {typedConfirmation && (
              <label className="text-sm text-rose-700 dark:text-rose-300 md:col-span-2">
                Type <strong>{typedConfirmation}</strong> to request this live production action
                <input required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} disabled={!canOperate} className="mt-1 w-full rounded-xl border border-rose-300 bg-white px-3 py-2.5 text-slate-900 dark:border-rose-800 dark:bg-slate-950 dark:text-white" />
              </label>
            )}
            <div className="md:col-span-2 flex items-center justify-between gap-3">
              {!canOperate && <p className="text-xs text-slate-500">Your {String(platformRole).toLowerCase()} role is read-only for production operations.</p>}
              <button type="submit" disabled={!canOperate || Boolean(busy) || missingRequestDetails} className="nx-button nx-button-primary ml-auto">
                {busy === "create" ? "Creating…" : "Create approval request"}
              </button>
            </div>
          </form>
        </section>

        <section aria-labelledby="recent-operations-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="recent-operations-heading" className="font-semibold text-slate-950">Recent operations</h2>
            <button type="button" className="nx-button nx-button-secondary" disabled={refreshing || Boolean(busy)} onClick={() => void load()}>
              {refreshing ? "Refreshing…" : "Refresh operations"}
            </button>
          </div>
          {loadError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}{operations.length > 0 && " Showing the last loaded operations."}</p>}
          {operations.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
              {refreshing ? "Loading operations…" : loadError ? "Operations are unavailable." : "No operations yet."}
            </div>
          ) : operations.map((operation) => {
            const ownRequest = operation.requestedByUserId === user.id;
            const canApprove = canOperate && !ownRequest && operation.status === "PENDING_APPROVAL";
            const canDispatch = canOperate && operation.status === "APPROVED";
            const canCancel = canOperate && ["PENDING_APPROVAL", "APPROVED"].includes(operation.status);
            return (
              <article key={operation.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-slate-950 dark:text-white">{TYPE_LABELS[operation.type]}</h3>
                      <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${STATUS_CLASS[operation.status]}`}>{operation.status.replaceAll("_", " ")}</span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{operation.mode.replace("_", " ")} · {operation.environment}</span>
                    </div>
                    <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">{operation.reason}</p>
                    <p className="mt-2 text-xs text-slate-500">Requested {formatDate(operation.createdAt)}</p>
                    {operation.targetVersion && <p className="mt-1 break-all text-xs text-slate-600">Release {operation.targetVersion}</p>}
                    {operation.backupRef && <p className="mt-1 break-all text-xs text-slate-600">Backup {operation.backupRef}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {canApprove && <button type="button" onClick={() => void act(operation, "approve")} disabled={Boolean(busy)} className="nx-button nx-button-secondary">Approve</button>}
                    {ownRequest && operation.status === "PENDING_APPROVAL" && <span className="rounded-lg border border-amber-200 px-3 py-2 text-xs text-amber-700 dark:border-amber-800 dark:text-amber-300">Awaiting another operator</span>}
                    {canDispatch && <button type="button" onClick={() => void act(operation, "dispatch")} disabled={Boolean(busy)} className="nx-button nx-button-primary">{operation.mode === "DRY_RUN" ? "Validate dry-run" : "Dispatch signed run"}</button>}
                    {canCancel && <button type="button" onClick={() => void act(operation, "cancel")} disabled={Boolean(busy)} className="nx-button nx-button-secondary">Cancel</button>}
                  </div>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950/60">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Safeguards</p>
                    <ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">{operation.plan?.safeguards?.map((item) => <li key={item}>✓ {item}</li>)}</ul>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-950/60">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Runbook</p>
                    <ol className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">{operation.plan?.steps?.map((item, index) => <li key={item}>{index + 1}. {item}</li>)}</ol>
                  </div>
                </div>
                <div className="mt-3 grid gap-2 text-xs text-slate-500 sm:grid-cols-3">
                  <span>Approved: {formatDate(operation.approvedAt)}</span>
                  <span>Dispatched: {formatDate(operation.dispatchedAt)}</span>
                  <span>External run: {operation.externalRunId ?? "—"}</span>
                </div>
                {operation.error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-200">{operation.error}</p>}
                {operation.result !== null && <details className="mt-3 text-xs text-slate-500"><summary className="cursor-pointer font-medium">Operation evidence</summary><pre className="mt-2 overflow-x-auto rounded-lg bg-slate-950 p-3 text-slate-200">{JSON.stringify(operation.result, null, 2)}</pre></details>}
              </article>
            );
          })}
        </section>
      </main>
    </DashboardShell>
  );
}
