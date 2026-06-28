// =====================================================================
// Order status state machine — pure transition rules so an order can only move
// forward sensibly (e.g. you can't mark a CANCELLED order PAID, or un-pay a PAID
// one). Dependency-free + unit-tested; order.service enforces it on every status
// change. This is the verifiable half of "payment capture" — the PAID transition
// is now guarded. Gateway checkout/webhook capture is separate (needs creds).
// =====================================================================

export type OrderStatusValue = "PLACED" | "CONFIRMED" | "PAID" | "SHIPPED" | "CANCELLED";

/** Allowed forward transitions from each status. CANCELLED stays reachable from
 *  pre-fulfilment states and from PAID (refund/void); SHIPPED is terminal. */
export const ORDER_TRANSITIONS: Record<OrderStatusValue, OrderStatusValue[]> = {
  PLACED: ["CONFIRMED", "PAID", "CANCELLED"],
  CONFIRMED: ["PAID", "CANCELLED"],
  PAID: ["SHIPPED", "CANCELLED"],
  SHIPPED: [],
  CANCELLED: [],
};

/** True if `to` is reachable from `from`. Same-status is a no-op (allowed). */
export function canTransition(from: string, to: string): boolean {
  if (from === to) return true;
  const allowed = ORDER_TRANSITIONS[from as OrderStatusValue];
  return Array.isArray(allowed) && allowed.includes(to as OrderStatusValue);
}
