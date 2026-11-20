"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { LayoutTemplate, Pencil, Plus, Search, X } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { canEditPlatformOperations } from "../../src/lib/platformNavigation";
import { TemplatePhoneFrame } from "../templates/TemplatePhoneFrame";
import { STARTER_INDUSTRIES, STARTER_LANGUAGES } from "../templates/templateStarters";

const route = "/api/v1/admin/template-starters";
const field = "nx-workspace-field min-h-10 w-full";
const select = `${field} nx-workspace-select`;
const button = "nx-workspace-button min-h-10 justify-center";
const primary = `${button} nx-workspace-button-primary`;

const categories = {
  MARKETING: { label: "Marketing", tone: "bg-violet-100 text-violet-800" },
  UTILITY: { label: "Utility", tone: "bg-teal-100 text-teal-800" },
  AUTHENTICATION: { label: "Authentication", tone: "bg-amber-100 text-amber-900" },
};

type Category = keyof typeof categories;
type Language = keyof typeof STARTER_LANGUAGES;
type Industry = keyof typeof STARTER_INDUSTRIES;
type Status = "all" | "draft" | "published";

interface Starter {
  id: string;
  title: string;
  name: string;
  category: Category;
  language: Language;
  industry: Industry;
  body: string;
  samples: Record<string, string>;
  footer?: string | null;
  quickReplies?: string[];
  authentication?: {
    addSecurityRecommendation?: boolean;
    codeExpirationMinutes?: number;
    buttonText?: string;
  } | null;
  published: boolean;
}

interface Draft extends Omit<Starter, "id" | "authentication" | "footer" | "quickReplies"> {
  id?: string;
  footer: string;
  quickReplies: string[];
  addSecurity: boolean;
  expiry: string;
  otpButton: string;
}

const otpCopy = {
  en_US: { body: "{{1}} is your verification code.", security: "For your security, do not share this code.", button: "Copy code", expiry: (minutes: string) => `This code expires in ${minutes} minutes.` },
  hi: { body: "{{1}} आपका सत्यापन कोड है।", security: "अपनी सुरक्षा के लिए यह कोड किसी से साझा न करें।", button: "कोड कॉपी करें", expiry: (minutes: string) => `यह कोड ${minutes} मिनट में समाप्त हो जाएगा।` },
  gu: { body: "{{1}} તમારો ચકાસણી કોડ છે.", security: "તમારી સુરક્ષા માટે આ કોડ કોઈની સાથે શેર કરશો નહીં.", button: "કોડ કૉપી કરો", expiry: (minutes: string) => `આ કોડ ${minutes} મિનિટમાં સમાપ્ત થશે.` },
} satisfies Record<Language, { body: string; security: string; button: string; expiry: (minutes: string) => string }>;

function makeDraft(starter?: Starter): Draft {
  return {
    id: starter?.id,
    title: starter?.title ?? "",
    name: starter?.name ?? "",
    category: starter?.category ?? "UTILITY",
    language: starter?.language ?? "en_US",
    industry: starter?.industry ?? "general",
    body: starter?.category === "AUTHENTICATION" ? "" : starter?.body ?? "",
    samples: starter?.category === "AUTHENTICATION" ? {} : starter?.samples ?? {},
    footer: starter?.footer ?? "",
    quickReplies: starter?.quickReplies ?? [],
    published: starter?.published ?? false,
    addSecurity: starter?.authentication?.addSecurityRecommendation ?? true,
    expiry: starter?.authentication?.codeExpirationMinutes?.toString() ?? "",
    otpButton: starter?.authentication?.buttonText ?? "",
  };
}

function showError(error: unknown, fallback: string) {
  return error instanceof ApiClientError ? error.message : fallback;
}

function variablesIn(body: string) {
  return [...new Set(Array.from(body.matchAll(/\{\{\s*(\d+)\s*\}\}/g), ([, index]) => Number(index)))].sort((left, right) => left - right);
}

