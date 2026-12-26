"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { PortalLoading } from "../../src/components/PortalLoading";
import Link from "next/link";
import { Plus } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { canEditPlatformOperations } from "../../src/lib/platformNavigation";

const route = "/api/v1/admin/chatbot-starters";
const button = "nx-workspace-button min-h-10 justify-center";
const primary = `${button} nx-workspace-button-primary`;
const field = "nx-workspace-field mt-1 min-h-11 w-full";

const triggerLabels = {
  manual: "Manual / API",
  keyword: "Keyword",
  first_message: "First message",
};

interface StarterInput {
  name: string;
  industry: string;
  description: string;
  message: string;
  trigger: keyof typeof triggerLabels;
  triggerKeywords: string[];
}

interface Starter extends StarterInput {
  id: string;
  published: boolean;
  updatedAt: string;
}

type Draft = Omit<StarterInput, "triggerKeywords"> & {
  id?: string;
  updatedAt?: string;
  keywords: string;
};

const emptyDraft: Draft = { name: "", industry: "general", description: "", message: "", trigger: "manual", keywords: "" };

export default function ChatbotStartersPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const canManage = user?.role === "SUPER_ADMIN" && canEditPlatformOperations(user.platformRole);
  const [rows, setRows] = useState<Starter[] | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const editor = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    void api.get<Starter[]>(route, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setRows(data); })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(cause instanceof ApiClientError ? cause.message : "Could not load the chatbot starters.");
      });
    return () => controller.abort();
  }, [user, loadAttempt]);

  function open(row?: Starter) {
    setError(null);
    setNotice(null);
    if (row) {
      const { id, updatedAt, name, industry, description, message, trigger, triggerKeywords } = row;
      setDraft({ id, updatedAt, name, industry, description, message, trigger, keywords: triggerKeywords.join(", ") });
    } else {
      setDraft(emptyDraft);
    }
    window.requestAnimationFrame(() => editor.current?.focus());
  }

  function change(patch: Partial<Draft>) {
    setDraft((current) => current && { ...current, ...patch });
  }

  function replace(starter: Starter) {
    setRows((current) => [starter, ...(current ?? []).filter(({ id }) => id !== starter.id)]);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || busy || !canManage) return;
    const { id, updatedAt, name, industry, description, message, trigger, keywords } = draft;
    const input: StarterInput = {
      name: name.trim(), industry: industry.trim().toLowerCase(), description: description.trim(), message: message.trim(), trigger,
      triggerKeywords: trigger === "keyword" ? keywords.split(",").map((word) => word.trim()).filter(Boolean) : [],
    };
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const saved = id
        ? await api.patch<Starter>(`${route}/${encodeURIComponent(id)}`, { ...input, expectedUpdatedAt: updatedAt })
        : await api.post<Starter>(route, input);
      replace(saved);
      setDraft(null);
      setNotice(`${saved.name} saved as a private draft.`);
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "Could not save the chatbot draft.");
    } finally {
      setBusy(false);
    }
  }

  async function publish(row: Starter) {
    if (draft || busy || row.published || !canManage) return;
    if (!window.confirm(`Publish “${row.name}” to customer chatbot libraries?`)) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const saved = await api.post<Starter>(`${route}/${encodeURIComponent(row.id)}/publish`, { expectedUpdatedAt: row.updatedAt });
      replace(saved);
      setNotice(`${saved.name} is available in customer chatbot libraries.`);
    } catch (cause) {
      setError(cause instanceof ApiClientError ? cause.message : "Could not publish the chatbot starter.");
    } finally {
      setBusy(false);
    }
  }

  function reload() {
    setError(null);
    setDraft(null);
    setRows(null);
    setLoadAttempt((attempt) => attempt + 1);
  }

  if (loading || !user) return <PortalLoading />;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[var(--nx-text)]">Shared chatbot starters</h1>
            <p className="mt-1 max-w-xl text-sm leading-6 text-[var(--nx-muted)]">
              Create a chatbot with one message. Customers can install a published starter as an inactive draft in Automation.
            </p>
          </div>
          {canManage && rows && <button type="button" onClick={() => open()} disabled={busy || Boolean(draft)} className={primary}>
            <Plus size={16} aria-hidden="true" /> New chatbot starter
          </button>}
        </header>

        {!canManage && <p className="nx-surface p-3 text-sm text-[var(--nx-muted)]">An owner or operations admin can create and publish starters.</p>}
        {error && <div role="alert" className="nx-surface flex flex-wrap items-center justify-between gap-2 p-3 text-sm text-[var(--nx-text)]">
          {error}
          {!draft && <button type="button" onClick={reload} className={button}>Reload catalog</button>}
        </div>}
        {notice && <p role="status" className="nx-surface p-3 text-sm text-[var(--nx-text)]">{notice}</p>}

        {draft && (
          <form onSubmit={save} className="nx-surface space-y-4 p-4 sm:p-5">
            <h2 ref={editor} tabIndex={-1} className="text-lg font-semibold text-[var(--nx-text)]">{draft.id ? "Edit chatbot draft" : "New chatbot draft"}</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium">Name
                <input required maxLength={120} className={field} value={draft.name} onChange={(event) => change({ name: event.target.value })} />
              </label>
              <div>
                <label htmlFor="starter-industry" className="block text-sm font-medium">Industry</label>
                <input id="starter-industry" required maxLength={50} pattern="[a-z0-9]+(?:(?:-|_)[a-z0-9]+)*" aria-describedby="starter-industry-hint" className={field} value={draft.industry} onChange={(event) => change({ industry: event.target.value.toLowerCase() })} />
                <span id="starter-industry-hint" className="mt-1 block text-xs text-[var(--nx-muted)]">For example, general, ecommerce or salon.</span>
              </div>
            </div>
            <label className="block text-sm font-medium">Description
              <input maxLength={500} className={field} value={draft.description} onChange={(event) => change({ description: event.target.value })} />
            </label>
            <div>
              <label htmlFor="starter-trigger" className="block text-sm font-medium">Trigger</label>
              <select id="starter-trigger" className={`${field} nx-workspace-select`} value={draft.trigger} onChange={(event) => change({ trigger: event.target.value as Draft["trigger"] })}>
                {Object.entries(triggerLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            {draft.trigger === "keyword" && <div>
              <label htmlFor="starter-keywords" className="block text-sm font-medium">Keywords</label>
              <input id="starter-keywords" required aria-describedby="starter-keywords-hint" className={field} value={draft.keywords} onChange={(event) => change({ keywords: event.target.value })} />
              <span id="starter-keywords-hint" className="mt-1 block text-xs text-[var(--nx-muted)]">Separate up to 100 keywords with commas.</span>
            </div>}
            <label className="block text-sm font-medium">Message
              <textarea required maxLength={4096} rows={4} className={`${field} py-2`} value={draft.message} onChange={(event) => change({ message: event.target.value })} />
            </label>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} disabled={busy} className={button}>Cancel</button>
              <button type="submit" disabled={busy} className={primary}>{busy ? "Saving…" : "Save draft"}</button>
            </div>
          </form>
        )}

        {rows === null && !error && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading chatbot starters…</p>}
        {rows && <section aria-labelledby="chatbot-starter-list" className="nx-surface p-4 sm:p-5">
          <h2 id="chatbot-starter-list" className="font-semibold text-[var(--nx-text)]">Super Admin starters</h2>
          {rows.length === 0 ? <p className="mt-2 text-sm text-[var(--nx-muted)]">No shared chatbot starters have been created here.</p> : (
            <ul className="mt-3 divide-y divide-[var(--nx-border)]">
              {rows.map((row) => <li key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
                <div className="min-w-0 flex-1 basis-60">
                  <h3 className="break-words text-sm font-semibold text-[var(--nx-text)]">{row.name}</h3>
                  <p className="mt-1 break-words text-sm text-[var(--nx-muted)]">{row.published ? "Published" : "Private draft"} · {triggerLabels[row.trigger]}</p>
                  {row.description && <p className="mt-1 break-words text-sm text-[var(--nx-muted)]">{row.description}</p>}
                </div>
                {canManage && !row.published && <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => open(row)} disabled={busy || Boolean(draft)} className={button} aria-label={`Edit ${row.name}`}>Edit</button>
                  <button type="button" onClick={() => void publish(row)} disabled={busy || Boolean(draft)} className={button} aria-label={`Publish ${row.name}`}>Publish</button>
                </div>}
              </li>)}
            </ul>
          )}
        </section>}
        <Link href="/template-starters" className={button}>Shared WhatsApp starters</Link>
      </div>
    </DashboardShell>
  );
}
