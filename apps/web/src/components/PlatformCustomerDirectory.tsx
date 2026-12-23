"use client";

import Link from "next/link";
import { ArrowRight, Plus, Search } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "./DashboardShell";
import { useAuth } from "../hooks/useAuth";
import { api, ApiClientError } from "../lib/api";

interface Tenant {
  id: string;
  name: string;
  type: string;
  status: string;
  domain: string | null;
  createdAt: string;
  _count?: { users: number; contacts: number };
}

type DirectoryResult =
  | { key: string; tenants: Tenant[]; hasNext: boolean }
  | { key: string; error: string };

const PAGE_SIZE = 25;
const tenantTypes: Record<string, string> = { DIRECT: "Direct customer", BUSINESS: "Partner customer" };
const tenantStatuses: Record<string, string> = { ACTIVE: "Active", SUSPENDED: "Suspended", DELETED: "Deleted" };
const statusStyles: Record<string, string> = {
  ACTIVE: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  SUSPENDED: "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-300",
  DELETED: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
};
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const filterControl = "min-h-11 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 text-sm text-[var(--nx-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--nx-control-selected-border)]";

function CustomerName({ tenant }: { tenant: Tenant }) {
  return (
    <div className="min-w-0">
      <p className="break-words font-semibold text-[var(--nx-text)]">{tenant.name}</p>
      {tenant.domain && <p className="mt-1 break-all text-xs text-[var(--nx-muted)]">{tenant.domain}</p>}
    </div>
  );
}

function CustomerStatus({ status }: { status: string }) {
  return (
    <span className={`inline-flex shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyles[status] ?? "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"}`}>
      {tenantStatuses[status] ?? status}
    </span>
  );
}

function OpenWorkspace({ tenant, basePath }: { tenant: Tenant; basePath: string }) {
  return (
    <Link
      href={`${basePath}/${encodeURIComponent(tenant.id)}`}
      aria-label={`Open workspace: ${tenant.name}`}
      className="nx-workspace-button inline-flex min-h-10 items-center gap-2 whitespace-nowrap px-3"
    >
      Open workspace
      <ArrowRight aria-hidden="true" className="h-4 w-4" />
    </Link>
  );
}

function workspaceFields(tenant: Tenant, whiteLabel: boolean) {
  const date = new Date(tenant.createdAt);
  return [
    ["Type", whiteLabel ? "White-label customer" : tenantTypes[tenant.type] ?? tenant.type],
    ["Users", tenant._count?.users ?? 0],
    ["Contacts", tenant._count?.contacts ?? 0],
    ["Created", Number.isNaN(date.getTime()) ? "—" : dateFormatter.format(date)],
  ] as const;
}