function Preview({ draft }: { draft: Draft }) {
  const auth = draft.category === "AUTHENTICATION";
  const copy = otpCopy[draft.language];
  const body = auth ? copy.body.replace("{{1}}", "123456") : draft.body.replace(/\{\{\s*(\d+)\s*\}\}/g, (token, index: string) => draft.samples[Number(index)] || token);
  const replies = auth ? [draft.otpButton || copy.button] : draft.quickReplies.filter((reply) => reply.trim());

  return (
    <aside aria-label="Message preview" className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
      <h3 className="mb-4 text-sm font-semibold text-slate-900">Message preview</h3>
      <TemplatePhoneFrame>
        <div className="rounded-xl rounded-tl-none bg-white p-2.5 text-sm text-slate-900 shadow-sm">
          <p className="whitespace-pre-wrap break-words" dir="auto">{body || "Your message appears here."}</p>
          {auth && draft.addSecurity && <p className="mt-2 text-xs text-slate-600">{copy.security}</p>}
          {auth && draft.expiry && <p className="mt-2 text-xs text-slate-600">{copy.expiry(draft.expiry)}</p>}
          {!auth && draft.footer.trim() && <p className="mt-2 break-words text-xs text-slate-600">{draft.footer}</p>}
        </div>
        {replies.map((reply, index) => <p key={index} className="mt-1.5 break-words rounded-lg bg-white px-2 py-1.5 text-center text-xs font-semibold text-emerald-700">{reply}</p>)}
      </TemplatePhoneFrame>
    </aside>
  );
}

