"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Search, X } from "lucide-react";
import { STARTER_INDUSTRIES, STARTER_LANGUAGES, TEMPLATE_STARTERS, type TemplateStarter } from "./templateStarters";
import { TemplatePhoneFrame } from "./TemplatePhoneFrame";
import { TemplateCategoryBadge } from "./TemplateCategoryBadge";
import { api } from "../../src/lib/api";

export function TemplateStarterLibrary({ canUseTemplate, onBack }: { canUseTemplate: boolean; onBack: () => void }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [language, setLanguage] = useState("");
  const [industry, setIndustry] = useState("");
  const [format, setFormat] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(true);
  const [publishedStarters, setPublishedStarters] = useState<TemplateStarter[]>([]);
  const [catalogError, setCatalogError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const previewRef = useRef<HTMLElement>(null);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);
  const catalog = [...TEMPLATE_STARTERS, ...publishedStarters];

  useEffect(() => {
    const controller = new AbortController();
    let currentRequest = 0;
    const load = () => {
      const request = ++currentRequest;
      void api.get<TemplateStarter[]>("/api/v1/templates/starters", { signal: controller.signal }).then((entries) => {
        if (!controller.signal.aborted && request === currentRequest) {
          setPublishedStarters(entries);
          setCatalogError(false);
        }
      }).catch(() => {
        if (!controller.signal.aborted && request === currentRequest) setCatalogError(true);
      });
    };
    load();
    window.addEventListener("focus", load);
    return () => { controller.abort(); window.removeEventListener("focus", load); };
  }, [refresh]);

  const query = search.trim().toLowerCase();
  const results = catalog.filter((starter) =>
    (!category || starter.category === category) &&
    (!language || starter.language === language) &&
    (!industry || starter.industry === industry) &&
    (!format || (starter.category === "AUTHENTICATION" ? "otp" : starter.quickReplies?.length ? "replies" : "text") === format) &&
    (!query || [
      starter.title,
      starter.name.replaceAll("_", " "),
      STARTER_INDUSTRIES[starter.industry],
      STARTER_LANGUAGES[starter.language],
      starter.body,
    ].join(" ").toLowerCase().includes(query)),
  );
  const selected = previewOpen ? results.find(({ id }) => id === selectedId) ?? results[0] : undefined;
  const filterClass = "nx-workspace-field nx-workspace-select min-h-10 w-full";

  function closePreview() {
    setPreviewOpen(false);
    setSelectedId(null);
    previewTrigger.current?.focus();
  }

  return (
    <section aria-labelledby="template-starter-heading" className="mb-6">
      <header className="flex items-start gap-3">
        <button type="button" aria-label="Back to templates" onClick={onBack} className="nx-workspace-button w-8 px-0">
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        <div>
          <h1 id="template-starter-heading" className="text-2xl font-bold tracking-tight text-[#0f1f1a]">Template library</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">{catalog.length} editable starters. Preview a sample and customize your draft before submitting it to Meta.</p>
        </div>
      </header>
      <div className="nx-surface mt-5 space-y-3 p-3 sm:p-4">
        <div role="group" aria-label="Industry" className="flex flex-wrap gap-2">
          {[["", "All templates"], ...Object.entries(STARTER_INDUSTRIES)].map(([value, label]) => (
            <button type="button" key={value} aria-pressed={industry === value} onClick={() => setIndustry(value)} className="nx-workspace-button min-h-9 rounded-xl px-3">{value === "ecommerce" ? "E-commerce" : label}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <label className="relative col-span-2 min-w-0 sm:col-span-1">
          <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-3 size-4 text-[var(--nx-muted)]" />
          <input type="search" aria-label="Search templates" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search templates"
            className="nx-workspace-field min-h-10 w-full ps-9" />
        </label>
        <label className="min-w-0">
          <span className="sr-only">Category</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)} className={filterClass}>
            <option value="">All categories</option>
            <option value="UTILITY">Utility</option>
            <option value="MARKETING">Marketing</option>
            <option value="AUTHENTICATION">Authentication</option>
          </select>
        </label>
        <label className="min-w-0">
          <span className="sr-only">Format</span>
          <select value={format} onChange={(event) => setFormat(event.target.value)}
            className={filterClass}>
            <option value="">Any format</option>
            <option value="text">Text only</option>
            <option value="replies">With reply buttons</option>
            <option value="otp">One-time passcode</option>
          </select>
        </label>
        <label className="min-w-0">
          <span className="sr-only">Language</span>
          <select value={language} onChange={(event) => setLanguage(event.target.value)}
            className={filterClass}>
            <option value="">All languages</option>
            {Object.entries(STARTER_LANGUAGES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
        </div>
      </div>
      {catalogError && <div className="mt-3 flex items-center gap-2 text-xs text-slate-600"><span role="status">Published starters could not be refreshed.</span> <button type="button" onClick={() => setRefresh((value) => value + 1)} className="nx-workspace-button">Retry</button></div>}
      <p role="status" className="mt-3 text-xs text-slate-600">
        {results.length ? `${results.length} ${results.length === 1 ? "starter" : "starters"}` : "No starters match your filters."}
      </p>
      {results.length > 0 ? (
        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,0.55fr)]">
          <ul aria-label="Starter templates" className="grid auto-rows-max content-start gap-3 p-1 sm:grid-cols-2 lg:max-h-[min(68vh,46rem)] lg:overflow-y-auto lg:overscroll-contain">
            {results.map((starter) => (
              <li key={starter.id} className="flex min-w-0">
                <button
                  type="button"
                  aria-pressed={starter.id === selected?.id}
                  onClick={(event) => {
                    previewTrigger.current = event.currentTarget;
                    setSelectedId(starter.id);
                    setPreviewOpen(true);
                    if (window.matchMedia("(max-width: 1023px)").matches) {
                      window.requestAnimationFrame(() => previewRef.current?.scrollIntoView({ block: "start" }));
                    }
                  }}
                  className="nx-workspace-button min-h-28 w-full min-w-0 flex-col items-stretch justify-start gap-0 rounded-xl px-4 py-3 text-start aria-pressed:border-[var(--nx-control-selected-border)] aria-pressed:bg-[var(--nx-control-selected)]"
                >
                  <span className="flex flex-wrap gap-1.5 text-[11px] font-medium text-[var(--nx-muted)]">
                    <TemplateCategoryBadge category={starter.category} />
                    {[STARTER_INDUSTRIES[starter.industry], STARTER_LANGUAGES[starter.language], starter.category === "AUTHENTICATION" ? "OTP" : starter.quickReplies?.length ? "Reply buttons" : "Text"].map((badge) => (
                      <span key={badge} className="rounded-full bg-[var(--nx-surface-raised)] px-2 py-0.5">{badge}</span>
                    ))}
                  </span>
                  <span className="mt-2 shrink-0 break-words text-sm font-semibold text-[var(--nx-text)]">{starter.title}</span>
                  <span className="mt-1 line-clamp-2 shrink-0 break-words text-xs font-normal leading-relaxed text-[var(--nx-muted)]">{starter.body}</span>
                </button>
              </li>
            ))}
          </ul>
          {selected && <aside ref={previewRef} aria-labelledby="starter-preview"
            onKeyDown={(event) => { if (event.key === "Escape") closePreview(); }}
            className="nx-surface row-start-1 min-w-0 scroll-mt-20 self-start p-4 motion-safe:animate-fade-in lg:sticky lg:top-20 lg:col-start-2">
            <div className="flex items-center justify-between gap-2">
              <h3 id="starter-preview" className="text-sm font-semibold text-[var(--nx-text)]">Message preview</h3>
              <button type="button" aria-label="Close template preview" className="nx-workspace-button size-9 px-0" onClick={closePreview}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="mt-3">
              <TemplatePhoneFrame>
                <div className="rounded-xl rounded-tl-sm bg-white p-2.5 shadow-sm">
                  <p dir="auto" className="whitespace-pre-wrap break-words text-sm leading-5 text-slate-800">
                    {selected.body.replace(/\{\{(\d+)\}\}/g, (variable, index: string) => selected.samples[index] ?? variable)}
                  </p>
                  {selected.footer && <p className="mt-2 text-xs text-slate-600">{selected.footer}</p>}
                </div>
                {selected.quickReplies?.map((reply) => (
                  <span key={reply} className="mt-1.5 block rounded-xl bg-white p-2 text-center text-xs font-semibold text-emerald-700">{reply}</span>
                ))}
                {selected.authentication && <span className="mt-1.5 block rounded-xl bg-white p-2 text-center text-xs font-semibold text-emerald-700">{selected.authentication.buttonText ?? "Copy code"}</span>}
              </TemplatePhoneFrame>
            </div>
            {canUseTemplate && <Link href={`/templates/create?starter=${encodeURIComponent(selected.id)}`}
              className="nx-workspace-button nx-workspace-button-primary mt-3 min-h-10 w-full">
              Use this template
            </Link>}
          </aside>}
        </div>
      ) : (
        <button type="button" onClick={() => {
          setSearch("");
          setCategory("");
          setLanguage("");
          setIndustry("");
          setFormat("");
        }}
          className="nx-workspace-button mt-3">
          Clear filters
        </button>
      )}
    </section>
  );
}
