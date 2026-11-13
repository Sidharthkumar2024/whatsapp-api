"use client";

// WhatsApp Commerce — manage catalogs and the products you can send in chat.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { CatalogPreferences } from "./CatalogPreferences";
import { CommerceTabs } from "./CommerceTabs";

interface Catalog {
  id: string;
  name: string;
  metaCatalogId: string | null;
  status: string;
  productCount: number;
}

interface Product {
  id: string;
  retailerId: string;
  title: string;
  price: number;
  currency: string;
  availability: string;
}

const money = (minor: number, currency: string) => `${(minor / 100).toFixed(2)} ${currency}`;

export default function CommercePage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [catalogs, setCatalogs] = useState<Catalog[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [catalogName, setCatalogName] = useState("");

  // new-product form
  const [sku, setSku] = useState("");
  const [title, setTitle] = useState("");
  const [priceMajor, setPriceMajor] = useState("");
  const [busy, setBusy] = useState(false);
  const [metaCatalogId, setMetaCatalogId] = useState("");
  const [linking, setLinking] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const linkedMetaCatalogId = catalogs.find(({ id }) => id === selected)?.metaCatalogId;

  const loadCatalogs = useCallback(async () => {
    try {
      setErr(null);
      const cats = await api.get<Catalog[]>("/api/v1/commerce/catalogs");
      setCatalogs(cats);
      setSelected((previous) => cats.some(({ id }) => id === previous) ? previous : cats[0]?.id ?? null);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load catalogs.");
    }
  }, []);
  useEffect(() => {
    if (user) void loadCatalogs();
  }, [user, loadCatalogs]);

  async function loadProducts(catalogId: string) {
    try {
      setProducts(await api.get<Product[]>(`/api/v1/commerce/catalogs/${catalogId}/products`));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load products.");
    }
  }
  useEffect(() => {
    if (selected) void loadProducts(selected);
    else setProducts([]);
  }, [selected]);

  async function createCatalog() {
    if (!catalogName.trim()) return;
    try {
      const c = await api.post<Catalog>("/api/v1/commerce/catalogs", { name: catalogName.trim() });
      setCatalogName("");
      await loadCatalogs();
      setSelected(c.id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create catalog.");
    }
  }

  async function deleteCatalog(id: string) {
    if (!confirm("Delete this catalog and its products?")) return;
    try {
      await api.delete(`/api/v1/commerce/catalogs/${id}`);
      if (selected === id) setSelected(null);
      await loadCatalogs();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete catalog.");
    }
  }

  async function addProduct() {
    if (!selected) return;
    const major = Number(priceMajor);
    if (!sku.trim() || !title.trim() || !Number.isFinite(major) || major < 0) {
      setErr("Enter a SKU, title and a valid price.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.post(`/api/v1/commerce/catalogs/${selected}/products`, {
        retailerId: sku.trim(),
        title: title.trim(),
        price: Math.round(major * 100),
      });
      setSku("");
      setTitle("");
      setPriceMajor("");
      await loadProducts(selected);
      await loadCatalogs();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to add product.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteProduct(id: string) {
    try {
      await api.delete(`/api/v1/commerce/products/${id}`);
      if (selected) await loadProducts(selected);
      await loadCatalogs();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete product.");
    }
  }

  async function connectMeta() {
    if (!selected || !metaCatalogId.trim() || linking) return;
    setLinking(true);
    setErr(null);
    setNotice(null);
    try {
      await api.post(`/api/v1/commerce/catalogs/${selected}/connect-meta`, {
        metaCatalogId: metaCatalogId.trim(),
      });
      setMetaCatalogId("");
      await loadCatalogs();
      setNotice("Meta catalog ID saved.");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the Meta catalog ID.");
    } finally {
      setLinking(false);
    }
  }

  async function syncMeta() {
    if (!selected || !linkedMetaCatalogId || syncing || linking) return;
    setSyncing(true);
    setErr(null);
    setNotice(null);
    try {
      const r = await api.post<{ synced: number }>(`/api/v1/commerce/catalogs/${selected}/sync`, {});
      if (selected) await loadProducts(selected);
      await loadCatalogs();
      setNotice(`Synced ${r.synced} product(s) from Meta.`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Meta Catalog</h1>
        <p className="max-w-2xl text-sm text-[var(--nx-muted)]">Manage the products customers can browse and order in WhatsApp.</p>
      </header>

      <CommerceTabs current="catalog" />

      {err && (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}
      {notice && <p role="status" className="mb-4 text-sm text-[var(--ag-green-strong)]">{notice}</p>}

      <CatalogPreferences />

      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        {/* Catalogs */}
        <aside>
          <div className="mb-2 flex gap-2">
            <input
              value={catalogName}
              onChange={(e) => setCatalogName(e.target.value)}
              placeholder="New catalog name"
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              onClick={createCatalog}
              className="shrink-0 rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Add
            </button>
          </div>
          <ul className="space-y-1">
            {catalogs.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={linking || syncing}
                  onClick={() => {
                    setSelected(c.id);
                    setMetaCatalogId("");
                    setNotice(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm ${
                    selected === c.id ? "bg-emerald-50 text-emerald-800" : "hover:bg-slate-50 text-slate-700"
                  }`}
                >
                  <span>{c.name}</span>
                  <span className="text-xs text-slate-400">{c.productCount}</span>
                </button>
              </li>
            ))}
            {catalogs.length === 0 && (
              <li className="rounded-md border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
                No catalogs yet.
              </li>
            )}
          </ul>
        </aside>

        {/* Products */}
        <section>
          {selected ? (
            <>
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Products</h2>
                <button
                  onClick={() => deleteCatalog(selected)}
                  className="text-xs text-red-600 hover:underline"
                >
                  Delete catalog
                </button>
              </div>

              <section aria-labelledby="meta-catalog-connection" className="mb-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
                <h3 id="meta-catalog-connection" className="text-sm font-semibold text-[var(--nx-text)]">Import products from Meta</h3>
                <p className="mt-1 text-sm text-[var(--nx-muted)]">Link the catalog to your WhatsApp Business Account in Commerce Manager, then save its catalog ID here. Product sync uses the Meta account connected under Meta Ads.</p>
                {linkedMetaCatalogId && <p className="mt-2 text-sm text-[var(--nx-text)]">Saved catalog ID <span className="font-mono">{linkedMetaCatalogId}</span></p>}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    aria-label="Meta catalog ID"
                    value={metaCatalogId}
                    onChange={(e) => setMetaCatalogId(e.target.value)}
                    placeholder="Meta catalog ID"
                    className="nx-workspace-field w-44 max-w-full"
                  />
                  <button type="button" onClick={connectMeta} disabled={linking || syncing || !metaCatalogId.trim()} className="nx-workspace-button">
                    {linking ? "Saving…" : "Save catalog ID"}
                  </button>
                  <button type="button" onClick={syncMeta} disabled={linking || syncing || !linkedMetaCatalogId} className="nx-workspace-button nx-workspace-button-primary">
                    {syncing ? "Syncing…" : "Sync from Meta"}
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium text-[var(--ag-green-strong)]">
                  <a href="https://business.facebook.com/commerce" target="_blank" rel="noreferrer" className="underline">Open Commerce Manager</a>
                  <Link href="/meta-ads" className="underline">Manage Meta account connection</Link>
                </div>
              </section>

              <div className="mb-4 grid gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_2fr_1fr_auto]">
                <input
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="SKU"
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Product title"
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={priceMajor}
                  onChange={(e) => setPriceMajor(e.target.value)}
                  placeholder="Price"
                  inputMode="decimal"
                  className="rounded-md border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  onClick={addProduct}
                  disabled={busy}
                  className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  Add
                </button>
              </div>

              <div className="space-y-2">
                {products.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900">{p.title}</p>
                      <p className="text-xs text-slate-400">
                        {p.retailerId} · {money(p.price, p.currency)} · {p.availability.toLowerCase()}
                      </p>
                    </div>
                    <button
                      onClick={() => deleteProduct(p.id)}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                ))}
                {products.length === 0 && (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-white p-6 text-center text-sm text-slate-400">
                    No products in this catalog yet.
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 text-center text-sm text-[var(--nx-muted)]">
              <p>Create or select a catalog to add products or import them from Meta.</p>
              <a href="https://business.facebook.com/commerce" target="_blank" rel="noreferrer" className="mt-3 inline-block font-medium text-[var(--ag-green-strong)] underline">Open Commerce Manager</a>
            </div>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}
