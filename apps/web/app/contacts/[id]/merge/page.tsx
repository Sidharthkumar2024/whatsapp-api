"use client";

import { phoneLabel } from "../../../../src/lib/contactIdentity";
import { PortalLoading } from "../../../../src/components/PortalLoading";
import { Permissions } from "@nexaflow/shared";
import { ArrowLeft, ChevronLeft, ChevronRight, Link2, Search, User } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { DashboardShell } from "../../../../src/components/DashboardShell";
import { useAuth } from "../../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../../src/lib/api";
import { contactsRequest } from "../../contactRequests";

interface ContactSummary {
  id: string;
  name: string;
  phoneNumber: string;
  email: string | null;
  mergedIntoId?: string | null;
}

const PAGE_SIZE = 25;
const button = "nx-workspace-button min-h-10 rounded-xl";
const section = "rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)]";

function ContactIdentity({ contact }: { contact: ContactSummary }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]">
        <User aria-hidden="true" className="size-4" />
      </span>
      <span className="min-w-0">
        <span className="block break-words text-sm font-semibold leading-5">{contact.name}</span>
        <span className="block break-words text-xs leading-5 text-[var(--nx-muted)]">
          <bdi>{phoneLabel(contact.phoneNumber)}</bdi>{contact.email && <> · {contact.email}</>}
        </span>
      </span>
    </span>
  );
}