export function PlatformCustomerDirectory({ scope }: { scope: "direct" | "white-label" }) {
  const whiteLabel = scope === "white-label";
  const basePath = whiteLabel ? "/white-label-customers" : "/tenants";
  const title = whiteLabel ? "White-label customers" : "Customers";
  const { user, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<DirectoryResult | null>(null);
  const [revision, setRevision] = useState(0);

  const filters = new URLSearchParams();
  if (search) filters.set("search", search);
  if (status) filters.set("status", status);
  if (type) filters.set("type", type);
  const filterQuery = filters.toString();
  const userId = user?.id;
  const requestKey = `${userId}:${scope}:${revision}:${page}:${filterQuery}`;
  const currentResult = result?.key === requestKey ? result : null;
  const rows = currentResult && "tenants" in currentResult ? currentResult : null;
  const error = currentResult && "error" in currentResult ? currentResult.error : null;

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const options = { signal: controller.signal };

    async function loadDirectory() {
      const query = new URLSearchParams(filterQuery);
      query.set("customerScope", scope);
      query.set("page", String(page));
      query.set("limit", String(PAGE_SIZE));
      try {
        const tenants = await api.get<Tenant[]>(`/api/v1/tenants?${query}`, options);
        let hasNext = tenants.length === PAGE_SIZE;
        if (hasNext && !controller.signal.aborted) {
          // The API client returns the rows without pagination metadata.
          query.set("page", String(page * PAGE_SIZE + 1));
          query.set("limit", "1");
          try {
            hasNext = (await api.get<Tenant[]>(`/api/v1/tenants?${query}`, options)).length > 0;
          } catch {
            // Keep this page available if the next-row check fails.
          }
        }
        if (!controller.signal.aborted) setResult({ key: requestKey, tenants, hasNext });
      } catch (cause) {
        if (!controller.signal.aborted) {
          setResult({ key: requestKey, error: cause instanceof ApiClientError ? cause.message : "Unable to load workspaces." });
        }
      }
    }

    void loadDirectory();
    return () => controller.abort();
  }, [filterQuery, page, requestKey, scope, userId]);

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  function clearFilters() {
    setSearchInput("");
    setSearch("");
    setStatus("");
    setType("");
    setPage(1);
  }

  if (loading || !user) return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>;

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-7 flex flex-wrap items-start justify-between gap-5">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">{title}</h1>
          <p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">{whiteLabel ? "Manage workspaces onboarded by white-label partners." : "Manage customer access, plans and WhatsApp setup."}</p>
        </div>
        {!whiteLabel && (
          <Link href="/tenants/new" className="nx-workspace-button nx-workspace-button-primary inline-flex min-h-10 items-center gap-2 px-4">
            <Plus aria-hidden="true" className="h-4 w-4" />
            New workspace
          </Link>
        )}
      </header>

      <section aria-label={title} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)]">
        <div className={`grid gap-4 border-b border-[var(--nx-border)] p-5 sm:grid-cols-2 ${whiteLabel ? "xl:grid-cols-[minmax(14rem,1fr)_minmax(9rem,auto)_auto]" : "xl:grid-cols-[minmax(14rem,1fr)_minmax(9rem,auto)_minmax(10rem,auto)_auto]"} xl:items-end`}>
          <form role="search" onSubmit={applySearch} className="min-w-0 sm:col-span-2 xl:col-span-1">
            <label htmlFor="customer-search" className="mb-1 block text-sm font-medium text-[var(--nx-text)]">Search workspaces</label>
            <div className="flex gap-2">
              <input id="customer-search" type="search" value={searchInput} onChange={(event) => setSearchInput(event.target.value)}
                maxLength={80} placeholder="Name or domain" className={`${filterControl} min-w-0`} />
              <button type="submit" className="nx-workspace-button inline-flex min-h-10 items-center gap-2 px-3">
                <Search aria-hidden="true" className="h-4 w-4" />
                Search
              </button>
            </div>
          </form>
          <div className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">
            <label htmlFor="customer-status">Status</label>
            <select id="customer-status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className={filterControl}>
              <option value="">All statuses</option>
              {Object.entries(tenantStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {!whiteLabel && (
            <div className="grid gap-1 text-sm font-medium text-[var(--nx-text)]">
              <label htmlFor="customer-type">Workspace type</label>
              <select id="customer-type" value={type} onChange={(event) => { setType(event.target.value); setPage(1); }} className={filterControl}>
                <option value="">All workspace types</option>
                {Object.entries(tenantTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
          )}
          <button type="button" onClick={clearFilters} disabled={!filterQuery && !searchInput} className="nx-workspace-button min-h-10 justify-self-start px-3 disabled:opacity-50">
            Clear filters
          </button>
        </div>

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-b border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200">
            <span>{error}</span>
            <button type="button" onClick={() => setRevision((value) => value + 1)} className="nx-workspace-button min-h-10 px-3">Retry</button>
          </div>
        )}
        {!currentResult && <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">Loading workspaces…</p>}
        {rows && rows.tenants.length === 0 && (
          <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">
            {page > 1 ? "No more workspaces. Return to the previous page." : filterQuery ? "No workspaces match these filters." : whiteLabel ? "No partner has added a customer yet." : "No direct customers yet."}
            {page === 1 && !filterQuery && !whiteLabel && <> Customers added by partners are under <Link href="/white-label-customers" className="font-semibold text-[var(--ag-green-strong)] underline">White-label customers</Link>.</>}
          </p>
        )}
        {rows && rows.tenants.length > 0 && (
          <>
            <div className="hidden overflow-x-auto xl:block">
              <table className="w-full text-left text-sm">
                <caption className="sr-only">Customer workspaces</caption>
                <thead className="border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-xs font-semibold text-[var(--nx-muted)]">
                  <tr>
                    <th scope="col" className="w-1/3 px-5 py-3">Workspace</th>
                    {["Status", "Type", "Users", "Contacts", "Created"].map((label) => <th key={label} scope="col" className="px-4 py-3">{label}</th>)}
                    <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--nx-border)] text-[var(--nx-muted)]">
                  {rows.tenants.map((tenant) => (
                    <tr key={tenant.id} className="hover:bg-[var(--nx-surface-raised)]">
                      <th scope="row" className="px-5 py-4 font-normal"><CustomerName tenant={tenant} /></th>
                      <td className="px-4 py-4"><CustomerStatus status={tenant.status} /></td>
                      {workspaceFields(tenant, whiteLabel).map(([label, value]) => <td key={label} className="px-4 py-3">{value}</td>)}
                      <td className="px-4 py-3"><OpenWorkspace tenant={tenant} basePath={basePath} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-[var(--nx-border)] xl:hidden">
              {rows.tenants.map((tenant) => (
                <li key={tenant.id} className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <CustomerName tenant={tenant} />
                    <CustomerStatus status={tenant.status} />
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-3 text-sm text-[var(--nx-text)] sm:grid-cols-4">
                    {workspaceFields(tenant, whiteLabel).map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-xs text-[var(--nx-muted)]">{label}</dt>
                        <dd className="mt-0.5">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-4"><OpenWorkspace tenant={tenant} basePath={basePath} /></div>
                </li>
              ))}
            </ul>
          </>
        )}
        {rows && (rows.tenants.length > 0 || page > 1) && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--nx-border)] p-4">
            <p role="status" className="text-sm text-[var(--nx-muted)]">
              {rows.tenants.length > 0 ? `Showing ${(page - 1) * PAGE_SIZE + 1}–${(page - 1) * PAGE_SIZE + rows.tenants.length}` : `Page ${page}`}
            </p>
            {(page > 1 || rows.hasNext) && (
              <nav aria-label="Customer directory pagination" className="flex gap-2">
                <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="nx-workspace-button min-h-10 px-3 disabled:opacity-50">
                  Previous
                </button>
                <button type="button" disabled={!rows.hasNext} onClick={() => setPage(page + 1)} className="nx-workspace-button min-h-10 px-3 disabled:opacity-50">
                  Next
                </button>
              </nav>
            )}
          </div>
        )}
      </section>
    </DashboardShell>
  );
}
