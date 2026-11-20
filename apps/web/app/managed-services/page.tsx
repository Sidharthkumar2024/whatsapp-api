"use client";

import { ArrowUpRight, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import {
  PartnerOpsBadge, PartnerOpsDialog, PartnerOpsEmpty, PartnerOpsFeedback,
  PartnerOpsField, PartnerOpsHeader, partnerOpsButton, partnerOpsField, partnerOpsLabel, partnerOpsMoney, partnerOpsPrimary,
} from "../../src/components/PartnerOperationsUI";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../src/lib/api";

const intervals = { ONE_TIME: "One-time", MONTHLY: "Monthly", YEARLY: "Yearly" };
const statuses = {
  REQUESTED: { tone: "warning", action: "", next: ["ACTIVE", "CANCELLED"] },
  ACTIVE: { tone: "good", action: "Activate", next: ["PAUSED", "COMPLETED", "CANCELLED"] },
  PAUSED: { tone: "neutral", action: "Pause", next: ["ACTIVE", "CANCELLED"] },
  COMPLETED: { tone: "good", action: "Complete", next: [] },
  CANCELLED: { tone: "bad", action: "Cancel", next: [] },
} as const;

type Status = keyof typeof statuses;
interface Package {
  id: string;
  key: string;
  name: string;
  priceCents: number | null;
  currency: string;
  interval: keyof typeof intervals;
  deliverables: string[];
  isActive: boolean;
}

interface Engagement {
  id: string;
  tenantId: string;
  packageId: string;
  status: Status;
  priceCentsSnapshot: number | null;
  currency: string | null;
}

type Operation = { kind: "package" | "engagement" }
  | { kind: "availability"; pack: Package }
  | { kind: "transition"; engagement: Engagement; status: Status };
const base = "/api/v1/admin/managed-services";

export default function ManagedServicesPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [catalog, setCatalog] = useState<{ packages: Package[]; engagements: Engagement[] } | null>(null);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [status, setStatus] = useState("");
  const [panel, setPanel] = useState<"packages" | "engagements">("packages");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const writeLock = useRef(false);
  const userId = user?.id;
  const role = user?.platformRole ?? "OWNER";
  const canManage = role === "OWNER" || role === "OPERATIONS";

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const [packages, engagements] = await Promise.all([
        api.get<Package[]>(`${base}/packages`, { signal }),
        api.get<Engagement[]>(`${base}/engagements`, { signal }),
      ]);
      if (!signal?.aborted) {
        setCatalog({ packages, engagements });
        setLoadError("");
      }
    } catch (error) {
      if (!signal?.aborted) setLoadError(error instanceof ApiClientError ? error.message : "Unable to load managed services.");
    }
  }, []);

  useEffect(() => {
    if (!userId) return;
    const abort = new AbortController();
    void refresh(abort.signal);
    return () => abort.abort();
  }, [refresh, userId]);

  function open(next: Operation) {
    setActionError("");
    setNotice("");
    setOperation(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !operation || writeLock.current) return;
    const fields = new FormData(event.currentTarget);
    const session = captureBrowserSession();
    writeLock.current = true;
    setBusy(true);
    setActionError("");
    try {
      let message: string;
      if (operation.kind === "package") {
        const price = String(fields.get("price") ?? "").trim();
        await api.post(`${base}/packages`, {
          key: String(fields.get("key") ?? "").trim(),
          name: String(fields.get("name") ?? "").trim(),
          priceCents: price ? Math.round(Number(price) * 100) : undefined,
          interval: fields.get("interval"),
          deliverables: String(fields.get("deliverables") ?? "").split(",").map((item) => item.trim()).filter(Boolean),
        });
        message = "Service package created.";
      } else if (operation.kind === "engagement") {
        await api.post(`${base}/engagements`, {
          tenantId: String(fields.get("tenantId") ?? "").trim(),
          packageId: fields.get("packageId"),
        });
        message = "Customer engagement created.";
      } else if (operation.kind === "availability") {
        await api.patch(`${base}/packages/${operation.pack.id}`, { isActive: !operation.pack.isActive });
        message = operation.pack.isActive ? "Service package deactivated." : "Service package activated.";
      } else if (operation.kind === "transition") {
        await api.patch(`${base}/engagements/${operation.engagement.id}`, { status: operation.status });
        message = `Engagement updated to ${partnerOpsLabel(operation.status).toLowerCase()}.`;
      } else {
        return;
      }
      if (!browserSessionIsCurrent(session)) return;
      setOperation(null);
      setNotice(message);
      await refresh();
    } catch (error) {
      if (browserSessionIsCurrent(session)) setActionError(error instanceof ApiClientError ? error.message : "Unable to save changes.");
    } finally {
      writeLock.current = false;
      setBusy(false);
    }
  }

  if (loading || !user) return <p className="p-8 text-sm text-[var(--nx-muted)]">Loading managed services…</p>;

  const packages = catalog?.packages ?? [];
  const activePackages = packages.filter((entry) => entry.isActive);
  const packageNames = new Map(packages.map((entry) => [entry.id, entry.name]));
  const engagements = catalog?.engagements.filter((entry) => !status || entry.status === status) ?? [];
  const title = operation?.kind === "package" ? "Create service package"
    : operation?.kind === "engagement" ? "Create engagement"
    : operation?.kind === "availability" ? `${operation.pack.isActive ? "Deactivate" : "Activate"} package`
    : operation?.kind === "transition" ? `${statuses[operation.status].action} engagement` : "";

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <PartnerOpsHeader title="Managed services" description="Manage the service catalog and track active customer engagements.">
        {!canManage && <PartnerOpsBadge>Read-only access</PartnerOpsBadge>}
      </PartnerOpsHeader>
      <PartnerOpsFeedback error={loadError} message={notice} />
      {loadError && <button type="button" onClick={() => void refresh()} className={`${partnerOpsButton} mb-4`}>Retry</button>}
      <div role="group" aria-label="Managed services view" className="mb-5 flex flex-wrap gap-2">
        <button type="button" aria-pressed={panel === "packages"} onClick={() => setPanel("packages")} className={partnerOpsButton}>Service packages</button>
        <button type="button" aria-pressed={panel === "engagements"} onClick={() => setPanel("engagements")} className={partnerOpsButton}>Customer engagements</button>
      </div>

      {!catalog && !loadError && <PartnerOpsEmpty>Loading managed services…</PartnerOpsEmpty>}
      {catalog && panel === "packages" && (
        <section aria-labelledby="service-packages-heading">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 id="service-packages-heading" className="text-lg font-semibold text-[var(--nx-text)]">Service packages</h2>
            {canManage && <button type="button" onClick={() => open({ kind: "package" })} className={partnerOpsPrimary}><Plus size={16} aria-hidden="true" /> New package</button>}
          </div>
          {!packages.length && <PartnerOpsEmpty>No service packages yet.</PartnerOpsEmpty>}
          <ul className="grid gap-4 xl:grid-cols-2">
            {packages.map((entry) => (
              <li key={entry.id} className="nx-surface min-w-0 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="break-words font-semibold text-[var(--nx-text)]">{entry.name}</h3>
                    <p className="mt-1 break-words text-sm text-[var(--nx-muted)]">{entry.key}</p>
                  </div>
                  <PartnerOpsBadge tone={entry.isActive ? "good" : "neutral"}>{entry.isActive ? "Active" : "Inactive"}</PartnerOpsBadge>
                </div>
                <p className="mt-4 text-lg font-semibold text-[var(--nx-text)]">{partnerOpsMoney(entry.priceCents, entry.currency)} <span className="text-sm font-normal text-[var(--nx-muted)]">· {intervals[entry.interval] ?? partnerOpsLabel(entry.interval)}</span></p>
                {entry.deliverables.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-[var(--nx-muted)]">{entry.deliverables.map((item, index) => <li key={index} className="break-words">{item}</li>)}</ul>}
                {canManage && <button type="button" onClick={() => open({ kind: "availability", pack: entry })} className={`${partnerOpsButton} mt-4`}>{entry.isActive ? "Deactivate" : "Activate"}</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {catalog && panel === "engagements" && (
        <section aria-labelledby="service-engagements-heading">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="service-engagements-heading" className="mb-3 text-lg font-semibold text-[var(--nx-text)]">Customer engagements</h2>
              <PartnerOpsField label="Engagement status">
                <select value={status} onChange={(event) => setStatus(event.target.value)} className={partnerOpsField}>
                  <option value="">All statuses</option>
                  {Object.keys(statuses).map((entry) => <option key={entry} value={entry}>{partnerOpsLabel(entry)}</option>)}
                </select>
              </PartnerOpsField>
            </div>
            {canManage && <button type="button" onClick={() => open({ kind: "engagement" })} disabled={!activePackages.length} className={partnerOpsPrimary}><Plus size={16} aria-hidden="true" /> New engagement</button>}
          </div>
          {!engagements.length && <PartnerOpsEmpty>{status ? "No engagements match this status." : "No engagements yet."}</PartnerOpsEmpty>}
          <ul className="grid gap-4 xl:grid-cols-2">
            {engagements.map((entry) => (
              <li key={entry.id} className="nx-surface min-w-0 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h3 className="min-w-0 break-words font-semibold text-[var(--nx-text)]">{packageNames.get(entry.packageId) ?? "Service engagement"}</h3>
                  <PartnerOpsBadge tone={statuses[entry.status]?.tone}>{partnerOpsLabel(entry.status)}</PartnerOpsBadge>
                </div>
                <p className="mt-3 text-sm font-semibold text-[var(--nx-text)]">{partnerOpsMoney(entry.priceCentsSnapshot, entry.currency)}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href={`/tenants/${entry.tenantId}`} className={partnerOpsButton}>Open customer <ArrowUpRight size={16} aria-hidden="true" /></Link>
                  {canManage && (statuses[entry.status]?.next ?? []).map((next) => (
                    <button key={next} type="button" onClick={() => open({ kind: "transition", engagement: entry, status: next })} className={partnerOpsButton}>{statuses[next].action}</button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {operation && (
        <PartnerOpsDialog title={title}
          details={operation.kind === "availability" ? operation.pack.name : operation.kind === "transition" ? packageNames.get(operation.engagement.packageId) ?? "Customer engagement" : operation.kind === "package" ? "New catalog entry" : "Assign an active service package to a customer."}
          busy={busy} error={actionError} onClose={() => setOperation(null)}>
          <form onSubmit={submit} className="space-y-4">
            {operation.kind === "package" && <>
              <PartnerOpsField label="Package name"><input name="name" required maxLength={160} className={partnerOpsField} /></PartnerOpsField>
              <PartnerOpsField label="Package key"><input name="key" required minLength={2} maxLength={80} pattern="[a-zA-Z0-9][a-zA-Z0-9_\.\-]*" placeholder="whatsapp-management" className={partnerOpsField} /></PartnerOpsField>
              <div className="grid gap-4 sm:grid-cols-2">
                <PartnerOpsField label="Price in USD"><input name="price" type="number" step="0.01" min={0} max={1_000_000} placeholder="Optional" className={partnerOpsField} /></PartnerOpsField>
                <PartnerOpsField label="Billing cadence">
                  <select name="interval" defaultValue="MONTHLY" className={partnerOpsField}>
                    {Object.entries(intervals).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </PartnerOpsField>
              </div>
              <PartnerOpsField label="Deliverables, separated by commas">
                <textarea name="deliverables" rows={3} className={`${partnerOpsField} py-2`} />
              </PartnerOpsField>
            </>}
            {operation.kind === "engagement" && <>
              <WorkspacePicker />
              <PartnerOpsField label="Service package">
                <select name="packageId" defaultValue="" required className={partnerOpsField}>
                  <option value="">Choose package</option>
                  {activePackages.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                </select>
              </PartnerOpsField>
            </>}
            {operation.kind === "transition" && <p className="text-sm text-[var(--nx-muted)]">{partnerOpsLabel(operation.engagement.status)} → {partnerOpsLabel(operation.status)}</p>}
            <footer className="flex flex-wrap justify-end gap-2.5 border-t border-[var(--nx-border)] pt-4">
              <button type="button" onClick={() => setOperation(null)} disabled={busy} className={partnerOpsButton}>Close</button>
              <button type="submit" disabled={busy} className={partnerOpsPrimary}>{busy ? "Saving…" : title}</button>
            </footer>
          </form>
        </PartnerOpsDialog>
      )}
    </DashboardShell>
  );
}

function WorkspacePicker() {
  const [query, setQuery] = useState("");
  const [value, setValue] = useState("");
  const [matches, setMatches] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);

  async function search() {
    if (searching || !query.trim()) return;
    setSearching(true);
    setSearched(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "10", search: query.trim() });
      setMatches(await api.get<typeof matches>(`/api/v1/tenants?${params}`));
    } catch (caught) {
      setMatches([]);
      setError(caught instanceof ApiClientError ? caught.message : "Workspace search failed.");
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="space-y-2.5">
      <PartnerOpsField label="Search for a customer">
        <input type="search" value={query} maxLength={80} onChange={(event) => setQuery(event.target.value)} className={partnerOpsField} />
      </PartnerOpsField>
      <button type="button" className={partnerOpsButton} onClick={() => void search()} disabled={searching || !query.trim()}><Search size={16} aria-hidden="true" /> {searching ? "Searching…" : "Search customers"}</button>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {searched && !searching && !error && !matches.length && <p role="status" className="text-sm text-[var(--nx-muted)]">No matching workspaces.</p>}
      {matches.length > 0 && <ul className="grid max-h-36 gap-1.5 overflow-y-auto">
        {matches.map((match) => <li key={match.id}><button type="button" aria-pressed={value === match.id} onClick={() => setValue(match.id)} className={partnerOpsButton}>{match.name}</button></li>)}
      </ul>}
      <PartnerOpsField label="Customer workspace ID">
        <input name="tenantId" value={value} onChange={(event) => setValue(event.target.value)} required maxLength={64} className={partnerOpsField} />
      </PartnerOpsField>
    </div>
  );
}
