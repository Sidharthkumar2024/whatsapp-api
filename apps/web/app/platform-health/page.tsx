"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

interface ServiceHealth {
  name: string;
  status: "ok" | "error";
  latencyMs: number;
  detail?: string;
}

interface PlatformHealth {
  overall: "ok" | "degraded";
  checkedAt: string;
  services: ServiceHealth[];
}

interface QueueDepth {
  name: string;
  waiting: number;
  active: number;
  delayed: number;
  failed: number;
  completed: number;
}

interface QueueHealth {
  checkedAt: string;
  queues: QueueDepth[];
}

type HealthSection = "services" | "queues" | "security";

interface FailedQueueJob {
  id: string;
  name: string;
  attemptsMade: number;
  attempts: number | null;
  failedReason: string | null;
  timestamp: string | null;
  processedOn: string | null;
  finishedOn: string | null;
  dataPreview: string;
  stacktrace: string[];
}

interface FailedJobsResponse {
  queue: string;
  checkedAt: string;
  jobs: FailedQueueJob[];
}

interface ServerSecurity {
  checkedAt: string;
  uptime: { processSeconds: number; hostSeconds: number };
  runtime: { node: string; pid: number; platform: string; cpuCount: number; loadAverage: number[] };
  memory: { source: string; totalBytes: number; usedBytes: number; usagePercent: number; processRssBytes: number; processHeapUsedBytes: number };
  disk: { path: string; totalBytes: number; usedBytes: number; availableBytes: number; usagePercent: number };
  connections: { realtimeClients: number; realtimeAttached: boolean; postgres: boolean; redis: boolean };
  posture: Array<{ key: string; label: string; ok: boolean; detail: string }>;
  suspicious: Array<{ kind: string; ipAddress: string; route: string; hits: number; lastSeenAt: string | null; severity: "warning" | "critical" }>;
  alerts: Array<{ severity: "info" | "warning" | "critical"; title: string; detail: string }>;
  note: string;
}

