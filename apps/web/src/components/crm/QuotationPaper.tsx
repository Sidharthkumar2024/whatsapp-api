// The quotation as the customer sees it, on screen and in print.
import { lastDay, paise, type QuotationItem } from "../../lib/quotation";

export interface QuotationView {
  number: string; items: QuotationItem[]; subtotalPaise: number; discountPaise: number; taxPaise: number; totalPaise: number;
  validUntil: string | null; notes: string | null; terms: string | null; sentAt: string | null; customerName: string;
  seller: { name?: string | null; address?: string | null; gstin?: string | null } | null;
  company?: { name: string; gstin?: string | null; address?: string | null } | null;
}

export function QuotationPaper({ quotation: q }: { quotation: QuotationView }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 sm:p-8 print:border-0 print:p-0">
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0 max-w-sm">
          <p className="break-words text-xl font-semibold">{q.seller?.name || "Quotation"}</p>
          {q.seller?.address && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{q.seller.address}</p>}
          {q.seller?.gstin && <p className="mt-1 text-sm text-slate-600">GSTIN {q.seller.gstin}</p>}
        </div>
        <div className="text-sm sm:text-end">
          <p className="font-semibold">Quotation {q.number}</p>
          {q.sentAt && <p className="mt-1 text-slate-600">{lastDay(q.sentAt)}</p>}
          {q.validUntil && <p className="mt-1 text-slate-600">Valid until {lastDay(q.validUntil)}</p>}
        </div>
      </header>
      <div className="mt-6 text-sm">
        <p className="text-slate-600">For</p>
        <p className="font-semibold">{q.customerName}</p>
        {q.company && <p>{q.company.name}</p>}
        {q.company?.address && <p className="whitespace-pre-wrap text-slate-600">{q.company.address}</p>}
        {q.company?.gstin && <p className="text-slate-600">GSTIN {q.company.gstin}</p>}
      </div>
      <div className="mt-6">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-slate-300 text-slate-600"><th scope="col" className="py-2 pe-3 text-start font-medium">Item</th><th scope="col" className="px-3 py-2 text-end font-medium max-sm:hidden print:table-cell">Quantity</th><th scope="col" className="px-3 py-2 text-end font-medium max-sm:hidden print:table-cell">Price</th><th scope="col" className="px-3 py-2 text-end font-medium max-sm:hidden print:table-cell">Tax</th><th scope="col" className="py-2 ps-3 text-end font-medium">Amount</th></tr></thead>
          <tbody>
            {q.items.map((item, i) => (
              <tr key={i} className="border-b border-slate-200 align-top tabular-nums">
                <td className="max-w-xs break-words py-3 pe-3">{item.name}<span className="mt-0.5 block text-xs text-slate-600 sm:hidden print:hidden">{item.quantity.toLocaleString("en-IN")} × {paise(item.unitPaise)} · {item.taxPercent}% tax</span></td>
                <td className="px-3 py-3 text-end max-sm:hidden print:table-cell">{item.quantity.toLocaleString("en-IN")}</td>
                <td className="px-3 py-3 text-end max-sm:hidden print:table-cell">{paise(item.unitPaise)}</td>
                <td className="px-3 py-3 text-end max-sm:hidden print:table-cell">{item.taxPercent}%</td>
                <td className="py-3 ps-3 text-end">{paise(Math.round(item.quantity * item.unitPaise))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="ms-auto mt-4 grid max-w-xs grid-cols-2 gap-y-2 text-sm tabular-nums">
        <dt className="text-slate-600">Subtotal</dt><dd className="text-end">{paise(q.subtotalPaise)}</dd>
        {q.discountPaise > 0 && <><dt className="text-slate-600">Discount</dt><dd className="text-end">−{paise(q.discountPaise)}</dd></>}
        <dt className="text-slate-600">Tax</dt><dd className="text-end">{paise(q.taxPaise)}</dd>
        <dt className="border-t border-slate-300 pt-2 text-base font-semibold">Total</dt><dd className="border-t border-slate-300 pt-2 text-end text-base font-semibold">{paise(q.totalPaise)}</dd>
      </dl>
      {q.notes && <p className="mt-6 whitespace-pre-wrap break-words text-sm">{q.notes}</p>}
      {q.terms && <div className="mt-6 text-sm text-slate-600"><p className="font-semibold text-slate-900">Terms</p><p className="mt-1 whitespace-pre-wrap break-words">{q.terms}</p></div>}
    </article>
  );
}
