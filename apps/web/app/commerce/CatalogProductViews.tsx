"use client";

import { useState } from "react";
import { LayoutGrid, List, Package, Plus, RefreshCw, Search } from "lucide-react";

export interface CatalogProduct {
  id: string;
  retailerId: string;
  description: string | null;
  imageUrl: string | null;
  title: string;
  price: number;
  currency: string;
  availability: string;
}

const button = "nx-workspace-button min-h-10 px-3";
const availabilityLabels: Record<string, string> = { IN_STOCK: "In stock", OUT_OF_STOCK: "Out of stock", PREORDER: "Preorder" };
const money = (product: CatalogProduct) => `${(product.price / 100).toFixed(2)} ${product.currency}`;

function Availability({ value }: { value: string }) {
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${value === "IN_STOCK" ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-text)]"}`}>{availabilityLabels[value] ?? value}</span>;
}

function ProductPhoto({ product }: { product: CatalogProduct }) {
  return <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]">
    {product.imageUrl ? <img src={product.imageUrl} alt="" width={48} height={48} loading="lazy" className="size-full object-cover" /> : <Package size={22} aria-hidden="true" />}
  </span>;
}

export function CatalogProductViews({ products, busy, formOpen, onRefresh, onAdd, onEdit, onDelete, onSettings }: {
  products: CatalogProduct[] | null | undefined;
  busy: boolean;
  formOpen: boolean;
  onRefresh: () => void;
  onAdd: () => void;
  onEdit: (product: CatalogProduct) => void;
  onDelete: (id: string) => void;
  onSettings: () => void;
}) {
  const [search, setSearch] = useState("");
  const [availability, setAvailability] = useState("ALL");
  const [view, setView] = useState<"table" | "grid">("table");
  const query = search.trim().toLocaleLowerCase();
  const visible = products?.filter((product) => (!query || `${product.title} ${product.retailerId}`.toLocaleLowerCase().includes(query)) && (availability === "ALL" || product.availability === availability));
  const filtered = Boolean(query) || availability !== "ALL";
  const actions = (product: CatalogProduct) => <div className="flex flex-wrap gap-2">
    <button type="button" disabled={busy} onClick={() => onEdit(product)} className={button} aria-label={`Edit ${product.title}`}>Edit</button>
    <button type="button" disabled={busy} onClick={() => onDelete(product.id)} className={`${button} nx-action-danger`} aria-label={`Delete ${product.title}`}>Delete</button>
  </div>;

  return <>
    <div className="mb-4 flex min-w-0 flex-wrap items-end gap-3">
      <label className="grid min-w-0 flex-1 basis-56 gap-1.5 text-sm font-medium text-[var(--nx-text)]">
        Search products
        <span className="relative block"><Search aria-hidden="true" size={17} className="pointer-events-none absolute left-3 top-3.5 text-[var(--nx-muted)]" /><input className="nx-workspace-field min-h-11 w-full pl-10" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by title or SKU" /></span>
      </label>
      <label className="grid w-full gap-1.5 text-sm font-medium text-[var(--nx-text)] sm:w-auto">
        Availability
        <select className="nx-workspace-field nx-workspace-select min-h-11 w-full" value={availability} onChange={(event) => setAvailability(event.target.value)}>
          <option value="ALL">All availability</option>
          {Object.entries(availabilityLabels).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
        </select>
      </label>
      <button type="button" className={button} disabled={busy || products === undefined} onClick={onRefresh} aria-label="Refresh products"><RefreshCw size={17} aria-hidden="true" /> Refresh</button>
      <div role="group" aria-label="Product view" className="flex rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-1">
        {([["table", List, "Table view"], ["grid", LayoutGrid, "Grid view"]] as const).map(([mode, Icon, name]) => <button type="button" className={`${button} ${view === mode ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-surface)] text-[var(--nx-text)]" : "border-transparent bg-transparent text-[var(--nx-muted)]"}`} key={mode} aria-pressed={view === mode} onClick={() => setView(mode)}><Icon size={16} aria-hidden="true" />{name}</button>)}
      </div>
      <button type="button" disabled={busy || !products || formOpen} aria-expanded={formOpen} aria-controls="catalog-product-form" className={`${button} nx-workspace-button-primary`} onClick={onAdd}><Plus size={16} aria-hidden="true" />Add product</button>
      <button type="button" className={button} onClick={onSettings}>Bind Meta catalog</button>
    </div>
    {products === undefined && <p role="status" className="p-4 text-sm text-[var(--nx-muted)]">Loading products…</p>}
    {products === null && <div className="nx-surface flex flex-wrap items-center justify-between gap-3 border-[var(--nx-border)] p-4 text-sm text-[var(--nx-text)]"><p role="alert">Unable to load products.</p><button type="button" disabled={busy} onClick={onRefresh} className={button}>Retry</button></div>}
    {visible && <>
      <p role="status" className="mb-3 text-sm text-[var(--nx-muted)]">Showing {visible.length} of {products?.length} products{filtered ? " with current filters" : ""}.</p>
      {visible.length === 0 ? <div className="rounded-xl border border-dashed border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 text-center text-sm text-[var(--nx-muted)]">
        <p>{products?.length === 0 ? "No products in this catalog yet." : "No products match your search and availability filter."}</p>
        {filtered && <button type="button" className={`${button} mt-3`} onClick={() => { setSearch(""); setAvailability("ALL"); }}>Clear filters</button>}
      </div> : view === "table" ? <div role="region" aria-label="Catalog products table" tabIndex={0} className="relative max-w-full overflow-x-auto rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]">
        <table className="w-full min-w-[48rem] text-left text-sm text-[var(--nx-text)]">
          <caption className="sr-only">Saved products in the selected catalog</caption>
          <thead className="border-b border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-xs text-[var(--nx-muted)]"><tr>{["Product", "SKU / ID", "Price", "Availability", "Actions"].map((heading) => <th key={heading} scope="col" className="px-4 py-3 font-semibold">{heading}</th>)}</tr></thead>
          <tbody className="divide-y divide-[var(--nx-border)]">{visible.map((product) => <tr key={product.id}>
            <th scope="row" className="max-w-sm px-4 py-3"><div className="flex items-center gap-3"><ProductPhoto product={product} /><span className="min-w-0 break-words font-semibold">{product.title}</span></div></th>
            <td className="max-w-52 break-all px-4 py-3 text-[var(--nx-muted)]">{product.retailerId}</td><td className="whitespace-nowrap px-4 py-3 tabular-nums">{money(product)}</td><td className="px-4 py-3"><Availability value={product.availability} /></td><td className="px-4 py-3">{actions(product)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <ul aria-label="Catalog product cards" className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">{visible.map((product) => <li key={product.id} className="nx-surface min-w-0 border-[var(--nx-border)] p-4"><div className="mb-3 flex items-start gap-3"><ProductPhoto product={product} /><div className="min-w-0"><h3 className="break-words font-semibold text-[var(--nx-text)]">{product.title}</h3><p className="mt-1 break-all text-sm text-[var(--nx-muted)]">{product.retailerId}</p></div></div><p className="mb-3 font-semibold tabular-nums text-[var(--nx-text)]">{money(product)}</p><Availability value={product.availability} /><div className="mt-4">{actions(product)}</div></li>)}</ul>}
    </>}
  </>;
}