export default function PlatformHealthPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["SUPER_ADMIN"],
  });
  const [health, setHealth] = useState<PlatformHealth | null>(null);
  const [queueHealth, setQueueHealth] = useState<QueueHealth | null>(null);
  const [sectionErrors, setSectionErrors] = useState<Partial<Record<HealthSection, string>>>({});
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [queueAction, setQueueAction] = useState<string | null>(null);
  const [failedJobs, setFailedJobs] = useState<FailedJobsResponse | null>(null);
  const [failedJobsLoading, setFailedJobsLoading] = useState<string | null>(null);
  const [serverSecurity, setServerSecurity] = useState<ServerSecurity | null>(null);
  const [queueSearch, setQueueSearch] = useState("");
  const [onlyFailed, setOnlyFailed] = useState(false);
  const healthRequest = useRef<AbortController | null>(null);
  const queueActionInProgress = useRef(false);

  const loadHealth = useCallback(async () => {
    healthRequest.current?.abort();
    const request = new AbortController();
    healthRequest.current = request;
    setRefreshing(true);
    const timeout = window.setTimeout(() => request.abort("The health check timed out."), 12_000);

    async function loadSection<T>(section: HealthSection, path: string, save: (value: T) => void) {
      try {
        const value = await api.get<T>(path, { signal: request.signal });
        if (healthRequest.current !== request) return;
        save(value);
        setSectionErrors((errors) => ({ ...errors, [section]: undefined }));
      } catch (error) {
        if (healthRequest.current !== request) return;
        const message = typeof request.signal.reason === "string"
          ? request.signal.reason
          : error instanceof ApiClientError ? error.message : "Unable to refresh this section.";
        setSectionErrors((errors) => ({ ...errors, [section]: message }));
      }
    }

    await Promise.all([
      loadSection<PlatformHealth>("services", "/api/v1/admin/health", setHealth),
      loadSection<QueueHealth>("queues", "/api/v1/admin/queues", setQueueHealth),
      loadSection<ServerSecurity>("security", "/api/v1/admin/server-security", setServerSecurity),
    ]);
    window.clearTimeout(timeout);
    if (healthRequest.current === request) {
      healthRequest.current = null;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    void loadHealth();
    const refresh = window.setInterval(() => {
      if (!healthRequest.current && !queueActionInProgress.current) void loadHealth();
    }, 30_000);
    return () => {
      window.clearInterval(refresh);
      const request = healthRequest.current;
      healthRequest.current = null;
      request?.abort();
    };
  }, [user, loadHealth]);

  const canManageQueues = !user?.platformRole || user.platformRole === "OWNER";
  const queueControlsBusy = Boolean(queueAction || failedJobsLoading || refreshing || sectionErrors.queues);
  const filteredQueues = queueHealth?.queues.filter((queue) =>
    (!onlyFailed || queue.failed > 0) && formatQueueName(queue.name).toLowerCase().includes(queueSearch.trim().toLowerCase()),
  );

  async function refreshFailedJobs(queueName: string) {
    setFailedJobsLoading(queueName);
    try {
      setFailedJobs(await api.get<FailedJobsResponse>(
        `/api/v1/admin/queues/${encodeURIComponent(queueName)}/failed?limit=25`,
      ));
    } catch (e) {
      setFailedJobs(null);
      setErr(e instanceof ApiClientError ? e.message : "Failed to load failed jobs");
    } finally {
      setFailedJobsLoading(null);
    }
  }

  async function runQueueAction(queueName: string, key: string, confirmation: string, action: () => Promise<string>) {
    if (!canManageQueues || queueActionInProgress.current || queueControlsBusy) return;
    if (!window.confirm(confirmation)) return;
    queueActionInProgress.current = true;
    setQueueAction(key);
    setErr(null);
    setNotice(null);
    try {
      setNotice(await action());
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Queue action failed.");
    } finally {
      await Promise.all([
        loadHealth(),
        failedJobs?.queue === queueName ? refreshFailedJobs(queueName) : undefined,
      ]);
      queueActionInProgress.current = false;
      setQueueAction(null);
    }
  }

  async function cleanQueue(queue: QueueDepth, state: "failed" | "completed") {
    const count = Math.min(queue[state], 5000);
    if (!count) return;
    await runQueueAction(queue.name, `${queue.name}:${state}:clean`,
      `Clean up to ${count} ${state} jobs from ${formatQueueName(queue.name)}?`, async () => {
        const { removed } = await api.post<{ removed: number }>(`/api/v1/admin/queues/${encodeURIComponent(queue.name)}/clean`, { state, graceHours: 0, limit: count });
        return `${formatQueueName(queue.name)} removed ${removed} ${state} jobs.`;
      });
  }

  async function retryFailed(queue: QueueDepth) {
    const count = Math.min(queue.failed, 100);
    if (!count) return;
    await runQueueAction(queue.name, `${queue.name}:failed:retry`,
      `Retry up to ${count} failed jobs from ${formatQueueName(queue.name)}?`, async () => {
        const { retried, failed } = await api.post<{ retried: number; failed: number }>(`/api/v1/admin/queues/${encodeURIComponent(queue.name)}/retry-failed`, { count });
        return `${formatQueueName(queue.name)} queued ${retried} jobs for retry.${failed ? ` ${failed} could not be queued.` : ""}`;
      });
  }

  async function manageFailedJob(job: FailedQueueJob, action: "retry" | "remove") {
    if (!failedJobs) return;
    const queue = failedJobs.queue;
    const path = `/api/v1/admin/queues/${encodeURIComponent(queue)}/jobs/${encodeURIComponent(job.id)}`;
    await runQueueAction(queue, `${queue}:${job.id}:${action}`,
      `${action === "retry" ? "Retry" : "Remove"} failed job ${job.id}?`, async () => {
        if (action === "retry") await api.post(`${path}/retry`);
        else await api.delete(path);
        return action === "retry" ? `Job ${job.id} was queued for retry.` : `Job ${job.id} was removed.`;
      });
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Platform Health</h1>
          <p className="mt-1 text-sm text-slate-500">
            Live checks for the core services required to run NexaFlow. Auto-refreshes every 30 seconds.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadHealth()}
          disabled={refreshing || Boolean(queueAction)}
          className="nx-button nx-button-primary w-full sm:w-auto"
        >
          {refreshing ? "Checking..." : "Refresh"}
        </button>
      </header>

      {err && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}
      {notice && <p role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      <section aria-label="Service summary" aria-busy={refreshing} className="mb-6 grid gap-4 md:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Overall
          </div>
          <div
            className={`mt-2 text-2xl font-semibold ${
              health?.overall === "ok" ? "text-emerald-700" : "text-amber-700"
            }`}
          >
            {health ? health.overall === "ok" ? "Operational" : "Degraded" : sectionErrors.services ? "Unavailable" : "Checking…"}
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Services
          </div>
          <div className="mt-2 text-2xl font-semibold">
            {health?.services.filter((service) => service.status === "ok").length ?? "-"}
            <span className="text-base text-slate-400">
              /{health?.services.length ?? "-"}
            </span>
          </div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Last Check
          </div>
          <div className="mt-2 text-sm font-medium text-slate-700">
            {health ? formatDateTime(health.checkedAt) : "—"}
          </div>
        </div>
        {sectionErrors.services && <SectionError label="Service checks" message={sectionErrors.services} stale={Boolean(health)} />}
      </section>

      <section aria-labelledby="server-security-heading" className="mb-6 space-y-4">
        <div>
          <h2 id="server-security-heading" className="text-lg font-semibold text-slate-950">Server and security</h2>
          <p className="text-sm text-slate-500">Runtime metrics, login failures and rate limit events.</p>
        </div>
        {sectionErrors.security && <SectionError label="Server metrics" message={sectionErrors.security} stale={Boolean(serverSecurity)} />}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard label={`Memory${serverSecurity ? ` · ${serverSecurity.memory.source}` : ""}`} value={serverSecurity ? `${serverSecurity.memory.usagePercent}%` : "—"} hint={serverSecurity ? `${formatBytes(serverSecurity.memory.usedBytes)} / ${formatBytes(serverSecurity.memory.totalBytes)}` : undefined} warn={(serverSecurity?.memory.usagePercent ?? 0) >= 75} />
          <MetricCard label={`Storage${serverSecurity ? ` · ${serverSecurity.disk.path}` : ""}`} value={serverSecurity ? `${serverSecurity.disk.usagePercent}%` : "—"} hint={serverSecurity ? `${formatBytes(serverSecurity.disk.availableBytes)} available` : undefined} warn={(serverSecurity?.disk.usagePercent ?? 0) >= 80} />
          <MetricCard label="API process uptime" value={serverSecurity ? formatDuration(serverSecurity.uptime.processSeconds) : "—"} hint={serverSecurity ? `Host ${formatDuration(serverSecurity.uptime.hostSeconds)}` : undefined} />
          <MetricCard label="Live connections" value={String(serverSecurity?.connections.realtimeClients ?? "—")} hint={serverSecurity ? `${serverSecurity.runtime.cpuCount} CPU · ${serverSecurity.runtime.node}` : undefined} />
        </div>

        {serverSecurity?.alerts.length === 0 ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">No server or security threshold is currently breached.</div>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {serverSecurity?.alerts.map((alert) => <div key={`${alert.title}-${alert.detail}`} className={`rounded-lg border p-4 text-sm ${alert.severity === "critical" ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}><strong>{alert.title}</strong><p className="mt-1">{alert.detail}</p></div>)}
          </div>
        )}

        <div className="grid gap-4 xl:grid-cols-2">
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-100 p-4"><h3 className="font-semibold text-slate-950">Suspicious activity · last 24h</h3><p className="mt-1 text-xs text-slate-500">Failed-login and rate-limit aggregates; blocked traffic only.</p></div>
            <div className="divide-y divide-slate-100">
              {serverSecurity?.suspicious.map((item) => <div key={`${item.kind}-${item.ipAddress}-${item.route}`} className="grid gap-2 p-4 text-sm sm:grid-cols-[1fr_auto]"><div><p className="font-medium text-slate-900">{item.kind} · {item.ipAddress}</p><p className="break-all text-xs text-slate-500">{item.route} · {item.lastSeenAt ? formatDateTime(item.lastSeenAt) : "unknown"}</p></div><span className={`h-fit rounded-full px-2 py-1 text-xs font-semibold ${item.severity === "critical" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>{item.hits} hits</span></div>)}
              {serverSecurity?.suspicious.length === 0 && <div className="p-8 text-center text-sm text-slate-500">No pattern crossed the alert threshold.</div>}
            </div>
          </div>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-100 p-4"><h3 className="font-semibold text-slate-950">Security posture</h3><p className="mt-1 text-xs text-slate-500">Presence/configuration checks only. Secrets are never returned.</p></div>
            <div className="divide-y divide-slate-100">{serverSecurity?.posture.map((check) => <div key={check.key} className="flex items-start justify-between gap-4 p-4"><div><p className="text-sm font-medium text-slate-900">{check.label}</p><p className="mt-1 text-xs text-slate-500">{check.detail}</p></div><span className={`rounded-full px-2 py-1 text-xs font-semibold ${check.ok ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{check.ok ? "Pass" : "Action"}</span></div>)}</div>
          </div>
        </div>
        {serverSecurity && <p className="text-xs text-slate-500">{serverSecurity.note}</p>}
      </section>

      <div role="region" aria-label="Service checks" tabIndex={0} className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[34rem] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3">Service</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Latency</th>
              <th className="px-4 py-3">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {health?.services.map((service) => (
              <tr key={service.name}>
                <td className="px-4 py-3 font-medium capitalize">{service.name}</td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      service.status === "ok"
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-red-50 text-red-700"
                    }`}
                  >
                    {service.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-slate-600">{service.latencyMs}ms</td>
                <td className="px-4 py-3 text-slate-500">{service.detail ?? "Healthy"}</td>
              </tr>
            ))}
            {!health && (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-sm text-slate-500">
                  {sectionErrors.services ? "Service checks are unavailable." : "Loading health checks…"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <section aria-labelledby="queue-health-heading" className="mt-6">
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 id="queue-health-heading" className="text-lg font-semibold text-slate-950">Queue health</h2>
            <p className="text-sm text-slate-500">
                Job counts across workers. Review failures and backlogs here.
            </p>
          </div>
          <div className="text-xs text-slate-500">
            {queueHealth ? `Checked ${formatDateTime(queueHealth.checkedAt)}` : ""}
          </div>
        </div>

        {sectionErrors.queues && <SectionError label="Queue depth" message={sectionErrors.queues} stale={Boolean(queueHealth)} />}
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <input type="search" aria-label="Search queues" placeholder="Search queues" value={queueSearch} onChange={(event) => setQueueSearch(event.target.value)} className="nx-input h-10 max-w-xs" />
          <label className="inline-flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={onlyFailed} onChange={(event) => setOnlyFailed(event.target.checked)} className="accent-emerald-700" />
            Queues with failures
          </label>
        </div>
        <div role="region" aria-label="Queue results" tabIndex={0} className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Queue</th>
                <th className="px-4 py-3">Waiting</th>
                <th className="px-4 py-3">Active</th>
                <th className="px-4 py-3">Delayed</th>
                <th className="px-4 py-3">Failed</th>
                <th className="px-4 py-3">Completed</th>
                <th className="px-4 py-3">Signal</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredQueues?.map((queue) => (
                <tr key={queue.name}>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {formatQueueName(queue.name)}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{queue.waiting}</td>
                  <td className="px-4 py-3 text-slate-600">{queue.active}</td>
                  <td className="px-4 py-3 text-slate-600">{queue.delayed}</td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        queue.failed > 0
                          ? "font-semibold text-red-700"
                          : "text-slate-600"
                      }
                    >
                      {queue.failed}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{queue.completed}</td>
                  <td className="px-4 py-3">
                    <QueueSignal queue={queue} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => { setErr(null); void refreshFailedJobs(queue.name); }}
                        disabled={queue.failed === 0 || queueControlsBusy}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {failedJobsLoading === queue.name
                          ? "Loading..."
                          : "View failed"}
                      </button>
                      {canManageQueues && <>
                      <button
                        type="button"
                        onClick={() => void retryFailed(queue)}
                        disabled={queue.failed === 0 || queueControlsBusy}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {queueAction === `${queue.name}:failed:retry` ? "Retrying..." : "Retry failed"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void cleanQueue(queue, "failed")}
                        disabled={queue.failed === 0 || queueControlsBusy}
                        className="rounded-md border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {queueAction === `${queue.name}:failed:clean` ? "Cleaning..." : "Clean failed"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void cleanQueue(queue, "completed")}
                        disabled={queue.completed === 0 || queueControlsBusy}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {queueAction === `${queue.name}:completed:clean`
                          ? "Cleaning..."
                          : "Clean completed"}
                      </button>
                      </>}
                    </div>
                  </td>
                </tr>
              ))}
              {!filteredQueues?.length && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-500">
                    {queueHealth ? "No queues match these filters." : sectionErrors.queues ? "Queue depth is unavailable." : "Loading queue depth…"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {failedJobs && (
        <section aria-labelledby="failed-jobs-heading" aria-busy={Boolean(failedJobsLoading)} className="mt-6 overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-col gap-2 border-b border-slate-100 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="failed-jobs-heading" className="text-base font-semibold text-slate-950">
                Failed Jobs: {formatQueueName(failedJobs.queue)}
              </h2>
              <p className="text-xs text-slate-500">
                Showing latest {failedJobs.jobs.length} failures. Checked {formatDateTime(failedJobs.checkedAt)}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFailedJobs(null)}
              disabled={Boolean(queueAction || failedJobsLoading)}
              className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-white"
            >
              Close
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {failedJobs.jobs.map((job) => (
              <article key={job.id} className="p-4">
                <div className="flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-950">{job.name}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">
                        {job.id}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-red-700">
                      {job.failedReason ?? "No failure reason recorded."}
                    </p>
                  </div>
                  <div className="text-xs text-slate-500">
                    Attempts {job.attemptsMade}/{job.attempts ?? "-"}
                    {job.finishedOn ? ` · Finished ${formatDateTime(job.finishedOn)}` : ""}
                  </div>
                </div>
                {canManageQueues && <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void manageFailedJob(job, "retry")}
                    disabled={queueControlsBusy}
                    className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {queueAction === `${failedJobs.queue}:${job.id}:retry`
                      ? "Retrying..."
                      : "Retry job"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void manageFailedJob(job, "remove")}
                    disabled={queueControlsBusy}
                    className="rounded-md border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {queueAction === `${failedJobs.queue}:${job.id}:remove`
                      ? "Removing..."
                      : "Remove job"}
                  </button>
                </div>}
                <div className="mt-3 grid gap-3 lg:grid-cols-2">
                  <div>
                    <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">
                      Job Data
                    </div>
                    <pre className="max-h-52 overflow-auto rounded-md bg-slate-950 p-3 text-xs text-slate-100">
                      {job.dataPreview || "{}"}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">
                      Stack Trace
                    </div>
                    <pre className="max-h-52 overflow-auto rounded-md bg-slate-950 p-3 text-xs text-slate-100">
                      {job.stacktrace.length > 0
                        ? job.stacktrace.join("\n\n")
                        : "No stack trace recorded."}
                    </pre>
                  </div>
                </div>
              </article>
            ))}
            {failedJobs.jobs.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500">
                No failed jobs found for this queue.
              </div>
            )}
          </div>
        </section>
      )}
    </DashboardShell>
  );
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString();
}

function formatBytes(value: number): string {
  if (!Number.isFinite(value)) return "-";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let amount = value;
  let unit = 0;
  while (amount >= 1024 && unit < units.length - 1) { amount /= 1024; unit += 1; }
  return `${amount.toFixed(unit > 1 ? 1 : 0)} ${units[unit]}`;
}

function formatDuration(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function SectionError({ label, message, stale }: { label: string; message: string; stale: boolean }) {
  return <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700 md:col-span-full">
    {label} could not refresh. {message}{stale && " Showing the last loaded values."}
  </p>;
}

function MetricCard({ label, value, hint, warn = false }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return <div className="rounded-lg border border-slate-200 bg-white p-5"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p><p className={`mt-2 text-2xl font-semibold ${warn ? "text-amber-700" : "text-slate-950"}`}>{value}</p>{hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}</div>;
}

function formatQueueName(value: string): string {
  return value
    .split("-")
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join(" ");
}

function QueueSignal({ queue }: { queue: QueueDepth }) {
  const backlog = queue.waiting + queue.active + queue.delayed;
  const isBad = queue.failed > 0;
  const isBusy = backlog > 0;
  const label = isBad ? "Needs review" : isBusy ? "Processing" : "Clear";
  const className = isBad
    ? "bg-red-50 text-red-700"
    : isBusy
      ? "bg-amber-50 text-amber-700"
      : "bg-emerald-50 text-emerald-700";

  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${className}`}>
      {label}
    </span>
  );
}
