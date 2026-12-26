"use client";

// One company: its details, the people the team chats with, and its deals.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, MessageSquare, Pencil, Trash2, UserPlus, X } from "lucide-react";
import { CompanyForm } from "../../../src/components/crm/CompanyForm";
import type { CompanyFull } from "../../../src/components/crm/types";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { inr, shortDate } from "../../../src/components/pipeline/types";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { phoneLabel } from "../../../src/lib/contactIdentity";

interface ContactHit { id: string; name: string; phoneNumber: string }

export default function CompanyPage() {
  const id = useParams<{ id: string }>()?.id ?? "";
  const router = useRouter();
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"] });
  const [company, setCompany] = useState<CompanyFull | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<ContactHit[] | null>(null);
  const signedIn = Boolean(user);
  const term = query.trim();

  const load = useCallback(async () => {
    try {
      setCompany(await api.get<CompanyFull>(`/api/v1/companies/${id}`));
      setErr(null);
    } catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to load the company."); }
  }, [id]);
  useEffect(() => { if (signedIn) void load(); }, [signedIn, load]);

  useEffect(() => {
    if (!term) { setHits(null); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api.get<ContactHit[] | { items?: ContactHit[] }>(`/api/v1/contacts?limit=6&search=${encodeURIComponent(term)}`, { signal: controller.signal })
        .then((data) => setHits(Array.isArray(data) ? data : data.items ?? []))
        .catch(() => { if (!controller.signal.aborted) setHits([]); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term]);

  async function run(action: () => Promise<unknown>, failure: string) {
    setBusy(true); setErr(null);
    try { await action(); return true; }
    catch (e) { setErr(e instanceof ApiClientError ? e.message : failure); return false; }
    finally { setBusy(false); }
  }
  const link = (contactId: string) => run(async () => {
    await api.post(`/api/v1/companies/${id}/contacts`, { contactId });
    setQuery(""); await load();
  }, "Unable to add this person.");
  const unlink = (contactId: string) => run(async () => {
    await api.delete(`/api/v1/companies/${id}/contacts/${contactId}`); await load();
  }, "Unable to remove this person.");
  async function remove() {
    if (!company || !window.confirm(`Delete “${company.name}”? Its people and deals stay.`)) return;
    if (await run(() => api.delete(`/api/v1/companies/${id}`), "Unable to delete the company.")) router.push("/companies");
  }

  if (loading || !user) return <PortalLoading />;
  const canDelete = user.role !== "AGENT";
  const open = company?.deals.filter((deal) => !deal.closedAt) ?? [];
  const won = company?.deals.filter((deal) => deal.closedWonAt) ?? [];
  const total = (deals: CompanyFull["deals"]) => deals.reduce((sum, deal) => sum + (deal.value ?? 0), 0);
  const details: Array<[string, string | null | undefined]> = company ? [
    ["Phone", company.phoneNumber], ["Email", company.email], ["Industry", company.industry], ["GSTIN", company.gstin], ["Address", company.address],
  ] : [];

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <Link href="/companies" className="mb-3 inline-flex min-h-10 items-center gap-2 text-sm font-medium text-[var(--nx-muted)]"><ArrowLeft size={16} aria-hidden="true" /> Companies</Link>
      {err && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {!company ? !err && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading company…</p> : (
        <>
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <h1 className="min-w-0 break-words text-2xl font-semibold tracking-tight text-[var(--nx-text)]">{company.name}</h1>
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditing(true)} className="nx-workspace-button min-h-10"><Pencil size={16} aria-hidden="true" /> Edit</button>
              {canDelete && <button type="button" disabled={busy} onClick={() => void remove()} className="nx-workspace-button nx-action-danger min-h-10"><Trash2 size={16} aria-hidden="true" /> Delete</button>}
            </div>
          </div>
          <dl className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[["Open deals", String(open.length)], ["Open value", inr(total(open))], ["Won value", inr(total(won))], ["People", String(company.contacts.length)]].map(([label, value]) => (
              <div key={label} className="nx-surface min-w-0 p-3.5"><dt className="text-xs text-[var(--nx-muted)]">{label}</dt><dd className="mt-1 break-words text-lg font-semibold tabular-nums text-[var(--nx-text)]">{value}</dd></div>
            ))}
          </dl>
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <div className="grid min-w-0 gap-5">
              <section aria-labelledby="company-deals" className="nx-surface min-w-0 p-4">
                <h2 id="company-deals" className="text-sm font-semibold text-[var(--nx-text)]">Deals</h2>
                {company.deals.length === 0 ? <p className="mt-2 text-sm text-[var(--nx-muted)]">No deals yet. A deal made for one of these people appears here.</p> : (
                  <ul className="mt-2 divide-y divide-[var(--nx-border)]">
                    {company.deals.map((deal) => (
                      <li key={deal.id}><Link href={`/deals/${deal.id}`} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                        <span className="min-w-0">
                          <span className="block break-words text-sm font-semibold text-[var(--nx-text)]">{deal.title}</span>
                          <span className="text-xs text-[var(--nx-muted)]">{[deal.contact.name, deal.assignee?.name, deal.expectedCloseAt && !deal.closedAt ? `closes ${shortDate(deal.expectedCloseAt)}` : null].filter(Boolean).join(" · ")}</span>
                        </span>
                        <span className="flex items-center gap-3 text-xs text-[var(--nx-muted)]">
                          {deal.stage && <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="size-2 rounded-full" style={{ background: deal.stage.color }} />{deal.stage.name}</span>}
                          <span className="font-semibold tabular-nums text-[var(--nx-text)]">{inr(deal.value)}</span>
                        </span>
                      </Link></li>
                    ))}
                  </ul>
                )}
              </section>
              <section aria-labelledby="company-people" className="nx-surface min-w-0 p-4">
                <h2 id="company-people" className="text-sm font-semibold text-[var(--nx-text)]">People</h2>
                <ul className="mt-2 divide-y divide-[var(--nx-border)]">
                  {company.contacts.map((contact) => (
                    <li key={contact.id} className="flex min-h-14 items-center gap-2 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-[var(--nx-text)]">{contact.name}</span>
                        <span className="block truncate text-xs text-[var(--nx-muted)]">{phoneLabel(contact.phoneNumber)}</span>
                      </span>
                      <a href={`/dashboard/inbox?contact=${contact.id}`} className="nx-workspace-button min-h-10"><MessageSquare size={16} aria-hidden="true" /> Chat</a>
                      <button type="button" disabled={busy} onClick={() => void unlink(contact.id)} aria-label={`Remove ${contact.name} from ${company.name}`} className="nx-workspace-button size-10 px-0"><X size={16} aria-hidden="true" /></button>
                    </li>
                  ))}
                </ul>
                <label className="mt-3 block text-xs font-semibold text-[var(--nx-muted)]">Add a person
                  <input type="search" value={query} maxLength={80} onChange={(e) => setQuery(e.target.value)} placeholder="Search contacts by name or number" className="nx-workspace-field mt-2 min-h-11 w-full" />
                </label>
                {hits && (
                  <ul className="mt-1 overflow-hidden rounded-lg border border-[var(--nx-border)]">
                    {hits.length === 0 && <li className="p-3 text-sm text-[var(--nx-muted)]">No contact found.</li>}
                    {hits.map((contact) => {
                      const added = company.contacts.some((person) => person.id === contact.id);
                      return <li key={contact.id}><button type="button" disabled={busy || added} onClick={() => void link(contact.id)} className="flex min-h-11 w-full items-center gap-2 px-3 text-start text-sm text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)] disabled:opacity-60"><UserPlus size={16} aria-hidden="true" className="shrink-0" /><span className="min-w-0 truncate">{contact.name} · {phoneLabel(contact.phoneNumber)}{added ? " · added" : ""}</span></button></li>;
                    })}
                  </ul>
                )}
              </section>
            </div>
            <section aria-labelledby="company-details" className="nx-surface min-w-0 p-4">
              <h2 id="company-details" className="text-sm font-semibold text-[var(--nx-text)]">Details</h2>
              <dl className="mt-3 grid gap-3 text-sm">
                {details.map(([label, value]) => <div key={label}><dt className="text-xs text-[var(--nx-muted)]">{label}</dt><dd className="break-words text-[var(--nx-text)]">{value || "—"}</dd></div>)}
                <div><dt className="text-xs text-[var(--nx-muted)]">Website</dt><dd className="break-all text-[var(--nx-text)]">{company.website && /^https?:\/\//i.test(company.website) ? <a href={company.website} target="_blank" rel="noopener noreferrer" className="underline">{company.website.replace(/^https?:\/\//i, "")}</a> : "—"}</dd></div>
                {company.notes && <div><dt className="text-xs text-[var(--nx-muted)]">Notes</dt><dd className="whitespace-pre-wrap break-words text-[var(--nx-text)]">{company.notes}</dd></div>}
              </dl>
            </section>
          </div>
          {editing && <CompanyForm company={company} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void load(); }} />}
        </>
      )}
    </DashboardShell>
  );
}
