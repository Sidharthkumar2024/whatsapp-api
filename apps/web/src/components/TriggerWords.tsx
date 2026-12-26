"use client";

// Words that start a chatbot, one button each: type a word and press Enter, or
// tap a ready-made one. Tapping a word that is already added removes it.

import { useId, useState } from "react";
import { Check, Plus, X } from "lucide-react";

export const MAX_TRIGGER_WORDS = 100;
export const MAX_TRIGGER_WORD_LENGTH = 40;

export interface WordSet { label: string; words: readonly string[] }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Adds words in order, skipping blanks and repeats; says why when some do not fit. */
export function addTriggerWords(current: readonly string[], text: string | readonly string[]): { words: string[]; problem: string | null } {
  const words = [...current];
  let problem: string | null = null;
  for (const item of typeof text === "string" ? text.split(/[,\n]/) : text) {
    const word = item.trim().replace(/\s+/g, " ");
    if (!word || words.some((known) => same(known, word))) continue;
    if (word.length > MAX_TRIGGER_WORD_LENGTH) problem = `Use up to ${MAX_TRIGGER_WORD_LENGTH} characters: “${word.slice(0, 30)}…” is too long.`;
    else if (words.length >= MAX_TRIGGER_WORDS) problem = `You can add up to ${MAX_TRIGGER_WORDS}.`;
    else words.push(word);
  }
  return { words, problem };
}

export function TriggerWords({ label, noun, placeholder, hint, words, sets = [], onChange }: {
  label: string; noun: "word" | "tag"; placeholder: string; hint?: string;
  words: readonly string[]; sets?: readonly WordSet[]; onChange: (words: string[]) => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [open, setOpen] = useState(sets[0]?.label ?? "");
  const set = sets.find((item) => item.label === open);
  const has = (word: string) => words.some((known) => same(known, word));

  function add(value: string | readonly string[]) {
    const next = addTriggerWords(words, value);
    setProblem(next.problem);
    if (next.words.length !== words.length) onChange(next.words);
    return next.problem === null;
  }
  function commit() {
    if (text.trim() && add(text)) setText("");
  }
  function remove(word: string) {
    setProblem(null);
    onChange(words.filter((known) => !same(known, word)));
  }

  const long = words.find((word) => word.length > MAX_TRIGGER_WORD_LENGTH);
  const message = problem ?? (long ? `Use up to ${MAX_TRIGGER_WORD_LENGTH} characters: “${long.slice(0, 30)}…” is too long.`
    : words.length > MAX_TRIGGER_WORDS ? `You can add up to ${MAX_TRIGGER_WORDS}.` : null);

  return <div className="space-y-3">
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={`${id}-input`} className="text-sm font-semibold text-[var(--nx-text)]">{label}</label>
        <span className="text-xs tabular-nums text-[var(--nx-muted)]">{words.length} of {MAX_TRIGGER_WORDS}</span>
      </div>
      <div className="mt-1.5 flex gap-2">
        <input id={`${id}-input`} value={text} placeholder={placeholder} autoComplete="off" aria-describedby={`${id}-hint`}
          onChange={(event) => { setText(event.target.value); setProblem(null); }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter" || event.key === ",") { event.preventDefault(); commit(); }
            else if (event.key === "Backspace" && !text && words.length) remove(words[words.length - 1]);
          }}
          onBlur={commit}
          className="nx-workspace-field h-11 min-w-0 flex-1 rounded-lg" />
        <button type="button" onClick={commit} disabled={!text.trim()} className="nx-workspace-button h-11 rounded-lg px-4">
          <Plus aria-hidden="true" className="size-4" />Add
        </button>
      </div>
      <p id={`${id}-hint`} role={message ? "alert" : undefined} className={`mt-1.5 text-xs ${message ? "text-[var(--nx-warning)]" : "text-[var(--nx-muted)]"}`}>
        {message ?? hint ?? "Press Enter after each one."}
      </p>
    </div>

    {words.length > 0 && <ul aria-label={`Added ${noun}s`} className="flex max-h-44 flex-wrap gap-2 overflow-y-auto">
      {words.map((word) => <li key={word} className="max-w-full">
        <button type="button" aria-label={`Remove ${word}`} onClick={() => remove(word)}
          className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] ps-3 pe-2 text-sm font-medium text-[var(--nx-text)] hover:border-[var(--ag-green-strong)]">
          <span className="truncate">{word}</span><X aria-hidden="true" className="size-3.5 shrink-0 text-[var(--nx-muted)]" />
        </button>
      </li>)}
    </ul>}

    {set && <section aria-label={`Ready-made ${noun}s`} className="rounded-xl border border-[var(--nx-border)] p-3">
      <div role="group" aria-label="Choose a list" className="flex flex-wrap gap-1.5">
        {sets.map((item) => <button key={item.label} type="button" aria-pressed={item.label === open} onClick={() => setOpen(item.label)}
          className="min-h-9 rounded-lg px-3 text-xs font-semibold text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] aria-pressed:bg-[var(--nx-surface-raised)] aria-pressed:text-[var(--nx-text)]">{item.label}</button>)}
      </div>
      <div role="group" aria-label={`${set.label} ${noun}s`} className="mt-2 flex flex-wrap gap-2">
        {set.words.map((word) => <button key={word} type="button" aria-pressed={has(word)} onClick={() => has(word) ? remove(word) : add([word])}
          className="inline-flex min-h-9 items-center gap-1 rounded-full border border-[var(--nx-border)] px-3 text-sm text-[var(--nx-text)] hover:border-[var(--ag-green-strong)] aria-pressed:border-[var(--nx-control-selected-border)] aria-pressed:bg-[var(--nx-live-soft)]">
          {has(word) ? <Check aria-hidden="true" className="size-3.5 text-[var(--ag-green-strong)]" /> : <Plus aria-hidden="true" className="size-3.5 text-[var(--nx-muted)]" />}{word}
        </button>)}
        <button type="button" disabled={set.words.every(has)} onClick={() => add(set.words)}
          className="min-h-9 rounded-full px-3 text-sm font-semibold text-[var(--ag-green-strong)] underline-offset-4 hover:underline disabled:opacity-50">Add all</button>
      </div>
    </section>}
  </div>;
}
