"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Download, Layers, MessageCircle, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import type { ApiResponse } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError, API_BASE, getBrowserAccessToken } from "../../src/lib/api";
import { inboxDestination, navigatePlatform, platformAppHref } from "../../src/lib/platformOrigins";
import { formatRelativeTime } from "../../src/lib/utils";

type LifecycleStage =
  | "LEAD"
  | "PROSPECT"
  | "CUSTOMER"
  | "REPEAT_CUSTOMER"
  | "VIP"
  | "CHURNED";

const STAGE_STYLES: Record<LifecycleStage, string> = {
  LEAD: "bg-slate-100 text-slate-700",
  PROSPECT: "bg-blue-50 text-blue-700",
  CUSTOMER: "bg-emerald-50 text-emerald-700",
  REPEAT_CUSTOMER: "bg-emerald-100 text-emerald-800",
  VIP: "bg-amber-100 text-amber-800",
  CHURNED: "bg-red-50 text-red-700",
};

const STAGE_LABELS: Record<LifecycleStage, string> = {
  LEAD: "Lead",
  PROSPECT: "Prospect",
  CUSTOMER: "Customer",
  REPEAT_CUSTOMER: "Repeat",
  VIP: "VIP",
  CHURNED: "Churned",
};

interface Contact {
  id: string;
  phoneNumber: string;
  name: string;
  email: string | null;
  tags: string[];
  optedOut: boolean;
  optedOutAt: string | null;
  optedInAt?: string | null;
  optInSource?: string | null;
  lifecycleStage: LifecycleStage;
  source: string | null;
  createdAt: string;
  lastInteractionAt?: string | null;
}

const CALLBACK_TAG = "callback-requested";
const PAGE_SIZE = 100;
const controlClass = "inline-flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 text-xs font-semibold text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-raised)] active:bg-[var(--nx-control-selected)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-50";
const primaryControlClass = "inline-flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 active:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-50";
const fieldClass = "min-h-9 w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-1.5 text-sm text-[var(--nx-text)]";

async function contactsRequest(path: string, options: RequestInit = {}) {
  async function send(token: string | null) {
    if (!token) throw new ApiClientError("UNAUTHORIZED", 401, "Sign in to manage contacts.");
    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await response.json().catch(() => null) as ApiResponse<Contact[]> | null;
    return { response, body };
  }

  let { response, body } = await send(await getBrowserAccessToken());
  if (response.status === 401 && body?.error?.code === "TOKEN_EXPIRED") {
    ({ response, body } = await send(await getBrowserAccessToken(true)));
  }
  if (!response.ok || !body?.success) {
    throw new ApiClientError(body?.error?.code ?? "UNKNOWN", response.status,
      body?.error?.message ?? `Contact request failed (${response.status}).`);
  }
  return body;
}

function contactQuery(source: string, callback: boolean, page: number, limit = PAGE_SIZE) {
  const query = new URLSearchParams({ limit: String(limit), page: String(page) });
  if (source) query.set("source", source);
  if (callback) query.set("tag", CALLBACK_TAG);
  return `/api/v1/contacts?${query}`;
}

// Where consent came from. Matches the API's opt-in sources.
const OPT_IN_LABELS: Record<string, string> = {
  inbound_message: "Messaged you first",
  replied_start: "Replied START",
  widget: "Website chat button",
  link: "Opt-in link or QR",
  website_form: "Website form",
  checkout: "Checkout or order",
  in_store: "In store",
  qr_code: "QR code or click-to-chat",
  manual: "Added by hand",
  imported: "Imported list",
  api: "API",
  other: "Other",
};
const MANUAL_OPT_IN = ["website_form", "checkout", "in_store", "qr_code", "manual", "imported", "other"] as const;
const optInLabel = (s: string) => (s.startsWith("link:") ? `Opt-in link (${s.slice(5)})` : OPT_IN_LABELS[s] ?? s);
const today = () => new Date().toISOString().slice(0, 10);

const SOURCE_LABELS: Record<string, string> = {
  WEBSITE: "Website",
  META_ADS: "Meta Ads",
  INSTAGRAM_ADS: "Instagram Ads",
  WEBSITE_FORM: "Website Form",
  WEBSITE_CHATBOT: "Website Chatbot",
  AI_CALLING: "AI Calling",
  EMAIL_MARKETING: "Email Marketing",
  SMS_MARKETING: "SMS Marketing",
  WHATSAPP: "WhatsApp",
  MANUAL: "Manual",
  IMPORT: "Import",
  API: "API",
};

