"use client";

import { useRef, useState } from "react";
import { api, ApiClientError } from "../../lib/api";

export interface AccountBundleCapacityStatus {
  enabled: boolean;
  remaining: { BASIC: number; FULL: number };
  offers: Array<{ id: string; name: string; level: string; quantity: number; pricePaise: number }>;
  purchases: Array<{ id: string; bundleName: string; level: string; quantity: number; usedQuantity: number; pricePaise: number; createdAt: string }>;
}
const money = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export function AccountBundleCapacity({ value, onPurchased }: { value: AccountBundleCapacityStatus; onPurchased: () => Promise<unknown> }) {
  const keys = useRef(new Map<string, string>());
  const [buying, setBuying] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function buy(offer: AccountBundleCapacityStatus["offers"][number]) {
    if (buying || !window.confirm(`Debit ${money(offer.pricePaise)} from your partner wallet for ${offer.quantity} ${offer.level.toLowerCase()} yearly accounts? This buys wholesale capacity; customer payments are separate.`)) return;
    const terms = `${offer.id}:${offer.pricePaise}:${offer.quantity}`;
    let key = keys.current.get(terms);
    if (!key) { key = crypto.randomUUID(); keys.current.set(terms, key); }
    setBuying(offer.id); setError(null); setNotice(null);
    try {
      await api.post("/api/v1/partner/program/account-bundles", { bundleId: offer.id, expectedPricePaise: offer.pricePaise, expectedQuantity: offer.quantity, idempotencyKey: key });
      // Keep the key after an uncertain response; clear it only after a confirmed success.
      keys.current.delete(terms);
      setNotice(`${offer.quantity} ${offer.level.toLowerCase()} yearly accounts added to prepaid capacity.`);
      await onPurchased();
    } catch (e) { setError(e instanceof ApiClientError ? e.message : "Unable to confirm this purchase. Retry to check the same purchase."); }
    finally { setBuying(null); }
  }

  return <section aria-labelledby="account-capacity-heading" className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
    <h2 id="account-capacity-heading" className="text-base font-semibold text-[var(--nx-text)]">Prepaid account capacity</h2>
    <p className="mt-1 text-sm text-[var(--nx-muted)]">{value.remaining.BASIC} Basic · {value.remaining.FULL} Full accounts available. Included tier accounts are used first, then prepaid capacity, then the configured account price from your wallet.</p>
    {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-3 text-sm text-emerald-700">{notice}</p>}
    {!value.enabled && <p className="mt-3 text-sm text-[var(--nx-muted)]">New bundle purchases are disabled for this tier. Previously purchased accounts remain usable.</p>}
    {value.enabled && value.offers.length === 0 && <p className="mt-3 text-sm text-[var(--nx-muted)]">No account bundles are published for your tier yet.</p>}
    {value.enabled && <div className="mt-3 grid gap-3 sm:grid-cols-2">{value.offers.map(offer => <div key={offer.id} className="rounded-md border border-[var(--nx-border)] p-3">
      <h3 className="font-semibold text-[var(--nx-text)]">{offer.name}</h3>
      <p className="mt-1 text-sm text-[var(--nx-muted)]">{offer.quantity} {offer.level.toLowerCase()} yearly accounts · {money(offer.pricePaise)} total</p>
      <button disabled={buying !== null} type="button" onClick={() => void buy(offer)} className="nx-button nx-button-secondary mt-3 min-h-11 disabled:opacity-60">{buying === offer.id ? "Confirming…" : `Buy for ${money(offer.pricePaise)}`}</button>
    </div>)}</div>}
    {value.purchases.length > 0 && <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-[var(--nx-text)]">Recent capacity purchases</summary><ul className="mt-2 space-y-2 text-sm text-[var(--nx-muted)]">{value.purchases.map(p => <li key={p.id}>{p.bundleName} · {p.quantity - p.usedQuantity} of {p.quantity} {p.level.toLowerCase()} remaining · {money(p.pricePaise)} · {new Date(p.createdAt).toLocaleDateString("en-IN")}</li>)}</ul></details>}
  </section>;
}
