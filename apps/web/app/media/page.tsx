"use client";

// Files uploaded for marketing: what is stored, where each one is used, and a
// way to delete the ones no longer needed (ADR-147).
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, FileText, Image as ImageIcon, Music, RefreshCw, Search, Trash2, Video } from "lucide-react";
import { PortalLoading } from "../../src/components/PortalLoading";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, resolveMediaUrl } from "../../src/lib/api";
import { formatFileSize } from "../../src/lib/fileSize";

const KINDS = [["", "All"], ["image", "Images"], ["video", "Videos"], ["document", "Documents"], ["audio", "Audio"]] as const;
const ICONS = { image: ImageIcon, video: Video, audio: Music, document: FileText };
const PAGE_SIZE = 15;
interface MediaFile {
  id: string; name: string; url: string | null; kind: keyof typeof ICONS;
  source: string; sizeBytes: number; createdAt: string; usedIn: string[];
}
interface Library { total: number; files: MediaFile[]; summary: { files: number; bytes: number; received: { files: number; bytes: number } } }
const failure = (error: unknown, fallback: string) => error instanceof ApiClientError ? error.message : fallback;

function Preview({ file }: { file: MediaFile }) {
  const [broken, setBroken] = useState(false);
  const Icon = ICONS[file.kind];
  return (
    <div className="grid aspect-video w-full place-items-center overflow-hidden bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]">
      {file.kind === "image" && file.url && !broken
        // eslint-disable-next-line @next/next/no-img-element -- the address is chosen by the workspace's storage provider
        ? <img src={resolveMediaUrl(file.url)} alt="" loading="lazy" onError={() => setBroken(true)} className="size-full object-contain" />
        : <Icon aria-hidden="true" className="size-9" />}
    </div>
  );
}

