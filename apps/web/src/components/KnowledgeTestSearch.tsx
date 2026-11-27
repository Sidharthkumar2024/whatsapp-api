"use client";

// "Test a question" box for the knowledge base: runs the same retrieval the
// AI agents use (POST /knowledge-base/retrieve) and shows the top matches
// with how closely each one matched. Only published sources are searched.

import { type FormEvent, useState } from "react";
import { Search } from "lucide-react";
import { api, ApiClientError } from "../lib/api";

interface RetrievalResult {
  query: string;
  results: Array<{
    id: string;
    title: string;
    summary: string | null;
    snippet: string;
    category: string;
    score: number;
    scoreSource: "embedding" | "lexical";
  }>;
}

const TOP_MATCHES = 3;

export function KnowledgeTestSearch({ knowledgeBaseId, className = "" }: { knowledgeBaseId?: string | null; className?: string }) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<RetrievalResult | null>(null);

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = query.trim();
    if (!text) return;
    setBusy(true);
    setErr(null);
    try {
      setResult(await api.post<RetrievalResult>("/api/v1/knowledge-base/retrieve", {
        query: text,
        limit: TOP_MATCHES,
        ...(knowledgeBaseId ? { knowledgeBaseId } : {}),
      }));
    } catch (e) {
      setResult(null);
      setErr(e instanceof ApiClientError ? e.message : "The test search failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Test a question" className={`rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 ${className}`}>
      <form onSubmit={run} className="flex flex-wrap items-end gap-2">
        <label className="min-w-[14rem] flex-1 text-sm font-semibold text-[var(--nx-text)]">
          Test a question
          <span className="block text-xs font-normal text-[var(--nx-muted)]">See which published sources your AI agent would use to answer it.</span>
          <span className="relative mt-2 block">
            <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-[var(--nx-subtle)]" />
            <input
              value={query}
              maxLength={1000}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="What are your opening hours?"
              className="nx-workspace-field block min-h-10 w-full rounded-xl ps-9 text-sm font-normal"
            />
          </span>
        </label>
        <button type="submit" disabled={busy || !query.trim()} className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4 disabled:opacity-50">
          {busy ? "Searching…" : "Search"}
        </button>
      </form>

      {err && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{err}</p>}
      {result && (
        <div aria-live="polite" className="mt-4">
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--nx-subtle)]">
            {result.results.length ? `Top ${result.results.length} match${result.results.length === 1 ? "" : "es"}` : "No match"}
          </p>
          {result.results.length === 0 && (
            <p className="mt-1 text-sm text-[var(--nx-muted)]">No published source covers this question yet. Add a source or publish a draft, then try again.</p>
          )}
          <ol className="mt-2 space-y-2">
            {result.results.map((r, i) => (
              <li key={r.id} className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--nx-text)]">{i + 1}. {r.title}</span>
                  <span title={r.scoreSource === "embedding" ? "Matched by meaning" : "Matched by words"}
                    className="rounded-full bg-[var(--nx-control-selected)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--ag-green-strong)]">
                    {Math.round(r.score * 100)}% match
                  </span>
                </div>
                <p className="mt-1.5 text-[var(--nx-muted)]">{r.summary || r.snippet}</p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
