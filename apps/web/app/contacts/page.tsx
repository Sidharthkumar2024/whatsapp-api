"use client";

import { type ChangeEvent, FormEvent, Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, ClipboardPaste, Download, FileSpreadsheet, FileUp, Layers, Link2, MessageCircle, Pencil, Plus, Search, Sheet, Trash2, Upload, X } from "lucide-react";
import { Permissions } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { ListPagination } from "../../src/components/ListPagination";
import { api, ApiClientError, API_BASE, getBrowserAccessToken } from "../../src/lib/api";
import { inboxDestination, navigatePlatform, platformAppHref } from "../../src/lib/platformOrigins";
import { cn, formatRelativeTime } from "../../src/lib/utils";
import { contactChannel, contactDisplayName, contactIdentityLabel } from "../../src/lib/contactIdentity";
import { contactsRequest } from "./contactRequests";

type LifecycleStage =
  | "LEAD"
  | "PROSPECT"
  | "CUSTOMER"
  | "REPEAT_CUSTOMER"
  | "VIP"
  | "CHURNED";

const STAGE_STYLES: Record<LifecycleStage, string> = {
  LEAD: "bg-slate-100 text-slate-700 [[data-portal-appearance=dark]_&]:bg-slate-800 [[data-portal-appearance=dark]_&]:text-slate-100",
  PROSPECT: "bg-blue-50 text-blue-700 [[data-portal-appearance=dark]_&]:bg-blue-950 [[data-portal-appearance=dark]_&]:text-blue-200",
  CUSTOMER: "bg-emerald-50 text-emerald-700 [[data-portal-appearance=dark]_&]:bg-emerald-950 [[data-portal-appearance=dark]_&]:text-emerald-200",
  REPEAT_CUSTOMER: "bg-emerald-100 text-emerald-800 [[data-portal-appearance=dark]_&]:bg-emerald-950 [[data-portal-appearance=dark]_&]:text-emerald-200",
  VIP: "bg-amber-100 text-amber-800 [[data-portal-appearance=dark]_&]:bg-amber-950 [[data-portal-appearance=dark]_&]:text-amber-200",
  CHURNED: "bg-red-50 text-red-700 [[data-portal-appearance=dark]_&]:bg-red-950 [[data-portal-appearance=dark]_&]:text-red-200",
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
  channel?: string;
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

interface ImportFile { name: string; csv: string }

const CALLBACK_TAG = "callback-requested";
const DEFAULT_PAGE_SIZE = 10;
const controlClass = "inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 text-sm font-semibold text-[var(--nx-text)] transition-colors hover:bg-[var(--nx-surface-raised)] active:bg-[var(--nx-control-selected)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-50";
const primaryControlClass = "inline-flex min-h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-emerald-700 px-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 active:bg-emerald-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-50";
const fieldClass = "min-h-9 w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-1.5 text-sm text-[var(--nx-text)]";
const rowChipClass = "inline-flex max-w-full items-center rounded-xl border px-2.5 py-1 text-xs font-medium leading-4 [overflow-wrap:anywhere]";
const neutralRowChipClass = cn(rowChipClass, "border-[var(--nx-border)] bg-[var(--nx-surface-raised)] text-[var(--nx-text)]");
const rowDateClass = "block whitespace-nowrap text-[11px] leading-5 tabular-nums text-[var(--nx-muted)]";

interface ContactFilters { source: string; stage: string; search: string }

function contactQuery({ source, stage, search }: ContactFilters, callback: boolean, page: number, limit: number) {
  const query = new URLSearchParams({ limit: String(limit), page: String(page) });
  if (source) query.set("source", source);
  if (stage) query.set("lifecycleStage", stage);
  if (search) query.set("search", search);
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
  LEAD_PORTAL: "Lead source",
  WEBSITE_CHATBOT: "Website Chatbot",
  AI_CALLING: "AI Calling",
  EMAIL_MARKETING: "Email Marketing",
  SMS_MARKETING: "SMS Marketing",
  WHATSAPP: "WhatsApp",
  CTWA: "Click-to-WhatsApp Ad",
  INSTAGRAM: "Instagram",
  FACEBOOK: "Facebook Messenger",
  WEBCHAT: "Website Chat",
  TELEGRAM: "Telegram",
  MANUAL: "Manual",
  IMPORT: "Import",
  API: "API",
};

export default function ContactsPage() {
  return <Suspense fallback={<p role="status" className="p-6 text-sm text-[var(--nx-muted)]">Loading contacts…</p>}><ContactsRoute /></Suspense>;
}

function ContactsRoute() {
  const params = useSearchParams();
  const initialSearch = (params?.get("search") ?? "").trim().slice(0, 80);
  return <ContactsWorkspace key={initialSearch} initialSearch={initialSearch} />;
}

function ContactsWorkspace({ initialSearch }: { initialSearch: string }) {
  const router = useRouter();
  const { user, access, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"],
  });
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [importFile, setImportFile] = useState<ImportFile | null>(null);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [sourceFilter, setSourceFilter] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [search, setSearch] = useState(searchInput);
  const [callbackOnly, setCallbackOnly] = useState(false);
  const [callbackCount, setCallbackCount] = useState<number | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [revision, setRevision] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [editContact, setEditContact] = useState<Contact | null>(null);
  const [openingContact, setOpeningContact] = useState<string | null>(null);
  const [deletingContact, setDeletingContact] = useState<string | null>(null);
  const canMerge = user?.role !== "AGENT" && (!access || access.permissions.includes(Permissions.CONTACT_CREATE));

  function refresh() {
    setRevision((current) => current + 1);
  }

  // Search waits until typing pauses, so each key press is not a request.
  useEffect(() => {
    const next = searchInput.trim().slice(0, 80);
    if (next === search) return;
    const timer = window.setTimeout(() => {
      setListLoading(true);
      setCallbackCount(null);
      setPage(1);
      setSearch(next);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, search]);

  useEffect(() => {
    if (!user) return;
    const filters = { source: sourceFilter, stage: stageFilter, search };
    const request = new AbortController();
    const options = { signal: request.signal };
    setErr(null);
    setListLoading(true);
    void contactsRequest<Contact[]>(contactQuery(filters, callbackOnly, page, pageSize), options)
      .then(({ data, pagination }) => {
        if (request.signal.aborted) return;
        const nextTotal = pagination?.total ?? null;
        if (pagination && page > pagination.totalPages) {
          setPage(pagination.totalPages);
          return;
        }
        setContacts(data ?? []);
        setTotal(nextTotal);
        if (callbackOnly) setCallbackCount(nextTotal);
        setListLoading(false);
      })
      .catch((error: unknown) => {
        if (request.signal.aborted) return;
        setContacts([]);
        setTotal(null);
        if (callbackOnly) setCallbackCount(null);
        setListLoading(false);
        setErr(error instanceof Error ? error.message : "Could not load contacts.");
      });
    if (!callbackOnly) {
      void contactsRequest(contactQuery(filters, true, 1, 1), options)
        .then(({ pagination }) => {
          if (!request.signal.aborted) setCallbackCount(pagination?.total ?? null);
        })
        .catch(() => {
          if (!request.signal.aborted) setCallbackCount(null);
        });
    }
    return () => request.abort();
  }, [user, sourceFilter, stageFilter, search, callbackOnly, page, pageSize, revision]);

  function chooseCallbackFilter(next: boolean) {
    if (next === callbackOnly) return;
    setListLoading(true);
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
      const conversation = conversations.find((chat) => chat.channel === contactChannel(contact));
      if (!conversation) {
        setErr(`No conversation is available for ${contactDisplayName(contact)}.`);
        return;
      }
      const query = new URLSearchParams({ conversation: conversation.id });
      // Explicit social scope prevents a saved WhatsApp-number default from
      // filtering the requested conversation out of the shared Inbox.
      if (conversation.channel !== "WHATSAPP") query.set("channel", conversation.channel);
      navigatePlatform(platformAppHref(`${destination}?${query}`), router.push);
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not open the conversation.");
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
              setImportFile({ name: file.name, csv: await file.text() });
              setShowBulkImport(true);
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
          <button type="button" onClick={() => { setImportFile(null); setShowBulkImport(true); }} className={controlClass} aria-label="Bulk import">
            <Layers className="size-3.5" aria-hidden="true" /> Bulk
          </button>
          <Link href="/contacts/imports" className={controlClass}>Import history</Link>
          <button type="button" onClick={() => setShowCreate((value) => !value)} className={primaryControlClass} aria-expanded={showCreate}>
            {showCreate ? <X className="size-3.5" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}
            {showCreate ? "Cancel" : "New contact"}
          </button>
        </div>}
      </header>

      {showCreate && (
        <CreateContactForm onSaved={() => { setShowCreate(false); refresh(); }} />
      )}

      {showBulkImport && (
        <BulkImportDrawer
          initialFile={importFile}
          onClose={() => setShowBulkImport(false)}
          onDone={() => { setShowBulkImport(false); refresh(); }}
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
          <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
            <label className="relative min-w-[12rem] flex-1 sm:max-w-xs">
              <span className="sr-only">Search contacts</span>
              <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--nx-subtle)]" />
              <input
                type="search"
                value={searchInput}
                maxLength={80}
                placeholder="Search name, phone or email"
                onChange={(event) => setSearchInput(event.target.value)}
                className={`${fieldClass} min-h-10 ps-9`}
              />
            </label>
            <select value={stageFilter} title="Filter by stage" aria-label="Filter by stage" className={controlClass} onChange={(event) => {
              setStageFilter(event.target.value);
              setCallbackCount(null);
              setListLoading(true);
              setPage(1);
            }}>
              <option value="">All stages</option>
              {(Object.keys(STAGE_LABELS) as LifecycleStage[]).map((stage) => <option key={stage} value={stage}>{STAGE_LABELS[stage]}</option>)}
            </select>
            <select value={sourceFilter} title="Filter by lead source" aria-label="Filter by lead source" className={controlClass} onChange={(event) => {
              setSourceFilter(event.target.value);
              setCallbackCount(null);
              setListLoading(true);
              setPage(1);
            }}>
              <option value="">All sources</option>
              {Object.entries(SOURCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </div>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scrollable contacts">
        <table className="w-full min-w-[54rem] text-sm" aria-busy={listLoading}>
          <thead className="sticky top-0 z-10 bg-[var(--nx-surface-raised)] text-left text-xs text-[var(--nx-muted)]">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Phone / channel</th>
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
              <tr key={c.id} className="[&>td]:align-top">
                <td className="px-4 py-3 font-medium">
                  <div className="flex items-center gap-1.5">
                    <span>{contactDisplayName(c)}</span>
                    {canMerge && (
                      <Link
                        href={`/contacts/${encodeURIComponent(c.id)}/merge`}
                        aria-label={`Merge ${c.name}`}
                        title="Merge contact"
                        className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-[var(--nx-muted)] transition-colors hover:bg-[var(--nx-control-selected)] hover:text-[var(--ag-green-strong)] focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]"
                      >
                        <Link2 aria-hidden="true" className="size-4" />
                      </Link>
                    )}
                  </div>
                  {c.email && (
                    <div className="text-[11px] text-[var(--nx-muted)]">{c.email}</div>
                  )}
                </td>
                <td className={`px-4 py-3 text-xs ${contactChannel(c) === "WHATSAPP" ? "font-mono" : "text-[var(--nx-muted)]"}`}>{contactIdentityLabel(c)}</td>
                <td className="min-w-32 px-4 py-3">
                  {user.role !== "AGENT" ? (
                    <select
                      value={c.lifecycleStage}
                      aria-label={`Stage for ${contactDisplayName(c)}`}
                      onChange={(e) =>
                        setStage(c.id, e.target.value as LifecycleStage)
                      }
                      className={cn("min-h-8 min-w-24 rounded-full border border-transparent px-2.5 py-1 text-xs leading-4 max-md:min-h-11 [@media(pointer:coarse)]:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)]", STAGE_STYLES[c.lifecycleStage])}
                    >
                      {(Object.keys(STAGE_LABELS) as LifecycleStage[]).map((s) => (
                        <option key={s} value={s}>
                          {STAGE_LABELS[s]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span
                      className={cn(rowChipClass, "border-transparent", STAGE_STYLES[c.lifecycleStage])}
                    >
                      {STAGE_LABELS[c.lifecycleStage]}
                    </span>
                  )}
                </td>
                <td className="min-w-32 px-4 py-3">
                  {c.source ? (
                    <span className={neutralRowChipClass}>
                      <span className="min-w-0">{SOURCE_LABELS[c.source] ?? c.source}</span>
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="min-w-40 px-4 py-3">
                  {c.tags.length === 0 ? (
                    <span className="text-slate-400">—</span>
                  ) : (
                    <div className="flex max-w-72 flex-wrap items-start gap-1.5">
                      {c.tags.map((t) => (
                        <span
                          key={t}
                          className={neutralRowChipClass}
                        >
                          <span className="min-w-0">{t === CALLBACK_TAG ? "Callback requested" : t}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </td>
                <td className="min-w-40 px-4 py-3">
                  {c.optedOut ? (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                      <div className="flex flex-col items-start gap-1.5">
                        <span className={cn(rowChipClass, "border-red-200 bg-red-50 text-red-800 [[data-portal-appearance=dark]_&]:border-red-900 [[data-portal-appearance=dark]_&]:bg-red-950 [[data-portal-appearance=dark]_&]:text-red-200")}>
                          Opted out
                        </span>
                        {c.optedOutAt && (
                          <time dateTime={c.optedOutAt} className={rowDateClass}>
                            {new Date(c.optedOutAt).toLocaleDateString()}
                          </time>
                        )}
                      </div>
                      {user.role !== "AGENT" && (
                        <button
                          type="button"
                          onClick={() => reOptIn(c.id, c.name, c.optedOutAt)}
                          className="nx-workspace-button min-h-8 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium"
                          title="Restore WhatsApp consent after the contact explicitly opts in again"
                        >
                          Re-opt-in
                        </button>
                      )}
                    </div>
                  ) : c.optInSource ? (
                    <div className="flex max-w-72 flex-col items-start gap-1.5">
                      <span className={cn(rowChipClass, "border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]")}><span className="min-w-0">{optInLabel(c.optInSource)}</span></span>
                      {c.optedInAt && <time dateTime={c.optedInAt} className={rowDateClass}>{new Date(c.optedInAt).toLocaleDateString()}</time>}
                    </div>
                  ) : (
                    <span className="text-xs text-[var(--nx-muted)]">Not recorded</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-xs leading-5 tabular-nums text-[var(--nx-muted)]">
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
                  {search || stageFilter ? "No contacts match these filters." : callbackOnly ? "No contacts marked for callback." : sourceFilter ? "No contacts from this source." : "No contacts yet."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
        {total !== null && <ListPagination page={page} pageSize={pageSize} total={total} label="Contacts pagination"
          onPageChange={(value) => { if (value !== page) { setListLoading(true); setPage(value); } }}
          onPageSizeChange={(value) => { if (value !== pageSize) { setListLoading(true); setPageSize(value); setPage(1); } }} />}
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
// Bulk contact import drawer.
//
// Flow:
//   1. Operator pastes CSV, uploads a CSV file, or loads Google Sheets rows.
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
type ImportSource = "file" | "paste" | "sheets";
interface SheetConnection { id: string; label: string; authMethod: string; status: string }

const importSources = [
  { id: "file", title: "CSV file", icon: FileSpreadsheet },
  { id: "paste", title: "Paste CSV", icon: ClipboardPaste },
  { id: "sheets", title: "Google Sheets", icon: Sheet },
] as const;

const importField = "nx-workspace-field mt-1.5 w-full";
const importTable = "overflow-auto rounded-xl border border-[var(--nx-border)]";
const importFooter = "flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nx-border)] pt-3";
const importCheck = "size-4 shrink-0 accent-emerald-700";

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
  name: "Name (optional)",
  email: "Email (optional)",
  tags: "Tags (semicolon-separated, optional)",
  _ignore: "— ignore —",
};

function autoMapHeader(header: string): ImportField {
  const h = header.trim().toLowerCase();
  if (/^(name|full[\s_-]?name|customer[\s_-]?name|contact[\s_-]?name)$/.test(h)) {
    return "name";
  }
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
  initialFile,
  onClose,
  onDone,
}: {
  initialFile: ImportFile | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogHeading = useRef<HTMLHeadingElement>(null);
  const sourceFileInput = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<"source" | "map" | "preview" | "done">("source");
  const [source, setSource] = useState<ImportSource>("file");
  // Like Meta asks: say where these people agreed to hear from you.
  const [importOptInSource, setImportOptInSource] = useState<string>("imported");
  const [importOptInDate, setImportOptInDate] = useState(today());
  const [importConsent, setImportConsent] = useState(false);
  const [csvText, setCsvText] = useState("");
  const [csvFile, setCsvFile] = useState<ImportFile | null>(initialFile);
  const [spreadsheetUrl, setSpreadsheetUrl] = useState("");
  const [sheetConnections, setSheetConnections] = useState<SheetConnection[] | null>(null);
  const [sheetSelection, setSheetSelection] = useState("");
  const [sheetRange, setSheetRange] = useState("");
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

  useEffect(() => {
    dialog.current?.scrollTo({ top: 0 });
    dialogHeading.current?.focus({ preventScroll: true });
  }, [step]);

  useEffect(() => {
    if (source !== "sheets" || sheetConnections !== null) return;
    let active = true;
    void api.get<SheetConnection[]>("/api/v1/sheet-row-send").then((connections) => {
      if (active) setSheetConnections(connections.filter((sheet) => sheet.authMethod === "OAUTH" && sheet.status === "CONNECTED"));
    }).catch(() => {
      if (active) setSheetConnections([]);
    });
    return () => { active = false; };
  }, [source, sheetConnections]);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setBusy(true);
    setErr(null);
    try {
      setCsvFile({ name: file.name, csv: await file.text() });
    } catch {
      setErr("Could not read the CSV file.");
    } finally {
      setBusy(false);
    }
  }

  function mapRows(rows: string[][]) {
    if (rows.length === 0) {
      setErr("No rows found. Choose a source that contains contacts.");
      return;
    }
    setRawRows(rows);
    setHasHeader(true);
    setMapping(rows[0].map((h) => autoMapHeader(h)));
    setErr(null);
    setStep("map");
  }

  async function goToMap(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (source !== "sheets") {
      mapRows(parseCsv(source === "file" ? csvFile?.csv ?? "" : csvText));
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const { rows } = await api.post<{ rows: string[][] }>("/api/v1/contacts/google-sheets/preview", sheetSelection
        ? { integrationId: sheetSelection, range: sheetRange.trim() || undefined }
        : { spreadsheetUrl: spreadsheetUrl.trim() });
      mapRows(rows.filter((row) => row.some((cell) => cell.trim())));
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not read this Google Sheet.");
    } finally {
      setBusy(false);
    }
  }

  function goBack(previous: "source" | "map") {
    setErr(null);
    setStep(previous);
  }

  function closeDrawer() {
    if (busy) return;
    dialog.current?.close();
    if (step === "done") onDone();
    else onClose();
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
    if (idx.phoneNumber < 0) {
      setErr("Choose which column contains the phone numbers.");
      return;
    }
    const out: ParsedRow[] = dataRows.map((cols) => {
      const phoneRaw = idx.phoneNumber >= 0 ? cols[idx.phoneNumber] ?? "" : "";
      const nameRaw = idx.name >= 0 ? cols[idx.name] ?? "" : "";
      const emailRaw = idx.email >= 0 ? cols[idx.email] ?? "" : "";
      const tagsRaw = idx.tags >= 0 ? cols[idx.tags] ?? "" : "";
      const phoneNumber = normalizePhone(phoneRaw);
      const row: ParsedRow = {
        raw: cols,
        phoneNumber,
        name: nameRaw.trim() || phoneNumber,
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
    let created = 0;
    let skipped = 0;
    try {
      // Chunk at 500 rows per request — backend cap is 1000, this stays well under.
      const chunkSize = 500;
      const batch = {
        key: crypto.randomUUID(),
        label: source === "file" ? (csvFile?.name ?? "CSV file").slice(0, 160) : source === "paste" ? "Pasted rows" : "Google Sheets",
        total: parsed.length,
        invalid,
      };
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
            batch,
          },
        );
        created += resp.created;
        skipped += resp.skipped;
      }
      setResult({ created, skipped, invalid });
      setStep("done");
    } catch (e) {
      const reason = e instanceof ApiClientError ? e.message : "Import failed.";
      setErr(created + skipped > 0
        ? `${reason} ${created} contacts were added before it stopped. You can import the same file again; saved contacts are skipped.`
        : reason);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="bulk-import-title" onCancel={(event) => {
      event.preventDefault();
      closeDrawer();
    }}
      className="m-auto max-h-[90dvh] w-[calc(100%-1.25rem)] max-w-3xl overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--nx-border)] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"><Layers className="size-4" aria-hidden="true" /></span>
            <div className="min-w-0">
              <h2 id="bulk-import-title" ref={dialogHeading} tabIndex={-1} className="text-base font-semibold outline-none">Bulk import contacts</h2>
              <p className="text-xs text-[var(--nx-muted)]">{
                { source: "Choose a source", map: "Map columns", preview: "Review contacts", done: "Import results" }[step]
              }</p>
            </div>
          </div>
          <button type="button" onClick={closeDrawer} aria-label="Close" disabled={busy} className={`${controlClass} shrink-0 px-2.5`}>
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        {err && (
          <div role="alert" className="mx-4 mt-3 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-sm text-red-800 dark:text-red-200">
            {err}
          </div>
        )}

        {step === "source" && (
          <form onSubmit={(event) => void goToMap(event)} className="space-y-4 px-4 py-4 sm:px-5">
            <div role="group" aria-label="Import source" className="grid grid-cols-3 gap-1.5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-1">
              {importSources.map(({ id, title, icon: Icon }) => (
                <button type="button" key={id} disabled={busy} aria-pressed={source === id} onClick={() => { setSource(id); setErr(null); }}
                  className={`flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg border px-1 text-xs font-semibold transition-colors hover:bg-[var(--nx-control-selected)] focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)] sm:px-2 ${source === id
                    ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-surface)] text-[var(--ag-green-strong)] shadow-sm"
                    : "border-transparent text-[var(--nx-muted)]"}`}>
                  <Icon aria-hidden="true" className="hidden size-4 shrink-0 min-[380px]:block" />{title}
                </button>
              ))}
            </div>
            {source === "file" && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-[var(--nx-border-strong)] px-3 py-4 sm:px-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"><FileSpreadsheet aria-hidden="true" className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="break-all text-sm font-semibold" aria-live="polite">{csvFile?.name ?? "Upload a CSV file"}</p>
                  <p className="mt-0.5 text-xs text-[var(--nx-muted)]">A phone number column is required.</p>
                </div>
                <input ref={sourceFileInput} type="file" accept=".csv,text/csv" onChange={(event) => void onFile(event)} hidden />
                <button type="button" disabled={busy} onClick={() => sourceFileInput.current?.click()} className={`${controlClass} shrink-0`}>
                  <FileUp aria-hidden="true" className="size-4" />{csvFile ? "Change file" : "Choose file"}
                </button>
              </div>
            )}
            {source === "paste" && (
              <label className="block text-sm font-medium">
                Paste CSV
                <textarea value={csvText} onChange={(event) => setCsvText(event.target.value)} rows={7}
                  placeholder={"phone,name,email,tags\n+15551234567,Sid,sid@example.com,vip;trial\n+919876543210,Anjali,,prospect"}
                  className={`${importField} resize-y py-2 font-mono text-xs`} />
              </label>
            )}
            {source === "sheets" && (
              <div className="space-y-3 rounded-xl border border-[var(--nx-border)] p-3 sm:p-4">
                {!!sheetConnections?.length && (
                  <label className="block text-sm font-medium">Google Sheets source
                    <select disabled={busy} value={sheetSelection} onChange={(event) => { setSheetSelection(event.target.value); setErr(null); }} className={importField}>
                      <option value="">Paste a shared link</option>
                      {sheetConnections.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                    </select>
                  </label>
                )}
                {sheetSelection ? (
                  <label className="block text-sm font-medium">Range <span className="font-normal text-[var(--nx-muted)]">(optional)</span>
                    <input disabled={busy} value={sheetRange} onChange={(event) => setSheetRange(event.target.value)} placeholder="Leads!A1:G500" className={importField} />
                    <span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">Leave blank to use the connected sheet’s default range.</span>
                  </label>
                ) : (
                  <label className="block text-sm font-medium">Google Sheets link
                    <input type="url" required disabled={busy} value={spreadsheetUrl} onChange={(event) => setSpreadsheetUrl(event.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/…" className={importField} />
                    <span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">Use a sheet you already share by link, or connect Google Sheets for a private lead list.</span>
                  </label>
                )}
                {sheetConnections?.length === 0 && (
                  <Link href="/dashboard/integrations" className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ag-green-strong)] underline-offset-2 hover:underline">
                    Manage Google Sheets connections <ArrowRight aria-hidden="true" className="size-3" />
                  </Link>
                )}
              </div>
            )}
            <div className={importFooter}>
              <button type="button" disabled={busy} onClick={closeDrawer} className={controlClass}>Cancel</button>
              <button type="submit"
                disabled={busy || (source === "file" ? !csvFile : source === "paste" ? !csvText.trim() : !sheetSelection && !spreadsheetUrl.trim())}
                className={primaryControlClass}>
                {busy ? "Reading…" : source === "sheets" ? "Load sheet" : "Map columns"}<ArrowRight aria-hidden="true" className="size-4" />
              </button>
            </div>
          </form>
        )}

        {step === "map" && (
          <div className="space-y-3 px-4 py-4 sm:px-5">
            <p className="text-sm text-[var(--nx-muted)]">Map the phone number column. A blank or unmapped name uses the phone number.</p>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={hasHeader}
                className={importCheck}
                onChange={(e) => setHasHeader(e.target.checked)}
              />
              First row contains column names
            </label>
            <div className={importTable} role="region" aria-label="Map import columns" tabIndex={0}>
              <table className="min-w-full text-xs">
                <thead className="bg-[var(--nx-surface-raised)] text-[var(--nx-text)]">
                  <tr>
                    {rawRows[0]?.map((col, i) => (
                      <th scope="col" key={i} className="min-w-36 border-b border-[var(--nx-border)] px-2.5 py-2 text-left">
                        <div className="text-[10px] font-medium text-[var(--nx-muted)]">
                          column {i + 1}
                        </div>
                        <div className="max-w-52 truncate font-semibold" title={col}>{col || "—"}</div>
                        <select
                          aria-label={`Map column ${i + 1}${hasHeader && col ? `: ${col}` : ""}`}
                          value={mapping[i] ?? "_ignore"}
                          onChange={(e) =>
                            setMapping((m) => {
                              const next = [...m];
                              next[i] = e.target.value as ImportField;
                              return next;
                            })
                          }
                          className={`${importField} min-h-9 px-2 text-xs`}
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
                  {(hasHeader ? rawRows.slice(1, 4) : rawRows.slice(0, 3)).map(
                    (row, ri) => (
                      <tr key={ri}>
                        {rawRows[0].map((_, ci) => (
                          <td
                            key={ci}
                            className="max-w-[180px] truncate border-b border-[var(--nx-border)] px-2.5 py-1.5 text-[var(--nx-muted)]"
                          >
                            {row[ci]}
                          </td>
                        ))}
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
              <div className="px-2.5 py-2 text-xs text-[var(--nx-muted)]">
                {Math.min(3, rawRows.length - Number(hasHeader))} shown of {rawRows.length - Number(hasHeader)} data rows
              </div>
            </div>
            <div className={importFooter}>
              <button
                type="button"
                onClick={() => goBack("source")}
                className={controlClass}
              >
                <ArrowLeft aria-hidden="true" className="size-4" /> Back
              </button>
              <button
                type="button"
                onClick={goToPreview}
                className={primaryControlClass}
              >
                Preview contacts <ArrowRight aria-hidden="true" className="size-4" />
              </button>
            </div>
          </div>
        )}

        {step === "preview" && (
          <div className="space-y-3 px-4 py-4 sm:px-5">
            {(() => {
              const ok = parsed.filter((r) => r.errors.length === 0);
              const bad = parsed.filter((r) => r.errors.length > 0);
              return (
                <>
                  <div className="flex gap-3 text-xs">
                    <span className="rounded-full bg-[var(--nx-control-selected)] px-2 py-0.5 font-semibold text-[var(--ag-green-strong)]">
                      {ok.length} valid
                    </span>
                    {bad.length > 0 && (
                      <span className="rounded-full bg-red-500/10 px-2 py-0.5 font-semibold text-red-800 dark:text-red-200">
                        {bad.length} invalid
                      </span>
                    )}
                  </div>
                  {bad.length > 0 && (
                    <div className="max-h-40 overflow-y-auto rounded-xl border border-red-500/35 bg-red-500/10 p-2 text-xs text-red-800 dark:text-red-200">
                      <div className="mb-1 font-semibold">
                        Invalid rows (will be skipped)
                      </div>
                      <ul className="space-y-1">
                        {bad.slice(0, 10).map((r, i) => (
                          <li key={i}>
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
                  <div className={`${importTable} max-h-60`} role="region" aria-label="Valid contact preview" tabIndex={0}>
                    <table className="min-w-full text-xs">
                      <thead className="bg-[var(--nx-surface-raised)]">
                        <tr>
                          {["Phone", "Name", "Email", "Tags"].map((label) => <th scope="col" key={label} className="px-2.5 py-2 text-left">{label}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {ok.slice(0, 50).map((r, i) => (
                          <tr key={i} className="border-t border-[var(--nx-border)]">
                            <td className="px-2.5 py-1.5 font-mono">{r.phoneNumber}</td>
                            <td className="px-2.5 py-1.5">{r.name}</td>
                            <td className="px-2.5 py-1.5">{r.email || "—"}</td>
                            <td className="px-2.5 py-1.5">{r.tags.join(", ") || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {ok.length > 50 && (
                      <div className="border-t border-[var(--nx-border)] px-2.5 py-2 text-xs text-[var(--nx-muted)]">
                        Showing first 50 of {ok.length} valid rows. All will be imported.
                      </div>
                    )}
                  </div>
                  <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-xl border border-[var(--nx-border)] p-3">
                    <legend className="px-1 text-sm font-semibold">WhatsApp consent</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="text-xs font-medium text-[var(--nx-muted)]">Where they opted in
                        <select value={importOptInSource} onChange={(e) => setImportOptInSource(e.target.value)}
                          className={importField}>
                          {MANUAL_OPT_IN.map((k) => <option key={k} value={k}>{OPT_IN_LABELS[k]}</option>)}
                        </select>
                      </label>
                      <label className="text-xs font-medium text-[var(--nx-muted)]">Opt-in date
                        <input type="date" value={importOptInDate} max={today()} onChange={(e) => setImportOptInDate(e.target.value)}
                          className={importField} />
                      </label>
                    </div>
                    <label className="flex items-start gap-2 text-xs leading-5 text-[var(--nx-text)]">
                      <input type="checkbox" checked={importConsent} onChange={(e) => setImportConsent(e.target.checked)} className={`${importCheck} mt-0.5`} />
                      These people agreed to get WhatsApp messages from us.
                    </label>
                  </fieldset>
                  <div className={importFooter}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => goBack("map")}
                      className={controlClass}
                    >
                      <ArrowLeft aria-hidden="true" className="size-4" /> Back
                    </button>
                    <button
                      type="button"
                      onClick={() => void commit()}
                      disabled={busy || ok.length === 0 || !importConsent || !importOptInDate}
                      className={primaryControlClass}
                    >
                      <Upload aria-hidden="true" className="size-4" />{busy ? "Importing…" : `Import ${ok.length} ${ok.length === 1 ? "contact" : "contacts"}`}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        )}

        {step === "done" && result && (
          <div className="space-y-3 px-4 py-6 text-center sm:px-5">
            <div className="mx-auto grid size-10 place-items-center rounded-full bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]">
              <Check aria-hidden="true" className="size-5" />
            </div>
            <h3 className="text-sm font-semibold">Import complete</h3>
            <dl className="grid grid-cols-3 gap-2 text-xs">
              {[
                { label: "Created", count: result.created, color: "text-[var(--ag-green-strong)]" },
                { label: "Duplicates skipped", count: result.skipped, color: "text-amber-800 dark:text-amber-200" },
                { label: "Invalid rows", count: result.invalid, color: "text-red-800 dark:text-red-200" },
              ].map(({ label, count, color }) => (
                <div className="flex min-w-0 flex-col-reverse rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-2" key={label}>
                  <dt className="text-[var(--nx-muted)]">{label}</dt>
                  <dd className={`break-all text-lg font-semibold tabular-nums ${color}`}>{count}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-wrap justify-center gap-2 border-t border-[var(--nx-border)] pt-3">
              <Link href="/contacts/imports" className={controlClass}>Import history</Link>
              <button
                type="button"
                onClick={closeDrawer}
                className={primaryControlClass}
              >
                <Check aria-hidden="true" className="size-4" /> Done
              </button>
            </div>
          </div>
        )}
    </dialog>
  );
}