export default function MediaPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [library, setLibrary] = useState<Library | null>(null);
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [revision, setRevision] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [chosen, setChosen] = useState<MediaFile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const userId = user?.id;
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    const next = searchInput.trim();
    if (next === search) return;
    const timer = window.setTimeout(() => { setPage(1); setSearch(next); }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, search]);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    setListLoading(true);
    setError(null);
    const query = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (kind) query.set("kind", kind);
    if (search) query.set("search", search);
    void api.get<Library>(`/api/v1/media/library?${query}`, { signal: controller.signal }).then((data) => {
      if (controller.signal.aborted) return;
      setLibrary(data);
      setPage((current) => Math.min(current, Math.max(1, Math.ceil(data.total / PAGE_SIZE))));
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(failure(cause, "Your files could not be loaded."));
    }).finally(() => { if (!controller.signal.aborted) setListLoading(false); });
    return () => controller.abort();
  }, [userId, page, kind, search, revision]);

  useEffect(() => { if (chosen) dialog.current?.showModal(); }, [chosen]);

  async function remove() {
    if (!chosen || deleting) return;
    setDeleting(true);
    setActionError(null);
    setNotice(null);
    try {
      await api.delete(`/api/v1/media/library/${encodeURIComponent(chosen.id)}`);
      setNotice(`${chosen.name} was deleted.`);
    } catch (cause) {
      setActionError(failure(cause, "The file could not be deleted."));
    } finally {
      setDeleting(false);
      dialog.current?.close();
      refresh();
    }
  }

  if (loading || !user) return <PortalLoading label="Loading media files…" />;
  const summary = library?.summary;
  const pages = Math.max(1, Math.ceil((library?.total ?? 0) / PAGE_SIZE));
  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="min-w-0 space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]"><ImageIcon aria-hidden="true" className="size-5" /></span>
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold text-[var(--nx-text)]">Media files</h1>
              <p className="mt-1 text-sm text-[var(--nx-muted)]">Images, videos and documents your team uploaded for templates, campaigns, emails and chatbots.</p>
            </div>
          </div>
          <button type="button" onClick={refresh} disabled={listLoading} className="nx-workspace-button min-h-10 gap-2 disabled:opacity-60">
            <RefreshCw aria-hidden="true" className={`size-4 ${listLoading ? "motion-safe:animate-spin" : ""}`} />Refresh
          </button>
        </header>
        {summary && <dl className="grid gap-3 sm:grid-cols-3">
          {[["Uploaded files", summary.files.toLocaleString()], ["Space used", formatFileSize(summary.bytes)],
            ["Received in chats", `${summary.received.files.toLocaleString()} · ${formatFileSize(summary.received.bytes)}`]].map(([label, value]) =>
            <div key={label} className="nx-card p-4"><dt className="text-xs text-[var(--nx-muted)]">{label}</dt><dd className="mt-1 text-lg font-semibold tabular-nums text-[var(--nx-text)]">{value}</dd></div>)}
        </dl>}
        {actionError && <p role="alert" className="rounded-xl border border-[var(--nx-danger-border)] bg-[var(--nx-danger-surface)] p-4 text-sm text-[var(--nx-danger-text)]">{actionError}</p>}
        {notice && <p role="status" className="rounded-xl border border-[var(--nx-success-border)] bg-[var(--nx-success-surface)] p-4 text-sm text-[var(--nx-success-text)]">{notice}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="File type" className="flex flex-wrap gap-1">
            {KINDS.map(([value, label]) => <button key={label} type="button" aria-pressed={kind === value} onClick={() => { setKind(value); setPage(1); }}
              className={`nx-workspace-button min-h-10 px-3 ${kind === value ? "nx-workspace-button-primary" : ""}`}>{label}</button>)}
          </div>
          <label className="relative min-w-[12rem] flex-1 sm:max-w-xs">
            <span className="sr-only">Search files</span>
            <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--nx-subtle)]" />
            <input type="search" value={searchInput} maxLength={80} placeholder="Search by name" onChange={(event) => setSearchInput(event.target.value)} className="nx-workspace-field min-h-10 w-full ps-9" />
          </label>
        </div>
        {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nx-danger-border)] bg-[var(--nx-danger-surface)] p-4 text-sm text-[var(--nx-danger-text)]">
          {error}<button type="button" onClick={refresh} className="nx-workspace-button min-h-10">Try again</button>
        </div>}
        {!library && !error && <p role="status" className="nx-card p-6 text-sm text-[var(--nx-muted)]">Loading media files…</p>}
        {library && !error && (library.files.length === 0
          ? <p className="nx-card p-8 text-center text-sm text-[var(--nx-muted)]">{kind || search ? "No files match these filters." : "No files yet. Files you upload in templates, campaigns, emails and chatbots appear here."}</p>
          : <ul aria-label="Media files" aria-busy={listLoading} className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {library.files.map((file) => <li key={file.id} className="nx-card flex min-w-0 flex-col overflow-hidden">
              <Preview file={file} />
              <div className="flex min-w-0 flex-1 flex-col gap-2 p-4">
                <h2 className="truncate text-sm font-semibold text-[var(--nx-text)]" title={file.name}>{file.name}</h2>
                <p className="text-xs text-[var(--nx-muted)]">{file.source} · {formatFileSize(file.sizeBytes)} · <time dateTime={file.createdAt}>{new Date(file.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</time></p>
                <p className="text-xs text-[var(--nx-text)] [overflow-wrap:anywhere]">{file.usedIn.length ? `Used in ${file.usedIn.slice(0, 3).join(", ")}${file.usedIn.length > 3 ? ` and ${file.usedIn.length - 3} more` : ""}` : "Not in use"}</p>
                <div className="mt-auto flex flex-wrap gap-2 pt-1">
                  {file.url && <a href={resolveMediaUrl(file.url)} target="_blank" rel="noopener noreferrer" aria-label={`Open ${file.name}`} className="nx-workspace-button min-h-10 px-3">Open</a>}
                  <button type="button" disabled={file.usedIn.length > 0} aria-label={`Delete ${file.name}`} title={file.usedIn.length ? "Replace it where it is used first" : undefined}
                    onClick={() => setChosen(file)} className="nx-workspace-button nx-action-danger min-h-10 gap-1.5 px-3 disabled:opacity-50"><Trash2 aria-hidden="true" className="size-4" />Delete</button>
                </div>
              </div>
            </li>)}
          </ul>)}
        {pages > 1 && <nav aria-label="Media pages" className="flex items-center justify-end gap-2 text-sm text-[var(--nx-muted)]">
          <button type="button" aria-label="Previous page" disabled={page <= 1 || listLoading} onClick={() => setPage(page - 1)} className="nx-workspace-button min-h-10 px-3 disabled:opacity-50"><ChevronLeft aria-hidden="true" className="size-4" /></button>
          <span className="tabular-nums">Page {page} of {pages}</span>
          <button type="button" aria-label="Next page" disabled={page >= pages || listLoading} onClick={() => setPage(page + 1)} className="nx-workspace-button min-h-10 px-3 disabled:opacity-50"><ChevronRight aria-hidden="true" className="size-4" /></button>
        </nav>}
        <p className="text-xs text-[var(--nx-muted)]">Nothing here is deleted automatically. Files that customers sent you stay with their chats.</p>
      </div>
      <dialog ref={dialog} aria-labelledby="delete-media-title" onClose={() => setChosen(null)} onCancel={(event) => { if (deleting) event.preventDefault(); }}
        className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5 text-[var(--nx-text)] backdrop:bg-black/50">
        <h2 id="delete-media-title" className="text-lg font-semibold">Delete this file?</h2>
        <p className="mt-2 text-sm [overflow-wrap:anywhere]"><strong>{chosen?.name}</strong> can&apos;t be brought back.</p>
        <p className="mt-2 text-sm text-[var(--nx-muted)]">WhatsApp messages already delivered keep it on the customer&apos;s phone. Emails already sent and your own chat history will show it as missing.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" disabled={deleting} onClick={() => dialog.current?.close()} className="nx-workspace-button min-h-10 px-4">Keep file</button>
          <button type="button" disabled={deleting} onClick={() => void remove()} className="nx-workspace-button nx-action-danger min-h-10 px-4">{deleting ? "Deleting…" : "Delete file"}</button>
        </div>
      </dialog>
    </DashboardShell>
  );
}
