"use client";

import { useState } from "react";
import { ArrowRight, BookOpen, ChevronDown, Search, Sparkles } from "lucide-react";
import { SUPPORT_GUIDES, SUPPORT_QUESTION_MAX_LENGTH, type SupportAnswer } from "@nexaflow/shared";
import { api, ApiClientError } from "../../../src/lib/api";

const stopWords = new Set(["about", "and", "are", "can", "could", "for", "how", "into", "need", "the", "want", "what", "where", "with", "would", "you", "your"]);

function terms(value: string) {
  return new Set((value.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((word) => word.length > 1 && !stopWords.has(word)));
}

function searchGuides(query: string) {
  const queryTerms = terms(query);
  if (!queryTerms.size) return SUPPORT_GUIDES;

  return SUPPORT_GUIDES
    .map((guide) => {
      const titleTerms = terms(guide.title);
      const guideTerms = terms(`${guide.summary} ${guide.keywords}`);
      const score = Array.from(queryTerms).reduce(
        (total, term) => total + (titleTerms.has(term) ? 2 : guideTerms.has(term) ? 1 : 0),
        0,
      );
      return { guide, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ guide }) => guide);
}

type AnswerRequest =
  | { question: string; state: "pending" }
  | { question: string; state: "complete"; result: SupportAnswer }
  | { question: string; state: "error"; message: string };

const answerFallback = {
  no_answer: "I couldn't find an answer in the available guides. You can browse the guides or talk to a person.",
  unavailable: "AI answers are unavailable right now. You can still search the guides or open a support ticket.",
  credits_required: "AI answers are unavailable for this account. You can search the guides or open a support ticket.",
};

function AnswerCard({ request }: { request: AnswerRequest }) {
  if (request.state === "pending") return <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">Asking AI…</p>;
  if (request.state === "error") return <p role="alert" className="mt-3 text-sm text-[var(--nx-muted)]">{request.message}</p>;
  const { result } = request;
  if (result.status !== "answered") return <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">{answerFallback[result.status]}</p>;

  const sources = SUPPORT_GUIDES.filter((guide) => result.guideIds.includes(guide.id));
  return (
    <div role="status" className="mt-3 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] px-4 py-3">
      <h3 className="text-sm font-semibold text-[var(--nx-text)]">AI answer</h3>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-[var(--nx-text)]">{result.answer}</p>
      <p className="mt-3 text-xs font-semibold text-[var(--nx-text)]">Sources</p>
      <ul className="mt-1 space-y-2">
        {sources.map((source) => (
          <li key={source.id}>
            <p className="text-xs text-[var(--nx-text)]">{source.title}</p>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
              {source.links.map((link) => (
                <a key={link.href} href={link.href} className="text-xs font-semibold text-[var(--ag-green-strong)] underline underline-offset-4">{link.label}</a>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SupportGuides({ onContact, contactDisabled }: { onContact: (question: string) => void; contactDisabled: boolean }) {
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<AnswerRequest | null>(null);
  const question = query.trim();
  const results = searchGuides(question);
  const asking = answer?.state === "pending";

  async function askAi() {
    if (asking || question.length < 3) return;
    setAnswer({ question, state: "pending" });
    try {
      const result = await api.post<SupportAnswer>("/api/v1/support-tickets/ask", {
        question,
        useWorkspaceCredits: true,
      });
      setAnswer({ question, state: "complete", result });
    } catch (error) {
      const message = error instanceof ApiClientError && error.status === 429
        ? "Your account reached the AI answer limit. Try again in a minute or use the guides."
        : answerFallback.unavailable;
      setAnswer({ question, state: "error", message });
    }
  }

  return (
    <section aria-labelledby="support-guides-heading" className="mb-6 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]">
          <BookOpen aria-hidden="true" className="h-5 w-5" />
        </span>
        <div>
          <h2 id="support-guides-heading" className="text-base font-semibold text-[var(--nx-text)]">Ask Nexa Flow</h2>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Search product guides for free or request an AI answer.</p>
        </div>
      </div>
      <label className="mt-4 flex items-center gap-2 rounded-lg border border-[var(--nx-border-strong)] bg-[var(--nx-surface-raised)] px-3 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--ag-green-strong)]">
        <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--nx-muted)]" />
        <span className="sr-only">Search product guides</span>
        <input
          type="search"
          value={query}
          maxLength={SUPPORT_QUESTION_MAX_LENGTH}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="How do I add a WhatsApp number?"
          className="min-h-11 w-full min-w-0 bg-transparent text-sm text-[var(--nx-text)] placeholder:text-[var(--nx-muted)] focus-visible:outline-none"
        />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void askAi()}
          disabled={asking || question.length < 3}
          aria-describedby="support-ai-usage"
          className="nx-workspace-button min-h-11 gap-2 px-3 font-semibold"
        >
          <Sparkles aria-hidden="true" className="h-4 w-4" /> {asking ? "Asking AI…" : "Ask AI"}
        </button>
        <p id="support-ai-usage" className="max-w-md text-xs leading-5 text-[var(--nx-muted)]">
          AI requests use your question and product guides and may use an existing account balance. Workspace facts such as number limits are checked in Nexa Flow. Leave out passwords, keys, and customer details.
        </p>
      </div>
      {answer?.question === question && <AnswerCard request={answer} />}
      {question && (
        <p role="status" className="mt-3 text-xs text-[var(--nx-muted)]">
          {results.length ? `${results.length} matching ${results.length === 1 ? "guide" : "guides"}` : "No guides matched your search."}
        </p>
      )}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {results.map((guide) => (
          <details key={guide.id} className="group self-start rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-raised)]">
            <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-3 rounded-lg px-4 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--ag-green-strong)]">
              <span>
                <span className="block text-sm font-semibold text-[var(--nx-text)]">{guide.title}</span>
                <span className="mt-1 block text-xs leading-5 text-[var(--nx-muted)]">{guide.summary}</span>
              </span>
              <ChevronDown aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ag-green-strong)] group-open:rotate-180" />
            </summary>
            <div className="border-t border-[var(--nx-border)] px-4 py-3">
              <ol className="list-decimal space-y-2 ps-4 text-sm leading-6 text-[var(--nx-text)]">
                {guide.steps.map((step) => <li key={step}>{step}</li>)}
              </ol>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                {guide.links.map((link) => (
                  <a key={link.href} href={link.href} className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ag-green-strong)] underline-offset-4 hover:underline">
                    {link.label} <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </a>
                ))}
              </div>
            </div>
          </details>
        ))}
      </div>
      {question && (
        <button type="button" onClick={() => onContact(question)} disabled={contactDisabled}
          className="mt-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[var(--ag-green-strong)] underline underline-offset-4 disabled:opacity-50">
          Use this question in a support ticket
        </button>
      )}
    </section>
  );
}
