"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useScopedPlatformApi } from "../../src/hooks/useScopedPlatformApi";
import { useAuth } from "../../src/hooks/useAuth";
import { canEditPlatformOperations, platformActorUiKey } from "../../src/lib/platformNavigation";
import { DashboardShell } from "../../src/components/DashboardShell";
import { ApiClientError } from "../../src/lib/api";

// SuperAdmin UI for ProviderRoute (T-005e). Lists routes across the
// platform, lets the operator create a new route per (tenant,
// phoneNumberId?), edit isActive / providerKey / config, or delete.
// `config` is JSON; the server encrypts it before writing and only
// returns a redacted preview here.

type ProviderKey = "META" | "GUPSHUP" | "DIALOG_360" | "TWILIO" | "HAPTIK";
const PROVIDER_KEYS: ProviderKey[] = [
  "META",
  "GUPSHUP",
  "DIALOG_360",
  "TWILIO",
  "HAPTIK",
];

interface Route {
  id: string;
  tenantId: string;
  providerKey: ProviderKey;
  phoneNumberId: string | null;
  isActive: boolean;
  configPreview: Record<string, string> | null;
  fallbackProviderKey: ProviderKey | null;
  fallbackConfigPreview: Record<string, string> | null;
  createdAt: string;
  updatedAt: string;
}

type IncidentStatus = "OPEN" | "ACKNOWLEDGED" | "RECOVERING" | "RESOLVED";
type RecoveryAction =
  | "RECHECK"
  | "PROMOTE_FALLBACK"
  | "DISABLE_ROUTE"
  | "MANUAL_RESOLVE";

interface ProviderIncident {
  id: string;
  tenantId: string;
  tenantName: string;
  routeId: string | null;
  providerKey: ProviderKey;
  status: IncidentStatus;
  severity: "WARNING" | "CRITICAL";
  summary: string;
  snapshot: {
    totalSamples?: number;
    failureCount?: number;
    failureRate?: number;
    windowMinutes?: number;
  } | null;
  acknowledgment: string | null;
  recoveryAction: string | null;
  recoveryNote: string | null;
  lastObservedAt: string;
  resolvedAt: string | null;
  createdAt: string;
  route: {
    phoneNumberId: string | null;
    providerKey: ProviderKey;
    fallbackProviderKey: ProviderKey | null;
    isActive: boolean;
  } | null;
}

export default function ProviderRoutesPage() {
  const auth = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  if (auth.loading || !auth.user) return <p role="status" className="p-8 text-sm">Loading…</p>;
  return <ProviderRoutesWorkspace key={platformActorUiKey(auth.user, auth.access?.permissions)} auth={auth} />;
}

