// Money on a quotation is whole paise. The server works out the real totals;
// this shows the same figures while someone is typing.
export interface QuotationItem { name: string; quantity: number; unitPaise: number; taxPercent: number }
export type QuotationStatus = "DRAFT" | "SENT" | "ACCEPTED" | "DECLINED" | "EXPIRED";

export const QUOTATION_STATUS: Record<QuotationStatus, { label: string; className: string }> = {
  DRAFT: { label: "Draft", className: "bg-slate-100 text-slate-700" },
  SENT: { label: "Waiting for the customer", className: "bg-amber-100 text-amber-900" },
  ACCEPTED: { label: "Accepted", className: "bg-emerald-100 text-emerald-900" },
  DECLINED: { label: "Declined", className: "bg-red-100 text-red-800" },
  EXPIRED: { label: "Expired", className: "bg-slate-200 text-slate-700" },
};

export function quotationTotals(items: QuotationItem[], discountPaise: number) {
  const lines = items.map((item) => Math.round(item.quantity * item.unitPaise));
  const subtotalPaise = lines.reduce((sum, line) => sum + line, 0);
  const kept = subtotalPaise ? (subtotalPaise - discountPaise) / subtotalPaise : 0;
  const taxPaise = Math.round(items.reduce((sum, item, i) => sum + (lines[i] * kept * item.taxPercent) / 100, 0));
  return { subtotalPaise, taxPaise, totalPaise: subtotalPaise - discountPaise + taxPaise };
}

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
export const paise = (value: number) => rupees.format(value / 100);

/** "1,499.50" → 149950; null when it is not an amount. */
export function toPaise(text: string): number | null {
  const clean = text.replace(/[₹,\s]/g, "");
  if (!clean) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** The offer's last day, in India. */
export const lastDay = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
