"use client";

// WhatsApp Commerce — manage product catalogs and the products you can send in
// chat. Meta catalog connect/sync + orders + checkout land in following slices.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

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
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [catalogs, setCatalogs] = useState<Catalog[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [catalogName, setCatalogName] = useState("");

  // new-product form
  const [sku, setSku] = useState("");
  const [title, setTitle] = useState("");
  const [priceMajor, setPriceMajor] = useState("");
  const [busy, setBusy] = useState(false);
  const [metaCatalogId, setMetaCatalogId] = useState("");
  const [syncing, setSyncing] = useState(false);

  async function loadCatalogs() {
    try {
      setErr(null);
      const cats = await api.get<Catalog[]>("/api/v1/commerce/catalogs");
      setCatalogs(cats);
      if (!selected && cats.length) setSelected(cats[0].id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load catalogs.");
    }
  }
  useEffect(() => {
    if (user) void loadCatalogs();
  }, [user]);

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
    if (!selected || !metaCatalogId.trim()) return;
    try {
      await api.post(`/api/v1/commerce/catalogs/${selected}/connect-meta`, {
        metaCatalogId: metaCatalogId.trim(),
      });
      setMetaCatalogId("");
      await loadCatalogs();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to connect Meta catalog.");
    }
  }

  async function syncMeta() {
    if (!selected) return;
    setSyncing(true);
    setErr(null);
    try {
      const r = await api.post<{ synced: number }>(`/api/v1/commerce/catalogs/${selected}/sync`, {});
      if (selected) await loadProducts(selected);
      await loadCatalogs();
      alert(`Synced ${r.synced} product(s) from Meta.`);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Commerce</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Build product catalogs to send in WhatsApp chats, and track orders.
          </p>
        </div>
        <Link
          href="/commerce/orders"
          className="shrink-0 rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Orders →
        </Link>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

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
                  onClick={() => setSelected(c.id)}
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

              <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 p-2">
                <span className="text-xs font-medium text-slate-500">Meta catalog</span>
                <input
                  value={metaCatalogId}
                  onChange={(e) => setMetaCatalogId(e.target.value)}
                  placeholder="Meta catalog ID"
                  className="w-44 rounded-md border border-slate-300 px-2 py-1 text-sm"
                />
                <button
                  onClick={connectMeta}
                  className="rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-white"
                >
                  Connect
                </button>
                <button
                  onClick={syncMeta}
                  disabled={syncing}
                  className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {syncing ? "Syncing…" : "Sync from Meta"}
                </button>
                <span className="text-xs text-slate-400">(needs a connected Meta account)</span>
              </div>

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
            <div className="rounded-lg border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
              Create or select a catalog to manage products.
            </div>
          )}
        </section>
      </div>
    </DashboardShell>
  );
}
