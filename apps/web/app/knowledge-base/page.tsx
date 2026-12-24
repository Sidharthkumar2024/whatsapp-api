"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useAuth } from "../../src/hooks/useAuth";
import { AiDeleteButton } from "../../src/components/AiDeleteButton";
import { AiKnowledgeNav } from "../../src/components/AiKnowledgeNav";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { KnowledgeTestSearch } from "../../src/components/KnowledgeTestSearch";

type Category =
  | "FAQ"
  | "SERVICE"
  | "PRODUCT"
  | "POLICY"
  | "HOURS"
  | "LOCATION"
  | "OTHER";

type Status = "DRAFT" | "PUBLISHED" | "ARCHIVED";

interface KnowledgeEntry {
  id: string;
  title: string;
  content: string;
  summary: string | null;
  category: Category;
  tags: string[];
  source: string | null;
  sourceUrl: string | null;
  resyncInterval?: string | null;
  status: Status;
  publishedAt: string | null;
  archivedAt: string | null;
  embeddingModel: string | null;
  embeddingVectorLength: number;
  lastEmbeddedAt: string | null;
  embeddingError: string | null;
  needsEmbedding: boolean;
  updatedAt: string;
}

interface EntryListResponse {
  entries: KnowledgeEntry[];
  pagination: { page: number; limit: number; total: number };
}

const CATEGORIES: Array<{ value: Category; label: string }> = [
  { value: "FAQ", label: "FAQ" },
  { value: "SERVICE", label: "Service" },
  { value: "PRODUCT", label: "Product" },
  { value: "POLICY", label: "Policy" },
  { value: "HOURS", label: "Hours" },
  { value: "LOCATION", label: "Location" },
  { value: "OTHER", label: "Other" },
];

const STATUS_FILTERS = ["ALL", "PUBLISHED", "ARCHIVED"] as const;

function emptyDraft() {
  return {
    title: "",
    summary: "",
    content: "",
    category: "FAQ" as Category,
    tags: "",
    source: "",
    sourceUrl: "",
    resyncInterval: "",
  };
}

const UNFILED = "unfiled";

