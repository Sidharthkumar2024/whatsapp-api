"use client";

// WhatsApp Templates dashboard.
//
// Lists tenant templates, lets operators create new ones, runs AI
// generation (T-055) for variant ideas, and predicts Meta's approval
// score BEFORE submission. The score badge is the headline UX win —
// operators stop guessing whether their template will pass review.

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { LayoutTemplate, MoreHorizontal, Plus, RefreshCw, Search, Sparkles } from "lucide-react";
import { Permissions, RolePermissions } from "@nexaflow/shared";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { TemplateStarterLibrary } from "./TemplateStarterLibrary";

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
  status: TemplateStatus;
  metaTemplateId: string | null;
  samples?: { body?: string[]; header?: string } | null;
  approvalReason: string | null;
  variants: string[];
  aiScoreApprovalChance: number | null;
  messageCount: number;
  successRate: number | null;
  createdAt: string;
  updatedAt: string;
}

interface AiVariant {
  headerText: string | null;
  bodyText: string;
  footerText: string | null;
  rationale: string;
}

interface PredictResult {
  score: number;
  verdict: "likely_approve" | "uncertain" | "likely_reject";
  reasons: string[];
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
] as const;
const STATUS_FILTERS = [
  "ALL",
  "DRAFT",
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
  "FLAGGED",
] as const;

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
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });

  const [templates, setTemplates] = useState<Template[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState(emptyDraft());
  const [statusFilter, setStatusFilter] =
    useState<(typeof STATUS_FILTERS)[number]>("ALL");
  const [categoryFilter, setCategoryFilter] =
    useState<(typeof CATEGORY_FILTERS)[number]>("ALL");
  const [typeFilter, setTypeFilter] =
    useState<(typeof TYPE_FILTERS)[number]>("ALL");
  const [search, setSearch] = useState("");
  const [starterLibraryOpen, setStarterLibraryOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [clone, setClone] = useState<{ language: string; headerText: string; bodyText: string; footerText: string } | null>(null);

  // AI panel state
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInput, setAiInput] = useState(emptyAiInput());
  const [aiVariants, setAiVariants] = useState<AiVariant[] | null>(null);

  // Approval prediction for the currently displayed draft (used in
  // both edit & create modes).
  const [prediction, setPrediction] = useState<{ draft: typeof draft; result: PredictResult } | null>(null);
  const predict = prediction?.draft === draft ? prediction.result : null;

  const selected = useMemo(
    () => templates.find((t) => t.id === selectedId) ?? null,
    [templates, selectedId],
  );
  const canManageTemplates = user !== null && RolePermissions[user.role].includes(Permissions.TEMPLATE_SUBMIT);
  const canEditDraft = canManageTemplates && selected?.status === "DRAFT" && !selected.metaTemplateId && (selected.templateType ?? "CUSTOM") === "CUSTOM";
  const hasUnsavedText = selected !== null && (
    draft.bodyText !== selected.bodyText || draft.footerText !== (selected.footerText ?? "")
  );
  const hasUnsavedExamples = selected !== null && (
    draft.headerExample !== (selected.samples?.header ?? "") ||
    draft.bodyExamples.some((example, index) => example !== selected.samples?.body?.[index])
  );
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

  async function refresh(nextSelectedId = selectedId) {
    try {
      const data = await api.get<Template[]>("/api/v1/templates");
      setTemplates(data);
      const template = data.find((row) => row.id === nextSelectedId) ?? data[0];
      if (template || nextSelectedId) selectTemplate(template ?? null);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Template load failed.");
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
    if (user) {
      const params = new URLSearchParams(window.location.search);
      if (params.get("view") === "library") setStarterLibraryOpen(true);
      void refresh(params.get("draft"));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  function selectTemplate(template: Template | null) {
    setQuickCreateOpen(false);
    setSelectedId(template?.id ?? null);
    setPrediction(null);
    if (!template) {
      setDraft(emptyDraft());
      return;
    }
    setDraft({
      name: template.name,
      category: (CATEGORIES as readonly string[]).includes(template.category)
        ? (template.category as (typeof CATEGORIES)[number])
        : "MARKETING",
      language: template.language,
      headerText: template.headerText ?? "",
      bodyText: template.bodyText,
      footerText: template.footerText ?? "",
      bodyExamples: template.samples?.body ?? [],
      headerExample: template.samples?.header ?? "",
    });
  }

  function newTemplate() {
    selectTemplate(null);
    setQuickCreateOpen(true);
    setNotice(null);
    setErr(null);
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canManageTemplates || (selected && !canEditDraft)) return;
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
      const created = selected
        ? await api.patch<Template>(`/api/v1/templates/${selected.id}`, body)
        : await api.post<Template>("/api/v1/templates", body);
      setNotice(selected ? "Draft saved." : `Draft saved. Review it before submitting to Meta.`);
      await refresh(created.id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Save failed.");
    } finally {
      setBusy(false);
    }
  }

  async function runAiGenerate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setAiVariants(null);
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
          category: aiInput.category,
          language: draft.language || "en",
          samples,
          placeholders,
        },
      );
      setAiVariants(result.variants);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "AI generate failed.");
    } finally {
      setBusy(false);
    }
  }

  function applyVariant(v: AiVariant) {
    if (!selected) setQuickCreateOpen(true);
    setDraft((d) => ({
      ...d,
      headerText: v.headerText ?? "",
      bodyText: v.bodyText,
      footerText: v.footerText ?? "",
    }));
    setAiOpen(false);
    setNotice("Variant copied into the form. Review + save.");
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
      setSelectedId(null);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  // Copy into another language as a new draft (ADR-074).
  async function cloneTemplate(source: Template) {
    if (!clone) return;
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const created = await api.post<Template>(`/api/v1/templates/${source.id}/clone`, {
        language: clone.language.trim(),
        headerText: clone.headerText.trim() || undefined,
        bodyText: clone.bodyText.trim() || undefined,
        footerText: clone.footerText.trim() || undefined,
      });
      setClone(null);
      setNotice(`Copied to ${created.language} as a draft. Check the text and button labels, then submit it to Meta.`);
      await refresh(created.id);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Copy failed.");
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

  async function runPredict() {
    if (!draft.bodyText.trim()) {
      setErr("Add a body before predicting approval.");
      return;
    }
    setBusy(true);
    setErr(null);
    setPrediction(null);
    try {
      // Only persist a score for the text already saved on the template.
      const savedTemplateId = !hasUnsavedText ? selected?.id : undefined;
      const body = savedTemplateId
        ? { templateId: savedTemplateId }
        : {
            category: draft.category,
            language: draft.language || "en",
            headerText: draft.headerText.trim() || null,
            bodyText: draft.bodyText.trim(),
            footerText: draft.footerText.trim() || null,
          };
      const result = await api.post<PredictResult>(
        "/api/v1/templates/ai/predict-approval",
        body,
      );
      setPrediction({ draft, result });
      if (savedTemplateId) {
        setTemplates((current) => current.map((template) => template.id === savedTemplateId
          ? { ...template, aiScoreApprovalChance: result.score }
          : template));
      }
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Predict failed.");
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
        <TemplateStarterLibrary canUseTemplate={canManageTemplates} onBack={() => setStarterLibraryOpen(false)} />
      </DashboardShell>
    );
  }

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f1f1a]">
            WhatsApp Templates
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {canManageTemplates
              ? "Create templates for campaigns and workflows, and check approval likelihood before submitting to Meta."
              : "Browse and copy saved templates for campaigns and workflows."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setStarterLibraryOpen(true)} className="nx-workspace-button">
            <LayoutTemplate className="h-4 w-4" aria-hidden="true" /> Library
          </button>
          {canManageTemplates && (
            <>
              <button
                type="button"
                onClick={() => void syncTemplates()}
                disabled={busy}
                className="nx-workspace-button"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" /> Sync from Meta
              </button>
              <Link
                href="/templates/create"
                className="nx-workspace-button nx-workspace-button-primary"
              >
                <Plus className="h-4 w-4" aria-hidden="true" /> New template
              </Link>
              <details className="group relative">
                <summary aria-label="More template actions" className="nx-workspace-button w-8 cursor-pointer list-none px-0 [&::-webkit-details-marker]:hidden">
                  <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                </summary>
                <div className="absolute right-0 z-10 mt-1 grid min-w-44 gap-1 rounded-[10px] border border-[#e3e8e6] bg-white p-1 shadow-lg">
                  <button type="button" onClick={(event) => {
                    event.currentTarget.closest("details")?.removeAttribute("open");
                    newTemplate();
                  }} className="nx-workspace-button justify-start border-transparent bg-white">
                    <Plus className="h-4 w-4" aria-hidden="true" /> Quick create
                  </button>
                  <button type="button" onClick={(event) => {
                    event.currentTarget.closest("details")?.removeAttribute("open");
                    setAiInput(emptyAiInput());
                    setAiVariants(null);
                    setAiOpen(true);
                  }} className="nx-workspace-button justify-start border-transparent bg-white">
                    <Sparkles className="h-4 w-4" aria-hidden="true" /> Generate with AI
                  </button>
                </div>
              </details>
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

      <div className={(selected || quickCreateOpen) ? "grid gap-4 lg:grid-cols-[320px,1fr]" : undefined}>
        {/* List */}
        <aside className="rounded-2xl border border-[#e3e8e6] bg-white">
          <div className="flex flex-wrap gap-2 border-b border-[#e3e8e6] p-4">
            <label className="relative min-w-36 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[#60716a]" aria-hidden="true" />
              <input type="search" aria-label="Search templates" value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name" className="nx-workspace-field w-full pl-8" />
            </label>
            <label className="min-w-[7.5rem] flex-1">
              <span className="sr-only">Status</span>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as (typeof STATUS_FILTERS)[number])} className="nx-workspace-field w-full">
                {STATUS_FILTERS.map((status) => <option key={status} value={status}>{status === "ALL" ? "All statuses" : status[0] + status.slice(1).toLowerCase()}</option>)}
              </select>
            </label>
            <label className="min-w-[7.5rem] flex-1">
                <span className="sr-only">Category</span>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as (typeof CATEGORY_FILTERS)[number])}
                  className="nx-workspace-field w-full"
                >
                  {CATEGORY_FILTERS.map((c) => (
                    <option key={c} value={c}>
                      {c === "ALL" ? "All categories" : c[0] + c.slice(1).toLowerCase()}
                    </option>
                  ))}
                </select>
              </label>
              <label className="min-w-[7.5rem] flex-1">
                <span className="sr-only">Template Type</span>
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value as (typeof TYPE_FILTERS)[number])}
                  className="nx-workspace-field w-full"
                >
                  {TYPE_FILTERS.map((t) => (
                    <option key={t} value={t}>
                      {t === "ALL" ? "All formats" : t.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
          </div>
          <ul className="max-h-[65vh] divide-y divide-slate-100 overflow-y-auto">
            {visibleTemplates.length === 0 && (
              <li className="grid justify-items-center gap-2 px-4 py-14 text-center text-sm text-[#536760]">
                <LayoutTemplate aria-hidden="true" className="mb-1 h-9 w-9 rounded-[10px] bg-[#edf6f1] p-2 text-[#0b7454]" />
                <p className="font-semibold text-[#0f1f1a]">{templates.length ? "No templates match your filters" : "No templates yet"}</p>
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
                  onClick={() => { if (t.id !== selectedId) selectTemplate(t); }}
                  className={`flex w-full flex-col items-start gap-1 px-3 py-2 text-left text-sm transition ${
                    selectedId === t.id
                      ? "bg-emerald-50"
                      : "hover:bg-slate-50"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-medium text-slate-900">
                      {t.name}
                    </span>
                    <StatusPill status={t.status} />
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-slate-500">
                    <span>{t.category}</span>
                    <span>·</span>
                    <span>{t.language}</span>
                    {t.aiScoreApprovalChance !== null && (
                      <>
                        <span>·</span>
                        <ApprovalBadge score={t.aiScoreApprovalChance} />
                      </>
                    )}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        {/* Form */}
        {(selected || quickCreateOpen) && <section className="rounded-2xl border border-[#e3e8e6] bg-white p-4">
          {(selected || canManageTemplates) ? <form onSubmit={save} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs font-medium text-slate-700">
                Name
                <input
                  required
                  disabled={canManageTemplates && !!selected}
                  readOnly={!canManageTemplates}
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
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono text-xs focus:border-emerald-500 focus:outline-none disabled:bg-slate-50"
                />
                <span className="mt-1 block text-[10px] text-slate-400">
                  Lowercase, digits, underscore. Immutable after create.
                </span>
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Category
                <select
                  disabled={!canManageTemplates || !!selected}
                  value={draft.category}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      category: e.target
                        .value as (typeof CATEGORIES)[number],
                    }))
                  }
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-emerald-500 focus:outline-none disabled:bg-slate-50"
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
                  disabled={canManageTemplates && !!selected}
                  readOnly={!canManageTemplates}
                  value={draft.language}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, language: e.target.value }))
                  }
                  placeholder="en_US"
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono text-xs focus:border-emerald-500 focus:outline-none disabled:bg-slate-50"
                />
              </label>
            </div>

            <label className="block text-xs font-medium text-slate-700">
              Header (≤ 60 chars, optional)
              <input
                disabled={canManageTemplates && !!selected}
                readOnly={!canManageTemplates}
                maxLength={60}
                value={draft.headerText}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, headerText: e.target.value }))
                }
                placeholder="Big news from {{1}}"
                className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-emerald-500 focus:outline-none disabled:bg-slate-50"
              />
              <span className="mt-0.5 block text-[10px] text-slate-400">
                {draft.headerText.length} / 60
              </span>
            </label>

            <label className="block text-xs font-medium text-slate-700">
              Body (required, ≤ 1024 chars)
              <textarea
                required
                disabled={canManageTemplates && !!selected && !canEditDraft}
                readOnly={!canManageTemplates}
                maxLength={1024}
                rows={6}
                value={draft.bodyText}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, bodyText: e.target.value }))
                }
                placeholder="Hi {{1}}, your order #{{2}} ships today. Reply STOP to opt out."
                className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono text-xs focus:border-emerald-500 focus:outline-none disabled:bg-slate-50"
              />
              <span className="mt-0.5 block text-[10px] text-slate-400">
                {draft.bodyText.length} / 1024
              </span>
            </label>

            <label className="block text-xs font-medium text-slate-700">
              Footer (≤ 60 chars, optional)
              <input
                disabled={canManageTemplates && !!selected && !canEditDraft}
                readOnly={!canManageTemplates}
                maxLength={60}
                value={draft.footerText}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, footerText: e.target.value }))
                }
                placeholder="Reply STOP to opt out"
                className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-emerald-500 focus:outline-none disabled:bg-slate-50"
              />
              <span className="mt-0.5 block text-[10px] text-slate-400">
                {draft.footerText.length} / 60
              </span>
            </label>

            {canManageTemplates && (headerVariable || bodyVariables.length > 0) && (!selected || canEditDraft) && (
              <div className="grid gap-2 sm:grid-cols-2">
                {headerVariable && (
                  <label className="text-xs font-medium text-slate-700">
                    {`Meta header review example {{${headerVariable}}}`}
                    <input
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
            {canManageTemplates && <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
              {(!selected || canEditDraft) && (
                <button
                  type="submit"
                  disabled={busy}
                  className="nx-workspace-button nx-workspace-button-primary"
                >
                  Save draft
                </button>
              )}
              <button
                type="button"
                onClick={() => void runPredict()}
                disabled={busy || !draft.bodyText.trim()}
                className="nx-workspace-button"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" /> Predict approval
              </button>
            </div>}
          </form> : <p className="text-sm text-slate-600">Select a saved template to view it here.</p>}

          {predict && <PredictPanel result={predict} />}

          {selected && (
            <div className="mt-6 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-700">Status</div>
                  <div className="mt-1 flex items-center gap-2">
                    <StatusPill status={selected.status} />
                    {selected.aiScoreApprovalChance !== null && (
                      <ApprovalBadge
                        score={selected.aiScoreApprovalChance}
                        verbose
                      />
                    )}
                  </div>
                  {selected.approvalReason && (
                    <div className="mt-2 max-w-md text-[10px] text-amber-700">
                      Meta said: {selected.approvalReason}
                    </div>
                  )}
                </div>
                <div className="text-right text-[10px]">
                  <div>Sent: {selected.messageCount.toLocaleString()}</div>
                  {selected.successRate !== null && (
                    <div>
                      Success: {(selected.successRate * 100).toFixed(1)}%
                    </div>
                  )}
                </div>
              </div>
              {canManageTemplates && <div className="mt-3 flex flex-wrap gap-2">
                {selected.status === "DRAFT" && !selected.metaTemplateId && (
                  <button
                    type="button"
                    onClick={() => void submitToMeta(selected.id)}
                    disabled={busy || hasUnsavedText || hasUnsavedExamples}
                    className="nx-workspace-button nx-workspace-button-primary"
                  >
                    Submit to Meta for approval
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void deleteTemplate(selected.id)}
                  disabled={busy}
                  className="rounded-md border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  Delete template
                </button>
                <button
                  type="button"
                  onClick={() => setClone(clone ? null : { language: "", headerText: selected.headerText ?? "", bodyText: selected.bodyText, footerText: selected.footerText ?? "" })}
                  disabled={busy}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Copy to another language
                </button>
              </div>}
              {canManageTemplates && clone && (
                <form
                  onSubmit={(e) => { e.preventDefault(); void cloneTemplate(selected); }}
                  className="mt-3 space-y-2 rounded-md border border-slate-200 p-3"
                >
                  <p className="text-xs text-slate-500">
                    WhatsApp keeps each language as its own template under the same name. Type the translation here, or copy it as is and edit before submitting.
                  </p>
                  <label className="block text-xs font-semibold text-slate-600">Language code
                    <input required value={clone.language} placeholder="e.g. hi, gu, en_GB" pattern="[a-z]{2,3}(_[A-Z]{2})?"
                      onChange={(e) => setClone({ ...clone, language: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
                  </label>
                  {selected.headerType === "TEXT" && (
                    <label className="block text-xs font-semibold text-slate-600">Header
                      <input maxLength={60} value={clone.headerText} onChange={(e) => setClone({ ...clone, headerText: e.target.value })}
                        className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
                    </label>
                  )}
                  <label className="block text-xs font-semibold text-slate-600">Body
                    <textarea rows={4} maxLength={1024} value={clone.bodyText} onChange={(e) => setClone({ ...clone, bodyText: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">Footer
                    <input maxLength={60} value={clone.footerText} onChange={(e) => setClone({ ...clone, footerText: e.target.value })}
                      className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
                  </label>
                  <div className="flex gap-2">
                    <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary">Create copy</button>
                    <button type="button" onClick={() => setClone(null)} className="rounded-md border border-slate-300 px-3 py-1.5 text-xs">Cancel</button>
                  </div>
                </form>
              )}
            </div>
          )}
        </section>}
      </div>

      {/* AI Generate Drawer */}
      {aiOpen && (
        <div className="fixed inset-0 z-30 flex items-end bg-black/40 sm:items-center sm:justify-center">
          <div className="w-full max-w-2xl rounded-t-lg bg-white shadow-2xl sm:rounded-lg">
            <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <h2 className="text-base font-semibold text-slate-900">
                Generate template variants
              </h2>
              <button
                type="button"
                onClick={() => setAiOpen(false)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                ✕
              </button>
            </header>
            <form
              onSubmit={runAiGenerate}
              className="space-y-3 px-4 py-4 text-sm"
            >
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
                    className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-violet-500 focus:outline-none"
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
                    className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-violet-500 focus:outline-none"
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
                    className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-violet-500 focus:outline-none"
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
                    className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-violet-500 focus:outline-none"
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
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 font-mono text-xs focus:border-violet-500 focus:outline-none"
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
                  className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-xs focus:border-violet-500 focus:outline-none"
                />
              </label>
              <div className="flex items-center gap-2 border-t border-slate-200 pt-3">
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-md bg-violet-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-800 disabled:opacity-50"
                >
                  {busy ? "Generating..." : "Generate 3 variants"}
                </button>
                <button
                  type="button"
                  onClick={() => setAiOpen(false)}
                  className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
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
                    className="rounded-md border border-slate-200 bg-white p-3"
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        Variant {i + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => applyVariant(v)}
                        className="rounded bg-emerald-600 px-2 py-1 text-[10px] font-medium text-white hover:bg-emerald-700"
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
          </div>
        </div>
      )}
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

function ApprovalBadge({
  score,
  verbose = false,
}: {
  score: number;
  verbose?: boolean;
}) {
  const verdict =
    score >= 0.75
      ? { label: "likely approve", color: "bg-emerald-600" }
      : score >= 0.4
        ? { label: "uncertain", color: "bg-amber-500" }
        : { label: "likely reject", color: "bg-red-600" };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-white ${verdict.color}`}
      title={`AI predicts ${(score * 100).toFixed(0)}% approval`}
    >
      ✦ {verbose ? verdict.label : `${(score * 100).toFixed(0)}%`}
    </span>
  );
}

function PredictPanel({ result }: { result: PredictResult }) {
  const verdictStyles = {
    likely_approve: "border-emerald-300 bg-emerald-50 text-emerald-900",
    uncertain: "border-amber-300 bg-amber-50 text-amber-900",
    likely_reject: "border-red-300 bg-red-50 text-red-900",
  };
  const verdictLabel = {
    likely_approve: "Likely to be approved",
    uncertain: "Approval uncertain",
    likely_reject: "Likely to be rejected",
  };
  return (
    <div
      className={`mt-3 rounded-md border px-3 py-2 text-xs ${verdictStyles[result.verdict]}`}
    >
      <div className="flex items-center justify-between">
        <span className="font-semibold">
          {verdictLabel[result.verdict]} ({(result.score * 100).toFixed(0)}%)
        </span>
      </div>
      {result.reasons.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-4">
          {result.reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