export default function TemplateStartersPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [rows, setRows] = useState<Starter[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogReady, setCatalogReady] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "">("");
  const [status, setStatus] = useState<Status>("all");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const canManage = user?.role === "SUPER_ADMIN" && canEditPlatformOperations(user.platformRole);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    setCatalogLoading(true);
    setError(null);
    void api.get<Starter[]>(route, { signal: controller.signal })
      .then((entries) => {
        if (controller.signal.aborted) return;
        setRows(entries);
        setCatalogReady(true);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setCatalogReady(false);
        setError(showError(cause, "Could not load the template catalog."));
      })
      .finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, [user, loadAttempt]);

  useEffect(() => {
    if (draft && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [draft]);

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = rows.filter((row) =>
    (!category || row.category === category) &&
    (status === "all" || row.published === (status === "published")) &&
    (!normalizedQuery || [row.title, row.name, row.body, STARTER_INDUSTRIES[row.industry], STARTER_LANGUAGES[row.language]].some((value) => value.toLowerCase().includes(normalizedQuery))),
  );
  const publishedCount = rows.filter(({ published }) => published).length;

  function open(starter?: Starter) {
    setError(null);
    setFormError(null);
    setNotice(null);
    setDraft(makeDraft(starter));
  }

  function updateDraft(update: Partial<Draft>) {
    setDraft((current) => current && { ...current, ...update });
  }

  function replace(row: Starter) {
    setRows((current) => current.some(({ id }) => id === row.id) ? current.map((item) => item.id === row.id ? row : item) : [row, ...current]);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || busy || !canManage) return;
    const auth = draft.category === "AUTHENTICATION";
    const published = draft.published || (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "publish";
    const payload = {
      title: draft.title.trim(), name: draft.name.trim(), category: draft.category, language: draft.language, industry: draft.industry, published,
      body: auth ? otpCopy[draft.language].body : draft.body.trim(),
      samples: auth ? { "1": "123456" } : Object.fromEntries(variablesIn(draft.body).map((index) => [index, draft.samples[index]?.trim() ?? ""])),
      footer: auth ? null : draft.footer.trim() || null,
      quickReplies: auth ? [] : draft.quickReplies.map((reply) => reply.trim()).filter(Boolean),
      authentication: auth ? {
        addSecurityRecommendation: draft.addSecurity,
        ...(draft.expiry ? { codeExpirationMinutes: Number(draft.expiry) } : {}),
        buttonText: draft.otpButton.trim() || otpCopy[draft.language].button,
      } : null,
    };
    setBusy(true);
    setFormError(null);
    try {
      const saved = draft.id ? await api.patch<Starter>(`${route}/${encodeURIComponent(draft.id)}`, payload) : await api.post<Starter>(route, payload);
      replace(saved);
      setNotice(saved.published ? "Starter published to customer libraries." : "Starter saved as a draft.");
      dialog.current?.close();
    } catch (cause) {
      setFormError(showError(cause, "Could not save the starter."));
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(row: Starter) {
    if (busy || !canManage) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await api.patch<Starter>(`${route}/${encodeURIComponent(row.id)}`, { published: !row.published });
      replace(saved);
      setNotice(saved.published ? "Starter published to customer libraries." : "Starter removed from customer libraries.");
    } catch (cause) {
      setError(showError(cause, "Could not update publication status."));
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return <p className="p-8 text-sm text-slate-500">Loading…</p>;

  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--nx-text)]">Shared WhatsApp starters</h1>
            <p className="mt-1 max-w-xl text-sm leading-6 text-[var(--nx-muted)]">
              Customers can copy a published starter into their workspace as a draft, then submit their own template to Meta for approval.
            </p>
          </div>
          {canManage && catalogReady && (
            <button type="button" aria-haspopup="dialog" onClick={() => open()} disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-12 justify-center">
              <Plus size={16} aria-hidden="true" /> New starter
            </button>
          )}
        </header>

        {!canManage && <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">Your role can view the catalog. An owner or operations admin can make changes.</p>}
        {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}{!catalogReady && <button type="button" onClick={() => setLoadAttempt((attempt) => attempt + 1)} className={button}>Retry</button>}</div>}
        {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

        {catalogLoading && <p role="status" className="text-sm text-slate-600">Loading the catalog…</p>}
        {catalogReady && <section aria-labelledby="managed-starters" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2 id="managed-starters" className="text-base font-semibold text-slate-950">Admin-managed starters</h2>
              <p className="text-xs text-slate-600">{publishedCount} published · {rows.length - publishedCount} drafts</p>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1fr)_11rem_10rem]">
              <label className="relative col-span-2 min-w-0 sm:col-span-1">
                <Search aria-hidden="true" size={16} className="pointer-events-none absolute start-3 top-3 text-slate-500" />
                <input type="search" aria-label="Search starters" placeholder="Search starters" value={query} onChange={(event) => setQuery(event.target.value)} className={`${field} ps-9`} />
              </label>
              <select aria-label="Filter by category" value={category} onChange={(event) => setCategory(event.target.value as Category | "")} className={select}>
                <option value="">All categories</option>
                {Object.entries(categories).map(([key, entry]) => <option key={key} value={key}>{entry.label}</option>)}
              </select>
              <select aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value as Status)} className={select}>
                <option value="all">All statuses</option><option value="published">Published</option><option value="draft">Draft</option>
              </select>
            </div>
          </div>
          {filtered.length > 0 ? <ul className="divide-y divide-slate-100">
            {filtered.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
              <div className="min-w-0 flex-1 basis-56">
                <h3 className="break-words text-sm font-semibold text-slate-950">{row.title}</h3>
                <p className="mt-0.5 break-all text-xs text-slate-500">{row.name}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className={`rounded-full px-2 py-0.5 font-medium ${categories[row.category].tone}`}>{categories[row.category].label}</span>
                  <span>{STARTER_LANGUAGES[row.language]}</span>
                  <span>{STARTER_INDUSTRIES[row.industry]}</span>
                  <span className={`rounded-full px-2 py-0.5 font-medium ${row.published ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>{row.published ? "Published" : "Draft"}</span>
                </div>
              </div>
              {canManage && <div className="flex flex-wrap items-center gap-2">
                <button type="button" aria-label={`Edit ${row.title}`} onClick={() => open(row)} disabled={busy} className={button}><Pencil size={14} aria-hidden="true" /> Edit</button>
                <button type="button" aria-label={`${row.published ? "Unpublish" : "Publish"} ${row.title}`} onClick={() => void changeStatus(row)} disabled={busy} className={button}>{row.published ? "Unpublish" : "Publish"}</button>
              </div>}
            </li>)}
          </ul> : <div className="grid justify-items-center gap-2 p-10 text-center text-sm text-slate-600">
            <LayoutTemplate aria-hidden="true" size={20} className="text-emerald-700" />
            <p>{rows.length ? "No starters match your filters." : "No admin-managed starters yet."}</p>
          </div>}
        </section>}

        <dialog ref={dialog} aria-labelledby="starter-editor-title" onClose={() => setDraft(null)} onCancel={(event) => { if (busy) event.preventDefault(); }} className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-4xl overflow-auto rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl backdrop:bg-slate-950/50">
          {draft && <form onSubmit={save} className="flex flex-col">
            <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-5">
              <h2 id="starter-editor-title" className="text-lg font-semibold">{draft.id ? "Edit starter" : "New starter"}</h2>
              <button type="button" aria-label="Close starter editor" onClick={() => dialog.current?.close()} disabled={busy} className={`${button} size-10 p-0`}><X size={16} aria-hidden="true" /></button>
            </header>
            <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.6fr)]">
              <div className="min-w-0 space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="grid min-w-0 gap-1 text-sm font-medium">Title<input required maxLength={120} value={draft.title} onChange={(event) => updateDraft({ title: event.target.value })} className={field} /></label>
                  <label className="grid min-w-0 gap-1 text-sm font-medium">Template name<input required maxLength={120} pattern="[a-z0-9_]+" value={draft.name} onChange={(event) => updateDraft({ name: event.target.value.toLowerCase().replace(/\s/g, "_") })} className={field} placeholder="order_update" /><span className="text-xs font-normal text-slate-600">Lowercase letters, numbers and underscores.</span></label>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="grid min-w-0 gap-1 text-sm font-medium">Category<select value={draft.category} onChange={(event) => updateDraft({ category: event.target.value as Category })} className={select}>{Object.entries(categories).map(([key, entry]) => <option value={key} key={key}>{entry.label}</option>)}</select></label>
                  <label className="grid min-w-0 gap-1 text-sm font-medium">Language<select value={draft.language} onChange={(event) => updateDraft({ language: event.target.value as Language })} className={select}>{Object.entries(STARTER_LANGUAGES).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
                  <label className="grid min-w-0 gap-1 text-sm font-medium">Industry<select value={draft.industry} onChange={(event) => updateDraft({ industry: event.target.value as Industry })} className={select}>{Object.entries(STARTER_INDUSTRIES).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
                </div>

                {draft.category === "AUTHENTICATION" ? <fieldset className="grid min-w-0 gap-3 rounded-xl border border-slate-200 p-3">
                  <legend className="px-1 text-sm font-semibold">Verification code</legend>
                  <p className="text-xs text-slate-600">WhatsApp provides the message text for the selected language.</p>
                  <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" checked={draft.addSecurity} onChange={(event) => updateDraft({ addSecurity: event.target.checked })} className="size-5 accent-emerald-700" /> Include security notice</label>
                  <label className="grid gap-1 text-sm font-medium">Code expires in minutes<input type="number" min={1} max={90} value={draft.expiry} onChange={(event) => updateDraft({ expiry: event.target.value })} placeholder="Optional" className={field} /></label>
                  <label className="grid gap-1 text-sm font-medium">Copy code button<input maxLength={25} value={draft.otpButton} onChange={(event) => updateDraft({ otpButton: event.target.value })} placeholder={otpCopy[draft.language].button} className={field} /></label>
                </fieldset> : <>
                  <label className="grid gap-1 text-sm font-medium">Message body<textarea required maxLength={1024} rows={4} value={draft.body} onChange={(event) => updateDraft({ body: event.target.value })} className={`${field} py-2`} /><span className="text-xs font-normal text-slate-600">Use numbered variables such as {"{{1}}"} and {"{{2}}"}.</span></label>
                  {variablesIn(draft.body).slice(0, 20).map((index) => <label key={index} className="grid gap-1 text-sm font-medium">Sample for {`{{${index}}}`}<input required maxLength={200} value={draft.samples[index] ?? ""} onChange={(event) => updateDraft({ samples: { ...draft.samples, [index]: event.target.value } })} className={field} /></label>)}
                  <label className="grid gap-1 text-sm font-medium">Footer <input maxLength={60} value={draft.footer} onChange={(event) => updateDraft({ footer: event.target.value })} placeholder="Optional" className={field} /></label>
                  <fieldset className="grid min-w-0 gap-2">
                    <legend className="mb-1 text-sm font-medium">Quick reply buttons</legend>
                    {draft.quickReplies.map((reply, index) => <div key={index} className="flex gap-2">
                      <input aria-label={`Quick reply ${index + 1}`} maxLength={25} value={reply} onChange={(event) => updateDraft({ quickReplies: draft.quickReplies.map((value, position) => position === index ? event.target.value : value) })} className={field} />
                      <button type="button" aria-label={`Remove quick reply ${index + 1}`} onClick={() => updateDraft({ quickReplies: draft.quickReplies.filter((_, position) => position !== index) })} className={`${button} size-10 p-0`}><X size={16} aria-hidden="true" /></button>
                    </div>)}
                    {draft.quickReplies.length < 3 && <button type="button" onClick={() => updateDraft({ quickReplies: [...draft.quickReplies, ""] })} className={`${button} w-fit`}><Plus size={16} aria-hidden="true" /> Add quick reply</button>}
                  </fieldset>
                </>}
              </div>
              <Preview draft={draft} />
            </div>
            <footer className="sticky bottom-0 space-y-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-5">
              {formError && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-800">{formError}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600">{draft.published ? "Saved changes appear in customer libraries." : "Publishing makes this starter available to customers."}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => dialog.current?.close()} className={button}>Cancel</button>
                  <button type="submit" disabled={busy} className={draft.published ? primary : button}>{draft.published ? "Save changes" : "Save draft"}</button>
                  {!draft.published && <button type="submit" value="publish" disabled={busy} className={primary}>Publish starter</button>}
                </div>
              </div>
            </footer>
          </form>}
        </dialog>
      </div>
    </DashboardShell>
  );
}
