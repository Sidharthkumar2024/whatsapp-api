"use client";

import { useState } from "react";
import Link from "next/link";
import { STARTER_INDUSTRIES, STARTER_LANGUAGES, TEMPLATE_STARTERS } from "./templateStarters";

export function TemplateStarterLibrary({ canUseTemplate }: { canUseTemplate: boolean }) {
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
    (!query || `${starter.title} ${starter.name.replaceAll("_", " ")} ${starter.body}`.toLowerCase().includes(query)),
  );
  const selected = results.find(({ id }) => id === selectedId) ?? results[0];

  return (
    <section id="template-starter-library" aria-labelledby="template-starter-heading" className="mb-6 rounded-xl border border-[#dce8d3] bg-[#f5f8ef] p-4 sm:p-5">
      <h2 id="template-starter-heading" className="font-semibold text-slate-950">Template starter library</h2>
      <p className="mt-1 text-sm text-slate-600">
        {canUseTemplate
          ? "Preview an example, then customize it in the builder before saving a draft or submitting it to Meta."
          : "Browse and preview examples by industry, category, format, and language."}
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_repeat(4,auto)]">
        <label className="min-w-0 text-xs font-semibold text-slate-700 sm:col-span-2 xl:col-span-1">
          Search starters
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Try order, appointment, or Diwali"
            className="mt-1 block min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm" />
        </label>
        <label className="text-xs font-semibold text-slate-700">
          Industry
          <select value={industry} onChange={(event) => setIndustry(event.target.value)}
            className="mt-1 block min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
            <option value="">All industries</option>
            {Object.entries(STARTER_INDUSTRIES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-700">
          Category
          <select value={category} onChange={(event) => setCategory(event.target.value)}
            className="mt-1 block min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
            <option value="">All categories</option>
            <option value="UTILITY">Utility</option>
            <option value="MARKETING">Marketing</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-700">
          Format
          <select value={format} onChange={(event) => setFormat(event.target.value)}
            className="mt-1 block min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
            <option value="">Any format</option>
            <option value="text">Text only</option>
            <option value="replies">With reply buttons</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-700">
          Language
          <select value={language} onChange={(event) => setLanguage(event.target.value)}
            className="mt-1 block min-h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
            <option value="">All languages</option>
            {Object.entries(STARTER_LANGUAGES).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
      </div>
      <p role="status" className="mt-3 text-xs text-slate-600">
        {results.length ? `${results.length} ${results.length === 1 ? "starter" : "starters"}` : "No starters match your filters."}
      </p>
      {selected ? (
        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <ul className="grid content-start gap-2 sm:grid-cols-2">
            {results.map((starter) => (
              <li key={starter.id}>
                <button
                  type="button"
                  aria-pressed={starter.id === selected.id}
                  onClick={() => setSelectedId(starter.id)}
                  className="h-full w-full rounded-lg border border-slate-200 bg-white px-3 py-3 text-start hover:border-[#80937b] aria-pressed:border-[#80937b] aria-pressed:bg-[#eaf3e0]"
                >
                  <span className="block text-sm font-semibold text-slate-950">{starter.title}</span>
                  <span className="mt-1 block text-xs text-slate-600">
                    {starter.category === "UTILITY" ? "Utility" : "Marketing"} · {STARTER_LANGUAGES[starter.language]} · {STARTER_INDUSTRIES[starter.industry]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0 rounded-lg border border-slate-200 bg-white p-4">
            <h3 className="text-sm font-semibold text-slate-950">Message preview</h3>
            <div className="mt-3 rounded-lg bg-[#e9efe7] p-3">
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
              className="mt-3 inline-flex min-h-10 items-center rounded-md bg-[#34571b] px-3 text-sm font-semibold text-white hover:bg-[#274313]">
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
          className="mt-3 min-h-9 text-sm font-semibold text-[#34571b] underline underline-offset-4">
          Clear filters
        </button>
      )}
    </section>
  );
}
