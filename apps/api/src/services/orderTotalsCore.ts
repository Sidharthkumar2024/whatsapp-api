// =====================================================================
// Order totals — pure money math for commerce orders. All amounts are integer
// minor units. Dependency-free + unit-tested so totals never drift from what the
// customer was shown.
// =====================================================================

export interface OrderLine {
  unitPrice: number; // minor units
  quantity: number;
}

export interface OrderTotals {
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
}

/** Line total = unitPrice × quantity (quantity floored to ≥ 0). */
export function lineTotal(unitPrice: number, quantity: number): number {
  const q = Math.max(0, Math.floor(quantity));
  return Math.max(0, Math.round(unitPrice)) * q;
}

/**
 * Sum line totals, apply an optional tax rate (fraction, e.g. 0.18) and a flat
 * discount (minor units). Tax is computed on the post-discount subtotal; total
 * is clamped to ≥ 0. All outputs are integer minor units.
 */
export function computeOrderTotals(
  lines: OrderLine[],
  opts: { taxRate?: number; discount?: number } = {},
): OrderTotals {
  const subtotal = lines.reduce((sum, l) => sum + lineTotal(l.unitPrice, l.quantity), 0);
  const discount = Math.min(subtotal, Math.max(0, Math.round(opts.discount ?? 0)));
  const taxable = subtotal - discount;
  const rate = opts.taxRate && opts.taxRate > 0 ? opts.taxRate : 0;
  const tax = Math.round(taxable * rate);
  const total = Math.max(0, taxable + tax);
  return { subtotal, tax, discount, total };
}
