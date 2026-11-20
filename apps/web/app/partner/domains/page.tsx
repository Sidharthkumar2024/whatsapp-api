"use client";

// Partner Domain Health (PRD-v2 §5, Sprint 5 slice 2).
//
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { api, ApiClientError } from "../../../src/lib/api";

type DomainStatus =
  | "PENDING_DNS"
  | "DNS_FOUND"
  | "TXT_VERIFIED"
  | "SSL_PENDING"
  | "SSL_ACTIVE"
  | "LIVE"
  | "FAILED"
  | "SUSPENDED";

type DomainHealthOutcome = "OK" | "DNS_DRIFT" | "SSL_FAILED" | "UNREACHABLE";

interface RecentSample {
  outcome: DomainHealthOutcome;
  observedAt: string;
  error: string | null;
}

interface DomainHealthRow {
  domainId: string;
  domain: string;
  status: DomainStatus;
  partnerTenantId: string | null;
  tenantId: string;
  lastOutcome: DomainHealthOutcome | null;
  lastObservedAt: string | null;
  failingStreak: number;
  recent: RecentSample[];
}

interface ScanResult {
  scanned: number;
  escalated: number;
}

interface LastRun {
  ranAt: string;
}

interface Explanation {
  domainId: string;
  outcome: DomainHealthOutcome | "UNKNOWN";
  summary: string;
  steps: string[];
  source: "ai" | "fallback";
}

interface InfrastructureConfig {
  id: string;
  hasApiToken: boolean;
  zoneId: string | null;
  autoRemediation: boolean;
  emailSpfInclude: string | null;
  emailDkimSelector: string | null;
  hasEmailDkimValue: boolean;
  emailDmarcPolicy: "none" | "quarantine" | "reject";
  lastTestedAt: string | null;
  lastError: string | null;
}

interface RemediationRun {
  id: string;
  domain: string | null;
  status: "RUNNING" | "SUCCEEDED" | "FAILED";
  action: string;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
}

const STATUS_TONE: Record<DomainStatus, string> = {
  LIVE: "border-emerald-200 bg-emerald-50 text-emerald-800",
  SSL_ACTIVE: "border-emerald-200 bg-emerald-50 text-emerald-800",
  TXT_VERIFIED: "border-indigo-200 bg-indigo-50 text-indigo-700",
  SSL_PENDING: "border-amber-200 bg-amber-50 text-amber-800",
  DNS_FOUND: "border-amber-200 bg-amber-50 text-amber-800",
  PENDING_DNS: "border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]",
  FAILED: "border-rose-200 bg-rose-50 text-rose-800",
  SUSPENDED: "border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]",
};

const OUTCOME_META: Record<
  DomainHealthOutcome,
  { label: string; tone: string; dot: string }
> = {
  OK: {
    label: "Healthy",
    tone: "border-emerald-200 bg-emerald-50 text-emerald-800",
    dot: "bg-emerald-500",
  },
  DNS_DRIFT: {
    label: "DNS drift",
    tone: "border-amber-200 bg-amber-50 text-amber-800",
    dot: "bg-amber-500",
  },
  SSL_FAILED: {
    label: "SSL failed",
    tone: "border-rose-200 bg-rose-50 text-rose-800",
    dot: "bg-rose-500",
  },
  UNREACHABLE: {
    label: "Unreachable",
    tone: "border-orange-200 bg-orange-50 text-orange-800",
    dot: "bg-orange-500",
  },
};

const emptyInfrastructure = {
  zoneId: "",
  apiToken: "",
  autoRemediation: false,
  emailSpfInclude: "",
  emailDkimSelector: "",
  emailDkimValue: "",
  emailDmarcPolicy: "none" as InfrastructureConfig["emailDmarcPolicy"],
};

function timeAgo(iso: string | null): string {
  if (!iso) return "never";
  const diffMs = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diffMs) || diffMs < 0) return "just now";
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const d = Math.floor(hr / 24);
  return `${d}d ago`;
}

