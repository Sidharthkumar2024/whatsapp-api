"use client";

// WhatsApp Templates dashboard.
//
// Lists saved WhatsApp templates and their Meta status. Operators can
// start a draft from the composer, library, or an AI-generated variant.

import { FormEvent, Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { LayoutTemplate, Plus, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { TemplateStarterLibrary } from "./TemplateStarterLibrary";
import { TemplateCategoryBadge } from "./TemplateCategoryBadge";

type TemplateStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "APPROVED"
  | "REJECTED"
  | "FLAGGED";

interface Template {
  id: string;
  name: string;
  category: string;
  templateType: string | null;
  language: string;
  headerType?: string | null;
  headerText: string | null;
  bodyText: string;
  footerText: string | null;
  buttons?: Array<{ text?: string }> | null;
  carousel?: Array<{ bodyText?: string; buttons?: Array<{ text?: string }> }> | null;
  status: TemplateStatus;
  metaTemplateId: string | null;
  samples?: { body?: string[]; header?: string } | null;
  approvalReason: string | null;
  variants: string[];
  createdAt: string;
  updatedAt: string;
}

interface TemplatePerformance {
  templateId: string;
  attempts: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
}

interface AiVariant {
  headerText: string | null;
  bodyText: string;
  footerText: string | null;
  rationale: string;
}

const CATEGORIES = ["MARKETING", "UTILITY", "AUTHENTICATION"] as const;
const CATEGORY_FILTERS = ["ALL", "MARKETING", "UTILITY", "AUTHENTICATION"] as const;
const TYPE_FILTERS = [
  "ALL",
  "CUSTOM",
  "CATALOGUE",
  "FLOWS",
  "ORDER_DETAILS",
  "CAROUSEL",
  "OTP",
  "LIMITED_TIME_OFFER",
] as const;
const STATUS_FILTERS = [
  "ALL",
  "DRAFT",
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
  "FLAGGED",
] as const;

const STATUS_LABELS: Record<(typeof STATUS_FILTERS)[number], string> = {
  ALL: "All statuses", DRAFT: "Draft", SUBMITTED: "In review", APPROVED: "Approved", REJECTED: "Rejected", FLAGGED: "Unavailable",
};
const FORMAT_LABELS: Record<(typeof TYPE_FILTERS)[number], string> = {
  ALL: "All formats", CUSTOM: "Default", CATALOGUE: "Catalogue", FLOWS: "Flows", ORDER_DETAILS: "Order Details",
  CAROUSEL: "Carousel", OTP: "One-time passcode", LIMITED_TIME_OFFER: "Limited-time offer",
};

function emptyDraft() {
  return {
    name: "",
    category: "MARKETING" as (typeof CATEGORIES)[number],
    language: "en_US",
    headerText: "",
    bodyText: "",
    footerText: "",
    bodyExamples: [] as string[],
    headerExample: "",
  };
}

function emptyAiInput() {
  return {
    industry: "",
    goal: "",
    tone: "friendly, concise",
    category: "MARKETING" as (typeof CATEGORIES)[number],
    samples: "",
    placeholders: "",
  };
}

export default function TemplatesPage() {
  return <Suspense fallback={<div className="p-10 text-sm text-[var(--nx-muted)]">Loading…</div>}>
    <TemplatesWorkspace />
  </Suspense>;
}

function TemplatesWorkspace() {
  const params = useSearchParams();
  const requestedView = params?.get("view") ?? null;
  const requestedDraft = params?.get("draft") ?? null;
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });

  const [templates, setTemplates] = useState<Template[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(true);
  const [performance, setPerformance] = useState<{ tenantId: string; userId: string; rows: Map<string, TemplatePerformance> } | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState(emptyDraft());
  const [statusFilter, setStatusFilter] =
    useState<(typeof STATUS_FILTERS)[number]>("ALL");
  const [categoryFilter, setCategoryFilter] =
    useState<(typeof CATEGORY_FILTERS)[number]>("ALL");
  const [typeFilter, setTypeFilter] =
    useState<(typeof TYPE_FILTERS)[number]>("ALL");
  const [search, setSearch] = useState("");
  const [starterLibraryOpen, setStarterLibraryOpen] = useState(requestedView === "library");
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const templateOpener = useRef<HTMLButtonElement | null>(null);

  // AI panel state
  const [generationAccess, setGenerationAccess] = useState<{ userId: string; tenantId: string } | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInput, setAiInput] = useState(emptyAiInput());
  const [aiVariants, setAiVariants] = useState<AiVariant[] | null>(null);
  const [aiDraftContext, setAiDraftContext] = useState<{ category: (typeof CATEGORIES)[number]; language: string } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const aiDialogRef = useRef<HTMLDialogElement>(null);

  const selected = useMemo(
    () => templates.find((t) => t.id === selectedId) ?? null,
    [templates, selectedId],
  );
  const canManageTemplates = user !== null && RolePermissions[user.role].includes(Permissions.TEMPLATE_SUBMIT);
  const userId = user?.id;
  const tenantId = user?.tenantId ?? null;
  const performanceRows = performance?.tenantId === tenantId && performance.userId === userId ? performance.rows : null;
  const selectedPerformance = selected ? performanceRows?.get(selected.id) : undefined;
  const canGenerateWithAi = canManageTemplates && generationAccess !== null && generationAccess.userId === userId && generationAccess.tenantId === tenantId;
  const headerVariable = draft.headerText.match(/\{\{\s*(\d+)\s*\}\}/)?.[1];
  const bodyVariables = [...new Set([...draft.bodyText.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((match) => Number(match[1])))].sort((a, b) => a - b);

  const visibleTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return templates.filter((t) => {
      if (statusFilter !== "ALL" && t.status !== statusFilter) return false;
      if (categoryFilter !== "ALL" && t.category !== categoryFilter) return false;
      if (typeFilter !== "ALL" && (t.templateType ?? "CUSTOM") !== typeFilter) return false;
      if (q && !`${t.name} ${t.bodyText}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [templates, statusFilter, categoryFilter, typeFilter, search]);

  function closeStarterLibrary() {
    setStarterLibraryOpen(false);
    const url = new URL(window.location.href);
    if (url.searchParams.get("view") === "library") {
      url.searchParams.delete("view");
      window.history.replaceState(null, "", url);
    }
  }

  async function refresh(nextSelectedId = selectedId, signal?: AbortSignal) {
    try {
      const data = await api.get<Template[]>("/api/v1/templates", { signal });
      if (signal?.aborted) return;
      setTemplates(data);
      if (nextSelectedId) {
        selectTemplate(data.find((row) => row.id === nextSelectedId) ?? null);
      }
    } catch (e) {
      if (!signal?.aborted) {
        setErr(e instanceof ApiClientError ? e.message : "Template load failed.");
      }
    } finally {
      if (!signal?.aborted) setTemplatesLoading(false);
    }
  }

  async function syncTemplates() {
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const result = await api.post<{ synced: number; created: number; updated: number }>(
        "/api/v1/templates/sync",
        {},
      );
      setNotice(
        `Synced ${result.synced} template${result.synced === 1 ? "" : "s"} from Meta — ${result.created} new, ${result.updated} updated.`,
      );
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Sync failed.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!userId || !tenantId) return;
    const controller = new AbortController();
    setTemplatesLoading(true);
    selectTemplate(null);
    void refresh(requestedDraft, controller.signal);
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, tenantId, requestedDraft]);

  useEffect(() => {
    if (selectedId) detailHeading.current?.focus();
  }, [selectedId]);

  useEffect(() => {
    setStarterLibraryOpen(requestedView === "library");
  }, [requestedView]);

  useEffect(() => {
    if (!starterLibraryOpen) return;
    function dismissHiddenLibrary() {
      if (document.hidden) closeStarterLibrary();
    }
    document.addEventListener("visibilitychange", dismissHiddenLibrary);
    return () => document.removeEventListener("visibilitychange", dismissHiddenLibrary);
  }, [starterLibraryOpen]);

  useEffect(() => {
    if (!userId || !tenantId) return;
    const controller = new AbortController();
    void api.get<TemplatePerformance[]>("/api/v1/templates/performance", { cache: "no-store", signal: controller.signal })
      .then((rows) => {
        if (!controller.signal.aborted) setPerformance({ tenantId, userId, rows: new Map(rows.map((row) => [row.templateId, row])) });
      })
      .catch(() => { if (!controller.signal.aborted) setPerformance(null); });
    return () => controller.abort();
  }, [tenantId, userId]);

  useEffect(() => {
    if (!canManageTemplates || !userId || !tenantId) return;
    const controller = new AbortController();
    void api.get<{ generationEnabled: boolean }>("/api/v1/templates/ai/capabilities", { cache: "no-store", signal: controller.signal })
      .then(({ generationEnabled }) => {
        if (!controller.signal.aborted) setGenerationAccess(generationEnabled === true ? { userId, tenantId } : null);
      })
      .catch(() => { if (!controller.signal.aborted) setGenerationAccess(null); });
    return () => controller.abort();
  }, [canManageTemplates, tenantId, userId]);

  useEffect(() => {
    const dialog = aiDialogRef.current;
    if (!dialog) return;
    if (canGenerateWithAi && aiOpen && !dialog.open) dialog.showModal();
    if ((!canGenerateWithAi || !aiOpen) && dialog.open) dialog.close();
  }, [aiOpen, canGenerateWithAi]);

  function selectTemplate(template: Template | null) {
    setQuickCreateOpen(false);
    setSelectedId(template?.id ?? null);
    setDraft(emptyDraft());
  }

  function closeTemplateDetails() {
    selectTemplate(null);
    templateOpener.current?.focus();
    templateOpener.current = null;
    const url = new URL(window.location.href);
    if (url.searchParams.has("draft")) {
      url.searchParams.delete("draft");
      window.history.replaceState(null, "", url);
    }
  }

  function newTemplate() {
    selectTemplate(null);
    setQuickCreateOpen(true);
    setNotice(null);
    setErr(null);
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManageTemplates || !quickCreateOpen || busy) return;
    if ((headerVariable && !draft.headerExample.trim()) ||
        (draft.category !== "AUTHENTICATION" && bodyVariables.some((number) => !draft.bodyExamples[number - 1]?.trim()))) {
      setErr("Add an example for each message variable before saving this draft.");
      return;
    }
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const body = {
        name: draft.name.trim(),
        category: draft.category,
        language: draft.language.trim() || "en_US",
        headerText: draft.headerText.trim() || undefined,
        bodyText: draft.bodyText,
        footerText: draft.footerText.trim() || undefined,
        samples: {
          body: bodyVariables.map((number) => draft.bodyExamples[number - 1]?.trim() || ""),
          header: headerVariable ? draft.headerExample.trim() || undefined : undefined,
        },
      };
      const created = await api.post<Template>("/api/v1/templates", body);
      setNotice("Draft saved. Publish it when you are ready for Meta review.");
      await refresh(created.id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function runAiGenerate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canGenerateWithAi || busy) return;
    setBusy(true);
    setAiError(null);
    setAiVariants(null);
    const category = aiInput.category;
    const language = draft.language.trim() || "en_US";
    try {
      const samples = aiInput.samples
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 5);
      const placeholders = aiInput.placeholders
        .split(",")
        .map((p) => p.trim())
        .filter((p) => /^[A-Za-z][A-Za-z0-9_]*$/.test(p))
        .slice(0, 10);
      const result = await api.post<{ variants: AiVariant[] }>(
        "/api/v1/templates/ai/generate",
        {
          industry: aiInput.industry,
          goal: aiInput.goal,
          tone: aiInput.tone || undefined,
          category,
          language,
          samples,
          placeholders,
        },
      );
      setAiDraftContext({ category, language });
      setAiVariants(result.variants);
    } catch (e) {
      setAiError(e instanceof ApiClientError ? e.message : "Unable to generate template variants.");
    } finally {
      setBusy(false);
    }
  }

  function applyVariant(v: AiVariant) {
    if (!aiDraftContext) return;
    newTemplate();
    setDraft({
      ...emptyDraft(),
      ...aiDraftContext,
      headerText: v.headerText ?? "",
      bodyText: v.bodyText,
      footerText: v.footerText ?? "",
    });
    setAiOpen(false);
    setNotice("Variant added to a new draft. Review it before saving.");
  }

  async function deleteTemplate(templateId: string) {
    if (
      !window.confirm(
        "Delete this template? If it was submitted, it will also be removed from Meta.",
      )
    )
      return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      await api.delete(`/api/v1/templates/${templateId}`);
      setNotice("Template deleted.");
      closeTemplateDetails();
      await refresh(null);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  async function submitToMeta(templateId: string) {
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const result = await api.post<Template>(`/api/v1/templates/${templateId}/submit`, {});
      setNotice(result.status === "APPROVED" ? "Meta approved the template."
        : result.status === "SUBMITTED" ? "Submitted to Meta. Review is pending."
          : `Meta returned ${result.status.toLowerCase()}. Check the template status below.`);
      await refresh(templateId);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Submit to Meta failed.");
      await refresh(templateId);
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading...</div>;
  }

  if (starterLibraryOpen) {
    return (
      <DashboardShell user={user} features={features} signOut={signOut}>
        <TemplateStarterLibrary canUseTemplate={canManageTemplates} onBack={closeStarterLibrary} />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f1f1a]">
            WhatsApp Templates
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {canManageTemplates
              ? "Create WhatsApp templates for campaigns and workflows, then publish them for Meta review."
              : "Browse saved templates and starters for campaigns and workflows."}
          </p>
        </div>
        <div aria-label="Template actions" role="group" className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setStarterLibraryOpen(true)} className="nx-workspace-button min-h-10 rounded-xl px-3.5">
            <LayoutTemplate className="h-4 w-4" aria-hidden="true" /> Library
          </button>
          {canManageTemplates && (
            <>
              <button
                type="button"
                onClick={() => void syncTemplates()}
                disabled={busy}
                className="nx-workspace-button min-h-10 rounded-xl px-3.5"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" /> Sync with Meta
              </button>
              {canGenerateWithAi && (
                <button type="button" onClick={() => {
                  setAiInput(emptyAiInput());
                  setAiVariants(null);
                  setAiDraftContext(null);
                  setAiError(null);
                  setAiOpen(true);
                }} className="nx-workspace-button min-h-10 rounded-xl px-3.5">
                  <Sparkles className="h-4 w-4" aria-hidden="true" /> Generate with AI
                </button>
              )}
              <Link
                href="/templates/create"
                className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-3.5"
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> New template
              </Link>
            </>
          )}
        </div>
      </header>

      {(err || notice) && (
        <div
          role={err ? "alert" : "status"}
          className={`mb-4 rounded-md px-3 py-2 text-sm ${
            err
              ? "border border-red-200 bg-red-50 text-red-700"
              : "border border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          {err ?? notice}
        </div>
      )}

      <div className={(selected || quickCreateOpen) ? "grid items-start gap-4 lg:grid-cols-[minmax(17rem,0.7fr)_minmax(0,1.3fr)] xl:grid-cols-[minmax(22rem,0.65fr)_minmax(0,1.35fr)]" : undefined}>
        {/* List */}
        <aside aria-label="Saved templates" className="nx-surface min-w-0">
          <div role="group" aria-label="Template filters" className={`grid grid-cols-2 gap-2 border-b border-[var(--nx-border)] p-3 sm:p-4 ${selected || quickCreateOpen ? "" : "sm:grid-cols-4"}`}>
            <label className="relative min-w-0">
              <Search className="pointer-events-none absolute start-3 top-3 h-4 w-4 text-[var(--nx-muted)]" aria-hidden="true" />
              <input type="search" aria-label="Search templates" value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search templates" className="nx-workspace-field min-h-10 w-full rounded-xl ps-9" />
            </label>
            <label className="min-w-0">
              <span className="sr-only">Status</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as (typeof STATUS_FILTERS)[number])} className="nx-workspace-field nx-workspace-select min-h-10 w-full">
                {STATUS_FILTERS.map((status) => <option key={status} value={status}>{STATUS_LABELS[status]}</option>)}
              </select>
            </label>
            <label className="min-w-0">
                <span className="sr-only">Category</span>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as (typeof CATEGORY_FILTERS)[number])}
                  className="nx-workspace-field nx-workspace-select min-h-10 w-full"
                >
                  {CATEGORY_FILTERS.map((c) => (
                    <option key={c} value={c}>
                      {c === "ALL" ? "All categories" : c[0] + c.slice(1).toLowerCase()}
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-0">
                <span className="sr-only">Template Type</span>
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as (typeof TYPE_FILTERS)[number])}
                  className="nx-workspace-field nx-workspace-select min-h-10 w-full"
                >
                  {TYPE_FILTERS.map((t) => (
                    <option key={t} value={t}>
                      {FORMAT_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
          </div>
          <ul aria-busy={templatesLoading} className="max-h-[65vh] divide-y divide-[var(--nx-border)] overflow-y-auto">
            {templatesLoading && <li className="px-4 py-8 text-center text-sm text-[var(--nx-muted)]">Loading templates…</li>}
            {!templatesLoading && visibleTemplates.length === 0 && (
              <li className="grid justify-items-center gap-2 px-4 py-14 text-center text-sm text-[var(--nx-muted)]">
                <LayoutTemplate aria-hidden="true" className="mb-1 h-9 w-9 rounded-xl bg-[var(--nx-control-selected)] p-2 text-[var(--ag-green-strong)]" />
                <p className="font-semibold text-[var(--nx-text)]">{templates.length ? "No templates match your filters" : "No templates yet"}</p>
                {!templates.length && <>
                  <p>Start with an order or booking confirmation.</p>
                  <button type="button" onClick={() => setStarterLibraryOpen(true)} className="nx-workspace-button mt-1">Browse ready templates</button>
                </>}
              </li>
            )}
            {visibleTemplates.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  aria-pressed={selectedId === t.id}
                  disabled={busy}
                  onClick={(event) => {
                    templateOpener.current = event.currentTarget;
                    if (t.id === selectedId) detailHeading.current?.focus();
                    else selectTemplate(t);
                  }}
                  className="flex min-h-14 w-full flex-col items-start justify-center gap-1 px-4 py-2 text-start text-sm transition-colors hover:bg-[var(--nx-surface-raised)] focus-visible:-outline-offset-2 aria-pressed:bg-[var(--nx-control-selected)]"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-medium text-[var(--nx-text)]">
                      {t.name}
                    </span>
                    <StatusPill status={t.status} />
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-[var(--nx-muted)]">
                    <TemplateCategoryBadge category={t.category} />
                    <span>·</span>
                    <span>{t.language}</span>
                  </div>
                  {performanceRows && <span className="text-xs tabular-nums text-[var(--nx-muted)]">
                    {(performanceRows.get(t.id)?.sent ?? 0).toLocaleString()} sent
                  </span>}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        {/* Form */}
        {(selected || quickCreateOpen) && <section aria-label="Template details" className="nx-surface min-w-0 p-4">
          <div className="mb-4 flex items-center justify-between gap-3 border-b border-[var(--nx-border)] pb-3">
            <h2 ref={detailHeading} tabIndex={-1} className="text-sm font-semibold text-[var(--nx-text)]">{selected ? "Template details" : "New template draft"}</h2>
            <button type="button" aria-label="Close template details" onClick={closeTemplateDetails} disabled={busy} className="nx-workspace-button">
              <X size={16} aria-hidden="true" />
              Close
            </button>
          </div>
          {quickCreateOpen && canManageTemplates && <form onSubmit={save} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs font-medium text-slate-700">
                Name
                <input
                  required
                  value={draft.name}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      name: e.target.value
                        .toLowerCase()
                        .replace(/[^a-z0-9_]/g, "_"),
                    }))
                  }
                  placeholder="ramadan_sale_2026"
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono text-xs focus:border-emerald-500 focus:outline-none disabled:bg-[var(--nx-surface-raised)]"
                />
                <span className="mt-1 block text-[10px] text-slate-400">
                  Lowercase, digits, underscore. Immutable after create.
                </span>
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Category
                <select
                  value={draft.category}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      category: e.target
                        .value as (typeof CATEGORIES)[number],
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-emerald-500 focus:outline-none disabled:bg-[var(--nx-surface-raised)]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Language
                <input
                  value={draft.language}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, language: e.target.value }))
                  }
                  placeholder="en_US"
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono text-xs focus:border-emerald-500 focus:outline-none disabled:bg-[var(--nx-surface-raised)]"
                />
              </label>
            </div>

            <label className="block text-xs font-medium text-slate-700">
              Header (≤ 60 chars, optional)
              <input
                maxLength={60}
                value={draft.headerText}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, headerText: e.target.value }))
                }
                placeholder="Big news from {{1}}"
                className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-emerald-500 focus:outline-none disabled:bg-[var(--nx-surface-raised)]"
              />
              <span className="mt-0.5 block text-[10px] text-slate-400">
                {draft.headerText.length} / 60
              </span>
            </label>

            <label className="block text-xs font-medium text-slate-700">
              Body (required, ≤ 1024 chars)
              <textarea
                required
                maxLength={1024}
                rows={6}
                value={draft.bodyText}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, bodyText: e.target.value }))
                }
                placeholder="Hi {{1}}, your order #{{2}} ships today. Reply STOP to opt out."
                className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono text-xs focus:border-emerald-500 focus:outline-none disabled:bg-[var(--nx-surface-raised)]"
              />
              <span className="mt-0.5 block text-[10px] text-slate-400">
                {draft.bodyText.length} / 1024
              </span>
            </label>

            <label className="block text-xs font-medium text-slate-700">
              Footer (≤ 60 chars, optional)
              <input
                maxLength={60}
                value={draft.footerText}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, footerText: e.target.value }))
                }
                placeholder="Reply STOP to opt out"
                className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-emerald-500 focus:outline-none disabled:bg-[var(--nx-surface-raised)]"
              />
              <span className="mt-0.5 block text-[10px] text-slate-400">
                {draft.footerText.length} / 60
              </span>
            </label>

            {(headerVariable || bodyVariables.length > 0) && (
              <div className="grid gap-2 sm:grid-cols-2">
                {headerVariable && (
                  <label className="text-xs font-medium text-slate-700">
                    {`Meta header review example {{${headerVariable}}}`}
                    <input
                      required
                      value={draft.headerExample}
                      onChange={(e) => setDraft((current) => ({ ...current, headerExample: e.target.value }))}
                      maxLength={200}
                      className="mt-1 block w-full rounded border border-slate-200 px-2 py-1.5 text-sm"
                    />
                  </label>
                )}
                {bodyVariables.map((number) => (
                  <label key={number} className="text-xs font-medium text-slate-700">
                    {`Meta review example {{${number}}}`}
                    <input
                      required={draft.category !== "AUTHENTICATION"}
                      value={draft.bodyExamples[number - 1] ?? ""}
                      onChange={(e) => setDraft((current) => {
                        const bodyExamples = [...current.bodyExamples];
                        bodyExamples[number - 1] = e.target.value;
                        return { ...current, bodyExamples };
                      })}
                      className="mt-1 block w-full rounded border border-slate-200 px-2 py-1.5 text-sm"
                    />
                  </label>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--nx-border)] pt-3">
              <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary">
                Save draft
              </button>
            </div>
          </form>}

          {selected && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="break-words font-mono text-base font-semibold text-[var(--nx-text)]">{selected.name}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[var(--nx-muted)]">
                    <TemplateCategoryBadge category={selected.category} />
                    <span>{selected.language}</span>
                    <span>{FORMAT_LABELS[(selected.templateType ?? "CUSTOM") as keyof typeof FORMAT_LABELS] ?? selected.templateType}</span>
                  </div>
                </div>
                <StatusPill status={selected.status} />
              </div>
              {selected.approvalReason && <p className="text-sm text-[var(--nx-muted)]">{selected.approvalReason}</p>}
              <dl className="space-y-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm text-[var(--nx-text)]">
                {(selected.headerText || (selected.headerType && selected.headerType !== "NONE")) && <div>
                  <dt className="text-xs font-semibold text-[var(--nx-muted)]">Header</dt>
                  <dd className="mt-1 whitespace-pre-wrap break-words">{selected.headerText ?? selected.headerType}</dd>
                </div>}
                {selected.bodyText && <div>
                  <dt className="text-xs font-semibold text-[var(--nx-muted)]">Body</dt>
                  <dd className="mt-1 whitespace-pre-wrap break-words">{selected.bodyText}</dd>
                </div>}
                {selected.footerText && <div>
                  <dt className="text-xs font-semibold text-[var(--nx-muted)]">Footer</dt>
                  <dd className="mt-1 whitespace-pre-wrap break-words">{selected.footerText}</dd>
                </div>}
                {Array.isArray(selected.buttons) && selected.buttons.some((button) => button.text) && <div>
                  <dt className="text-xs font-semibold text-[var(--nx-muted)]">Buttons</dt>
                  <dd className="mt-1">{selected.buttons.map((button) => button.text).filter(Boolean).join(" · ")}</dd>
                </div>}
                {Array.isArray(selected.carousel) && selected.carousel.map((card, index) => <div key={index}>
                  <dt className="text-xs font-semibold text-[var(--nx-muted)]">Card {index + 1}</dt>
                  <dd className="mt-1 whitespace-pre-wrap break-words">{card.bodyText}</dd>
                  {card.buttons?.some((button) => button.text) && <dd className="mt-1 text-[var(--nx-muted)]">{card.buttons.map((button) => button.text).filter(Boolean).join(" · ")}</dd>}
                </div>)}
              </dl>
              {(selected.samples?.header || selected.samples?.body?.some(Boolean)) && <dl className="space-y-2 text-sm text-[var(--nx-text)]" aria-label="Meta review examples">
                {selected.samples.header && <div><dt className="text-xs font-semibold text-[var(--nx-muted)]">Header example</dt><dd>{selected.samples.header}</dd></div>}
                {selected.samples.body?.map((example, index) => example && <div key={index}>
                  <dt className="text-xs font-semibold text-[var(--nx-muted)]">{`Body example {{${index + 1}}}`}</dt><dd>{example}</dd>
                </div>)}
              </dl>}
              {performanceRows && <section aria-label="Recorded template sends" className="mt-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 text-[var(--nx-text)]">
                <h2 className="text-xs font-semibold">Recorded template sends</h2>
                <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {([
                    ["Attempts", selectedPerformance?.attempts],
                    ["Sent", selectedPerformance?.sent],
                    ["Delivered", selectedPerformance?.delivered],
                    ["Read", selectedPerformance?.read],
                    ["Failed", selectedPerformance?.failed],
                  ] as const).map(([label, value]) => <div key={label}>
                    <dt className="text-[var(--nx-muted)]">{label}</dt>
                    <dd className="mt-1 text-base font-semibold tabular-nums">{(value ?? 0).toLocaleString()}</dd>
                  </div>)}
                </dl>
              </section>}
              {canManageTemplates && <div className="flex flex-wrap gap-2 border-t border-[var(--nx-border)] pt-3">
                {selected.status === "DRAFT" && !selected.metaTemplateId && (
                  <button
                    type="button"
                    onClick={() => void submitToMeta(selected.id)}
                    disabled={busy}
                    title="Submit this draft for Meta review"
                    className="nx-workspace-button nx-workspace-button-primary"
                  >
                    Publish
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void deleteTemplate(selected.id)}
                  disabled={busy}
                  className="nx-workspace-button border-red-300 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950"
                >
                  Delete template
                </button>
              </div>}
            </div>
          )}
        </section>}
      </div>

      {/* AI Generate Drawer */}
      {canGenerateWithAi && <dialog
        ref={aiDialogRef}
        onClose={() => setAiOpen(false)}
        aria-labelledby="template-ai-title"
        className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-2xl backdrop:bg-slate-950/55"
      >
        {aiOpen && <>
            <header className="flex items-center justify-between border-b border-[var(--nx-border)] px-4 py-3">
              <h2 id="template-ai-title" className="text-base font-semibold text-[var(--nx-text)]">
                Generate template variants
              </h2>
              <button
                type="button"
                onClick={() => aiDialogRef.current?.close()}
                aria-label="Close AI generation"
                className="nx-workspace-button size-9 px-0"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </header>
            <form
              onSubmit={runAiGenerate}
              className="space-y-3 px-4 py-4 text-sm"
            >
              {aiError && <p role="alert" className="rounded-xl border border-[var(--nx-border)] bg-red-50 px-3 py-2 text-sm text-red-700">{aiError}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-slate-700">
                  Industry
                  <input
                    required
                    value={aiInput.industry}
                    onChange={(e) =>
                      setAiInput((d) => ({ ...d, industry: e.target.value }))
                    }
                    placeholder="medical scrubs retail"
                    className="nx-workspace-field mt-1 min-h-10 w-full"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Goal
                  <input
                    required
                    value={aiInput.goal}
                    onChange={(e) =>
                      setAiInput((d) => ({ ...d, goal: e.target.value }))
                    }
                    placeholder="announce ramadan 20% off sale"
                    className="nx-workspace-field mt-1 min-h-10 w-full"
                  />
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Category
                  <select
                    value={aiInput.category}
                    onChange={(e) =>
                      setAiInput((d) => ({
                        ...d,
                        category: e.target
                          .value as (typeof CATEGORIES)[number],
                      }))
                    }
                    className="nx-workspace-field nx-workspace-select mt-1 min-h-10 w-full"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs font-medium text-slate-700">
                  Tone
                  <input
                    value={aiInput.tone}
                    onChange={(e) =>
                      setAiInput((d) => ({ ...d, tone: e.target.value }))
                    }
                    placeholder="friendly, concise"
                    className="nx-workspace-field mt-1 min-h-10 w-full"
                  />
                </label>
              </div>
              <label className="block text-xs font-medium text-slate-700">
                Placeholders (comma-separated, alpha-numeric only)
                <input
                  value={aiInput.placeholders}
                  onChange={(e) =>
                    setAiInput((d) => ({ ...d, placeholders: e.target.value }))
                  }
                  placeholder="name, orderId"
                  className="nx-workspace-field mt-1 min-h-10 w-full font-mono"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Past examples (one per line, up to 5)
                <textarea
                  value={aiInput.samples}
                  onChange={(e) =>
                    setAiInput((d) => ({ ...d, samples: e.target.value }))
                  }
                  rows={3}
                  placeholder="Hi {{1}}, we&apos;re running a sale this week..."
                  className="nx-workspace-field mt-1 w-full py-2"
                />
              </label>
              <div className="flex items-center gap-2 border-t border-slate-200 pt-3">
                <button
                  type="submit"
                  disabled={busy}
                  className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4"
                >
                  {busy ? "Generating..." : "Generate 3 variants"}
                </button>
                <button
                  type="button"
                  onClick={() => aiDialogRef.current?.close()}
                  className="nx-workspace-button min-h-10 px-4"
                >
                  Cancel
                </button>
              </div>
            </form>

            {aiVariants && (
              <div className="max-h-[50vh] space-y-3 overflow-y-auto border-t border-slate-200 p-4">
                {aiVariants.length === 0 && (
                  <p className="text-xs text-slate-500">
                    AI returned no variants. Try a different industry/goal
                    phrasing.
                  </p>
                )}
                {aiVariants.map((v, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3"
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        Variant {i + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => applyVariant(v)}
                        className="nx-workspace-button min-h-9"
                      >
                        Use this
                      </button>
                    </div>
                    {v.headerText && (
                      <div className="text-[10px] uppercase tracking-wide text-slate-500">
                        Header
                      </div>
                    )}
                    {v.headerText && (
                      <div className="mb-1 text-xs font-medium text-slate-800">
                        {v.headerText}
                      </div>
                    )}
                    <div className="text-[10px] uppercase tracking-wide text-slate-500">
                      Body
                    </div>
                    <div className="mt-0.5 whitespace-pre-wrap text-xs text-slate-800">
                      {v.bodyText}
                    </div>
                    {v.footerText && (
                      <>
                        <div className="mt-1 text-[10px] uppercase tracking-wide text-slate-500">
                          Footer
                        </div>
                        <div className="text-xs text-slate-600">
                          {v.footerText}
                        </div>
                      </>
                    )}
                    <div className="mt-2 rounded bg-violet-50 px-2 py-1 text-[10px] italic text-violet-800">
                      Why this works: {v.rationale}
                    </div>
                  </div>
                ))}
              </div>
            )}
        </>}
      </dialog>}
    </DashboardShell>
  );
}

function StatusPill({ status }: { status: TemplateStatus }) {
  const styles: Record<TemplateStatus, string> = {
    DRAFT: "bg-slate-200 text-slate-700",
    SUBMITTED: "bg-blue-100 text-blue-700",
    APPROVED: "bg-emerald-100 text-emerald-700",
    REJECTED: "bg-red-100 text-red-700",
    FLAGGED: "bg-amber-100 text-amber-700",
  };
  return (
    <span
      className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${styles[status]}`}
    >
      {status === "SUBMITTED" ? "In review" : status === "FLAGGED" ? "Unavailable" : status}
    </span>
  );
}
