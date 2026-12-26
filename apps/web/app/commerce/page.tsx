"use client";

// WhatsApp Commerce — manage catalogs and the products you can send in chat.

import { useCallback, useEffect, useRef, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { ArrowUpRight, Link2, Trash2 } from "lucide-react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, uploadCatalogImage } from "../../src/lib/api";
import { platformActorUiKey } from "../../src/lib/platformNavigation";
import { CatalogProductViews, type CatalogProduct } from "./CatalogProductViews";
import { CatalogPreferences } from "./CatalogPreferences";
import { CommerceTabs } from "./CommerceTabs";
import { reportConnected } from "../../src/lib/saveSignal";

interface Catalog {
  id: string;
  name: string;
  metaCatalogId: string | null;
  status: string;
  productCount: number;
}

const field = "nx-workspace-field min-h-11 w-full";
const button = "nx-workspace-button min-h-10 px-4";
const label = "grid min-w-0 gap-1.5 text-sm font-medium text-[var(--nx-text)]";

export default function CommercePage() {
  const auth = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  if (auth.loading || !auth.user) return <PortalLoading />;
  const { user, features, products, access, signOut } = auth;
  const canManage = RolePermissions[user.role].includes(Permissions.COMMERCE_MANAGE) && (!access || access.permissions.includes(Permissions.COMMERCE_MANAGE));
  if (products?.commerce === false || features?.commerce === false || !canManage) return <DashboardShell user={user} features={features} products={products} signOut={signOut}>
    <h1 className="mb-4 text-2xl font-semibold text-[var(--nx-text)]">Meta Catalog</h1>
    <section className="nx-surface p-5"><h2 className="font-semibold text-[var(--nx-text)]">Catalog access is unavailable</h2><p role="status" className="mt-2 text-sm text-[var(--nx-muted)]">Catalog requires Commerce access and permission to manage commerce. Ask your administrator to review this workspace&apos;s access.</p></section>
  </DashboardShell>;
  return <CatalogWorkspace key={platformActorUiKey(user, access?.permissions)} user={user} features={features} products={products} signOut={signOut} />;
}

function CatalogWorkspace({ user, features, products: productAccess, signOut }: Pick<ReturnType<typeof useAuth>, "features" | "products" | "signOut"> & { user: NonNullable<ReturnType<typeof useAuth>["user"]> }) {
  const [catalogs, setCatalogs] = useState<Catalog[]>([]);
  const [catalogsLoading, setCatalogsLoading] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [productList, setProductList] = useState<{ catalogId: string; rows: CatalogProduct[] | null } | null>(null);
  const productRequest = useRef<AbortController | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [catalogName, setCatalogName] = useState("");
  const [catalogView, setCatalogView] = useState<"products" | "settings">("products");
  const [editorOpen, setEditorOpen] = useState(false);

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
  const [sending, setSending] = useState(false);
  const [metaCatalogs, setMetaCatalogs] = useState<Array<{ id: string; name: string }> | null>(null);
  const [metaCatalogsError, setMetaCatalogsError] = useState<string | null>(null);
  const linkedMetaCatalogId = catalogs.find(({ id }) => id === selected)?.metaCatalogId;
  const products = productList?.catalogId === selected ? productList.rows : undefined;
  const catalogBusy = busy || linking || syncing || sending;

  const loadCatalogs = useCallback(async () => {
    setCatalogsLoading(true);
    try {
      setErr(null);
      const cats = await api.get<Catalog[]>("/api/v1/commerce/catalogs");
      setCatalogs(cats);
      setSelected((previous) => cats.some(({ id }) => id === previous) ? previous : cats[0]?.id ?? null);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load catalogs.");
    } finally {
      setCatalogsLoading(false);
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
      const rows = await api.get<CatalogProduct[]>(`/api/v1/commerce/catalogs/${catalogId}/products`, { signal });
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
    setEditorOpen(false);
    setEditingProduct(null);
    setDescription("");
    setImageUrl(null);
    setPhoto(null);
    setSku("");
    setTitle("");
    setPriceMajor("");
  }

  function editProduct(product: CatalogProduct) {
    setEditorOpen(true);
    setEditingProduct(product.id);
    setDescription(product.description ?? "");
    setImageUrl(product.imageUrl);
    setPhoto(null);
    setSku(product.retailerId);
    setTitle(product.title);
    setPriceMajor((product.price / 100).toFixed(2));
    setErr(null);
  }

  useEffect(() => {
    if (editorOpen) document.getElementById("catalog-product-title")?.focus();
  }, [editorOpen, editingProduct]);

  async function saveProduct() {
    if (!selected || catalogBusy || products == null) return;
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

  const loadMetaCatalogs = useCallback(async () => {
    setMetaCatalogs(null); setMetaCatalogsError(null);
    try { setMetaCatalogs(await api.get<Array<{ id: string; name: string }>>("/api/v1/commerce/meta-catalogs")); }
    catch (e) { setMetaCatalogsError(e instanceof ApiClientError ? e.message : "Unable to load your Meta catalogs."); }
  }, []);
  useEffect(() => { if (catalogView === "settings") void loadMetaCatalogs(); }, [catalogView, loadMetaCatalogs]);

  async function sendToMeta() {
    if (!selected || !linkedMetaCatalogId || catalogBusy) return;
    setSending(true); setErr(null); setNotice(null);
    try {
      const r = await api.post<{ sent: number; missingPhoto: number; rejected: Array<{ sku: string; reason: string }> }>(`/api/v1/commerce/catalogs/${selected}/send-to-meta`, {});
      setNotice([`Sent ${r.sent} product(s) to Meta. Meta checks them before customers can see them.`,
        r.missingPhoto ? `${r.missingPhoto} need a photo first.` : "",
        r.rejected.length ? `Not accepted: ${r.rejected.slice(0, 5).map((row) => `${row.sku} (${row.reason})`).join(", ")}.` : ""].filter(Boolean).join(" "));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to send products to Meta.");
    } finally {
      setSending(false);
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
      setNotice("Meta catalog connected.");
      reportConnected("Meta catalog");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to connect the Meta catalog.");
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

  return (
    <DashboardShell user={user} features={features} products={productAccess} signOut={signOut}>
      <header className="mb-4">
        <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Meta Catalog</h1>
        <p className="max-w-2xl text-sm text-[var(--nx-muted)]">Manage the products customers can browse and order in WhatsApp.</p>
      </header>

      <CommerceTabs current="catalog" />

      {err && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">{err}</div>
      )}
      {notice && <p role="status" className="mb-4 text-sm text-[var(--ag-green-strong)]">{notice}</p>}

      <div role="tablist" aria-label="Catalog views" className="mb-5 grid w-full grid-cols-2 gap-1 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-1 sm:w-fit">
        {([["products", "Catalog Products"], ["settings", "Settings & Integration"]] as const).map(([view, name]) => <button
          type="button" key={view} role="tab" id={`catalog-tab-${view}`} aria-selected={catalogView === view} aria-controls={`catalog-panel-${view}`} tabIndex={catalogView === view ? 0 : -1}
          onClick={() => setCatalogView(view)} onKeyDown={(event) => {
            if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === "Home" ? "products" : event.key === "End" ? "settings" : view === "products" ? "settings" : "products";
            setCatalogView(next); document.getElementById(`catalog-tab-${next}`)?.focus();
          }}
          className={`${button} min-w-0 justify-center px-2 text-center sm:px-4 ${catalogView === view ? "border-[var(--nx-border)] bg-[var(--nx-surface)] font-semibold text-[var(--nx-text)] shadow-sm" : "border-transparent bg-transparent text-[var(--nx-muted)]"}`}
        >{name}{view === "products" && products && <span aria-hidden="true" className="rounded-full bg-[var(--nx-surface-raised)] px-2 text-xs tabular-nums">{products.length}</span>}</button>)}
      </div>

      {catalogs.length > 0 && <label className={`${label} mb-5 w-full sm:max-w-sm`}>
        Selected catalog
        <select value={selected ?? ""} onChange={(event) => { setSelected(event.target.value); setMetaCatalogId(""); setNotice(null); }} disabled={catalogBusy} className={`${field} nx-workspace-select`}>
          {catalogs.map((catalog) => <option value={catalog.id} key={catalog.id}>{catalog.name}</option>)}
        </select>
      </label>}

      <section role="tabpanel" id="catalog-panel-products" aria-labelledby="catalog-tab-products" hidden={catalogView !== "products"} className="min-w-0">
        {selected ? <>
          <h2 id="products-heading" className="sr-only">Products</h2>
              <form id="catalog-product-form" hidden={!editorOpen} aria-labelledby="product-form-heading" className={`nx-surface mb-4 min-w-0 gap-4 border-[var(--nx-border)] p-4 sm:p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)] ${editorOpen ? "grid" : "hidden"}`} onSubmit={(event) => { event.preventDefault(); void saveProduct(); }}>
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
                  <button type="button" disabled={catalogBusy} onClick={resetProductForm} className={button}>{editingProduct ? "Cancel edit" : "Cancel"}</button>
                  <button type="submit" disabled={catalogBusy || products == null} className={`${button} nx-workspace-button-primary`}>
                    {editingProduct ? "Save product" : "Create product"}
                  </button>
                </div>
              </form>
          <CatalogProductViews products={products} busy={catalogBusy} formOpen={editorOpen} onRefresh={() => { void loadProducts(selected); void loadCatalogs(); }} onAdd={() => setEditorOpen(true)} onEdit={editProduct} onDelete={(id) => void deleteProduct(id)} onSettings={() => setCatalogView("settings")} />
        </> : catalogsLoading ? <p role="status" className="p-4 text-sm text-[var(--nx-muted)]">Loading catalogs…</p> : err ? <button type="button" className={button} onClick={() => void loadCatalogs()}>Retry catalogs</button> : <div className="rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 text-center text-sm text-[var(--nx-muted)]">
          <p>Create or select a catalog to add products or import them from Meta.</p>
          <button type="button" className={`mt-3 ${button}`} onClick={() => setCatalogView("settings")}>Set up a catalog</button>
        </div>}
      </section>

      <section role="tabpanel" id="catalog-panel-settings" aria-labelledby="catalog-tab-settings" hidden={catalogView !== "settings"} className="min-w-0">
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
            {catalogs.length === 0 && !catalogsLoading && !err && (
              <li className="rounded-lg border border-dashed border-[var(--nx-border)] p-4 text-center text-sm text-[var(--nx-muted)]">
                No catalogs yet.
              </li>
            )}
          </ul>
        </section>
          <div className="min-w-0">
            {selected ? <>
              <section aria-labelledby="meta-catalog-connection" className="mb-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
                <h3 id="meta-catalog-connection" className="text-sm font-semibold text-[var(--nx-text)]">Facebook and WhatsApp catalog</h3>
                <p className="mt-1 text-sm text-[var(--nx-muted)]">Choose the Meta catalog linked to your WhatsApp account. Then send your products there, or bring its products here.</p>
                {linkedMetaCatalogId && <p className="mt-2 break-words text-sm text-[var(--nx-text)]">Connected to {metaCatalogs?.find((row) => row.id === linkedMetaCatalogId)?.name ?? <span className="font-mono">{linkedMetaCatalogId}</span>}</p>}
                {metaCatalogsError && <p role="status" className="mt-2 text-sm text-[var(--nx-muted)]">{metaCatalogsError} <button type="button" className="underline" onClick={() => void loadMetaCatalogs()}>Try again</button></p>}
                {metaCatalogs?.length === 0 && <p role="status" className="mt-2 text-sm text-[var(--nx-muted)]">No catalog is linked to your WhatsApp account yet. Create one in Commerce Manager, link it to WhatsApp, then <button type="button" className="underline" onClick={() => void loadMetaCatalogs()}>check again</button>.</p>}
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <label className={`${label} w-full sm:w-64`}>
                    Meta catalog
                    <select value={metaCatalogId} onChange={(e) => setMetaCatalogId(e.target.value)} disabled={catalogBusy || !metaCatalogs?.length} className={`${field} nx-workspace-select`}>
                      <option value="">{metaCatalogs === null && !metaCatalogsError ? "Loading…" : "Choose a catalog"}</option>
                      {metaCatalogs?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                    </select>
                  </label>
                  <button type="button" onClick={connectMeta} disabled={catalogBusy || !metaCatalogId.trim()} className={button}>
                    {linking ? "Connecting…" : "Connect"}
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" onClick={sendToMeta} disabled={catalogBusy || !linkedMetaCatalogId} className={`${button} nx-workspace-button-primary`}>
                    {sending ? "Sending…" : "Send products to Meta"}
                  </button>
                  <button type="button" onClick={syncMeta} disabled={catalogBusy || !linkedMetaCatalogId} className={button}>
                    {syncing ? "Syncing…" : "Sync from Meta"}
                  </button>
                </div>
                <p className="mt-2 text-xs text-[var(--nx-muted)]">Deleting a product here does not remove it from Meta. Remove it in Commerce Manager too.</p>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm font-medium text-[var(--ag-green-strong)]">
                  <a href="https://business.facebook.com/commerce" target="_blank" rel="noreferrer" className={button}><ArrowUpRight size={15} aria-hidden="true" /> Open Commerce Manager</a>
                  <Link href="/meta-ads" className={button}><Link2 size={15} aria-hidden="true" /> Manage Meta account connection</Link>
                </div>
              </section>
              <div className="rounded-xl border border-[var(--nx-border)] p-4">
                <h3 className="font-semibold text-[var(--nx-text)]">Delete selected catalog</h3>
                <p className="mb-3 mt-1 text-sm text-[var(--nx-muted)]">Deleting the catalog also removes its saved products.</p>
                <button type="button" onClick={() => void deleteCatalog(selected)} disabled={catalogBusy} className={`${button} nx-action-danger`}><Trash2 size={15} aria-hidden="true" />Delete catalog</button>
              </div>
            </> : <p className="rounded-xl border border-dashed border-[var(--nx-border)] p-5 text-sm text-[var(--nx-muted)]">Create a catalog here first, then connect it to your Meta catalog.</p>}
          </div>
        </div>
      </section>
    </DashboardShell>
  );
}