export default function ContactsPage() {
  const router = useRouter();
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"],
  });
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [importFile, setImportFile] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [sourceFilter, setSourceFilter] = useState("");
  const [callbackOnly, setCallbackOnly] = useState(false);
  const [callbackCount, setCallbackCount] = useState<number | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [editContact, setEditContact] = useState<Contact | null>(null);
  const [openingContact, setOpeningContact] = useState<string | null>(null);
  const [deletingContact, setDeletingContact] = useState<string | null>(null);
  // Identity merge: the contact currently being linked into another (T-043).
  const [mergeAliasId, setMergeAliasId] = useState<string | null>(null);

  function refresh() {
    setRevision((current) => current + 1);
  }

  useEffect(() => {
    if (!user) return;
    const request = new AbortController();
    const options = { signal: request.signal };
    setErr(null);
    setListLoading(true);
    void contactsRequest(contactQuery(sourceFilter, callbackOnly, page), options)
      .then(({ data, pagination }) => {
        if (request.signal.aborted) return;
        const nextTotal = pagination?.total ?? null;
        if (pagination && page > pagination.totalPages) {
          setPage(pagination.totalPages);
          return;
        }
        setContacts(data ?? []);
        setTotal(nextTotal);
        setTotalPages(pagination?.totalPages ?? 1);
        if (callbackOnly) setCallbackCount(nextTotal);
        setListLoading(false);
      })
      .catch((error: unknown) => {
        if (request.signal.aborted) return;
        setContacts([]);
        setTotal(null);
        setTotalPages(1);
        if (callbackOnly) setCallbackCount(null);
        setListLoading(false);
        setErr(error instanceof Error ? error.message : "Could not load contacts.");
      });
    if (!callbackOnly) {
      void contactsRequest(contactQuery(sourceFilter, true, 1, 1), options)
        .then(({ pagination }) => {
          if (!request.signal.aborted) setCallbackCount(pagination?.total ?? null);
        })
        .catch(() => {
          if (!request.signal.aborted) setCallbackCount(null);
        });
    }
    return () => request.abort();
  }, [user, sourceFilter, callbackOnly, page, revision]);

  function chooseCallbackFilter(next: boolean) {
    if (next === callbackOnly) return;
    setListLoading(true);
    setMergeAliasId(null);
    setPage(1);
    setCallbackOnly(next);
  }

  async function openConversation(contact: Contact) {
    if (!user || openingContact) return;
    const destination = inboxDestination(user.role, true);
    if (!destination) return;
    setOpeningContact(contact.id);
    setErr(null);
    try {
      const { conversations } = await api.get<{
        conversations: Array<{ id: string; channel: string }>;
      }>(`/api/v1/contacts/${encodeURIComponent(contact.id)}`);
      const conversation = conversations.find((chat) => chat.channel === "WHATSAPP");
      if (!conversation) {
        setErr(`No WhatsApp conversation is available for ${contact.name}.`);
        return;
      }
      const query = new URLSearchParams({ conversation: conversation.id });
      navigatePlatform(platformAppHref(`${destination}?${query}`), router.push);
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not open the WhatsApp conversation.");
    } finally {
      setOpeningContact(null);
    }
  }

  async function deleteContact(contact: Contact) {
    if (deletingContact || !confirm(`Delete ${contact.name} and their linked conversation history? This cannot be undone.`)) return;
    setDeletingContact(contact.id);
    setErr(null);
    try {
      await contactsRequest(`/api/v1/contacts/${encodeURIComponent(contact.id)}`, { method: "DELETE" });
      refresh();
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not delete the contact.");
    } finally {
      setDeletingContact(null);
    }
  }

  async function setStage(contactId: string, stage: LifecycleStage) {
    try {
      await api.patch(`/api/v1/contacts/${contactId}`, { lifecycleStage: stage });
      setContacts((cs) =>
        cs.map((c) => (c.id === contactId ? { ...c, lifecycleStage: stage } : c)),
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Update failed");
    }
  }

  async function reOptIn(contactId: string, name: string, optedOutAt: string | null) {
    if (
      !confirm(
        `Re-opt-in ${name}? Only do this if you have explicit consent from the customer. Marketing without consent violates Meta Commerce Policy.`,
      )
    )
      return;
    try {
      await api.post(`/api/v1/contacts/${contactId}/opt-in`, {
        consentConfirmed: true,
        expectedOptedOutAt: optedOutAt,
      });
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Re-opt-in failed");
    }
  }

  // Identity merge (T-043): link `aliasId` into `primaryId` — the alias then
  // hides from the list and shows under the primary's profile.
  async function mergeInto(aliasId: string, primaryId: string) {
    if (!primaryId || primaryId === aliasId) return;
    try {
      await api.post(`/api/v1/contacts/${primaryId}/merge`, { aliasId });
      setMergeAliasId(null);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Merge failed");
    }
  }

  async function downloadCsv() {
    setErr(null);
    try {
      const token = await getBrowserAccessToken();
      if (!token) throw new Error("Sign in to export contacts.");
      const res = await fetch(`${API_BASE}/api/v1/contacts/export.csv`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Export failed (${res.status}).`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `contacts-${today()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Could not export contacts.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} signOut={signOut} features={features}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Contacts</h1>
          <p className="text-sm text-[var(--nx-muted)]" aria-live="polite">
            {listLoading ? "Loading contacts…" : total === null ? `${contacts.length} shown` : `${total.toLocaleString()} ${total === 1 ? "contact" : "contacts"}`}
          </p>
        </div>
        {user.role !== "AGENT" && <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Contact actions">
          <input ref={fileInput} type="file" accept=".csv,text/csv" hidden onChange={async (event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file) return;
            try {
              setImportFile(await file.text());
            } catch {
              setErr("Could not read the CSV file.");
            }
          }} />
          <button type="button" onClick={() => fileInput.current?.click()} className={controlClass} aria-label="Import CSV">
            <Upload className="size-3.5" aria-hidden="true" /> Import
          </button>
          <button type="button" onClick={downloadCsv} className={controlClass} aria-label="Export CSV" title="Export all contacts to CSV">
            <Download className="size-3.5" aria-hidden="true" /> Export
          </button>
          <button type="button" onClick={() => setImportFile("")} className={controlClass} aria-label="Bulk import">
            <Layers className="size-3.5" aria-hidden="true" /> Bulk
          </button>
          <button type="button" onClick={() => setShowCreate((value) => !value)} className={primaryControlClass} aria-expanded={showCreate}>
            {showCreate ? <X className="size-3.5" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}
            {showCreate ? "Cancel" : "New contact"}
          </button>
        </div>}
      </header>

      {showCreate && (
        <CreateContactForm onSaved={() => { setShowCreate(false); refresh(); }} />
      )}

      {importFile !== null && (
        <BulkImportDrawer
          initialCsv={importFile}
          onClose={() => setImportFile(null)}
          onDone={() => { setImportFile(null); refresh(); }}
        />
      )}

      {editContact && <EditContactDialog
        key={editContact.id}
        contact={editContact}
        onClose={() => setEditContact(null)}
        onSaved={() => { setEditContact(null); refresh(); }}
      />}

      {err && (
        <div role="alert" className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-[var(--nx-text)]">
          {err}
        </div>
      )}

      <section aria-label="Contact list" className="overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nx-border)] p-2.5 sm:p-3">
          <div className="flex flex-wrap items-center gap-0.5 rounded-xl bg-[var(--nx-surface-raised)] p-0.5" role="group" aria-label="Contact filters">
            {([false, true] as const).map((callback) => <button
              key={String(callback)} type="button" onClick={() => chooseCallbackFilter(callback)} aria-pressed={callbackOnly === callback}
              className={`min-h-8 rounded-lg border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] ${callbackOnly === callback ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]" : "border-transparent text-[var(--nx-muted)] hover:text-[var(--nx-text)]"}`}
            >
              {callback ? "Callback requested" : "All"}
              {callback && callbackCount !== null && <span className="ml-1.5 tabular-nums">{callbackCount.toLocaleString()}</span>}
            </button>)}
          </div>
          <select value={sourceFilter} title="Filter by lead source" aria-label="Filter by lead source" className={controlClass} onChange={(event) => {
            setSourceFilter(event.target.value);
            setCallbackCount(null);
            setListLoading(true);
            setMergeAliasId(null);
            setPage(1);
          }}>
            <option value="">All sources</option>
            {Object.entries(SOURCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="max-h-[min(62dvh,42rem)] overflow-auto" tabIndex={0} role="region" aria-label="Scrollable contacts">
        <table className="w-full min-w-[54rem] text-sm" aria-busy={listLoading}>
          <thead className="sticky top-0 z-10 bg-[var(--nx-surface-raised)] text-left text-xs text-[var(--nx-muted)]">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Phone</th>
              <th className="px-4 py-3">Stage</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3">Tags</th>
              <th className="px-4 py-3">Opt-in</th>
              <th className="px-4 py-3">Last activity</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--nx-border)]">
            {!listLoading && contacts.map((c) => (
              <tr key={c.id}>
                <td className="px-4 py-3 font-medium">
                  <div className="flex items-center gap-1.5">
                    <span>{c.name}</span>
                    {user.role !== "AGENT" && (
                      <button
                        onClick={() =>
                          setMergeAliasId(mergeAliasId === c.id ? null : c.id)
                        }
                        title="Merge this contact into another person's profile"
                        className="text-[11px] text-slate-400 hover:text-indigo-600"
                      >
                        🔗
                      </button>
                    )}
                  </div>
                  {c.email && (
                    <div className="text-[11px] text-[var(--nx-muted)]">{c.email}</div>
                  )}
                  {mergeAliasId === c.id && (
                    <div className="mt-1 flex items-center gap-1">
                      <select
                        defaultValue=""
                        onChange={(e) => mergeInto(c.id, e.target.value)}
                        className="max-w-[160px] rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-1 py-0.5 text-[11px]"
                      >
                        <option value="">Merge into…</option>
                        {contacts
                          .filter((o) => o.id !== c.id)
                          .map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.name} ({o.phoneNumber})
                            </option>
                          ))}
                      </select>
                      <button
                        onClick={() => setMergeAliasId(null)}
                        className="text-[11px] text-slate-400 hover:underline"
                      >
                        cancel
                      </button>
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 font-mono text-xs">{c.phoneNumber}</td>
                <td className="px-4 py-3">
                  {user.role !== "AGENT" ? (
                    <select
                      value={c.lifecycleStage}
                      onChange={(e) =>
                        setStage(c.id, e.target.value as LifecycleStage)
                      }
                      className={`rounded-full px-2 py-0.5 text-xs ${STAGE_STYLES[c.lifecycleStage]} border-0 focus:ring-1 focus:ring-emerald-500`}
                    >
                      {(Object.keys(STAGE_LABELS) as LifecycleStage[]).map((s) => (
                        <option key={s} value={s}>
                          {STAGE_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${STAGE_STYLES[c.lifecycleStage]}`}
                    >
                      {STAGE_LABELS[c.lifecycleStage]}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3">
                  {c.source ? (
                    <span className="rounded-full bg-[var(--nx-surface-raised)] px-2 py-0.5 text-xs text-[var(--nx-muted)]">
                      {SOURCE_LABELS[c.source] ?? c.source}
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  {c.tags.length === 0 ? (
                    <span className="text-slate-400">—</span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {c.tags.map((t) => (
                        <span
                          key={t}
                          className="rounded-full bg-[var(--nx-surface-raised)] px-2 py-0.5 text-xs"
                        >
                          {t === CALLBACK_TAG ? "Callback requested" : t}
                        </span>
                      ))}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">
                  {c.optedOut ? (
                    <div className="space-y-1">
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                        Opted out
                      </span>
                      {c.optedOutAt && (
                        <div className="text-[11px] text-slate-500">
                          {new Date(c.optedOutAt).toLocaleDateString()}
                        </div>
                      )}
                      {user.role !== "AGENT" && (
                        <button
                          onClick={() => reOptIn(c.id, c.name, c.optedOutAt)}
                          className="block text-[11px] text-emerald-700 hover:underline"
                          title="Only re-opt-in with explicit consent (Meta policy)"
                        >
                          Re-opt-in
                        </button>
                      )}
                    </div>
                  ) : c.optInSource ? (
                    <div className="space-y-0.5">
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">{optInLabel(c.optInSource)}</span>
                      {c.optedInAt && <div className="text-[11px] text-slate-500">{new Date(c.optedInAt).toLocaleDateString()}</div>}
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500">Not recorded</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-[var(--nx-muted)]">
                  {c.lastInteractionAt && Number.isFinite(Date.parse(c.lastInteractionAt)) ? <time dateTime={c.lastInteractionAt} title={new Date(c.lastInteractionAt).toLocaleString()}>{formatRelativeTime(c.lastInteractionAt)}</time> : "—"}
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-1.5">
                    <button type="button" className={controlClass} onClick={() => void openConversation(c)} disabled={openingContact !== null}>
                      <MessageCircle className="size-3.5" aria-hidden="true" />{openingContact === c.id ? "Opening…" : "Message"}
                    </button>
                    {user.role !== "AGENT" && <button type="button" className={controlClass} onClick={() => setEditContact(c)}>
                      <Pencil className="size-3.5" aria-hidden="true" /> Edit
                    </button>}
                    {user.role === "BUSINESS_ADMIN" && <button type="button" className={controlClass} onClick={() => void deleteContact(c)} disabled={deletingContact !== null}>
                      <Trash2 className="size-3.5 text-red-500" aria-hidden="true" /> {deletingContact === c.id ? "Deleting…" : "Delete"}
                    </button>}
                  </div>
                </td>
              </tr>
            ))}
            {listLoading && <tr><td colSpan={8} className="px-4 py-10 text-center text-[var(--nx-muted)]">Loading contacts…</td></tr>}
            {!listLoading && contacts.length === 0 && !err && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-sm text-[var(--nx-muted)]">
                  {callbackOnly ? "No contacts marked for callback." : sourceFilter ? "No contacts from this source." : "No contacts yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
        {totalPages > 1 && <footer className="flex items-center justify-between gap-3 border-t border-[var(--nx-border)] p-2.5 text-xs text-[var(--nx-muted)] sm:p-3">
          <span>Page {page} of {totalPages}</span>
          <div className="flex gap-1.5">
            <button type="button" className={controlClass} disabled={listLoading || page === 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-3.5" aria-hidden="true" /> Previous</button>
            <button type="button" className={controlClass} disabled={listLoading || page === totalPages} onClick={() => setPage(page + 1)}>Next <ChevronRight className="size-3.5" aria-hidden="true" /></button>
          </div>
        </footer>}
      </section>
    </DashboardShell>
  );
}

function EditContactDialog({ contact, onClose, onSaved }: {
  contact: Contact;
  onClose: () => void;
  onSaved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(contact.name);
  const [email, setEmail] = useState(contact.email ?? "");
  const [tagsInput, setTagsInput] = useState(contact.tags.filter((tag) => tag !== CALLBACK_TAG).join(", "));
  const [callbackRequested, setCallbackRequested] = useState(contact.tags.includes(CALLBACK_TAG));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const nextName = name.trim();
    const nextEmail = email.trim() || null;
    const tags = [...new Set(tagsInput.split(",").map((tag) => tag.trim()).filter((tag) => tag && tag !== CALLBACK_TAG))];
    if (callbackRequested) tags.push(CALLBACK_TAG);
    if (!nextName || tags.length > 20 || tags.some((tag) => tag.length > 40)) {
      setError("Enter a name and at most 20 tags, with up to 40 characters per tag.");
      return;
    }
    const patch = {
      ...(nextName !== contact.name ? { name: nextName } : {}),
      ...(nextEmail !== contact.email ? { email: nextEmail } : {}),
      ...(tags.length !== contact.tags.length || tags.some((tag) => !contact.tags.includes(tag)) ? { tags } : {}),
    };
    if (Object.keys(patch).length === 0) return onClose();
    setSaving(true);
    setError(null);
    try {
      await api.patch(`/api/v1/contacts/${encodeURIComponent(contact.id)}`, patch);
      onSaved();
    } catch (error) {
      setError(error instanceof ApiClientError ? error.message : "Could not update the contact.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="edit-contact-title" onClose={onClose} onCancel={(event) => { if (saving) event.preventDefault(); }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55">
      <div className="mb-4 flex items-center justify-between gap-3 border-b border-[var(--nx-border)] pb-3">
        <h2 id="edit-contact-title" className="text-lg font-semibold">Edit contact</h2>
        <button type="button" aria-label="Close" disabled={saving} onClick={() => dialog.current?.close()} className={controlClass}><X className="size-4" aria-hidden="true" /></button>
      </div>
      <form className="space-y-3" onSubmit={(event) => void save(event)}>
        <label className="block text-xs font-semibold">Full name<input className={`${fieldClass} mt-1`} required maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="block text-xs font-semibold">Email<input className={`${fieldClass} mt-1`} type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label className="block text-xs font-semibold">Tags <span className="font-normal text-[var(--nx-muted)]">(comma separated)</span><input className={`${fieldClass} mt-1`} value={tagsInput} onChange={(event) => setTagsInput(event.target.value)} /></label>
        <label className="flex items-center gap-2 rounded-xl border border-[var(--nx-border)] p-2.5 text-sm font-medium">
          <input type="checkbox" checked={callbackRequested} onChange={(event) => setCallbackRequested(event.target.checked)} className="accent-emerald-600" /> Callback requested
        </label>
        {error && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className={controlClass} disabled={saving} onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className={primaryControlClass} disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
        </div>
      </form>
    </dialog>
  );
}

function CreateContactForm({ onSaved }: { onSaved: () => void }) {
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [optInSource, setOptInSource] = useState("");
  const [optedInAt, setOptedInAt] = useState(today());
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const tags = tagsInput
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      await api.post("/api/v1/contacts", {
        phoneNumber: phone.trim(),
        name: name.trim(),
        email: email.trim() || undefined,
        tags,
        ...(optInSource ? { optInSource, optedInAt } : {}),
      });
      onSaved();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mb-6 grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-4 md:grid-cols-4"
    >
      <input
        placeholder="+919876543210"
        required
        pattern="^\+?[1-9]\d{6,14}$"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        className="rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      <input
        placeholder="Full name"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      <input
        placeholder="Email (optional)"
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        className="rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      <input
        placeholder="Tags (comma)"
        value={tagsInput}
        onChange={(e) => setTagsInput(e.target.value)}
        className="rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      <select aria-label="Opt-in source" value={optInSource} onChange={(e) => setOptInSource(e.target.value)}
        className="rounded-md border border-slate-300 px-3 py-2 text-sm">
        <option value="">Opt-in: not recorded</option>
        {MANUAL_OPT_IN.map((k) => <option key={k} value={k}>Opt-in: {OPT_IN_LABELS[k]}</option>)}
      </select>
      <input type="date" aria-label="Opt-in date" value={optedInAt} max={today()} disabled={!optInSource}
        onChange={(e) => setOptedInAt(e.target.value)} className="rounded-md border border-slate-300 px-3 py-2 text-sm disabled:opacity-50" />
      <button
        type="submit"
        disabled={busy}
        className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-60"
      >
        {busy ? "Saving…" : "Save"}
      </button>
      {err && (
        <div className="md:col-span-4 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-700">
          {err}
        </div>
      )}
    </form>
  );
}

// ---------------------------------------------------------------------------
// Bulk CSV import drawer.
//
// Flow:
//   1. Operator pastes CSV OR uploads a .csv file.
//   2. We parse rows (native parser — no library), detect a header row.
//   3. Operator confirms column mapping (which column is phone / name / email / tags).
//      We auto-pick by header name when obvious.
//   4. Preview shows valid + invalid rows (and WHY invalid).
//   5. Confirm sends valid rows to POST /contacts/bulk-import.
//   6. Result panel: created + skipped (duplicates) + invalid counts.
//
// Validation here matches the backend's bulkImportSchema (phone E.164-ish,
// name 1-120 chars, optional email, optional tags). The backend ALSO
// validates — UI checks are just for early feedback.
// ---------------------------------------------------------------------------

type ImportField = "phoneNumber" | "name" | "email" | "tags" | "_ignore";

interface ParsedRow {
  raw: string[];
  /** post-mapping fields */
  phoneNumber: string;
  name: string;
  email: string;
  tags: string[];
  errors: string[];
}

const FIELD_LABELS: Record<ImportField, string> = {
  phoneNumber: "Phone (E.164, e.g. +15551234567)",
  name: "Name",
  email: "Email (optional)",
  tags: "Tags (semicolon-separated, optional)",
  _ignore: "— ignore —",
};

function autoMapHeader(header: string): ImportField {
  const h = header.trim().toLowerCase();
  if (
    /^(phone|mobile|whatsapp|wa|number|tel|msisdn|contact)\b/.test(h) ||
    h.includes("phone") ||
    h.includes("mobile")
  ) {
    return "phoneNumber";
  }
  if (/^(name|full[\s_-]?name|customer|contact[\s_-]?name)/.test(h)) {
    return "name";
  }
  if (/^email|mail/.test(h)) return "email";
  if (/^tag|label|categor/.test(h)) return "tags";
  return "_ignore";
}

function parseCsv(text: string): string[][] {
  // Simple CSV: handle quoted fields with embedded commas. No multi-line
  // quoted fields (rare in contact lists). Strip BOM.
  const cleaned = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  for (const line of cleaned.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const fields: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else {
        if (ch === ",") {
          fields.push(cur.trim());
          cur = "";
        } else if (ch === '"') {
          inQuotes = true;
        } else {
          cur += ch;
        }
      }
    }
    fields.push(cur.trim());
    rows.push(fields);
  }
  return rows;
}

function normalizePhone(raw: string): string {
  // Strip everything except digits and a leading +. If the input has
  // no + but starts with country code (1, 91, etc.) we don't guess —
  // the backend's E.164 check will reject it and the operator sees why.
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/[^\d]/g, "");
  if (!digits) return "";
  return (hasPlus ? "+" : "") + digits;
}

function validateRow(row: ParsedRow): string[] {
  const errors: string[] = [];
  if (!row.phoneNumber) {
    errors.push("phone is empty");
  } else if (!/^\+?\d{8,15}$/.test(row.phoneNumber)) {
    errors.push("phone must be 8–15 digits, optional leading +");
  }
  if (!row.name) {
    errors.push("name is empty");
  } else if (row.name.length > 120) {
    errors.push("name exceeds 120 chars");
  }
  if (row.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email)) {
    errors.push("email is not valid");
  }
  return errors;
}

function BulkImportDrawer({
  initialCsv,
  onClose,
  onDone,
}: {
  initialCsv: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<"paste" | "map" | "preview" | "done">("paste");
  // Like Meta asks: say where these people agreed to hear from you.
  const [importOptInSource, setImportOptInSource] = useState<string>("imported");
  const [importOptInDate, setImportOptInDate] = useState(today());
  const [importConsent, setImportConsent] = useState(false);
  const [csvText, setCsvText] = useState(initialCsv);
  const [rawRows, setRawRows] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(true);
  const [mapping, setMapping] = useState<ImportField[]>([]);
  const [parsed, setParsed] = useState<ParsedRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    created: number;
    skipped: number;
    invalid: number;
  } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      setCsvText(text);
    };
    reader.readAsText(file);
  }

  function goToMap() {
    const rows = parseCsv(csvText);
    if (rows.length === 0) {
      setErr("No rows found. Paste CSV text or upload a file.");
      return;
    }
    setRawRows(rows);
    setMapping(rows[0].map((h) => autoMapHeader(h)));
    setErr(null);
    setStep("map");
  }

  function goToPreview() {
    const dataRows = hasHeader ? rawRows.slice(1) : rawRows;
    const idx: Record<ImportField, number> = {
      phoneNumber: mapping.indexOf("phoneNumber"),
      name: mapping.indexOf("name"),
      email: mapping.indexOf("email"),
      tags: mapping.indexOf("tags"),
      _ignore: -1,
    };
    if (idx.phoneNumber < 0 || idx.name < 0) {
      setErr("Map at least one column to Phone and one to Name.");
      return;
    }
    const out: ParsedRow[] = dataRows.map((cols) => {
      const phoneRaw = idx.phoneNumber >= 0 ? cols[idx.phoneNumber] ?? "" : "";
      const nameRaw = idx.name >= 0 ? cols[idx.name] ?? "" : "";
      const emailRaw = idx.email >= 0 ? cols[idx.email] ?? "" : "";
      const tagsRaw = idx.tags >= 0 ? cols[idx.tags] ?? "" : "";
      const row: ParsedRow = {
        raw: cols,
        phoneNumber: normalizePhone(phoneRaw),
        name: nameRaw.trim().slice(0, 120),
        email: emailRaw.trim(),
        tags: tagsRaw
          .split(/[;,]/)
          .map((t) => t.trim())
          .filter(Boolean),
        errors: [],
      };
      row.errors = validateRow(row);
      return row;
    });
    setParsed(out);
    setErr(null);
    setStep("preview");
  }

  async function commit() {
    const valid = parsed.filter((r) => r.errors.length === 0);
    const invalid = parsed.length - valid.length;
    if (valid.length === 0) {
      setErr("No valid rows to import. Fix the errors above and retry.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      // Chunk at 500 rows per request — backend cap is 1000, this stays well under.
      const chunkSize = 500;
      let created = 0;
      let skipped = 0;
      for (let i = 0; i < valid.length; i += chunkSize) {
        const chunk = valid.slice(i, i + chunkSize);
        const resp = await api.post<{ created: number; skipped: number }>(
          "/api/v1/contacts/bulk-import",
          {
            contacts: chunk.map((r) => ({
              phoneNumber: r.phoneNumber,
              name: r.name,
              email: r.email || undefined,
              tags: r.tags.length ? r.tags : undefined,
            })),
            optIn: { source: importOptInSource, date: importOptInDate },
          },
        );
        created += resp.created;
        skipped += resp.skipped;
      }
      setResult({ created, skipped, invalid });
      setStep("done");
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="bulk-import-title" onClose={step === "done" ? onDone : onClose} onCancel={(event) => { if (busy) event.preventDefault(); }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55">
        <header className="flex items-center justify-between border-b border-[var(--nx-border)] px-4 py-3">
          <h2 id="bulk-import-title" className="text-base font-semibold">
            Bulk import contacts
            <span className="ml-2 text-xs font-normal text-slate-500">
              Step {step === "paste" ? 1 : step === "map" ? 2 : step === "preview" ? 3 : 4} of 4
            </span>
          </h2>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            aria-label="Close"
            disabled={busy}
            className={controlClass}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        {err && (
          <div className="mx-4 mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {err}
          </div>
        )}

        {step === "paste" && (
          <div className="space-y-4 px-4 py-4">
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Upload .csv file
                <input
                  type="file"
                  accept=".csv,text/csv"
                  onChange={onFile}
                  className="mt-1 block w-full text-xs"
                />
              </label>
            </div>
            <div className="text-center text-[10px] uppercase tracking-wide text-slate-400">
              or
            </div>
            <label className="block text-xs font-medium text-slate-700">
              Paste CSV (first row should be the header)
              <textarea
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                rows={10}
                placeholder={"phone,name,email,tags\n+15551234567,Sid,sid@example.com,vip;trial\n+919876543210,Anjali,,prospect"}
                className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono text-xs focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={goToMap}
                disabled={!csvText.trim()}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Next: map columns →
              </button>
            </div>
          </div>
        )}

        {step === "map" && (
          <div className="space-y-3 px-4 py-4">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={hasHeader}
                onChange={(e) => setHasHeader(e.target.checked)}
              />
              First row is a header (skip it when importing)
            </label>
            <div className="overflow-x-auto rounded-md border border-slate-200">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-slate-700">
                  <tr>
                    {rawRows[0]?.map((col, i) => (
                      <th key={i} className="border-b border-slate-200 px-2 py-2 text-left">
                        <div className="font-mono text-[10px] text-slate-500">
                          column {i + 1}
                        </div>
                        <div className="font-semibold">{col}</div>
                        <select
                          value={mapping[i] ?? "_ignore"}
                          onChange={(e) =>
                            setMapping((m) => {
                              const next = [...m];
                              next[i] = e.target.value as ImportField;
                              return next;
                            })
                          }
                          className="mt-1 w-full rounded border border-slate-300 px-1 py-1 text-[10px]"
                        >
                          {(Object.keys(FIELD_LABELS) as ImportField[]).map((f) => (
                            <option key={f} value={f}>
                              {FIELD_LABELS[f]}
                            </option>
                          ))}
                        </select>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(hasHeader ? rawRows.slice(1, 4) : rawRows.slice(0, 4)).map(
                    (row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td
                            key={ci}
                            className="max-w-[180px] truncate border-b border-slate-100 px-2 py-1.5 text-slate-700"
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
              <div className="border-t border-slate-200 px-2 py-1 text-[10px] text-slate-500">
                Showing first 3 data rows for preview (out of {hasHeader ? rawRows.length - 1 : rawRows.length} total)
              </div>
            </div>
            <div className="flex justify-between gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => setStep("paste")}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
              >
                ← Back
              </button>
              <button
                type="button"
                onClick={goToPreview}
                className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
              >
                Next: validate → preview
              </button>
            </div>
          </div>
        )}

        {step === "preview" && (
          <div className="space-y-3 px-4 py-4">
            {(() => {
              const ok = parsed.filter((r) => r.errors.length === 0);
              const bad = parsed.filter((r) => r.errors.length > 0);
              return (
                <>
                  <div className="flex gap-3 text-xs">
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">
                      {ok.length} valid
                    </span>
                    {bad.length > 0 && (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800">
                        {bad.length} invalid
                      </span>
                    )}
                  </div>
                  {bad.length > 0 && (
                    <div className="max-h-40 overflow-y-auto rounded-md border border-red-200 bg-red-50 p-2 text-[11px]">
                      <div className="mb-1 font-semibold text-red-800">
                        Invalid rows (will be skipped)
                      </div>
                      <ul className="space-y-1">
                        {bad.slice(0, 10).map((r, i) => (
                          <li key={i} className="text-red-700">
                            <span className="font-mono">{r.raw.join(", ").slice(0, 80)}</span>{" "}
                            — {r.errors.join("; ")}
                          </li>
                        ))}
                        {bad.length > 10 && (
                          <li className="italic">…and {bad.length - 10} more</li>
                        )}
                      </ul>
                    </div>
                  )}
                  <div className="max-h-60 overflow-y-auto rounded-md border border-slate-200">
                    <table className="min-w-full text-xs">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="border-b border-slate-200 px-2 py-1 text-left">Phone</th>
                          <th className="border-b border-slate-200 px-2 py-1 text-left">Name</th>
                          <th className="border-b border-slate-200 px-2 py-1 text-left">Email</th>
                          <th className="border-b border-slate-200 px-2 py-1 text-left">Tags</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ok.slice(0, 50).map((r, i) => (
                          <tr key={i}>
                            <td className="border-b border-slate-100 px-2 py-1 font-mono">{r.phoneNumber}</td>
                            <td className="border-b border-slate-100 px-2 py-1">{r.name}</td>
                            <td className="border-b border-slate-100 px-2 py-1">{r.email || "—"}</td>
                            <td className="border-b border-slate-100 px-2 py-1">{r.tags.join(", ") || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {ok.length > 50 && (
                      <div className="border-t border-slate-200 px-2 py-1 text-[10px] text-slate-500">
                        Showing first 50 of {ok.length} valid rows. All will be imported.
                      </div>
                    )}
                  </div>
                  <fieldset className="space-y-2 rounded-md border border-slate-200 p-3">
                    <legend className="px-1 text-xs font-semibold text-slate-700">Consent</legend>
                    <div className="flex flex-wrap gap-2">
                      <label className="text-xs text-slate-600">Where they opted in
                        <select value={importOptInSource} onChange={(e) => setImportOptInSource(e.target.value)}
                          className="ml-2 rounded-md border border-slate-300 px-2 py-1 text-sm">
                          {MANUAL_OPT_IN.map((k) => <option key={k} value={k}>{OPT_IN_LABELS[k]}</option>)}
                        </select>
                      </label>
                      <label className="text-xs text-slate-600">On
                        <input type="date" value={importOptInDate} max={today()} onChange={(e) => setImportOptInDate(e.target.value)}
                          className="ml-2 rounded-md border border-slate-300 px-2 py-1 text-sm" />
                      </label>
                    </div>
                    <label className="flex items-start gap-2 text-xs text-slate-700">
                      <input type="checkbox" checked={importConsent} onChange={(e) => setImportConsent(e.target.checked)} className="mt-0.5" />
                      These people agreed to get WhatsApp messages from us. Messaging people without consent can get the number blocked by Meta.
                    </label>
                  </fieldset>
                  <div className="flex justify-between gap-2 border-t border-slate-200 pt-3">
                    <button
                      type="button"
                      onClick={() => setStep("map")}
                      className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                    >
                      ← Back
                    </button>
                    <button
                      type="button"
                      onClick={() => void commit()}
                      disabled={busy || ok.length === 0 || !importConsent || !importOptInDate}
                      className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {busy ? "Importing…" : `Import ${ok.length} contacts`}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {step === "done" && result && (
          <div className="space-y-3 px-4 py-6 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-600 text-lg text-white">
              ✓
            </div>
            <h3 className="text-sm font-semibold text-slate-900">Import complete</h3>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded border border-emerald-200 bg-emerald-50 p-2">
                <div className="text-lg font-semibold text-emerald-800">{result.created}</div>
                <div className="text-emerald-700">Created</div>
              </div>
              <div className="rounded border border-amber-200 bg-amber-50 p-2">
                <div className="text-lg font-semibold text-amber-800">{result.skipped}</div>
                <div className="text-amber-700">Duplicates skipped</div>
              </div>
              <div className="rounded border border-red-200 bg-red-50 p-2">
                <div className="text-lg font-semibold text-red-800">{result.invalid}</div>
                <div className="text-red-700">Invalid (not sent)</div>
              </div>
            </div>
            <div className="border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={onDone}
                className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
              >
                Done
              </button>
            </div>
          </div>
        )}
    </dialog>
  );
}
