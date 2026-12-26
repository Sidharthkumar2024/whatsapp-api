"use client";

// The customer's page for one quotation, opened from the link in the chat.
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Printer } from "lucide-react";
import { QuotationPaper, type QuotationView } from "../../../src/components/crm/QuotationPaper";
import { api, ApiClientError } from "../../../src/lib/api";
import { lastDay, type QuotationStatus } from "../../../src/lib/quotation";

interface PublicQuotation extends QuotationView { status: Exclude<QuotationStatus, "DRAFT">; respondedAt: string | null }

export default function QuotePage() {
  const token = useParams<{ token: string }>()?.token ?? "";
  const [quotation, setQuotation] = useState<PublicQuotation | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const url = `/api/v1/public/quotations/${encodeURIComponent(token)}`;

  useEffect(() => {
    if (!token) return;
    api.get<PublicQuotation>(url, { auth: false }).then(setQuotation)
      .catch((e) => setErr(e instanceof ApiClientError && e.status === 404 ? "This quotation is not available. Ask the business for a new link." : "Unable to open the quotation. Try again in a minute."));
  }, [token, url]);

  async function answer(decision: "ACCEPTED" | "DECLINED") {
    setBusy(true); setErr(null);
    try {
      setQuotation(await api.post<PublicQuotation>(`${url}/answer`, { decision, note: note.trim() || null }, { auth: false }));
      setDeclining(false);
    } catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to save your answer. Try again."); }
    finally { setBusy(false); }
  }

  const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60";
  return (
    <main className="min-h-screen bg-slate-100 px-4 py-6 sm:py-10 print:bg-white print:p-0">
      <title>{quotation ? `Quotation ${quotation.number}` : "Quotation"}</title>
      <meta name="robots" content="noindex" />
      <div className="mx-auto max-w-3xl">
        {!quotation ? <p role={err ? "alert" : "status"} className="rounded-2xl bg-white p-8 text-center text-slate-700">{err ?? "Opening the quotation…"}</p> : (
          <>
            <QuotationPaper quotation={quotation} />
            <section aria-label="Your answer" className="mt-4 rounded-2xl border border-slate-200 bg-white p-5 print:hidden">
              {err && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}
              {quotation.status === "SENT" ? declining ? (
                <form onSubmit={(e) => { e.preventDefault(); void answer("DECLINED"); }}>
                  <label className="block text-sm font-medium text-slate-900">Why not? (optional)
                    <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="mt-2 block w-full rounded-lg border border-slate-300 bg-white p-3 text-base text-slate-900" />
                  </label>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="submit" disabled={busy} className={`${button} bg-slate-900 text-white`}>Decline quotation</button>
                    <button type="button" onClick={() => setDeclining(false)} className={`${button} border border-slate-300 text-slate-900`}>Go back</button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" disabled={busy} onClick={() => void answer("ACCEPTED")} className={`${button} bg-emerald-700 text-white hover:bg-emerald-800`}>Accept quotation</button>
                  <button type="button" disabled={busy} onClick={() => setDeclining(true)} className={`${button} border border-slate-300 text-slate-900`}>Decline</button>
                  <button type="button" onClick={() => window.print()} className={`${button} text-slate-700 sm:ms-auto`}><Printer size={16} aria-hidden="true" /> Print or save PDF</button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p role="status" className="text-sm font-medium text-slate-900">
                    {quotation.status === "EXPIRED" ? "This quotation has expired. Reply in the chat to ask for a new one."
                      : `You ${quotation.status === "ACCEPTED" ? "accepted" : "declined"} this quotation${quotation.respondedAt ? ` on ${lastDay(quotation.respondedAt)}` : ""}. The business has been told.`}
                  </p>
                  <button type="button" onClick={() => window.print()} className={`${button} border border-slate-300 text-slate-900`}><Printer size={16} aria-hidden="true" /> Print or save PDF</button>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
