"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiClientError, browserSessionIsCurrent, captureBrowserSession } from "../../../src/lib/api";

interface ImportReadiness {
  canImport: boolean;
  reconnectRequired: boolean;
  reasons: string[];
  catalogs: Array<{ id: string; name: string }>;
  limits: { variantsPerPage: number };
  shopDomain: string | null;
}
interface ImportResult {
  imported: number; updated: number; unchanged: number; skipped: number; conflicts: number;
  hasMore: boolean; nextCursor: string | null;
}

const button = "nx-workspace-button min-h-11 px-4";

export function ShopifyCatalogImport({ integrationId, connected, onSessionChanged }: {
  integrationId: string; connected: boolean; onSessionChanged: () => void;
}) {
  const [readiness, setReadiness] = useState<ImportReadiness | null>(null);
  const [loading, setLoading] = useState(true);
  const [catalogId, setCatalogId] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController | null>(null);
  const writePending = useRef(false);
  const path = `/api/v1/shopify-commerce/${encodeURIComponent(integrationId)}/catalog-import`;

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const session = captureBrowserSession();
    setLoading(true); setError(null); setReadiness(null); setResult(null); setCatalogId("");
    try {
      const value = await api.get<ImportReadiness>(path, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!browserSessionIsCurrent(session)) return onSessionChanged();
      setReadiness(value);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (!browserSessionIsCurrent(session)) return onSessionChanged();
      setError(cause instanceof ApiClientError ? cause.message : "Product import readiness could not load.");
    } finally {
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setLoading(false);
    }
  }, [path, onSessionChanged]);

  useEffect(() => {
    if (connected) void load();
    else setLoading(false);
    return () => request.current?.abort();
  }, [connected, load]);

  function chooseCatalog(id: string) {
    request.current?.abort();
    request.current = null;
    writePending.current = false;
    setPending(false); setCatalogId(id); setResult(null); setError(null);
  }

  async function importPage(after?: string) {
    if (!connected || !readiness?.canImport || !readiness.catalogs.some(({ id }) => id === catalogId) || writePending.current) return;
    writePending.current = true;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const session = captureBrowserSession();
    setPending(true); setError(null);
    try {
      const value = await api.post<ImportResult>(path, { catalogId, ...(after ? { after } : {}) }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!browserSessionIsCurrent(session)) return onSessionChanged();
      setResult(value);
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (!browserSessionIsCurrent(session)) return onSessionChanged();
      setError(cause instanceof ApiClientError ? cause.message : "This product page could not be imported. Try again.");
    } finally {
      if (request.current === controller) writePending.current = false;
      if (!controller.signal.aborted && browserSessionIsCurrent(session)) setPending(false);
    }
  }

  return (
    <section aria-labelledby="shopify-product-import-heading" className="nx-surface space-y-4 p-4 sm:p-5" aria-busy={loading || pending}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 id="shopify-product-import-heading" className="text-lg font-semibold text-[var(--nx-text)]">Import your Shopify products</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--nx-muted)]">Copy a bounded page of store variants into a selected Nexa Flow catalog. This does not publish to Meta, change Shopify products or send messages.</p>
        </div>
        {connected && <button type="button" onClick={() => void load()} disabled={loading || pending} className={button}>Refresh import readiness</button>}
      </div>
      {!connected ? <p role="status" className="text-sm text-[var(--nx-muted)]">Product import is unavailable while this store connection is disabled or needs attention.</p> : loading ? <p role="status" className="text-sm text-[var(--nx-muted)]">Checking product import access…</p> : null}
      {error && <div role="alert" className="rounded-xl border border-red-500 p-3 text-sm text-[var(--nx-text)]"><p>{error}</p>{!readiness && <button type="button" onClick={() => void load()} className={`${button} mt-3`}>Retry import readiness</button>}</div>}
      {connected && readiness && <>
        {!readiness.canImport && <p role="status" className="text-sm text-[var(--nx-muted)]">Product import is not available for this connection.</p>}
        {readiness.reasons.length > 0 && <ul className="list-disc space-y-1 ps-5 text-sm text-[var(--nx-muted)]">{readiness.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>}
        {readiness.reconnectRequired && <Link href="/integrations#shopify" className={button}>Reconnect in Integrations</Link>}
        {!readiness.catalogs.length && <div className="flex flex-wrap items-center gap-3"><p className="text-sm text-[var(--nx-muted)]">Create a destination catalog before importing products.</p><Link href="/commerce" className={button}>Manage catalogs</Link></div>}
        {readiness.canImport && readiness.catalogs.length > 0 && <div className="flex flex-wrap items-end gap-3">
          <label className="grid min-w-0 flex-1 gap-1.5 text-sm font-medium text-[var(--nx-text)] sm:max-w-md">Destination catalog
            <select value={catalogId} onChange={event => chooseCatalog(event.target.value)} className="nx-workspace-field min-h-11 w-full">
              <option value="">Choose a catalog</option>
              {readiness.catalogs.map(catalog => <option key={catalog.id} value={catalog.id}>{catalog.name}</option>)}
            </select>
          </label>
          <button type="button" onClick={() => void importPage()} disabled={!catalogId || pending} className={`${button} nx-workspace-button-primary`}>{pending ? "Importing…" : result ? "Import first page again" : "Import product page"}</button>
          <p className="w-full text-xs text-[var(--nx-muted)]">Up to {readiness.limits.variantsPerPage} variants per page. Importing again updates matching imported variants and preserves unrelated products.</p>
        </div>}
        {result && <div role="status" className="space-y-3 rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] p-3 text-sm text-[var(--nx-text)]">
          <p>{result.imported} imported · {result.updated} updated · {result.unchanged} unchanged · {result.skipped} skipped · {result.conflicts} conflicts</p>
          <p className="text-[var(--nx-muted)]">These counts describe this page of variants. Review the destination catalog before publishing products elsewhere.</p>
          {result.hasMore && result.nextCursor ? <button type="button" className={button} disabled={pending} onClick={() => void importPage(result.nextCursor!)}>Import next page</button> : <p>No further page was returned.</p>}
          <Link href="/commerce" className={button}>Review catalog</Link>
        </div>}
      </>}
    </section>
  );
}
