"use client";

import { useState, type FormEvent } from "react";
import { api, ApiClientError } from "../../lib/api";

export interface AccountBundleOffer {
  id: string; name: string; level: string; quantity: number; pricePaise: number; isActive: boolean; updatedAt: string;
}

const field = "w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";

function BundleForm({ tierId, offer, onSaved }: { tierId: string; offer?: AccountBundleOffer; onSaved: () => Promise<void> }) {
  const [name, setName] = useState(offer?.name ?? "");
  const [level, setLevel] = useState(offer?.level ?? "BASIC");
  const [quantity, setQuantity] = useState(offer ? String(offer.quantity) : "");
  const [price, setPrice] = useState(offer ? String(offer.pricePaise / 100) : "");
  const [active, setActive] = useState(offer?.isActive ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const body = { name: name.trim(), level, quantity: Number(quantity), pricePaise: Math.round(Number(price) * 100), isActive: active };
      const path = `/api/v1/admin/partner-tiers/tiers/${tierId}/bundles`;
      if (offer) await api.patch(`${path}/${offer.id}`, body);
      else await api.post(path, body);
      if (!offer) { setName(""); setQuantity(""); setPrice(""); setActive(false); }
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Unable to save this bundle.");
    } finally { setBusy(false); }
  }

  return <form onSubmit={event => void save(event)} className="rounded-md border border-slate-200 bg-slate-50 p-3">
    <p className="mb-2 text-sm font-semibold text-slate-900">{offer ? offer.name : "New bundle"}</p>
    <div className="grid gap-2 text-xs text-slate-600 sm:grid-cols-2 lg:grid-cols-4">
      <label>Bundle name<input required maxLength={80} value={name} onChange={e => setName(e.target.value)} className={field} /></label>
      <label>Account level<select value={level} onChange={e => setLevel(e.target.value)} className={field}><option value="BASIC">Basic</option><option value="FULL">Full</option></select></label>
      <label>Yearly account quantity<input required type="number" min={1} max={1000000} step={1} value={quantity} onChange={e => setQuantity(e.target.value)} className={field} /></label>
      <label>Total wallet price (₹)<input required type="number" min="0.01" max={10000000} step="0.01" value={price} onChange={e => setPrice(e.target.value)} className={field} /></label>
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
      <label className="flex items-center gap-2"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Available for purchase when tier bundles are enabled</label>
      <button disabled={busy} type="submit" className="rounded-md bg-emerald-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60">{busy ? "Saving…" : offer ? "Save bundle" : "Create bundle"}</button>
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </form>;
}

export function AccountBundleEditor({ tierId, offers, onSaved }: { tierId: string; offers: AccountBundleOffer[]; onSaved: () => Promise<void> }) {
  return <details className="mt-4 border-t border-slate-200 pt-3">
    <summary className="cursor-pointer text-sm font-semibold text-slate-900">Configure prepaid account bundles ({offers.length})</summary>
    <p className="my-3 text-xs text-slate-600">Each purchase provides the configured number of yearly activations or renewals. Existing purchases retain their quantity and price when an offer changes. Disabling a tier pauses new sales and keeps paid capacity usable.</p>
    <div className="space-y-3">{offers.map(offer => <BundleForm key={`${offer.id}:${offer.updatedAt}`} tierId={tierId} offer={offer} onSaved={onSaved} />)}<BundleForm tierId={tierId} onSaved={onSaved} /></div>
  </details>;
}