export default function PartnerDomainsPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });
  const [rows, setRows] = useState<DomainHealthRow[]>([]);
  const [busy, setBusy] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastRun, setLastRun] = useState<LastRun | null>(null);
  const [explanations, setExplanations] = useState<
    Record<string, Explanation | "loading">
  >({});
  const [infrastructure, setInfrastructure] = useState<InfrastructureConfig | null>(null);
  const [remediationRuns, setRemediationRuns] = useState<RemediationRun[]>([]);
  const [infraBusy, setInfraBusy] = useState<string | null>(null);
  const [infraLoad, setInfraLoad] = useState<"loading" | "ready" | "error">("loading");
  const [infraDraft, setInfraDraft] = useState(emptyInfrastructure);

  const load = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      const data = await api.get<DomainHealthRow[]>(
        "/api/v1/partner/domains/health",
      );
      setRows(data);
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? e.message
          : "Failed to load domain health.",
      );
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  // Surface the BullMQ-backed scheduled scan timestamp so partners can
  // tell "no drift today because the monitor is healthy" from "no drift
  // today because the scheduler hasn't run since last redeploy."
  const loadLastRun = useCallback(async () => {
    try {
      const data = await api.get<LastRun | null>(
        "/api/v1/partner/domains/health/last-run",
      );
      setLastRun(data);
    } catch {
      setLastRun(null);
    }
  }, []);

  useEffect(() => {
    if (user) void loadLastRun();
  }, [user, loadLastRun]);

  const loadInfrastructure = useCallback(async () => {
    setInfraLoad("loading");
    setErr(null);
    try {
      const [config, runs] = await Promise.allSettled([
        api.get<InfrastructureConfig | null>("/api/v1/domains/infrastructure-config"),
        api.get<RemediationRun[]>("/api/v1/domains/remediation-runs"),
      ]);
      if (runs.status === "fulfilled") setRemediationRuns(runs.value);
      if (config.status === "rejected") throw config.reason;
      const saved = config.value;
      setInfrastructure(saved);
      setInfraDraft(saved ? {
        ...emptyInfrastructure,
        zoneId: saved.zoneId ?? "",
        autoRemediation: saved.autoRemediation,
        emailSpfInclude: saved.emailSpfInclude ?? "",
        emailDkimSelector: saved.emailDkimSelector ?? "",
        emailDmarcPolicy: saved.emailDmarcPolicy,
      } : emptyInfrastructure);
      setInfraLoad("ready");
    } catch (e) {
      setInfraLoad("error");
      setErr(e instanceof ApiClientError ? e.message : "Failed to load infrastructure automation.");
    }
  }, []);

  useEffect(() => {
    if (user) void loadInfrastructure();
  }, [user, loadInfrastructure]);

  const saveInfrastructure = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (infraLoad !== "ready" || infraBusy) return;
    setInfraBusy("save");
    setErr(null);
    setNotice(null);
    try {
      const config = await api.put<InfrastructureConfig>("/api/v1/domains/infrastructure-config", {
        zoneId: infraDraft.zoneId.trim(),
        apiToken: infraDraft.apiToken.trim() || undefined,
        autoRemediation: infraDraft.autoRemediation,
        emailSpfInclude: infraDraft.emailSpfInclude.trim() || null,
        emailDkimSelector: infraDraft.emailDkimSelector.trim() || null,
        emailDkimValue: infraDraft.emailDkimValue.trim() || undefined,
        emailDmarcPolicy: infraDraft.emailDmarcPolicy,
      });
      setInfrastructure(config);
      setInfraDraft((current) => ({ ...current, apiToken: "", emailDkimValue: "" }));
      setNotice("Infrastructure automation settings saved; secrets were encrypted.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed to save infrastructure automation.");
    } finally {
      setInfraBusy(null);
    }
  };

  const testInfrastructure = async () => {
    setInfraBusy("test");
    setErr(null);
    setNotice(null);
    try {
      const result = await api.post<{ connected: boolean; zone: { name: string; status: string } }>("/api/v1/domains/infrastructure-config/test");
      if (result.connected && result.zone.status === "active") {
        setNotice(`Cloudflare connected to ${result.zone.name}.`);
      } else {
        setErr(`Cloudflare zone ${result.zone.name} is ${result.zone.status}.`);
      }
      const saved = await api.get<InfrastructureConfig | null>("/api/v1/domains/infrastructure-config");
      setInfrastructure(saved);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Cloudflare connection test failed.");
    } finally {
      setInfraBusy(null);
    }
  };

  const remediate = async (domainId: string) => {
    if (!window.confirm("Repair the portal DNS and SSL records? This also updates email DNS records if a sender domain is configured.")) return;
    setInfraBusy(domainId);
    setErr(null);
    setNotice(null);
    try {
      await api.post(`/api/v1/domains/${domainId}/remediate`);
      await load();
      const runs = await api.get<RemediationRun[]>("/api/v1/domains/remediation-runs");
      setRemediationRuns(runs);
      setNotice("DNS and SSL repair ran. Check the domain status for the result.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Infrastructure remediation failed.");
    } finally {
      setInfraBusy(null);
    }
  };

  const explain = async (domainId: string) => {
    setExplanations((prev) => ({ ...prev, [domainId]: "loading" }));
    setErr(null);
    try {
      const result = await api.post<Explanation>(
        `/api/v1/partner/domains/${domainId}/explain`,
      );
      setExplanations((prev) => ({ ...prev, [domainId]: result }));
    } catch (e) {
      setExplanations((prev) => {
        const next = { ...prev };
        delete next[domainId];
        return next;
      });
      setErr(e instanceof ApiClientError ? e.message : "Failed to load explanation.");
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setErr(null);
    setNotice(null);
    try {
      const result = await api.post<ScanResult>(
        "/api/v1/partner/domains/health/refresh",
      );
      setNotice(
        `Scanned ${result.scanned} domain${result.scanned === 1 ? "" : "s"}` +
          (result.escalated > 0
            ? ` · ${result.escalated} escalated to platform monitor`
            : ""),
      );
      await load();
    } catch (e) {
      setErr(
        e instanceof ApiClientError ? e.message : "Failed to refresh health.",
      );
    } finally {
      setRefreshing(false);
    }
  };

  if (loading || !user) {
    return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>;
  }

  const totals = rows.reduce(
    (acc, r) => {
      const o = r.lastOutcome ?? "UNCHECKED";
      acc[o] = (acc[o] ?? 0) + 1;
      return acc;
    },
    { OK: 0, DNS_DRIFT: 0, SSL_FAILED: 0, UNREACHABLE: 0, UNCHECKED: 0 },
  );
  const atRiskCount = rows.filter(
    (r) => r.failingStreak >= 1 && r.lastOutcome !== "OK",
  ).length;

  return (
    <PartnerShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">
            White-label automation
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[var(--nx-text)]">
            Domain health
          </h1>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">
            Check DNS, SSL and recent failures for your white-label domains.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="nx-button nx-button-secondary nx-header-action" href="/partner/whitelabel#white-label-launch-title">Set up a domain</Link>
          <button type="button" onClick={() => void handleRefresh()} disabled={refreshing || busy} className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4 font-semibold">
            {refreshing ? "Scanning…" : "Refresh now"}
          </button>
        </div>
      </header>

      {lastRun && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--nx-muted)]">
          <span>Last scheduled scan <span className="font-medium text-[var(--nx-text)]">{timeAgo(lastRun.ranAt)}</span></span>
        </div>
      )}

      {err && (
        <div role="alert" className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          {err}
        </div>
      )}
      {notice && (
        <div role="status" className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <section aria-labelledby="cloudflare-settings" className="nx-surface mb-6 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="cloudflare-settings" className="text-base font-semibold text-[var(--nx-text)]">Cloudflare infrastructure automation</h2>
            <p className="mt-1 max-w-3xl text-xs leading-5 text-[var(--nx-muted)]">
              Connect a scoped Zone DNS token to create or repair portal CNAME/TXT records, register SSL, and maintain SPF, DKIM and DMARC. Without credentials the manual record instructions and health monitor continue to work.
            </p>
          </div>
          {infraLoad === "ready" && (
            <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${infrastructure?.hasApiToken && infrastructure.zoneId ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
              {infrastructure?.hasApiToken && infrastructure.zoneId ? "Credentials saved" : "Manual mode"}
            </span>
          )}
        </div>
        {infraLoad === "loading" && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Loading Cloudflare settings…</p>}
        {infraLoad === "error" && (
          <button type="button" onClick={() => void loadInfrastructure()} className="nx-button nx-button-secondary nx-header-action mt-3">Retry loading settings</button>
        )}
        <form onSubmit={(event) => void saveInfrastructure(event)}>
        <fieldset disabled={infraLoad !== "ready" || infraBusy !== null}>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-xs text-[var(--nx-muted)]">Cloudflare zone ID<input value={infraDraft.zoneId} onChange={(event) => setInfraDraft((current) => ({ ...current, zoneId: event.target.value }))} placeholder="Zone ID" className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)]" /></label>
          <label className="text-xs text-[var(--nx-muted)]">API token<input type="password" value={infraDraft.apiToken} onChange={(event) => setInfraDraft((current) => ({ ...current, apiToken: event.target.value }))} placeholder={infrastructure?.hasApiToken ? "Saved — leave blank to keep" : "Zone DNS edit token"} className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)]" /></label>
          <label className="text-xs text-[var(--nx-muted)]">SPF include<input value={infraDraft.emailSpfInclude} onChange={(event) => setInfraDraft((current) => ({ ...current, emailSpfInclude: event.target.value }))} placeholder="include:_spf.resend.com" className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)]" /></label>
          <label className="text-xs text-[var(--nx-muted)]">DMARC policy<select value={infraDraft.emailDmarcPolicy} onChange={(event) => setInfraDraft((current) => ({ ...current, emailDmarcPolicy: event.target.value as typeof current.emailDmarcPolicy }))} className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)]"><option value="none">Monitor (none)</option><option value="quarantine">Quarantine</option><option value="reject">Reject</option></select></label>
          <label className="text-xs text-[var(--nx-muted)]">DKIM selector<input value={infraDraft.emailDkimSelector} onChange={(event) => setInfraDraft((current) => ({ ...current, emailDkimSelector: event.target.value }))} placeholder="resend" className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)]" /></label>
          <label className="text-xs text-[var(--nx-muted)] sm:col-span-2">DKIM value<input type="password" value={infraDraft.emailDkimValue} onChange={(event) => setInfraDraft((current) => ({ ...current, emailDkimValue: event.target.value }))} placeholder={infrastructure?.hasEmailDkimValue ? "Saved — leave blank to keep" : "v=DKIM1; k=rsa; p=…"} className="min-h-12 mt-1 w-full rounded-lg border border-[var(--nx-border)] px-3 py-2 text-sm text-[var(--nx-text)]" /></label>
          <label className="flex items-center gap-2 self-end rounded-lg border border-[var(--nx-border)] px-3 py-2.5 text-xs font-medium text-[var(--nx-text)]"><input type="checkbox" checked={infraDraft.autoRemediation} onChange={(event) => setInfraDraft((current) => ({ ...current, autoRemediation: event.target.checked }))} />Enable auto-remediation</label>
        </div>
        {infrastructure?.lastError && <div className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{infrastructure.lastError}</div>}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[var(--nx-muted)]">Last connection test: {timeAgo(infrastructure?.lastTestedAt ?? null)}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void testInfrastructure()} disabled={!infrastructure?.hasApiToken || !infrastructure.zoneId} className="nx-button nx-button-secondary nx-header-action">{infraBusy === "test" ? "Testing…" : "Test connection"}</button>
            <button type="submit" className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4 font-semibold">{infraBusy === "save" ? "Saving…" : "Save automation"}</button>
          </div>
        </div>
        </fieldset>
        </form>
        {remediationRuns.length > 0 && (
          <div className="mt-4 border-t border-[var(--nx-border)] pt-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--nx-muted)]">Recent remediation</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {remediationRuns.slice(0, 6).map((run) => (
                <div key={run.id} className="rounded-lg bg-[var(--nx-surface-raised)] px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2"><span className="font-medium text-[var(--nx-text)]">{run.domain ?? "Domain removed"}</span><span className={run.status === "SUCCEEDED" ? "text-emerald-700" : run.status === "FAILED" ? "text-rose-700" : "text-amber-700"}>{run.status.toLowerCase()}</span></div>
                  <p className="mt-1 truncate text-[var(--nx-muted)]">{run.error ?? timeAgo(run.startedAt)}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard label="Healthy" value={totals.OK} tone="emerald" />
        <StatCard label="DNS drift" value={totals.DNS_DRIFT} tone="amber" />
        <StatCard label="SSL failed" value={totals.SSL_FAILED} tone="rose" />
        <StatCard label="Unreachable" value={totals.UNREACHABLE} tone="orange" />
        <StatCard label="Not checked" value={totals.UNCHECKED} tone="slate" />
      </div>

      {atRiskCount > 0 && (
        <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          The latest check failed for {atRiskCount} domain{atRiskCount === 1 ? "" : "s"}. See the history below for details.
        </div>
      )}

      {!busy && rows.length === 0 && (
        <div className="rounded-lg border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface)] p-8 text-center text-sm text-[var(--nx-muted)]">
          Add a domain in <Link href="/partner/whitelabel#white-label-launch-title" className="font-semibold text-emerald-700 underline">White-label setup</Link> and verify its DNS to start monitoring.
        </div>
      )}

      {rows.length > 0 && (
        <div role="region" aria-label="Domain health results" tabIndex={0} className="nx-surface overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-[var(--nx-surface-raised)] text-xs uppercase tracking-wider text-[var(--nx-muted)]">
              <tr>
                <th className="px-4 py-3">Domain</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last probe</th>
                <th className="px-4 py-3">Streak</th>
                <th className="px-4 py-3">Recent history</th>
                <th className="px-4 py-3 text-right">Automation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {rows.map((row) => (
                <tr key={row.domainId} className="align-top hover:bg-[var(--nx-surface-raised)]">
                  <td className="px-4 py-4">
                    <div className="font-mono text-sm font-medium text-[var(--nx-text)]">
                      {row.domain}
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_TONE[row.status]}`}
                    >
                      {row.status.replaceAll("_", " ")}
                    </span>
                  </td>
                  <td className="px-4 py-4">
                    {row.lastOutcome ? (
                      <OutcomeBadge outcome={row.lastOutcome} />
                    ) : (
                      <span className="text-xs text-[var(--nx-muted)]">no samples yet</span>
                    )}
                    <div className="mt-1 text-xs text-[var(--nx-muted)]">
                      {timeAgo(row.lastObservedAt)}
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    {row.lastOutcome === null ? (
                      <span className="text-xs text-[var(--nx-muted)]">—</span>
                    ) : row.failingStreak === 0 ? (
                      <span className="text-xs text-[var(--nx-muted)]">No recent failures</span>
                    ) : (
                      <span
                        className={`text-sm font-semibold ${row.failingStreak >= 3 ? "text-rose-700" : "text-amber-700"}`}
                      >
                        {row.failingStreak}× failing
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    {row.recent.length === 0 ? (
                      <span className="text-xs text-[var(--nx-muted)]">—</span>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1">
                        {row.recent.map((s, i) => (
                          <span
                            key={i}
                            title={`${s.outcome} · ${new Date(s.observedAt).toLocaleString()}${s.error ? ` · ${s.error}` : ""}`}
                            className={`inline-block h-2.5 w-2.5 rounded-full ${OUTCOME_META[s.outcome].dot}`}
                          />
                        ))}
                      </div>
                    )}
                    {row.recent[0]?.error && (
                      <div className="mt-2 max-w-xs truncate text-xs text-rose-700">
                        {row.recent[0].error}
                      </div>
                    )}
                    {row.failingStreak > 0 && row.lastOutcome && row.lastOutcome !== "OK" && (
                      <div className="mt-2">
                        {explanations[row.domainId] === "loading" ? (
                          <span className="text-xs text-[var(--nx-muted)]">
                            Diagnosing…
                          </span>
                        ) : explanations[row.domainId] ? (
                          <ExplanationPanel
                            explanation={explanations[row.domainId] as Explanation}
                            onClose={() =>
                              setExplanations((prev) => {
                                const next = { ...prev };
                                delete next[row.domainId];
                                return next;
                              })
                            }
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => void explain(row.domainId)}
                            className="rounded-md border border-indigo-200 bg-[var(--nx-surface)] px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                          >
                            ✦ Explain this error
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-4 text-right">
                    <button
                      type="button"
                      onClick={() => void remediate(row.domainId)}
                      disabled={infraLoad !== "ready" || infraBusy !== null || !infrastructure?.autoRemediation ||
                        !infrastructure.hasApiToken || !infrastructure.zoneId || row.status === "SUSPENDED"}
                      className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {infraBusy === row.domainId ? "Repairing…" : "Repair DNS & SSL"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {busy && rows.length === 0 && (
        <div className="mt-4 text-center text-sm text-[var(--nx-muted)]">
          Loading domain health…
        </div>
      )}
    </PartnerShell>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "emerald" | "amber" | "rose" | "orange" | "slate";
}) {
  const tones = {
    emerald: "border-emerald-200 bg-emerald-50",
    amber: "border-amber-200 bg-amber-50",
    rose: "border-rose-200 bg-rose-50",
    orange: "border-orange-200 bg-orange-50",
    slate: "border-[var(--nx-border)] bg-[var(--nx-surface-raised)]",
  } as const;
  const nums = {
    emerald: "text-emerald-800",
    amber: "text-amber-800",
    rose: "text-rose-800",
    orange: "text-orange-700",
    slate: "text-[var(--nx-text)]",
  } as const;
  return (
    <div className={`rounded-lg border p-4 ${tones[tone]}`}>
      <div className="text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">
        {label}
      </div>
      <div className={`mt-1 font-mono text-2xl font-semibold ${nums[tone]}`}>
        {value.toLocaleString()}
      </div>
    </div>
  );
}

function ExplanationPanel({
  explanation,
  onClose,
}: {
  explanation: Explanation;
  onClose: () => void;
}) {
  return (
    <div className="mt-1 max-w-md rounded-md border border-indigo-200 bg-indigo-50 p-3 text-xs">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-semibold uppercase tracking-wide text-indigo-700">
          {explanation.source === "ai" ? "AI diagnosis" : "Suggested fix"}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="text-[11px] text-[var(--nx-muted)] hover:text-[var(--nx-text)]"
          aria-label="Dismiss"
        >
          ✕
        </button>
      </div>
      <p className="text-[var(--nx-text)]">{explanation.summary}</p>
      {explanation.steps.length > 0 && (
        <ol className="mt-2 list-decimal space-y-1 pl-4 text-[var(--nx-text)]">
          {explanation.steps.map((step, i) => (
            <li key={i} className="whitespace-pre-wrap">
              {step}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function OutcomeBadge({ outcome }: { outcome: DomainHealthOutcome }) {
  const meta = OUTCOME_META[outcome];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${meta.tone}`}
    >
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}
