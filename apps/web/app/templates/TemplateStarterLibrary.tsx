"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Search } from "lucide-react";
import { STARTER_INDUSTRIES, STARTER_LANGUAGES, TEMPLATE_STARTERS } from "./templateStarters";

export function TemplateStarterLibrary({ canUseTemplate, onBack }: { canUseTemplate: boolean; onBack: () => void }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [language, setLanguage] = useState("");
  const [industry, setIndustry] = useState("");
  const [format, setFormat] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const query = search.trim().toLowerCase();
  const results = TEMPLATE_STARTERS.filter((starter) =>
    (!category || starter.category === category) &&
    (!language || starter.language === language) &&
    (!industry || starter.industry === industry) &&
    (!format || (starter.quickReplies?.length ? "replies" : "text") === format) &&
    (!query || [
      starter.title,
      starter.name.replaceAll("_", " "),
      STARTER_INDUSTRIES[starter.industry],
      STARTER_LANGUAGES[starter.language],
      starter.body,
    ].join(" ").toLowerCase().includes(query)),
  );
  const selected = results.find(({ id }) => id === selectedId) ?? results[0];

  return (
    <section aria-labelledby="template-starter-heading" className="mb-6">
      <header className="flex items-start gap-3">
        <button type="button" aria-label="Back to templates" onClick={onBack} className="nx-workspace-button w-8 px-0">
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        </button>
        <div>
          <h1 id="template-starter-heading" className="text-2xl font-bold tracking-tight text-[#0f1f1a]">Template library</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">{TEMPLATE_STARTERS.length} editable starters. Preview a sample and customize your draft before submitting it to Meta.</p>
        </div>
      </header>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <label className="relative min-w-44 flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--nx-muted)]" />
          <input type="search" aria-label="Search templates" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search templates"
            className="nx-workspace-field w-full pl-8" />
        </label>
        <label>
          <span className="sr-only">Industry</span>
          <select value={industry} onChange={(event) => setIndustry(event.target.value)}
            className="nx-workspace-field max-w-full">
            <option value="">All industries</option>
            {Object.entries(STARTER_INDUSTRIES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
        <div role="group" aria-label="Category" className="nx-workspace-tabs max-w-full">
          {[{ value: "", label: "All" }, { value: "UTILITY", label: "Utility" }, { value: "MARKETING", label: "Marketing" }].map(({ value, label }) => (
            <button type="button" key={value} aria-pressed={category === value} onClick={() => setCategory(value)} className="nx-workspace-tab">{label}</button>
          ))}
        </div>
        <label>
          <span className="sr-only">Format</span>
          <select value={format} onChange={(event) => setFormat(event.target.value)}
            className="nx-workspace-field max-w-full">
            <option value="">Any format</option>
            <option value="text">Text only</option>
            <option value="replies">With reply buttons</option>
          </select>
        </label>
        <label>
          <span className="sr-only">Language</span>
          <select value={language} onChange={(event) => setLanguage(event.target.value)}
            className="nx-workspace-field max-w-full">
            <option value="">All languages</option>
            {Object.entries(STARTER_LANGUAGES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
      </div>
      <p role="status" className="mt-3 text-xs text-slate-600">
        {results.length ? `${results.length} ${results.length === 1 ? "starter" : "starters"}` : "No starters match your filters."}
      </p>
      {selected ? (
        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,0.55fr)]">
          <ul aria-label="Starter templates" className="grid max-h-[24rem] content-start gap-3 overflow-y-auto p-1 sm:grid-cols-2 lg:max-h-none lg:overflow-visible">
            {results.map((starter) => (
              <li key={starter.id}>
                <button
                  type="button"
                  aria-pressed={starter.id === selected.id}
                  onClick={() => setSelectedId(starter.id)}
                  className="h-full w-full rounded-[14px] border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3 text-start hover:border-[var(--nx-border-strong)] aria-pressed:border-[var(--nx-control-selected-border)] aria-pressed:bg-[var(--nx-control-selected)]"
                >
                  <span className="flex flex-wrap gap-1.5 text-[11px] font-medium text-[var(--nx-muted)]">
                    {[STARTER_INDUSTRIES[starter.industry], starter.category === "UTILITY" ? "Utility" : "Marketing", STARTER_LANGUAGES[starter.language], starter.quickReplies?.length ? "Reply buttons" : "Text"].map((badge) => (
                      <span key={badge} className="rounded-full bg-[#edf1ef] px-2 py-0.5">{badge}</span>
                    ))}
                  </span>
                  <span className="mt-2 block text-sm font-semibold text-[#0f1f1a]">{starter.title}</span>
                  <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-[var(--nx-muted)]">{starter.body}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0 self-start rounded-2xl border border-[#e3e8e6] bg-white p-4 lg:sticky lg:top-24">
            <h3 className="text-sm font-semibold text-slate-950">Message preview</h3>
            <div className="mt-3 rounded-lg bg-[#e9efe7] p-3 [[data-portal-appearance=dark]_&]:bg-[#14221c]">
              <div className="rounded-lg bg-white p-3 shadow-sm">
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">
                  {selected.body.replace(/\{\{(\d+)\}\}/g, (variable, index: string) => selected.samples[index] ?? variable)}
                </p>
                {selected.footer && <p className="mt-2 text-xs text-slate-600">{selected.footer}</p>}
              </div>
              {selected.quickReplies?.map((reply) => (
                <span key={reply} className="mt-2 block rounded-md bg-white p-2 text-center text-xs font-semibold text-[#34571b]">{reply}</span>
              ))}
            </div>
            {canUseTemplate && <Link href={`/templates/create?starter=${encodeURIComponent(selected.id)}`}
              className="nx-workspace-button nx-workspace-button-primary mt-3">
              Use this template
            </Link>}
          </div>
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
