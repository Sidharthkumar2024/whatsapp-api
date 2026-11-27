"use client";

// WhatsApp Commerce — manage catalogs and the products you can send in chat.

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Link2, Trash2 } from "lucide-react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, uploadCatalogImage } from "../../src/lib/api";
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
  description: string | null;
  imageUrl: string | null;
  title: string;
  price: number;
  currency: string;
  availability: string;
}

const money = (minor: number, currency: string) => `${(minor / 100).toFixed(2)} ${currency}`;
const field = "nx-workspace-field min-h-11 w-full";
const button = "nx-workspace-button min-h-11 px-4";
const label = "grid min-w-0 gap-1.5 text-sm font-medium text-[var(--nx-text)]";

export default function CommercePage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [catalogs, setCatalogs] = useState<Catalog[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [productList, setProductList] = useState<{ catalogId: string; rows: Product[] | null } | null>(null);
  const productRequest = useRef<AbortController | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [catalogName, setCatalogName] = useState("");

  const [editingProduct, setEditingProduct] = useState<string | null>(null);

  // product form
  const [sku, setSku] = useState("");
  const [title, setTitle] = useState("");
  const [priceMajor, setPriceMajor] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [metaCatalogId, setMetaCatalogId] = useState("");
  const [linking, setLinking] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const linkedMetaCatalogId = catalogs.find(({ id }) => id === selected)?.metaCatalogId;
  const products = productList?.catalogId === selected ? productList.rows : undefined;
  const catalogBusy = busy || linking || syncing;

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

  const loadProducts = useCallback(async (catalogId: string) => {
    productRequest.current?.abort();
    const request = new AbortController();
    productRequest.current = request;
    const { signal } = request;
    setProductList(null);
    try {
      const rows = await api.get<Product[]>(`/api/v1/commerce/catalogs/${catalogId}/products`, { signal });
      if (!signal.aborted) setProductList({ catalogId, rows });
    } catch {
      if (!signal.aborted) setProductList({ catalogId, rows: null });
    }
  }, []);
  useEffect(() => {
    resetProductForm();
    if (!selected) return;
    void loadProducts(selected);
    return () => productRequest.current?.abort();
  }, [loadProducts, selected]);

  async function createCatalog() {
    if (!catalogName.trim() || catalogBusy) return;
    setBusy(true);
    setErr(null);
    try {
      const c = await api.post<Catalog>("/api/v1/commerce/catalogs", { name: catalogName.trim() });
      setCatalogName("");
      await loadCatalogs();
      setSelected(c.id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to create catalog.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteCatalog(id: string) {
    if (catalogBusy || !confirm("Delete this catalog and its products?")) return;
    setBusy(true);
    setErr(null);
    try {
      await api.delete(`/api/v1/commerce/catalogs/${id}`);
      if (selected === id) setSelected(null);
      await loadCatalogs();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete catalog.");
    } finally {
      setBusy(false);
    }
  }

  function resetProductForm() {
    setEditingProduct(null);
    setDescription("");
    setImageUrl(null);
    setPhoto(null);
    setSku("");
    setTitle("");
    setPriceMajor("");
  }

  function editProduct(product: Product) {
    setEditingProduct(product.id);
    setDescription(product.description ?? "");
    setImageUrl(product.imageUrl);
    setPhoto(null);
    setSku(product.retailerId);
    setTitle(product.title);
    setPriceMajor((product.price / 100).toFixed(2));
    setErr(null);
    document.getElementById("catalog-product-title")?.focus();
  }

  async function saveProduct() {
    if (!selected || catalogBusy) return;
    const major = Number(priceMajor);
    if (!sku.trim() || !title.trim() || !priceMajor.trim() || !Number.isFinite(major) || major < 0) {
      setErr("Enter a SKU, title and a valid price.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const uploadedUrl = photo ? (await uploadCatalogImage(photo)).url : imageUrl;
      const product = { description: description.trim() || null, imageUrl: uploadedUrl, retailerId: sku.trim(), title: title.trim(), price: Math.round(major * 100) };
      if (editingProduct) {
        await api.patch(`/api/v1/commerce/products/${editingProduct}`, product);
      } else {
        await api.post(`/api/v1/commerce/catalogs/${selected}/products`, product);
      }
      resetProductForm();
      await loadProducts(selected);
      await loadCatalogs();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save product.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteProduct(id: string) {
    if (catalogBusy) return;
    setBusy(true);
    setErr(null);
    try {
      await api.delete(`/api/v1/commerce/products/${id}`);
      if (editingProduct === id) resetProductForm();
      if (selected) await loadProducts(selected);
      await loadCatalogs();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete product.");
    } finally {
      setBusy(false);
    }
  }

  async function connectMeta() {
    if (!selected || !metaCatalogId.trim() || catalogBusy) return;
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
    if (!selected || !linkedMetaCatalogId || catalogBusy) return;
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

  if (loading || !user) return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Meta Catalog</h1>
        <p className="max-w-2xl text-sm text-[var(--nx-muted)]">Manage the products customers can browse and order in WhatsApp.</p>
      </header>

      <CommerceTabs current="catalog" />

      {err && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">{err}</div>
      )}
      {notice && <p role="status" className="mb-4 text-sm text-[var(--ag-green-strong)]">{notice}</p>}

      <CatalogPreferences />

      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(15rem,18rem)_minmax(0,1fr)]">
        <section aria-labelledby="catalogs-heading" className="nx-surface min-w-0 border-[var(--nx-border)] p-4 sm:p-5">
          <h2 id="catalogs-heading" className="mb-4 text-lg font-semibold text-[var(--nx-text)]">Catalogs</h2>
          <form className="mb-4 flex min-w-0 items-end gap-2" onSubmit={(event) => { event.preventDefault(); void createCatalog(); }}>
            <label className={`${label} flex-1`}>
              Catalog name
              <input value={catalogName} onChange={(e) => setCatalogName(e.target.value)} placeholder="New catalog name" className={field} disabled={catalogBusy} />
            </label>
            <button
              type="submit"
              disabled={!catalogName.trim() || catalogBusy}
              className={`${button} nx-workspace-button-primary`}
            >
              Add
            </button>
          </form>
          <ul aria-label="Saved catalogs" className="space-y-2">
            {catalogs.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={catalogBusy}
                  aria-pressed={selected === c.id}
                  onClick={() => {
                    setSelected(c.id);
                    setMetaCatalogId("");
                    setNotice(null);
                  }}
                  className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm font-medium ${
                    selected === c.id ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--nx-text)]" : "border-[var(--nx-border)] text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]"
                  }`}
                >
                  <span className="min-w-0 break-words">{c.name}</span>
                  <span className="shrink-0 text-xs tabular-nums text-[var(--nx-muted)]">{c.productCount}</span>
                </button>
              </li>
            ))}
            {catalogs.length === 0 && (
              <li className="rounded-lg border border-dashed border-[var(--nx-border)] p-4 text-center text-sm text-[var(--nx-muted)]">
                No catalogs yet.
              </li>
            )}
          </ul>
        </section>

        <section className="min-w-0" aria-labelledby={selected ? "products-heading" : undefined}>
          {selected ? (
            <>
              <div className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-3">
                <h2 id="products-heading" className="text-lg font-semibold text-[var(--nx-text)]">Products</h2>
                <button
                  type="button"
                  onClick={() => deleteCatalog(selected)}
                  disabled={catalogBusy}
                  className={`${button} nx-action-danger`}
                >
                  <Trash2 size={15} aria-hidden="true" /> Delete catalog
                </button>
              </div>

              <section aria-labelledby="meta-catalog-connection" className="mb-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
                <h3 id="meta-catalog-connection" className="text-sm font-semibold text-[var(--nx-text)]">Import products from Meta</h3>
                <p className="mt-1 text-sm text-[var(--nx-muted)]">Link the catalog to your WhatsApp Business Account in Commerce Manager, then save its catalog ID here. Product sync uses the Meta account connected under Meta Ads.</p>
                {linkedMetaCatalogId && <p className="mt-2 break-words text-sm text-[var(--nx-text)]">Saved catalog ID <span className="font-mono">{linkedMetaCatalogId}</span></p>}
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className={`${label} w-full sm:w-48`}>
                    Meta catalog ID
                    <input value={metaCatalogId} onChange={(e) => setMetaCatalogId(e.target.value)} placeholder="Meta catalog ID" disabled={catalogBusy} className={field} />
                  </label>
                  <button type="button" onClick={connectMeta} disabled={catalogBusy || !metaCatalogId.trim()} className={button}>
                    {linking ? "Saving…" : "Save catalog ID"}
                  </button>
                  <button type="button" onClick={syncMeta} disabled={catalogBusy || !linkedMetaCatalogId} className={`${button} nx-workspace-button-primary`}>
                    {syncing ? "Syncing…" : "Sync from Meta"}
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium text-[var(--ag-green-strong)]">
                  <a href="https://business.facebook.com/commerce" target="_blank" rel="noreferrer" className={button}><ArrowUpRight size={15} aria-hidden="true" /> Open Commerce Manager</a>
                  <Link href="/meta-ads" className={button}><Link2 size={15} aria-hidden="true" /> Manage Meta account connection</Link>
                </div>
              </section>

              <form aria-labelledby="product-form-heading" className="nx-surface mb-4 grid min-w-0 gap-4 border-[var(--nx-border)] p-4 sm:p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]" onSubmit={(event) => { event.preventDefault(); void saveProduct(); }}>
                <h3 id="product-form-heading" className="font-semibold text-[var(--nx-text)] md:col-span-3">{editingProduct ? "Edit product" : "New product"}</h3>
                <label className={label}>
                  SKU
                  <input value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU" required disabled={catalogBusy} className={field} />
                </label>
                <label className={label}>
                  Product title
                  <input id="catalog-product-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Product title" required disabled={catalogBusy} className={field} />
                </label>
                <label className={label}>
                  Price
                  <input value={priceMajor} onChange={(e) => setPriceMajor(e.target.value)} placeholder="Price" type="number" inputMode="decimal" min={0} step="0.01" required disabled={catalogBusy} className={field} />
                </label>
                <label className={`${label} md:col-span-3`}>Description
                  <textarea className="nx-workspace-field min-h-20 w-full py-2" value={description} maxLength={2000} onChange={(event) => setDescription(event.target.value)} disabled={catalogBusy} />
                </label>
                <div className="flex min-w-0 flex-wrap items-center gap-3 md:col-span-3">
                  {imageUrl && <img src={imageUrl} alt="Current product photo" className="size-16 rounded-lg object-cover" />}
                  <label className={`${button} cursor-pointer focus-within:outline focus-within:outline-2`}>
                    {imageUrl || photo ? "Replace photo" : "Upload photo"}
                    <input type="file" className="sr-only" accept="image/jpeg,image/png" disabled={catalogBusy} onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) setPhoto(file);
                      event.target.value = "";
                    }} />
                  </label>
                  {photo && <span className="min-w-0 break-words text-sm text-[var(--nx-muted)]">{photo.name}</span>}
                  {(imageUrl || photo) && <button type="button" disabled={catalogBusy} className={`${button} nx-action-danger`} onClick={() => { setPhoto(null); setImageUrl(null); }}>Remove photo</button>}
                </div>
                <div className="flex flex-wrap gap-3 md:col-span-3 md:justify-end">
                  {editingProduct && <button type="button" disabled={catalogBusy} onClick={resetProductForm} className={button}>Cancel edit</button>}
                  <button type="submit" disabled={catalogBusy || products === undefined} className={`${button} nx-workspace-button-primary`}>
                    {editingProduct ? "Save product" : "Add product"}
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                {products?.map((p) => (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:p-5"
                  >
                    <div className="min-w-0">
                      <p className="break-words text-base font-semibold text-[var(--nx-text)]">{p.title}</p>
                      <p className="mt-1 break-words text-sm text-[var(--nx-muted)]">
                        {p.retailerId} · {money(p.price, p.currency)} · {p.availability.toLowerCase()}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={catalogBusy} onClick={() => editProduct(p)} className={button}>Edit</button>
                      <button type="button" disabled={catalogBusy} onClick={() => deleteProduct(p.id)} className={`${button} nx-action-danger`}>
                        <Trash2 size={16} aria-hidden="true" /> Delete
                      </button>
                    </div>
                  </div>
                ))}
                {products === undefined && <p role="status" className="p-4 text-sm text-[var(--nx-muted)]">Loading products…</p>}
                {products === null && (
                  <div className="nx-surface flex flex-wrap items-center justify-between gap-3 border-[var(--nx-border)] p-4 text-sm text-[var(--nx-text)]">
                    <p role="alert">Unable to load products.</p>
                    <button type="button" disabled={catalogBusy} onClick={() => void loadProducts(selected)} className={button}>Retry</button>
                  </div>
                )}
                {products?.length === 0 && (
                  <div className="rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 text-center text-sm text-[var(--nx-muted)]">
                    No products in this catalog yet.
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 text-center text-sm text-[var(--nx-muted)]">
              <p>Create or select a catalog to add products or import them from Meta.</p>
              <a href="https://business.facebook.com/commerce" target="_blank" rel="noreferrer" className={`mt-3 ${button}`}><ArrowUpRight size={15} aria-hidden="true" /> Open Commerce Manager</a>
            </div>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}
