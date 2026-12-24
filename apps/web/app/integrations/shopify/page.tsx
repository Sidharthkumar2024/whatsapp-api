"use client";

import Link from "next/link";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, ShoppingBag } from "lucide-react";
import { Permissions, RolePermissions, type CommerceStarter, type Permission } from "@nexaflow/shared";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";
import { ShopifyAutomationShortcuts } from "./ShopifyAutomationShortcuts";
import { ShopifyCatalogImport } from "./ShopifyCatalogImport";
import { ShopifyWebhookSetup } from "./ShopifyWebhookSetup";

interface StoreConnection {
  id: string; provider: string; label: string; externalAccountLabel: string | null;
  status: "CONNECTED" | "DISABLED" | "ERROR"; authMethod: string; error: string | null;
}

const button = "nx-workspace-button min-h-10 px-4";

function ShopifyHub({ canManage, starterKinds, canAutomate, canCommerce }: {
  canManage: boolean; starterKinds: CommerceStarter["kind"][]; canAutomate: boolean; canCommerce: boolean;
}) {
  const [stores, setStores] = useState<StoreConnection[] | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [oauthReady, setOauthReady] = useState<boolean | null>(null);
  const [oauthError, setOauthError] = useState(false);
  const [sessionChanged, setSessionChanged] = useState(false);
  const storeRequest = useRef<AbortController | null>(null);
  const selected = stores?.find(store => store.id === selectedId);

  const invalidateSession = useCallback(() => {
    storeRequest.current?.abort();
    setStores(null); setSelectedId(""); setSessionChanged(true);
  }, []);

  const loadStores = useCallback(async () => {
    if (!canManage) return;
    storeRequest.current?.abort();
    const controller = new AbortController();
    storeRequest.current = controller;
    const session = captureBrowserSession();
    setStores(null); setError(null); setOauthError(false); setOauthReady(null);
    const [connections, readiness] = await Promise.allSettled([
      api.get<StoreConnection[]>("/api/v1/integrations", { signal: controller.signal }),
      api.get<Record<string, boolean>>("/api/v1/integrations/oauth/readiness", { signal: controller.signal }),
    ]);
    if (controller.signal.aborted) return;
    if (!browserSessionIsCurrent(session)) return invalidateSession();
    if (connections.status === "fulfilled") {
      const list = connections.value.filter(connection => connection.provider === "SHOPIFY");
      setStores(list);
      setSelectedId(previous => list.some(store => store.id === previous) ? previous : list.find(store => store.status === "CONNECTED")?.id ?? list[0]?.id ?? "");
    } else {
      setError(connections.reason instanceof ApiClientError ? connections.reason.message : "Your Shopify connections could not load.");
    }
    if (readiness.status === "fulfilled") setOauthReady(readiness.value.SHOPIFY === true);
    else setOauthError(true);
  }, [canManage, invalidateSession]);

  useEffect(() => {
    const session = captureBrowserSession();
    const checkSession = () => { if (!browserSessionIsCurrent(session)) invalidateSession(); };
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession);
    window.addEventListener("storage", checkSession);
    void loadStores();
    return () => {
      storeRequest.current?.abort();
      window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, checkSession);
      window.removeEventListener("storage", checkSession);
    };
  }, [loadStores, invalidateSession]);

  if (sessionChanged) return <section className="nx-surface space-y-3 p-5"><h2 className="font-semibold text-[var(--nx-text)]">Your browser account changed</h2><p role="alert" className="text-sm text-[var(--nx-muted)]">Reload to load Shopify connections for the current account.</p><button type="button" className={button} onClick={() => window.location.reload()}>Reload Shopify hub</button></section>;
  if (!canManage) return <section className="nx-surface space-y-2 p-5"><h2 className="font-semibold text-[var(--nx-text)]">Shopify management is unavailable</h2><p role="status" className="text-sm text-[var(--nx-muted)]">This workspace needs Integrations access and permission to manage integrations.</p></section>;

  return <div className="space-y-6">
    <section aria-labelledby="shopify-store-heading" className="nx-surface space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 id="shopify-store-heading" className="text-lg font-semibold text-[var(--nx-text)]">Your store connection</h2><p className="mt-1 text-sm text-[var(--nx-muted)]">Select a saved store to review its setup. Each store has its own webhook destination.</p></div>
        <button type="button" onClick={() => void loadStores()} disabled={!stores && !error} className={button}>Refresh stores</button>
      </div>
      {error && <div role="alert" className="space-y-3 rounded-xl border border-red-500 p-3 text-sm text-[var(--nx-text)]"><p>{error}</p><button type="button" className={button} onClick={() => void loadStores()}>Retry loading stores</button></div>}
      {!stores && !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading your Shopify connections…</p>}
      {oauthReady === false && <p role="status" className="rounded-xl border border-amber-500 p-3 text-sm text-[var(--nx-text)]">Shopify OAuth is not configured by the platform operator. An existing store still needs its own readiness check; new connections require platform setup.</p>}
      {oauthError && <p role="status" className="text-sm text-[var(--nx-muted)]">Platform connection readiness could not be checked. Refresh stores to try again.</p>}
      {stores?.length === 0 && <div className="rounded-xl border border-dashed border-[var(--nx-border-strong)] p-5"><h3 className="font-semibold text-[var(--nx-text)]">Connect your first Shopify store</h3><p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">Connect using your store’s myshopify.com domain, then approve access in Shopify. Return here to check and set up supported webhooks.</p><Link href="/integrations#shopify" className={`${button} nx-workspace-button-primary mt-4`}>Connect in Integrations <ArrowUpRight size={14} aria-hidden="true" /></Link></div>}
      {stores && stores.length > 0 && <>
        <label className="grid gap-1.5 text-sm font-medium text-[var(--nx-text)] sm:max-w-xl">Shopify store
          <select value={selectedId} onChange={event => setSelectedId(event.target.value)} className="nx-workspace-field min-h-11 w-full">{stores.map(store => <option key={store.id} value={store.id}>{store.externalAccountLabel || store.label} · {store.status.toLowerCase()}</option>)}</select>
        </label>
        {selected && <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4">
          <div className="min-w-0"><h3 className="break-words font-semibold text-[var(--nx-text)]">{selected.label}</h3><p className="mt-1 break-words text-sm text-[var(--nx-muted)]">{selected.externalAccountLabel || "Store domain will be checked with the connector."}</p><p className="mt-1 text-xs text-[var(--nx-muted)]">{selected.status === "CONNECTED" ? "Connection saved · check event readiness below" : selected.status === "DISABLED" ? "Connection disabled · setup and imports are unavailable" : "Connection needs attention"}</p>{selected.error && <p role="alert" className="mt-2 text-sm text-[var(--nx-text)]">{selected.error}</p>}</div>
          <Link href="/integrations#shopify" className={button}>Manage connection</Link>
        </div>}
      </>}
    </section>
    {selected && <>
      <ShopifyWebhookSetup key={`webhooks:${selected.id}`} integrationId={selected.id} connected={selected.status === "CONNECTED"} onSessionChanged={invalidateSession} />
      {canCommerce ? <ShopifyCatalogImport key={`catalog:${selected.id}`} integrationId={selected.id} connected={selected.status === "CONNECTED"} onSessionChanged={invalidateSession} /> : <p role="status" className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-sm text-[var(--nx-muted)]">Product import requires Commerce access.</p>}
    </>}
    <ShopifyAutomationShortcuts starterKinds={starterKinds} canAutomate={canAutomate} canCommerce={canCommerce} />
  </div>;
}

export default function ShopifyHubPage() {
  const auth = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  if (auth.loading || !auth.user) return <PortalLoading label="Loading Shopify workspace…" />;
  const { user, access, features, products, signOut } = auth;
  const can = (permission: Permission) => RolePermissions[user.role].includes(permission) && (!access || access.permissions.includes(permission));
  const canManage = Boolean(user.tenantId) && features?.integrations !== false && can(Permissions.INTEGRATION_MANAGE);
  const canAutomate = features?.flows !== false && products?.chatbot_builder !== false && can(Permissions.FLOW_PUBLISH);
  const canCommerce = products?.commerce !== false && can(Permissions.COMMERCE_MANAGE);
  const starterKinds: CommerceStarter["kind"][] = canManage ? [
    ...(can(Permissions.TEMPLATE_SUBMIT) ? ["template" as const] : []),
    ...(canAutomate ? ["chatbot" as const] : []),
    ...(can(Permissions.TEAM_MANAGE) ? ["form" as const] : []),
  ] : [];
  return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    <header className="nx-surface mb-6 p-4 sm:p-6">
      <Link href="/integrations" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-[var(--ag-green-strong)]"><ArrowLeft size={15} aria-hidden="true" />All integrations</Link>
      <div className="mt-3 flex items-start gap-3"><span className="grid size-12 shrink-0 place-items-center rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"><ShoppingBag size={24} aria-hidden="true" /></span><div className="min-w-0"><h1 className="text-2xl font-bold tracking-tight text-[var(--nx-text)]">Shopify workspace</h1><p className="mt-1 max-w-3xl text-sm leading-6 text-[var(--nx-muted)]">Connect store events to your customer conversations. Check webhooks, prepare order updates and recover eligible checkouts from one place.</p></div></div>
    </header>
    <ShopifyHub key={`${user.id}:${user.tenantId}:${user.role}`} canManage={canManage} starterKinds={starterKinds} canAutomate={canAutomate} canCommerce={canCommerce} />
  </DashboardShell>;
}
