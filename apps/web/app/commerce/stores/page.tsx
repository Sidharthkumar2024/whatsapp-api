"use client";

import Image from "next/image";
import { PortalLoading } from "../../../src/components/PortalLoading";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, Plus, RefreshCw, Search, Store } from "lucide-react";
import { Permissions, RolePermissions, type Permission } from "@nexaflow/shared";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";
import { CommerceTabs } from "../CommerceTabs";

type StoreProvider = "SHOPIFY" | "WOOCOMMERCE";
type StoreStatus = "CONNECTED" | "DISABLED" | "ERROR";
interface StoreConnection {
  id: string;
  provider: string;
  label: string;
  externalAccountLabel: string | null;
  config: { shopDomain?: unknown } | null;
  status: StoreStatus;
  hasCredential: boolean;
  lastSyncedAt: string | null;
  error: string | null;
}
const providers: Record<StoreProvider, { label: string; image: string; width: number; height: number; setup: string }> = {
  SHOPIFY: { label: "Shopify", image: "/integrations/shopify.svg", width: 24, height: 27, setup: "/integrations/shopify" },
  WOOCOMMERCE: { label: "WooCommerce", image: "/integrations/woocommerce.png", width: 68, height: 18, setup: "/integrations" },
};
const statuses: Record<StoreStatus, { label: string; tone: string }> = {
  CONNECTED: { label: "Connection saved", tone: "nx-status-success" },
  DISABLED: { label: "Disabled", tone: "border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]" },
  ERROR: { label: "Needs attention", tone: "nx-status-danger" },
};
const button = "nx-workspace-button min-h-10 gap-2 px-4";
const field = "nx-workspace-field min-h-11 w-full min-w-0";

function savedDomain(store: StoreConnection) {
  return store.externalAccountLabel?.trim() || (typeof store.config?.shopDomain === "string" ? store.config.shopDomain.trim() : "");
}

/** Display a saved storefront reference without treating it as provider verification. */
function storefrontUrl(domain: string) {
  if (!domain || /\s/.test(domain)) return null;
  try {
    const url = new URL(domain.includes("://") ? domain : `https://${domain}`);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash || url.pathname !== "/") return null;
    if (!/^(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/i.test(url.hostname)) return null;
    return url.origin;
  } catch { return null; }
}