export default function MergeContactPage() {
  const id = useParams<{ id: string }>()?.id;
  const router = useRouter();
  const { user, access, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const canMerge = !!user && (!access || access.permissions.includes(Permissions.CONTACT_CREATE));
  const [source, setSource] = useState<ContactSummary | null>(null);
  const [sourceError, setSourceError] = useState("");
  const [sourceAttempt, setSourceAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [listAttempt, setListAttempt] = useState(0);
  const [results, setResults] = useState<{ key: string; rows?: ContactSummary[]; totalPages?: number; error?: string } | null>(null);
  const [selected, setSelected] = useState<ContactSummary | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mergeError, setMergeError] = useState("");
  const [linked, setLinked] = useState<ContactSummary[]>([]);
  const [splitId, setSplitId] = useState<string | null>(null);
  const [linkNotice, setLinkNotice] = useState<{ error: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!canMerge || !id) return;
    const controller = new AbortController();
    void api.get<ContactSummary>(`/api/v1/contacts/${encodeURIComponent(id)}`, { signal: controller.signal, cache: "no-store" })
      .then((contact) => {
        if (controller.signal.aborted) return;
        if (contact.mergedIntoId) {
          setSourceError("This contact is already linked to another profile.");
          return;
        }
        setSource(contact);
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) setSourceError(error instanceof ApiClientError ? error.message : "Unable to load this contact.");
      });
    return () => controller.abort();
  }, [canMerge, id, sourceAttempt]);

  useEffect(() => {
    if (!source || source.id !== id || !canMerge) return;
    const controller = new AbortController();
    void api.get<Array<ContactSummary & { isPrimary: boolean }>>(`/api/v1/contacts/${encodeURIComponent(id)}/identities`, { signal: controller.signal, cache: "no-store" })
      .then((rows) => { if (!controller.signal.aborted) setLinked(rows.filter((row) => !row.isPrimary)); })
      .catch(() => { if (!controller.signal.aborted) setLinkNotice({ error: true, text: "Linked profiles could not be loaded." }); });
    return () => controller.abort();
  }, [canMerge, id, source]);

  async function split(contact: ContactSummary) {
    if (splitId || busy || !window.confirm(`Make ${contact.name} a separate contact again?`)) return;
    setSplitId(contact.id);
    setLinkNotice(null);
    try {
      await api.post(`/api/v1/contacts/${encodeURIComponent(contact.id)}/unmerge`, {});
      setLinked((rows) => rows.filter((row) => row.id !== contact.id));
      setListAttempt((value) => value + 1);
      setLinkNotice({ error: false, text: `${contact.name} is a separate contact again.` });
    } catch (error) {
      setLinkNotice({ error: true, text: error instanceof ApiClientError ? error.message : "Unable to separate this contact." });
    } finally {
      setSplitId(null);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(search.trim());
    }, 240);
    return () => window.clearTimeout(timer);
  }, [search]);

  const requestKey = JSON.stringify([id, query, page, listAttempt]);
  const result = results?.key === requestKey && query === search.trim() ? results : null;

  useEffect(() => {
    if (!source || source.id !== id || !canMerge) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (query) params.set("search", query);
    void contactsRequest<ContactSummary[]>(`/api/v1/contacts?${params}`, { signal: controller.signal, cache: "no-store" })
      .then(({ data, pagination }) => {
        if (!controller.signal.aborted) setResults({
          key: requestKey,
          rows: (data ?? []).filter((contact) => contact.id !== id && !contact.mergedIntoId),
          totalPages: pagination?.totalPages ?? 1,
        });
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) setResults({ key: requestKey, error: error instanceof Error ? error.message : "Unable to search contacts." });
      });
    return () => controller.abort();
  }, [canMerge, id, page, query, requestKey, source]);

  function select(contact: ContactSummary) {
    setSelected(contact);
    setConfirmed(false);
    setMergeError("");
  }

  async function merge() {
    if (!source || source.id !== id || !selected || selected.id === id || !confirmed || busy || !canMerge) return;
    setBusy(true);
    setMergeError("");
    try {
      await api.post(`/api/v1/contacts/${encodeURIComponent(selected.id)}/merge`, { aliasId: id });
      router.replace("/contacts");
    } catch (error) {
      setMergeError(error instanceof ApiClientError ? error.message : "Unable to merge these contacts.");
      setBusy(false);
    }
  }

  if (loading || !user) return <PortalLoading />;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="mx-auto max-w-5xl text-[var(--nx-text)]">
        <header className="mb-5">
          <Link href="/contacts" className="inline-flex min-h-9 items-center gap-2 rounded-lg text-sm font-semibold text-[var(--ag-green-strong)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]">
            <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" /> Back to Contacts
          </Link>
          <h1 className="mt-1 text-2xl font-semibold sm:text-3xl">Merge contact</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Choose the primary profile for this contact’s linked identities.</p>
        </header>
        {!canMerge ? <p role="alert" className={`${section} p-4 text-sm`}>Your role cannot merge contacts.</p>
          : sourceError ? <div role="alert" className={`${section} flex flex-wrap items-center justify-between gap-2 p-4 text-sm`}>
            <p>{sourceError}</p>
            <button type="button" className={button} onClick={() => { setSourceError(""); setSourceAttempt((value) => value + 1); }}>Retry</button>
          </div>
          : !source || source.id !== id ? <p role="status" className={`${section} p-4 text-sm text-[var(--nx-muted)]`}>Loading source contact…</p> : (
            <>
            {(linked.length > 0 || linkNotice) && <section aria-labelledby="linked-heading" className={`${section} mb-4 p-4`}>
              <h2 id="linked-heading" className="text-base font-semibold">Profiles linked to {source.name}</h2>
              {linkNotice && <p role={linkNotice.error ? "alert" : "status"} className="mt-1 text-sm text-[var(--nx-muted)]">{linkNotice.text}</p>}
              {linked.length > 0 && <ul className="mt-2 divide-y divide-[var(--nx-border)]">{linked.map((contact) => (
                <li key={contact.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <ContactIdentity contact={contact} />
                  <button type="button" className={button} disabled={Boolean(splitId) || busy} aria-label={`Separate ${contact.name}`} onClick={() => void split(contact)}>{splitId === contact.id ? "Separating…" : "Separate"}</button>
                </li>
              ))}</ul>}
            </section>}
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
              <section aria-labelledby="target-heading" className={`${section} min-w-0`}>
                <div className="border-b border-[var(--nx-border)] p-4">
                  <h2 id="target-heading" className="text-base font-semibold">Choose a primary contact</h2>
                  <p className="mt-1 text-sm text-[var(--nx-muted)]">Merging <strong className="text-[var(--nx-text)]">{source.name}</strong></p>
                  <label className="relative mt-3 block">
                    <span className="sr-only">Search contacts</span>
                    <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-3 size-4 text-[var(--nx-muted)]" />
                    <input type="search" maxLength={80} value={search} onChange={(event) => {
                      setSearch(event.target.value);
                      setPage(1);
                    }}
                      placeholder="Search name, phone, or email" className="nx-workspace-field w-full ps-9" />
                  </label>
                </div>
                {!result ? <p role="status" className="p-4 text-sm text-[var(--nx-muted)]">Loading contacts…</p>
                  : result.error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                    <p>{result.error}</p>
                    <button type="button" className={button} onClick={() => setListAttempt((value) => value + 1)}>Retry search</button>
                  </div>
                  : result.rows?.length ? (
                    <ul aria-label="Eligible contacts" className="nx-scroll max-h-[min(50dvh,32rem)] space-y-1 overflow-y-auto overscroll-contain p-2">
                      {result.rows.map((contact) => (
                        <li key={contact.id}>
                          <button type="button" aria-pressed={selected?.id === contact.id} disabled={busy} onClick={() => select(contact)}
                            className={`flex min-h-14 w-full items-center justify-between gap-2 rounded-xl border p-2 text-start transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)] ${selected?.id === contact.id
                              ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)]"
                              : "border-transparent hover:bg-[var(--nx-surface-raised)]"}`}>
                            <ContactIdentity contact={contact} />
                            {selected?.id === contact.id && <span className="shrink-0 text-xs font-semibold text-[var(--ag-green-strong)]">Selected</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : <p role="status" className="p-4 text-sm text-[var(--nx-muted)]">No eligible contacts found on this page.</p>}
                {(result?.totalPages ?? 1) > 1 && (
                  <nav aria-label="Contact result pages" className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nx-border)] p-3 text-xs text-[var(--nx-muted)]">
                    <button type="button" className={button} disabled={busy || page === 1} onClick={() => setPage((value) => value - 1)}><ChevronLeft aria-hidden="true" className="size-4 rtl:rotate-180" /> Previous</button>
                    <span>Page {page} of {result?.totalPages}</span>
                    <button type="button" className={button} disabled={busy || page >= (result?.totalPages ?? 1)} onClick={() => setPage((value) => value + 1)}>Next <ChevronRight aria-hidden="true" className="size-4 rtl:rotate-180" /></button>
                  </nav>
                )}
              </section>

              <section aria-labelledby="review-heading" className={`${section} min-w-0 self-start p-4 lg:sticky lg:top-[4.5rem]`}>
                <h2 id="review-heading" className="mb-3 text-base font-semibold">Review merge</h2>
                <div className="space-y-3">
                  <div className="rounded-xl border border-[var(--nx-border)] p-3">
                    <h3 className="mb-2 text-xs font-semibold text-[var(--nx-muted)]">Contact to merge</h3>
                    <ContactIdentity contact={source} />
                  </div>
                  <div className="rounded-xl border border-[var(--nx-border)] p-3">
                    <h3 className="mb-2 text-xs font-semibold text-[var(--nx-muted)]">Primary contact to keep</h3>
                    {selected ? <ContactIdentity contact={selected} /> : <p className="text-sm text-[var(--nx-muted)]">Select a contact from the results.</p>}
                  </div>
                  <p className="text-sm leading-6 text-[var(--nx-muted)]">The source and its linked identities will appear under the primary profile. The source will no longer appear as a separate contact in the main list.</p>
                  {selected && <label className="flex items-start gap-2 text-sm leading-5">
                    <input type="checkbox" disabled={busy} checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-emerald-700" />
                    I confirm these profiles belong to the same person.
                  </label>}
                  {mergeError && <p role="alert" className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-sm text-red-800 dark:text-red-200">{mergeError}</p>}
                  <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--nx-border)] pt-3">
                    {!busy && <Link href="/contacts" className={button}>Cancel</Link>}
                    <button type="button" disabled={!selected || !confirmed || busy} onClick={() => void merge()} className={`${button} nx-workspace-button-primary`}>
                      <Link2 aria-hidden="true" className="size-4" /> {busy ? "Merging…" : "Merge contacts"}
                    </button>
                  </div>
                </div>
              </section>
            </div>
            </>
          )}
      </div>
    </DashboardShell>
  );
}