export default function KnowledgeBasePage() {
  const { user, access, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [bases, setBases] = useState<Array<{ id: string; name: string; description: string | null; _count?: { entries: number } }>>([]);
  const [baseId, setBaseId] = useState<string | null>(null);
  const [baseName, setBaseName] = useState("");
  const [baseDescription, setBaseDescription] = useState("");
  const [baseError, setBaseError] = useState<string | null>(null);
  const [savingBase, setSavingBase] = useState(false);
  const baseDialog = useRef<HTMLDialogElement>(null);
  const [sourceType, setSourceType] = useState<"file" | "page" | "website" | "faq" | "text">("file");
  const sourceDialog = useRef<HTMLDialogElement>(null);
  const [editingBaseId, setEditingBaseId] = useState<string | null>(null);
  // Sources saved outside any knowledge base still answer customers, so they get their own card.
  const [unfiled, setUnfiled] = useState(0);
  const [basesLoaded, setBasesLoaded] = useState(false);
  const currentBase = baseId === UNFILED
    ? { id: UNFILED, name: "Other sources", description: "Not filed in a knowledge base.", _count: { entries: unfiled } }
    : bases.find(base => base.id === baseId);
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState(emptyDraft());
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number]>("ALL");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [webSource, setWebSource] = useState<"page" | "website" | null>(null);
  const [webUrl, setWebUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [fileName, setFileName] = useState("");

  const selected = useMemo(
    () => entries.find((entry) => entry.id === selectedId) ?? null,
    [entries, selectedId],
  );

  async function refresh(nextSelectedId = selectedId) {
    try {
      const params = new URLSearchParams();
      params.set("limit", "50");
      if (baseId && baseId !== UNFILED) params.set("knowledgeBaseId", baseId);
      else params.set("unfiled", "true");
      if (status !== "ALL") params.set("status", status);
      if (search.trim()) params.set("search", search.trim());
      const data = await api.get<EntryListResponse>(
        `/api/v1/knowledge-base?${params.toString()}`,
      );
      setEntries(data.entries);
      if ((!baseId || baseId === UNFILED) && status === "ALL" && !search.trim()) setUnfiled(data.pagination.total);
      else if (baseId && status === "ALL" && !search.trim()) {
        setBases(items => items.map(base => base.id === baseId ? { ...base, _count: { entries: data.pagination.total } } : base));
      }
      if (nextSelectedId && data.entries.some((entry) => entry.id === nextSelectedId)) {
        setSelectedId(nextSelectedId);
      } else {
        setSelectedId(data.entries[0]?.id ?? null);
      }
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Knowledge base load failed.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user, status, baseId]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void api.get<typeof bases>("/api/v1/knowledge-base/collections", { signal: controller.signal })
      .then(items => { setBases(items); setBasesLoaded(true); }).catch(error => { if (!controller.signal.aborted) setErr(error.message); });
    return () => controller.abort();
  }, [user]);

  useEffect(() => {
    if (!selected) return;
    setDraft({
      title: selected.title,
      summary: selected.summary ?? "",
      content: selected.content,
      category: selected.category,
      tags: selected.tags.join(", "),
      source: selected.source ?? "",
      sourceUrl: selected.sourceUrl ?? "",
      resyncInterval: selected.resyncInterval ?? "",
    });
  }, [selected]);

  async function createBase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingBase || !baseName.trim()) return;
    setSavingBase(true);
    setBaseError(null);
    try {
      const values = { name: baseName.trim(), description: baseDescription.trim() || null };
      const base = editingBaseId
        ? await api.patch<typeof bases[number]>(`/api/v1/knowledge-base/collections/${editingBaseId}`, values)
        : await api.post<typeof bases[number]>("/api/v1/knowledge-base/collections", { ...values, description: values.description ?? undefined });
      setBases(items => [...items.filter(item => item.id !== base.id), base].sort((a, b) => a.name.localeCompare(b.name)));
      if (!editingBaseId) {
        setBaseId(base.id);
        newEntry();
      }
      baseDialog.current?.close();
    } catch (error) {
      setBaseError(error instanceof ApiClientError ? error.message : "Could not create the knowledge base.");
    } finally {
      setSavingBase(false);
    }
  }

  function openBaseDialog(base?: typeof bases[number]) {
    setEditingBaseId(base?.id ?? null);
    setBaseName(base?.name ?? "");
    setBaseDescription(base?.description ?? "");
    setBaseError(null);
    baseDialog.current?.showModal();
  }

  async function removeBase(baseId: string) {
    setBusy(true);
    setErr(null);
    try {
      await api.delete(`/api/v1/knowledge-base/collections/${baseId}`);
      setBases(items => items.filter(item => item.id !== baseId));
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not delete the knowledge base.");
    } finally {
      setBusy(false);
    }
  }

  function newEntry() {
    setSourceType("file");
    setSelectedId(null);
    setFileName("");
    setWebSource(null);
    setWebUrl("");
    setDraft(emptyDraft());
    setNotice(null);
    setErr(null);
  }

  async function resyncSource(entry: KnowledgeEntry) {
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await api.post(`/api/v1/knowledge-base/${entry.id}/resync`);
      await refresh(entry.id);
      setNotice("Source re-synced.");
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not re-sync source.");
    } finally {
      setBusy(false);
    }
  }

  async function importWebSource() {
    if (!webSource || !webUrl.trim() || importing) return;
    const url = webUrl.trim();
    setImporting(true);
    setErr(null);
    try {
      const result = await api.post<{ content: string; pages: string[] }>("/api/v1/knowledge-base/preview-web-source", { url, type: webSource });
      setDraft(current => ({ ...current, title: current.title || new URL(url).hostname, content: result.content, source: webSource, sourceUrl: url }));
      setFileName("");
      setWebSource(null);
      setNotice(`Loaded ${result.pages.length} page(s). Review the text before saving.`);
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Could not import this source.");
    } finally {
      setImporting(false);
    }
  }

  function payloadFromDraft(includePublish: boolean) {
    return {
      title: draft.title,
      summary: draft.summary || undefined,
      content: draft.content,
      category: draft.category,
      tags: draft.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      source: draft.source || undefined,
      sourceUrl: draft.sourceUrl || undefined,
      resyncInterval: draft.resyncInterval || null,
      ...(includePublish ? { publish: true, knowledgeBaseId: baseId === UNFILED ? undefined : baseId ?? undefined } : {}),
    };
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      if (selected) {
        const updated = await api.patch<KnowledgeEntry>(
          `/api/v1/knowledge-base/${selected.id}`,
          payloadFromDraft(false),
        );
        setNotice("Knowledge entry updated.");
        await refresh(updated.id);
      } else {
        const created = await api.post<KnowledgeEntry>(
          "/api/v1/knowledge-base",
          payloadFromDraft(true),
        );
        setNotice("Source added.");
        await refresh(created.id);
      }
      sourceDialog.current?.close();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function lifecycle(action: "publish" | "archive" | "restore") {
    if (!selected) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const updated = await api.post<KnowledgeEntry>(
        `/api/v1/knowledge-base/${selected.id}/${action}`,
        {},
      );
      setNotice(`Entry moved to ${updated.status.toLowerCase()}.`);
      await refresh(updated.id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : `${action} failed.`);
    } finally {
      setBusy(false);
    }
  }

  async function removeSelected() {
    if (!selected) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await api.delete(`/api/v1/knowledge-base/${selected.id}`);
      setNotice("Entry deleted.");
      sourceDialog.current?.close();
      setSelectedId(null);
      await refresh(null);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <AiKnowledgeNav current="/knowledge-base" role={user.role} permissions={access?.permissions} knowledge={features?.knowledgeBase} agents={features?.aiAgents} />
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">AI &amp; Knowledge</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">
            Organize the sources AI can use to answer customers.
          </p>
        </div>
        {!currentBase && <button type="button" className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl" onClick={() => openBaseDialog()}>+ Knowledge base</button>}
      </header>

      {currentBase && (
        <section aria-label="Knowledge base details" className="mb-5 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5">
          <button type="button" className="nx-workspace-button mb-3" onClick={() => {
            setBaseId(null); newEntry();
          }}>← Knowledge bases</button>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold">{currentBase.name}</h2>
              {currentBase.description && <p className="mt-1 text-sm text-[var(--nx-muted)]">{currentBase.description}</p>}
              <p className="mt-1 text-sm text-[var(--nx-muted)]">{currentBase._count?.entries ?? 0} sources</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { newEntry(); sourceDialog.current?.showModal(); }} disabled={importing}
                className="nx-workspace-button nx-workspace-button-primary min-h-10">+ Add source</button>
            </div>
          </div>
          <KnowledgeTestSearch knowledgeBaseId={currentBase.id === UNFILED ? undefined : currentBase.id} className="mt-4" />
        </section>
      )}

      {!currentBase && (
        <section aria-label="Knowledge bases" className="mb-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {bases.map(base => (
              <article key={base.id} className="grid min-h-28 gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
                <button type="button" className="grid gap-1 rounded-xl text-left hover:bg-[var(--nx-surface-raised)]"
                  onClick={() => { setBaseId(base.id); newEntry(); }}>
                  <span className="font-semibold">{base.name}</span>
                  {base.description && <span className="text-sm text-[var(--nx-muted)]">{base.description}</span>}
                  <span className="text-xs text-[var(--nx-muted)]">{base._count?.entries ?? 0} sources</span>
                </button>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="nx-workspace-button" onClick={() => openBaseDialog(base)}>Edit</button>
                  <AiDeleteButton name={base.name} disabled={busy} onDelete={() => removeBase(base.id)} />
                </div>
              </article>
            ))}
            {unfiled > 0 && <button type="button" className="grid min-h-28 content-start gap-1 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-left hover:bg-[var(--nx-surface-raised)]"
              onClick={() => { setBaseId(UNFILED); newEntry(); }}>
              <span className="font-semibold">Other sources</span>
              <span className="text-sm text-[var(--nx-muted)]">Not filed in a knowledge base.</span>
              <span className="text-xs text-[var(--nx-muted)]">{unfiled} sources</span>
            </button>}
          </div>
          {basesLoaded && !bases.length && !unfiled && <div className="rounded-xl border border-dashed border-[var(--nx-border-strong)] bg-[var(--nx-surface)] p-8 text-center">
            <p className="font-semibold">No knowledge bases yet</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-[var(--nx-muted)]">Create one, then add your delivery times, policies or price list. AI answers customers only from what you add.</p>
          </div>}
        </section>
      )}
      <dialog ref={baseDialog} aria-labelledby="new-knowledge-title" onCancel={event => { if (savingBase) event.preventDefault(); }}
        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] backdrop:bg-slate-950/55">
        <form onSubmit={createBase} className="space-y-4">
          <h2 id="new-knowledge-title" className="text-lg font-semibold">{editingBaseId ? "Edit knowledge base" : "New knowledge base"}</h2>
          <label className="block text-sm">Name<input autoFocus required maxLength={100} value={baseName} onChange={event => setBaseName(event.target.value)} className="nx-workspace-field mt-1 w-full" /></label>
          <label className="block text-sm">Description<textarea maxLength={500} value={baseDescription} onChange={event => setBaseDescription(event.target.value)} className="nx-workspace-field mt-1 w-full" /></label>
          {baseError && <p role="alert" className="nx-action-danger text-sm">{baseError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" disabled={savingBase} className="nx-workspace-button" onClick={() => baseDialog.current?.close()}>Cancel</button>
            <button type="submit" disabled={savingBase || !baseName.trim()} className="nx-workspace-button nx-workspace-button-primary">{savingBase ? "Saving…" : "Save"}</button>
          </div>
        </form>
      </dialog>

      {(err || notice) && (
        <div
          className={`mb-4 rounded-md border px-4 py-3 text-sm ${
            err
              ? "border-red-200 bg-red-50 text-red-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          {err ?? notice}
        </div>
      )}

      {currentBase && <div className="grid gap-5 ">
        <aside className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void refresh();
            }}
            className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3"
          >
            <label className="block text-xs font-medium uppercase tracking-wide text-[var(--nx-muted)]">
              Search
            </label>
            <div className="mt-2 flex gap-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="hours, pricing, refund..."
                className="nx-workspace-field min-w-0 flex-1 rounded-lg"
              />
              <button className="nx-workspace-button rounded-lg">
                Go
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {STATUS_FILTERS.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setStatus(item)}
                  aria-pressed={status === item}
                  className={`nx-workspace-button min-h-9 ${
                    status === item
                      ? "nx-workspace-button-primary"
                      : ""
                  }`}
                >
                  {item === "ALL" ? "All" : item.toLowerCase()}
                </button>
              ))}
            </div>
          </form>

          <div className="space-y-2">
            {entries.map((entry) => (
              <button
                key={entry.id}
                disabled={importing}
                onClick={() => { setSelectedId(entry.id); setErr(null); sourceDialog.current?.showModal(); }}
                className={`w-full rounded-lg border p-4 text-left text-sm ${
                  selectedId === entry.id
                    ? "border-[var(--nx-control-selected-border)] bg-[var(--nx-control-selected)] shadow-sm"
                    : "border-[var(--nx-border)] bg-[var(--nx-surface)] hover:border-[var(--nx-border-strong)]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--nx-text)]">
                      {entry.title}
                    </div>
                    <div className="mt-1 text-xs text-[var(--nx-muted)]">
                      {entry.source || entry.category.toLowerCase()}
                    </div>
                  </div>
                  {entry.needsEmbedding && entry.status === "PUBLISHED" && (
                    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                      Indexing pending
                    </span>
                  )}
                </div>
                <p className="mt-2 line-clamp-2 text-xs text-[var(--nx-muted)]">
                  {entry.summary || entry.content}
                </p>
                {entry.tags.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1">
                    {entry.tags.slice(0, 4).map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-[var(--nx-surface-raised)] px-2 py-0.5 text-[10px] text-[var(--nx-muted)]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </button>
            ))}
            {entries.length === 0 && (
              <div className="rounded-lg border border-dashed border-[var(--nx-border-strong)] bg-[var(--nx-surface)] p-5 text-sm text-[var(--nx-muted)]">
                No knowledge entries yet.
              </div>
            )}
          </div>
        </aside>

        <section className="space-y-5">
          <dialog ref={sourceDialog} aria-labelledby="knowledge-source-title"
            onCancel={event => { if (busy || importing) event.preventDefault(); }}
            className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] backdrop:bg-slate-950/55">
          <form
            id="knowledge-source-editor"
            tabIndex={-1}
            onSubmit={save}
            className="grid scroll-mt-24 gap-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 md:grid-cols-2"
          >
            <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="knowledge-source-title" className="text-lg font-semibold">
                  {selected ? "Edit source" : `Add to “${currentBase.name}”`}
                </h2>
                {selected && (
                  <p className="mt-1 text-xs text-[var(--nx-muted)]">
                    Updated {new Date(selected.updatedAt).toLocaleString()}
                  </p>
                )}
                {!selected && <p className="mt-1 text-sm text-[var(--nx-muted)]">Sources are used to answer questions from this knowledge base.</p>}
              </div>
              {selected && (
                <div className="flex flex-wrap gap-2">
                  {selected.status !== "PUBLISHED" && selected.status !== "ARCHIVED" && (
                    <button
                      type="button"
                      onClick={() => void lifecycle("publish")}
                      disabled={busy}
                      className="text-emerald-700 nx-workspace-button min-h-10 rounded-xl px-4"
                    >
                      Publish
                    </button>
                  )}
                  {selected.status === "PUBLISHED" && (
                    <button
                      type="button"
                      onClick={() => void lifecycle("archive")}
                      disabled={busy}
                      className="nx-workspace-button rounded-xl"
                    >
                      Archive
                    </button>
                  )}
                  {selected.status === "ARCHIVED" && (
                    <button
                      type="button"
                      onClick={() => void lifecycle("restore")}
                      disabled={busy}
                      className="nx-workspace-button rounded-xl"
                    >
                      Restore draft
                    </button>
                  )}
                  {selected.sourceUrl?.startsWith("https://") && (selected.source === "page" || selected.source === "website") && (
                    <button type="button" disabled={busy} className="nx-workspace-button" onClick={() => void resyncSource(selected)}>Re-sync now</button>
                  )}
                  <AiDeleteButton name={selected.title} disabled={busy} onDelete={removeSelected} />
                </div>
              )}
            </div>

            {!selected && <div className="md:col-span-2 flex flex-wrap items-center gap-2 border-b border-[var(--nx-border)] pb-3">
              <div role="group" aria-label="Source type" className="flex w-full flex-wrap gap-1 rounded-xl bg-[var(--nx-surface-raised)] p-1">
                {(["file", "page", "website", "faq", "text"] as const).map(type => (
                  <button key={type} type="button" disabled={busy || importing} aria-pressed={sourceType === type}
                    className={`nx-workspace-button min-h-10 capitalize ${sourceType === type ? "nx-workspace-button-primary" : ""}`}
                    onClick={() => {
                      setSourceType(type);
                      setWebSource(type === "page" || type === "website" ? type : null);
                      setWebUrl("");
                      setFileName("");
                      setErr(null);
                      setNotice(null);
                      setDraft({ ...emptyDraft(), source: type, ...(type === "faq" ? { category: "FAQ" as const } : {}) });
                    }}>{type === "faq" ? "FAQ" : type[0].toUpperCase() + type.slice(1)}</button>
                ))}
              </div>
              {sourceType === "file" && <label className="nx-workspace-button cursor-pointer focus-within:outline focus-within:outline-2">
                Choose file
                <input type="file" accept=".pdf,.docx,.txt,.md,.csv,.xlsx" disabled={importing} className="sr-only" onChange={async event => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (!file) return;
                  const extension = file.name.split(".").pop()?.toLowerCase();
                  if (!extension || !["pdf", "docx", "txt", "md", "csv", "xlsx"].includes(extension) || file.size > 20 * 1024 * 1024) {
                    setErr("Choose a PDF, DOCX, TXT, Markdown, CSV or XLSX file up to 20 MB.");
                    return;
                  }
                  setImporting(true);
                  try {
                    const { content } = await api.post<{ content: string }>(`/api/v1/knowledge-base/preview-file?extension=${extension}`, undefined, {
                      body: file, headers: { "Content-Type": "application/octet-stream" },
                    });
                    setErr(null);
                    setFileName(file.name);
                    setDraft(current => ({ ...current, source: "file", content, title: current.title || file.name.slice(0, 200) }));
                  } catch (error) {
                    setErr(error instanceof ApiClientError ? error.message : "Unable to read the file.");
                  } finally {
                    setImporting(false);
                  }
                }} />
              </label>}
              {sourceType === "file" && <p className="w-full text-sm text-[var(--nx-muted)]">PDF, DOCX, TXT, Markdown, CSV or XLSX · up to 20 MB</p>}
              {webSource && <div className="flex w-full flex-wrap items-end gap-2">
                <label className="min-w-0 flex-1 text-sm">{sourceType === "page" ? "Page URL" : "Website URL"}
                  <input type="url" value={webUrl} disabled={importing} onChange={event => setWebUrl(event.target.value)}
                    className="nx-workspace-field mt-1 w-full rounded-lg" />
                </label>
                <button type="button" disabled={importing || !webUrl.trim()} onClick={() => void importWebSource()}
                  className="nx-workspace-button nx-workspace-button-primary">{importing ? "Reading…" : "Import text"}</button>
              </div>}
              {fileName && <span className="break-all text-xs text-[var(--nx-muted)]">{fileName}</span>}
            </div>}
            {(sourceType === "page" || sourceType === "website" || (selected && (draft.source === "page" || draft.source === "website"))) && (
              <label className="block text-sm font-medium md:col-span-2">Re-sync automatically
                <select className="nx-workspace-field nx-workspace-select mt-1 w-full" value={draft.resyncInterval}
                  onChange={event => setDraft(current => ({ ...current, resyncInterval: event.target.value }))}>
                  <option value="">Never (re-sync by hand)</option>
                  <option value="daily">Every day</option>
                  <option value="weekly">Every week</option>
                  <option value="monthly">Every 30 days</option>
                </select>
              </label>
            )}
            {(selected || sourceType === "faq" || sourceType === "text") && <label className="md:col-span-2 block text-sm font-medium text-[var(--nx-text)]">
              {!selected && sourceType === "faq" ? "Question" : "Title"}
              <input
                required
                value={draft.title}
                onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                className="nx-workspace-field mt-1 block w-full rounded-lg"
              />
            </label>}

            {selected && <label className="block text-sm font-medium text-[var(--nx-text)]">
              Category
              <select
                value={draft.category}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, category: e.target.value as Category }))
                }
                className="nx-workspace-field mt-1 block w-full rounded-lg"
              >
                {CATEGORIES.map((category) => (
                  <option key={category.value} value={category.value}>
                    {category.label}
                  </option>
                ))}
              </select>
            </label>}

            {selected && <label className="block text-sm font-medium text-[var(--nx-text)]">
              Tags
              <input
                value={draft.tags}
                onChange={(e) => setDraft((d) => ({ ...d, tags: e.target.value }))}
                placeholder="pricing, salon, vip"
                className="nx-workspace-field mt-1 block w-full rounded-lg"
              />
            </label>}

            {(selected || sourceType === "faq" || sourceType === "text") && <label className="md:col-span-2 block text-sm font-medium text-[var(--nx-text)]">
              {selected ? "Summary" : "Short description (optional)"}
              <textarea
                rows={2}
                value={draft.summary}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, summary: e.target.value }))
                }
                className="nx-workspace-field mt-1 block w-full rounded-lg"
              />
            </label>}

            {(selected || sourceType === "faq" || sourceType === "text") && <label className="md:col-span-2 block text-sm font-medium text-[var(--nx-text)]">
              {!selected && sourceType === "faq" ? "Answer" : "Content"}
              <textarea
                required
                rows={8}
                value={draft.content}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, content: e.target.value }))
                }
                className="nx-workspace-field mt-1 block w-full rounded-lg"
              />
            </label>}

            {selected && <label className="block text-sm font-medium text-[var(--nx-text)]">
              Source
              <input
                value={draft.source}
                onChange={(e) => setDraft((d) => ({ ...d, source: e.target.value }))}
                placeholder="manager, website, menu"
                className="nx-workspace-field mt-1 block w-full rounded-lg"
              />
            </label>}

            {selected && <label className="block text-sm font-medium text-[var(--nx-text)]">
              Source URL
              <input
                value={draft.sourceUrl}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, sourceUrl: e.target.value }))
                }
                placeholder="https://..."
                className="nx-workspace-field mt-1 block w-full rounded-lg"
              />
            </label>}

            <div className="md:col-span-2 flex flex-wrap items-center justify-end gap-3 border-t border-[var(--nx-border)] pt-4">
              <button
                type="submit"
                disabled={busy || importing || !draft.title.trim() || !draft.content.trim()}
                className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4"
              >
                {busy ? "Saving..." : selected ? "Save changes" : "Add"}
              </button>
              <button type="button" className="nx-workspace-button" disabled={busy || importing} onClick={() => sourceDialog.current?.close()}>Cancel</button>
            </div>
            {(err || notice) && <p role={err ? "alert" : "status"} className="text-sm md:col-span-2">{err ?? notice}</p>}
          </form>
          </dialog>

        </section>
      </div>}
    </DashboardShell>
  );
}
