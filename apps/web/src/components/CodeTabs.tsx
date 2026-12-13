"use client";

// Example request in four languages (cURL, Node.js, Python, PHP), generated
// from one cURL command. Picking a language switches every example on the
// page and is remembered in this browser.

import { useState, useSyncExternalStore } from "react";
import { codeSample, SAMPLE_LANGUAGES, type SampleLanguage } from "../lib/codeSamples";

const STORAGE_KEY = "nx_code_sample_language";
const listeners = new Set<() => void>();
let current: SampleLanguage | null = null;

function read(): SampleLanguage {
  if (current) return current;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    current = SAMPLE_LANGUAGES.find((l) => l === saved) ?? "cURL";
  } catch {
    current = "cURL";
  }
  return current;
}

function choose(language: SampleLanguage) {
  current = language;
  try {
    window.localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Private windows may block storage; the choice still applies on this page.
  }
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

export function CodeTabs({ curl }: { curl: string }) {
  const language = useSyncExternalStore(subscribe, read, () => "cURL" as SampleLanguage);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const code = codeSample(language, curl);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  }

  return (
    <div className="min-w-0 overflow-hidden rounded-lg bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700 px-2 py-1.5">
        <div role="group" aria-label="Example language" className="flex flex-wrap gap-0.5">
          {SAMPLE_LANGUAGES.map((l) => (
            <button key={l} type="button" aria-pressed={language === l} onClick={() => { choose(l); setCopyState("idle"); }}
              className={`min-h-11 rounded-md px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-white ${language === l ? "bg-slate-700 text-white" : "text-slate-400 hover:text-slate-100"}`}>
              {l}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => void copy()}
          className="min-h-11 rounded-md border border-slate-600 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-white">
          {copyState === "copied" ? "Copied" : "Copy"}
        </button>
      </div>
      <pre tabIndex={0} aria-label={`${language} example`} className="overflow-x-auto p-3 text-[12.5px] leading-relaxed text-slate-100">
        <code>{code}</code>
      </pre>
      <span role="status" className={copyState === "error" ? "block px-3 pb-2 text-xs text-slate-300" : "sr-only"}>
        {copyState === "copied" ? "Copied to clipboard." : copyState === "error" ? "Clipboard unavailable. Select the code to copy it manually." : ""}
      </span>
    </div>
  );
}