function reportedSync(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function StoresWorkspace() {
  const [stores, setStores] = useState<StoreConnection[] | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StoreStatus | "ALL">("ALL");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessionChanged, setSessionChanged] = useState(false);
  const request = useRef<AbortController | null>(null);

  const invalidateSession = useCallback(() => {
    request.current?.abort();
    setStores(null); setError(null); setLoading(false); setSessionChanged(true);
  }, []);

  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    const session = captureBrowserSession();
    setLoading(true); setError(null);
    try {
      const connections = await api.get<StoreConnection[]>("/api/v1/integrations", { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!browserSessionIsCurrent(session)) return invalidateSession();
      setStores(connections.filter(store => store.provider === "SHOPIFY" || store.provider === "WOOCOMMERCE"));
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (!browserSessionIsCurrent(session)) return invalidateSession();
      if (failure instanceof ApiClientError && (failure.status === 401 || failure.status === 403)) setStores(null);
      setError(failure instanceof ApiClientError ? failure.message : "Saved stores could not load. Try refreshing.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setLoading(false);
    }
  }, [invalidateSession]);

  useEffect(() => {
    const session = captureBrowserSession();
    const checkSession = () => { if (!browserSessionIsCurrent(session)) invalidateSession(); };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession);
    window.addEventListener("storage", checkSession);
    void refresh();
    return () => {
      request.current?.abort();
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession);
      window.removeEventListener("storage", checkSession);
    };
  }, [refresh, invalidateSession]);

  if (sessionChanged) return <section className="nx-surface space-y-3 p-5"><h2 className="font-semibold text-[var(--nx-text)]">Your browser account changed</h2><p role="alert" className="text-sm text-[var(--nx-muted)]">Reload to load stores for the current account.</p><button type="button" className={button} onClick={() => window.location.reload()}>Reload stores</button></section>;

  const search = query.trim().toLowerCase();
  const visibleStores = stores?.filter(store => {
    const href = storefrontUrl(savedDomain(store));
    const domain = href ? new URL(href).hostname : "";
    return (status === "ALL" || store.status === status) && (!search || [store.label, providers[store.provider as StoreProvider].label, domain].some(value => value.toLowerCase().includes(search)));
  }) ?? [];

  return <section aria-labelledby="saved-stores-heading" className="nx-surface min-w-0 max-w-full space-y-5 overflow-hidden rounded-2xl border border-[var(--nx-border)] p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 id="saved-stores-heading" className="text-lg font-semibold text-[var(--nx-text)]">Your stores</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Saved Shopify and WooCommerce connections in this workspace.</p></div>
      <div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={loading} onClick={() => void refresh()}><RefreshCw size={16} aria-hidden="true" className={loading ? "animate-spin motion-reduce:animate-none" : ""} />{loading ? "Refreshing…" : "Refresh stores"}</button><Link href="/integrations" className={`${button} nx-workspace-button-primary`}><Plus size={16} aria-hidden="true" />Connect store</Link></div>
    </div>
    <div role="group" aria-label="Store filters" className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
      <label className="grid min-w-0 gap-1.5 text-sm font-medium text-[var(--nx-text)]">Search stores<span className="relative"><Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3 top-3.5 text-[var(--nx-muted)]" /><input type="search" className={`${field} !pl-10`} placeholder="Search by name, domain or platform" value={query} onChange={event => setQuery(event.target.value)} /></span></label>
      <label className="grid min-w-0 gap-1.5 text-sm font-medium text-[var(--nx-text)]">Status<select className={`${field} nx-workspace-select`} value={status} onChange={event => setStatus(event.target.value as StoreStatus | "ALL")}><option value="ALL">All statuses</option>{Object.entries(statuses).map(([value, item]) => <option key={value} value={value}>{item.label}</option>)}</select></label>
    </div>
    {error && <div role="alert" className="nx-status-danger space-y-2 rounded-xl border p-3 text-sm"><p>{error}</p>{stores && <p>Showing the last loaded saved stores.</p>}<button type="button" disabled={loading} className={button} onClick={() => void refresh()}>Retry loading stores</button></div>}
    {loading && <p role="status" className="text-sm text-[var(--nx-muted)]">{stores ? "Updating saved stores…" : "Loading saved stores…"}</p>}
    {stores && <>
      <p className="text-xs text-[var(--nx-muted)]">{visibleStores.length} of {stores.length} saved stores{loading ? " · Updating…" : ""}</p>
      <div role="region" aria-label="Saved stores table" tabIndex={0} className="relative min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-[var(--nx-border)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]">
        <table className="w-full min-w-[58rem] border-collapse text-left text-sm">
          <caption className="sr-only">Saved storefront connections. Product and order totals are not reported by the connection API. Scroll horizontally to inspect every column.</caption>
          <thead className="bg-[var(--nx-surface-raised)] text-xs uppercase tracking-wide text-[var(--nx-muted)]"><tr>{["Storefront", "Products", "Orders", "Last synced", "Status", "Actions"].map(column => <th key={column} scope="col" className="whitespace-nowrap px-4 py-4 font-semibold">{column}</th>)}</tr></thead>
          <tbody className="divide-y divide-[var(--nx-border)]">{visibleStores.map(store => {
            const provider = providers[store.provider as StoreProvider], domain = savedDomain(store), href = storefrontUrl(domain), synced = reportedSync(store.lastSyncedAt);
            return <tr key={store.id} className="align-top text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]">
              <th scope="row" className="min-w-64 max-w-xs px-4 py-5 text-left"><div className="flex min-w-0 items-start gap-3"><span className="grid h-11 w-20 shrink-0 place-items-center rounded-xl border border-[var(--nx-border)] bg-white"><Image unoptimized src={provider.image} alt="" width={provider.width} height={provider.height} /></span><div className="min-w-0"><span className="block break-words font-semibold">{store.label || provider.label}</span><span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">{provider.label}</span>{href ? <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open saved storefront for ${store.label || provider.label}`} className="mt-2 inline-flex min-h-11 items-center gap-1.5 break-all text-xs font-normal text-[var(--ag-green-strong)]">{new URL(href).hostname}<ExternalLink size={13} aria-hidden="true" className="shrink-0" /></a> : <span className="mt-2 block text-xs font-normal text-[var(--nx-muted)]">{domain ? "Saved domain needs review" : "Store domain not reported"}</span>}</div></div></th>
              <td className="px-4 py-5 text-xs text-[var(--nx-muted)]">Not reported</td>
              <td className="px-4 py-5 text-xs text-[var(--nx-muted)]">Not reported</td>
              <td className="min-w-40 px-4 py-5 text-xs text-[var(--nx-muted)]">{synced ? <time dateTime={synced.toISOString()}>{synced.toLocaleString()}</time> : "Not reported"}</td>
              <td className="min-w-44 px-4 py-5"><span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${statuses[store.status].tone}`}>{statuses[store.status].label}</span>{store.status === "CONNECTED" && !store.hasCredential && <p className="mt-2 text-xs text-[var(--nx-muted)]">Saved credential missing</p>}{store.error && <p className="mt-2 max-w-xs break-words text-xs text-[var(--nx-muted)]">{store.error}</p>}</td>
              <td className="px-4 py-5"><Link href={provider.setup} aria-label={`Configure ${store.label || provider.label}`} className={button}>Configure<ExternalLink size={14} aria-hidden="true" /></Link></td>
            </tr>;
          })}{visibleStores.length === 0 && <tr><td colSpan={6} className="px-4 py-10 text-center text-sm text-[var(--nx-muted)]">{stores.length ? "No stores match these filters." : "No saved stores yet. Connect Shopify or WooCommerce in Integrations."}</td></tr>}</tbody>
        </table>
      </div>
      <p className="text-xs leading-5 text-[var(--nx-muted)]">Connection status, storefront domains and sync dates are saved records. They do not confirm current provider access or webhook delivery. Use Configure to review each connector. Product and order totals are not reported here.</p>
    </>}
  </section>;
}

export default function StoresPage() {
  const auth = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  if (auth.loading || !auth.user) return <PortalLoading label="Loading Stores…" />;
  const { user, access, features, products, signOut } = auth;
  const can = (permission: Permission) => RolePermissions[user.role].includes(permission) && (!access || access.permissions.includes(permission));
  const canCommerce = products?.commerce !== false && can(Permissions.COMMERCE_MANAGE);
  const canReadStores = Boolean(user.tenantId) && canCommerce && features?.integrations !== false && can(Permissions.INTEGRATION_MANAGE);
  return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    <header className="mb-5 flex min-w-0 items-start gap-3"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--ag-green-strong)]"><Store size={23} aria-hidden="true" /></span><div className="min-w-0"><h1 className="text-2xl font-semibold text-[var(--nx-text)]">Stores</h1><p className="mt-1 text-sm text-[var(--nx-muted)]">Review your commerce connections and open their existing setup tools.</p></div></header>
    {canCommerce && <CommerceTabs current="stores" />}
    {canReadStores ? <StoresWorkspace key={`${user.id}:${user.tenantId}:${user.role}`} /> : <section className="nx-surface p-5"><h2 className="font-semibold text-[var(--nx-text)]">Stores access is unavailable</h2><p role="status" className="mt-2 text-sm text-[var(--nx-muted)]">Stores requires Commerce access, Integrations access and permission to manage integrations.</p></section>}
  </DashboardShell>;
}
