"use client";

// One quotation. "new" and drafts open in the editor; anything the customer has
// seen is shown as they see it and can only be copied.
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Copy, Link2, Plus, Send, Trash2 } from "lucide-react";
import { CrmShell } from "../../../src/components/crm/CrmShell";
import { QuotationPaper, type QuotationView } from "../../../src/components/crm/QuotationPaper";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { paise, QUOTATION_STATUS, quotationTotals, toPaise, type QuotationItem, type QuotationStatus } from "../../../src/lib/quotation";

interface Quotation extends Omit<QuotationView, "customerName" | "company"> {
  id: string; status: QuotationStatus; shareToken: string; responseNote: string | null; conversationId?: string | null; leadId: string | null;
  contact: { id: string; name: string }; lead: { id: string; title: string } | null; company: { id: string; name: string } | null;
}
interface Line { name: string; quantity: string; price: string; tax: string }
const EMPTY: Line = { name: "", quantity: "1", price: "", tax: "18" };
const plain = (value: number) => String(value / 100);
const indiaDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) : "");

export default function QuotationPage() {
  const id = useParams<{ id: string }>()?.id ?? "";
  const isNew = id === "new";
  const router = useRouter();
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] });
  const [quotation, setQuotation] = useState<Quotation | null>(null);
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [dealId, setDealId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Array<{ id: string; name: string }> | null>(null);
  const [lines, setLines] = useState<Line[]>([EMPTY]);
  const [discount, setDiscount] = useState("");
  const [validUntil, setValidUntil] = useState("");
  const [notes, setNotes] = useState("");
  const [terms, setTerms] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const signedIn = Boolean(user);
  const term = query.trim();

  const show = useCallback((q: Quotation) => {
    setQuotation(q);
    setCustomer(q.contact); setDealId(q.leadId);
    setLines(q.items.map((item) => ({ name: item.name, quantity: String(item.quantity), price: plain(item.unitPaise), tax: String(item.taxPercent) })));
    setDiscount(q.discountPaise ? plain(q.discountPaise) : ""); setValidUntil(indiaDay(q.validUntil)); setNotes(q.notes ?? ""); setTerms(q.terms ?? "");
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    const fail = (e: unknown) => setErr(e instanceof ApiClientError ? e.message : "Unable to load the quotation.");
    if (!isNew) { api.get<Quotation>(`/api/v1/quotations/${id}`).then(show).catch(fail); return; }
    const params = new URLSearchParams(window.location.search);
    const deal = params.get("deal"); const contact = params.get("contact");
    if (deal) {
      api.get<{ title: string; value: number | null; contact: { id: string; name: string } }>(`/api/v1/deals/${encodeURIComponent(deal)}`).then((d) => {
        setCustomer(d.contact); setDealId(deal);
        setLines([{ ...EMPTY, name: d.title, price: d.value ? String(d.value) : "" }]);
      }).catch(fail);
    } else if (contact) api.get<{ id: string; name: string }>(`/api/v1/contacts/${encodeURIComponent(contact)}`).then((c) => setCustomer({ id: c.id, name: c.name })).catch(fail);
    api.get<{ terms: string | null }>("/api/v1/quotations/settings").then((s) => setTerms((current) => current || (s.terms ?? ""))).catch(() => undefined);
  }, [signedIn, isNew, id, show]);

  useEffect(() => {
    if (!term) { setHits(null); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.get<Array<{ id: string; name: string }> | { items?: Array<{ id: string; name: string }> }>(`/api/v1/contacts?limit=6&search=${encodeURIComponent(term)}`, { signal: controller.signal })
        .then((data) => setHits(Array.isArray(data) ? data : data.items ?? [])).catch(() => { if (!controller.signal.aborted) setHits([]); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term]);

  const draft = useMemo(() => {
    const items: QuotationItem[] = [];
    for (const line of lines) {
      const quantity = Number(line.quantity); const unitPaise = toPaise(line.price); const taxPercent = Number(line.tax || 0);
      if (!(quantity > 0) || unitPaise === null || !(taxPercent >= 0 && taxPercent <= 100)) return null;
      items.push({ name: line.name.trim(), quantity, unitPaise, taxPercent });
    }
    const discountPaise = toPaise(discount);
    if (discountPaise === null) return null;
    return { items, discountPaise, ...quotationTotals(items, discountPaise) };
  }, [lines, discount]);

  async function run(action: () => Promise<unknown>, failure: string) {
    setBusy(true); setErr(null); setNotice(null);
    try { await action(); return true; }
    catch (e) { setErr(e instanceof ApiClientError ? e.message : failure); return false; }
    finally { setBusy(false); }
  }
  async function save(): Promise<Quotation | null> {
    if (!draft || !customer) return null;
    const body = { items: draft.items, discountPaise: draft.discountPaise, validUntil: validUntil || null, notes, terms };
    return isNew ? api.post<Quotation>("/api/v1/quotations", { ...body, ...(dealId ? { leadId: dealId } : { contactId: customer.id }) }) : api.put<Quotation>(`/api/v1/quotations/${id}`, body);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const saved = await save();
      if (!saved) return;
      if (isNew) router.replace(`/quotations/${saved.id}`);
      else { show({ ...saved, conversationId: quotation?.conversationId }); setNotice("Draft saved."); }
    }, "Unable to save the quotation.");
  }
  const linkFor = (q: { shareToken: string }) => `${window.location.origin}/quote/${q.shareToken}`;

  /** Opens the link, then sends it with the normal chat rules (24-hour window, opt-out, wallet). */
  function send() {
    if (!quotation) return;
    void run(async () => {
      if (quotation.status === "DRAFT") await save();
      const sent = await api.post<Quotation>(`/api/v1/quotations/${id}/send`, {});
      show({ ...quotation, ...sent });
      const text = `Hello ${quotation.contact.name}, here is quotation ${sent.number} for ${paise(sent.totalPaise)}. View and accept it here: ${linkFor(sent)}`;
      try {
        if (!quotation.conversationId) { setNotice("The link is ready. Copy it and send it to the customer."); return; }
        await api.post(`/api/v1/conversations/${quotation.conversationId}/messages`, { body: text });
        setNotice("Sent in the chat.");
      } catch (e) {
        setErr(`The link is ready, but the chat message was not sent: ${e instanceof ApiClientError ? e.message : "try again."} You can copy the link instead.`);
      }
    }, "Unable to send the quotation.");
  }
  async function copyLink() {
    if (!quotation) return;
    try { await navigator.clipboard.writeText(linkFor(quotation)); setNotice("Link copied."); }
    catch { setErr(`Copy this link: ${linkFor(quotation)}`); }
  }
  const duplicate = () => void run(async () => { const copy = await api.post<Quotation>(`/api/v1/quotations/${id}/copy`, {}); router.push(`/quotations/${copy.id}`); }, "Unable to copy the quotation.");
  const remove = () => { if (window.confirm("Delete this draft?")) void run(async () => { await api.delete(`/api/v1/quotations/${id}`); router.push("/quotations"); }, "Unable to delete the draft."); };

  if (loading || !user) return <PortalLoading />;
  const editable = isNew || quotation?.status === "DRAFT";
  const label = "block min-w-0 text-xs font-semibold text-[var(--nx-muted)]";
  const input = "nx-workspace-field mt-2 min-h-11 w-full min-w-0 rounded-lg";
  const setLine = (index: number, patch: Partial<Line>) => setLines((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <CrmShell user={user} features={features} signOut={signOut}>
      <Link href="/quotations" className="mb-3 inline-flex min-h-10 items-center gap-2 text-sm font-medium text-[var(--nx-muted)]"><ArrowLeft size={16} aria-hidden="true" /> Quotations</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">{isNew ? "New quotation" : `Quotation ${quotation?.number ?? ""}`}</h1>
          {quotation && <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[var(--nx-muted)]"><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${QUOTATION_STATUS[quotation.status].className}`}>{QUOTATION_STATUS[quotation.status].label}</span>{quotation.lead && <Link href={`/deals/${quotation.lead.id}`} className="underline underline-offset-2">{quotation.lead.title}</Link>}</p>}
        </div>
        {quotation && (
          <div className="flex flex-wrap gap-2">
            {quotation.status !== "DRAFT" && <><button type="button" onClick={() => void copyLink()} className="nx-workspace-button min-h-10"><Link2 size={16} aria-hidden="true" /> Copy link</button><button type="button" disabled={busy} onClick={duplicate} className="nx-workspace-button min-h-10"><Copy size={16} aria-hidden="true" /> Make a copy</button></>}
            {quotation.status === "DRAFT" && <button type="button" disabled={busy} onClick={remove} className="nx-workspace-button nx-action-danger min-h-10"><Trash2 size={16} aria-hidden="true" /> Delete</button>}
            {(quotation.status === "DRAFT" || quotation.status === "SENT") && <button type="button" disabled={busy || (quotation.status === "DRAFT" && !draft)} onClick={send} className="nx-workspace-button nx-workspace-button-primary min-h-10"><Send size={16} aria-hidden="true" /> {quotation.status === "SENT" ? "Send again" : "Send to customer"}</button>}
          </div>
        )}
      </div>
      {err && <p role="alert" className="mb-4 break-words rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-4 rounded-xl border border-[var(--nx-success-border)] bg-[var(--nx-success-surface)] p-3 text-sm text-[var(--nx-success-text)]">{notice}</p>}
      {quotation?.responseNote && <p className="mb-4 rounded-xl border border-[var(--nx-border)] p-3 text-sm text-[var(--nx-text)]">{quotation.contact.name} wrote: {quotation.responseNote}</p>}
      {!isNew && !quotation ? !err && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading quotation…</p> : !editable && quotation ? (
        <div className="max-w-3xl"><QuotationPaper quotation={{ ...quotation, customerName: quotation.contact.name }} /></div>
      ) : (
        <form onSubmit={submit} className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="grid min-w-0 gap-5">
            <section aria-labelledby="quote-customer" className="nx-surface min-w-0 p-4">
              <h2 id="quote-customer" className="text-sm font-semibold text-[var(--nx-text)]">Customer</h2>
              {customer ? (
                <div className="mt-2 flex min-h-11 items-center justify-between gap-3 text-sm text-[var(--nx-text)]"><span className="min-w-0 break-words font-medium">{customer.name}</span>{isNew && !dealId && <button type="button" onClick={() => setCustomer(null)} className="nx-workspace-button min-h-10">Change</button>}</div>
              ) : (
                <>
                  <input type="search" value={query} maxLength={80} onChange={(e) => setQuery(e.target.value)} aria-label="Find a customer" placeholder="Search contacts by name or number" className={input} />
                  {hits && <ul className="mt-1 overflow-hidden rounded-lg border border-[var(--nx-border)]">{hits.length === 0 && <li className="p-3 text-sm text-[var(--nx-muted)]">No contact found.</li>}{hits.map((hit) => <li key={hit.id}><button type="button" onClick={() => { setCustomer({ id: hit.id, name: hit.name }); setQuery(""); }} className="block min-h-11 w-full px-3 text-start text-sm text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]">{hit.name}</button></li>)}</ul>}
                </>
              )}
            </section>
            <section aria-labelledby="quote-items" className="nx-surface min-w-0 p-4">
              <h2 id="quote-items" className="text-sm font-semibold text-[var(--nx-text)]">Items</h2>
              <ul className="mt-3 grid gap-4">
                {lines.map((line, i) => (
                  <li key={i} className="grid grid-cols-3 items-end gap-3 border-b border-[var(--nx-border)] pb-4 md:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1fr)_auto]">
                    <label className={`${label} col-span-3 md:col-span-1`}>Item {i + 1}<input required maxLength={200} value={line.name} onChange={(e) => setLine(i, { name: e.target.value })} className={input} /></label>
                    <label className={label}>Quantity<input required inputMode="decimal" value={line.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} className={input} /></label>
                    <label className={label}>Price (₹)<input required inputMode="decimal" value={line.price} onChange={(e) => setLine(i, { price: e.target.value })} className={input} /></label>
                    <label className={label}>Tax %<input inputMode="decimal" value={line.tax} onChange={(e) => setLine(i, { tax: e.target.value })} className={input} /></label>
                    <button type="button" disabled={lines.length === 1} onClick={() => setLines((rows) => rows.filter((_, x) => x !== i))} aria-label={`Remove item ${i + 1}`} className="nx-workspace-button min-h-11 px-3 max-md:col-span-3"><Trash2 size={16} aria-hidden="true" /></button>
                  </li>
                ))}
              </ul>
              <button type="button" disabled={lines.length >= 100} onClick={() => setLines((rows) => [...rows, { ...EMPTY, tax: rows.at(-1)?.tax ?? "18" }])} className="nx-workspace-button mt-4 min-h-10"><Plus size={16} aria-hidden="true" /> Add item</button>
            </section>
            <section className="nx-surface grid min-w-0 gap-3 p-4">
              <label className={label}>Note to the customer<textarea rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} className={input} /></label>
              <label className={label}>Terms<textarea rows={3} maxLength={4000} value={terms} onChange={(e) => setTerms(e.target.value)} className={input} /></label>
            </section>
          </div>
          <section aria-labelledby="quote-total" className="nx-surface min-w-0 p-4 xl:sticky xl:top-20">
            <h2 id="quote-total" className="text-sm font-semibold text-[var(--nx-text)]">Total</h2>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className={label}>Discount (₹)<input inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} className={input} /></label>
              <label className={label}>Valid until<input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} className={input} /></label>
            </div>
            {draft ? (
              <dl aria-live="polite" className="mt-4 grid grid-cols-2 gap-y-2 text-sm tabular-nums text-[var(--nx-text)]">
                <dt className="text-[var(--nx-muted)]">Subtotal</dt><dd className="text-end">{paise(draft.subtotalPaise)}</dd>
                <dt className="text-[var(--nx-muted)]">Tax</dt><dd className="text-end">{paise(draft.taxPaise)}</dd>
                <dt className="text-base font-semibold">Total</dt><dd className="text-end text-base font-semibold">{paise(draft.totalPaise)}</dd>
              </dl>
            ) : <p className="mt-4 text-sm text-[var(--nx-muted)]">Enter a quantity and price for every item.</p>}
            <button type="submit" disabled={busy || !draft || !customer} className="nx-workspace-button nx-workspace-button-primary mt-5 min-h-11 w-full">{busy ? "Saving…" : isNew ? "Save quotation" : "Save draft"}</button>
          </section>
        </form>
      )}
    </CrmShell>
  );
}