function ProviderRoutesWorkspace({ auth }: { auth: ReturnType<typeof useAuth> }) {
  const { user, features, signOut } = auth;
  const { api, isCurrent, invalidated } = useScopedPlatformApi();

  const canOperate = canEditPlatformOperations(user?.platformRole) && !invalidated;
  const loadSequence = useRef(0);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [incidents, setIncidents] = useState<ProviderIncident[]>([]);
  const [tenantFilter, setTenantFilter] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [incidentBusy, setIncidentBusy] = useState<string | null>(null);
  const [incidentNotes, setIncidentNotes] = useState<Record<string, string>>({});
  const [recoveryActions, setRecoveryActions] = useState<Record<string, RecoveryAction>>({});

  // Create form
  const [createOpen, setCreateOpen] = useState(false);
  const [newTenantId, setNewTenantId] = useState("");
  const [newProvider, setNewProvider] = useState<ProviderKey>("META");
  const [newPhoneNumberId, setNewPhoneNumberId] = useState("");
  const [newConfigJson, setNewConfigJson] = useState("");

  async function load() {
    if (!isCurrent()) return;
    const sequence = ++loadSequence.current;
    setErr(null);
    try {
      const params = tenantFilter.trim()
        ? `?tenantId=${encodeURIComponent(tenantFilter.trim())}`
        : "";
      const [routeData, incidentData] = await Promise.all([
        api.get<Route[]>(`/api/v1/admin/provider-routes${params}`),
        api.get<ProviderIncident[]>(
          `/api/v1/admin/provider-routes/incidents${params}`,
        ),
      ]);
      if (!isCurrent() || sequence !== loadSequence.current) return;
      setRoutes(routeData);
      setIncidents(incidentData);
    } catch (e) {
      if (!isCurrent() || sequence !== loadSequence.current) return;
      setErr(
        e instanceof ApiClientError ? e.message : "Failed to load routes",
      );
    }
  }

  async function scanHealth() {
    if (!canOperate || !isCurrent()) return;
    setIncidentBusy("scan");
    setErr(null);
    setInfo(null);
    try {
      const result = await api.post<{
        checked: number;
        opened: number;
        resolved: number;
      }>("/api/v1/admin/provider-routes/incidents/scan", {
        tenantId: tenantFilter.trim() || undefined,
      });
      if (!isCurrent()) return;
      setInfo(
        `Health scan checked ${result.checked} routes · ${result.opened} opened · ${result.resolved} resolved.`,
      );
      await load();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Provider health scan failed");
    } finally {
      if (!isCurrent()) return;
      setIncidentBusy(null);
    }
  }

  async function acknowledgeIncident(incident: ProviderIncident) {
    if (!canOperate || !isCurrent()) return;
    const note = incidentNotes[incident.id]?.trim();
    if (!note) {
      setErr("Add an operator note before acknowledging the incident.");
      return;
    }
    setIncidentBusy(incident.id);
    setErr(null);
    try {
      await api.patch(
        `/api/v1/admin/provider-routes/incidents/${incident.id}/acknowledge`,
        { note },
      );
      if (!isCurrent()) return;
      setInfo("Incident acknowledged and audit logged.");
      await load();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Acknowledgment failed");
    } finally {
      if (!isCurrent()) return;
      setIncidentBusy(null);
    }
  }

  async function recoverIncident(incident: ProviderIncident) {
    if (!canOperate || !isCurrent()) return;
    const action = recoveryActions[incident.id] ?? "RECHECK";
    const note = incidentNotes[incident.id]?.trim();
    if (!note) {
      setErr("Add a recovery note before running an action.");
      return;
    }
    setIncidentBusy(incident.id);
    setErr(null);
    try {
      await api.post(
        `/api/v1/admin/provider-routes/incidents/${incident.id}/recover`,
        { action, note },
      );
      if (!isCurrent()) return;
      setInfo(`Recovery action ${action.replace(/_/g, " ").toLowerCase()} completed.`);
      await load();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Recovery action failed");
    } finally {
      if (!isCurrent()) return;
      setIncidentBusy(null);
    }
  }

  useEffect(() => {
    if (user) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canOperate || !isCurrent()) return;
    setBusy(true);
    setErr(null);
    setInfo(null);
    try {
      let config: Record<string, unknown> | null = null;
      if (newConfigJson.trim()) {
        try {
          config = JSON.parse(newConfigJson) as Record<string, unknown>;
        } catch {
          throw new Error("Config must be valid JSON (object).");
        }
      }
      await api.post<Route>("/api/v1/admin/provider-routes", {
        tenantId: newTenantId.trim(),
        providerKey: newProvider,
        phoneNumberId: newPhoneNumberId.trim() || null,
        config,
      });
      if (!isCurrent()) return;
      setInfo("Route created.");
      setNewTenantId("");
      setNewPhoneNumberId("");
      setNewConfigJson("");
      setNewProvider("META");
      setCreateOpen(false);
      await load();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(
        e instanceof ApiClientError ? e.message : (e as Error).message,
      );
    } finally {
      if (!isCurrent()) return;
      setBusy(false);
    }
  }

  async function toggleActive(route: Route) {
    if (!canOperate || !isCurrent()) return;
    setBusy(true);
    setErr(null);
    setInfo(null);
    try {
      await api.patch(`/api/v1/admin/provider-routes/${route.id}`, {
        isActive: !route.isActive,
      });
      await load();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Update failed");
    } finally {
      if (!isCurrent()) return;
      setBusy(false);
    }
  }

  async function onDelete(route: Route) {
    if (!canOperate || !isCurrent()) return;
    if (
      !confirm(
        `Delete route for tenant ${route.tenantId}${route.phoneNumberId ? ` / phone ${route.phoneNumberId}` : ""}? This cannot be undone.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.delete(`/api/v1/admin/provider-routes/${route.id}`);
      if (!isCurrent()) return;
      setInfo("Route deleted.");
      await load();
    } catch (e) {
      if (!isCurrent()) return;
      setErr(e instanceof ApiClientError ? e.message : "Delete failed");
    } finally {
      if (!isCurrent()) return;
      setBusy(false);
    }
  }

  if (invalidated || !user) return <p role="status" className="p-5 text-sm">The browser account changed. Reopen this page to continue.</p>;



  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            WhatsApp provider routes
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Pick the BSP each tenant talks to. No rows = Meta Cloud everywhere.
            Credentials in <code>config</code> are envelope-encrypted at rest;
            this UI only shows the shape, not the values.
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {canOperate && (
            <button
              onClick={() => void scanHealth()}
              disabled={incidentBusy === "scan"}
              className="rounded-md border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
            >
              {incidentBusy === "scan" ? "Scanning…" : "Scan provider health"}
            </button>
          )}
          {canOperate && (
            <button
              onClick={() => setCreateOpen((v) => !v)}
              disabled={busy}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              {createOpen ? "Cancel" : "+ New route"}
            </button>
          )}
        </div>
      </header>

      {err && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {err}
        </div>
      )}
      {info && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {info}
        </div>
      )}

      <section className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Provider incident timeline</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Circuit telemetry opens incidents automatically. Recovery controls change the live route and write an audit trail.
            </p>
          </div>
          <div className="flex gap-2 text-xs">
            <span className="rounded-full bg-rose-100 px-2.5 py-1 font-medium text-rose-700">
              {incidents.filter((incident) => incident.status !== "RESOLVED").length} active
            </span>
            <span className="rounded-full bg-slate-200 px-2.5 py-1 font-medium text-slate-600">
              {incidents.length} total
            </span>
          </div>
        </div>
        <div className="divide-y divide-slate-100">
          {incidents.length === 0 && (
            <div className="px-4 py-8 text-center text-sm text-slate-500">
              No provider incidents recorded. Run a health scan after routes have send telemetry.
            </div>
          )}
          {incidents.map((incident) => {
            const active = incident.status !== "RESOLVED";
            const action = recoveryActions[incident.id] ?? "RECHECK";
            const rate = incident.snapshot?.failureRate;
            return (
              <article key={incident.id} className="grid gap-4 px-4 py-4 lg:grid-cols-[1fr_390px]">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${incident.severity === "CRITICAL" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"}`}>
                      {incident.severity.toLowerCase()}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {incident.status.toLowerCase()}
                    </span>
                    <span className="text-xs text-slate-500">
                      {incident.tenantName} · {incident.providerKey}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-medium text-slate-900">{incident.summary}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>{incident.snapshot?.failureCount ?? 0}/{incident.snapshot?.totalSamples ?? 0} failed</span>
                    <span>{typeof rate === "number" ? `${Math.round(rate * 100)}% failure` : "No rate"}</span>
                    <span>Last observed {new Date(incident.lastObservedAt).toLocaleString()}</span>
                    <span>Fallback {incident.route?.fallbackProviderKey ?? "not configured"}</span>
                  </div>
                  {(incident.acknowledgment || incident.recoveryNote) && (
                    <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                      {incident.acknowledgment && <p><span className="font-medium">Acknowledgment:</span> {incident.acknowledgment}</p>}
                      {incident.recoveryNote && <p><span className="font-medium">Recovery:</span> {incident.recoveryNote}</p>}
                    </div>
                  )}
                </div>
                {active && canOperate ? (
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      value={incidentNotes[incident.id] ?? ""}
                      onChange={(event) => setIncidentNotes((current) => ({ ...current, [incident.id]: event.target.value }))}
                      placeholder="Required operator note…"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs outline-none focus:border-indigo-500"
                    />
                    <div className="flex flex-wrap gap-2">
                      {incident.status === "OPEN" && (
                        <button
                          type="button"
                          onClick={() => void acknowledgeIncident(incident)}
                          disabled={incidentBusy === incident.id}
                          className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 disabled:opacity-50"
                        >
                          Acknowledge
                        </button>
                      )}
                      <select
                        value={action}
                        onChange={(event) => setRecoveryActions((current) => ({ ...current, [incident.id]: event.target.value as RecoveryAction }))}
                        className="min-w-40 flex-1 rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                      >
                        <option value="RECHECK">Recheck primary</option>
                        <option value="PROMOTE_FALLBACK" disabled={!incident.route?.fallbackProviderKey}>Promote fallback</option>
                        <option value="DISABLE_ROUTE" disabled={!incident.routeId}>Disable route</option>
                        <option value="MANUAL_RESOLVE">Resolve manually</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void recoverIncident(incident)}
                        disabled={incidentBusy === incident.id}
                        className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                      >
                        {incidentBusy === incident.id ? "Running…" : "Run recovery"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-right text-xs text-slate-400">
                    {active ? "Read-only operator role" : `Resolved ${incident.resolvedAt ? new Date(incident.resolvedAt).toLocaleString() : ""}`}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {createOpen && (
        <form
          onSubmit={onCreate}
          className="mb-6 grid gap-3 rounded-lg border border-slate-200 bg-white p-4"
        >
          <fieldset disabled={busy || !canOperate} className="contents">
          <div className="grid gap-3 md:grid-cols-3">
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Tenant ID *
              </span>
              <input
                required
                value={newTenantId}
                onChange={(e) => setNewTenantId(e.target.value)}
                placeholder="cmp96vh32…"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono outline-none focus:border-slate-900"
              />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Provider *
              </span>
              <select
                value={newProvider}
                onChange={(e) =>
                  setNewProvider(e.target.value as ProviderKey)
                }
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
              >
                {PROVIDER_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
                Phone number ID (optional)
              </span>
              <input
                value={newPhoneNumberId}
                onChange={(e) => setNewPhoneNumberId(e.target.value)}
                placeholder="Leave empty for tenant default"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm font-mono outline-none focus:border-slate-900"
              />
            </label>
          </div>
          <label className="text-sm">
            <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
              Config (JSON, optional) — encrypted on save
            </span>
            <textarea
              rows={4}
              value={newConfigJson}
              onChange={(e) => setNewConfigJson(e.target.value)}
              placeholder='{"apiKey":"sk_...","appName":"MyApp","source":"919..."}'
              className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:border-slate-900"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {busy ? "Saving…" : "Create route"}
            </button>
          </div>
          </fieldset>
        </form>
      )}

      <div className="mb-3 flex items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500">
            Filter by tenant
          </span>
          <input
            value={tenantFilter}
            onChange={(e) => setTenantFilter(e.target.value)}
            placeholder="tenant cuid"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm font-mono outline-none focus:border-slate-900"
          />
        </label>
        <button
          onClick={() => void load()}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
        >
          Apply
        </button>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Tenant</th>
              <th className="px-3 py-2">Provider</th>
              <th className="px-3 py-2">Phone</th>
              <th className="px-3 py-2">Active</th>
              <th className="px-3 py-2">Config preview</th>
              <th className="px-3 py-2">Updated</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {routes.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="px-3 py-6 text-center text-slate-400"
                >
                  No routes — every tenant falls through to Meta Cloud.
                </td>
              </tr>
            )}
            {routes.map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="px-3 py-2 font-mono text-xs">{r.tenantId}</td>
                <td className="px-3 py-2">
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium">
                    {r.providerKey}
                  </span>
                  {r.fallbackProviderKey && (
                    <span className="ml-1 text-xs text-slate-400">→ {r.fallbackProviderKey}</span>
                  )}
                </td>
                <td className="px-3 py-2 font-mono text-xs">
                  {r.phoneNumberId ?? (
                    <span className="text-slate-400">default</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {canOperate ? (
                    <button
                      onClick={() => void toggleActive(r)}
                      disabled={busy}
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${
                        r.isActive
                          ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                      } disabled:opacity-60`}
                    >
                      {r.isActive ? "Active" : "Disabled"}
                    </button>
                  ) : (
                    <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${r.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                      {r.isActive ? "Active" : "Disabled"}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2">
                  {r.configPreview ? (
                    <span className="font-mono text-xs">
                      {Object.entries(r.configPreview)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join("  ·  ")}
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-xs text-slate-500">
                  {new Date(r.updatedAt).toLocaleString()}
                </td>
                <td className="px-3 py-2 text-right">
                  {canOperate ? (
                    <button
                      onClick={() => void onDelete(r)}
                      disabled={busy}
                      className="text-xs text-red-600 hover:underline disabled:opacity-60"
                    >
                      Delete
                    </button>
                  ) : (
                    <span className="text-xs text-slate-400">Read only</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </DashboardShell>
  );
}
