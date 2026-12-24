"use client";

import Link from "next/link";
import { useState } from "react";
import { api, ApiClientError } from "../lib/api";

const LANGUAGES = [
  ["hi", "Hindi · हिन्दी"], ["hinglish", "Hinglish"], ["en", "English"], ["bn", "Bengali · বাংলা"], ["ta", "Tamil · தமிழ்"], ["te", "Telugu · తెలుగు"],
  ["mr", "Marathi · मराठी"], ["gu", "Gujarati · ગુજરાતી"], ["kn", "Kannada · ಕನ್ನಡ"], ["ml", "Malayalam · മലയാളം"], ["pa", "Punjabi · ਪੰਜਾਬੀ"], ["ur", "Urdu · اردو"],
  ["ar", "Arabic · العربية"], ["es", "Spanish · Español"], ["pt", "Portuguese · Português"], ["fr", "French · Français"], ["de", "German · Deutsch"], ["id", "Indonesian · Bahasa Indonesia"],
] as const;

type Result = { id: string; name: string; translated: number; untranslated: string[]; review: string[] };

/** Makes a translated copy of the saved chatbot. The original never changes. */
export function FlowTranslatePanel({ flowId }: { flowId: string }) {
  const [language, setLanguage] = useState<string>("hi");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function translate() {
    setBusy(true); setError(null); setResult(null);
    try { setResult(await api.post<Result>(`/api/v1/flows/${flowId}/translate`, { language })); }
    catch (reason) { setError(reason instanceof ApiClientError ? reason.message : "Unable to translate this chatbot. Try again."); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <p className="text-sm text-[var(--nx-muted)]">Vani makes a copy of this chatbot in the language you choose, using the last saved version. This chatbot stays as it is, and the copy stays off until you publish it.</p>
      <form onSubmit={(event) => { event.preventDefault(); void translate(); }} className="mt-4 flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 text-sm font-medium">Translate into
          <select value={language} disabled={busy} onChange={(event) => setLanguage(event.target.value)}
            className="mt-1 block min-h-10 w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 text-sm text-[var(--nx-text)]">
            {LANGUAGES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
        <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-10">{busy ? "Translating…" : "Make a translated copy"}</button>
      </form>
      {busy && <p role="status" className="mt-3 text-sm text-[var(--nx-muted)]">A long chatbot can take a minute.</p>}
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {result && (
        <div role="status" className="mt-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-4 text-sm">
          <p className="font-semibold">{result.name} is ready</p>
          <p className="mt-1 text-[var(--nx-muted)]">{result.translated} {result.translated === 1 ? "line" : "lines"} translated. Read it once before you publish.</p>
          {result.untranslated.length > 0 && <p className="mt-2 break-words text-[var(--nx-muted)]">Still in the original language, because the translation did not fit: {result.untranslated.join(", ")}.</p>}
          {result.review.length > 0 && <p className="mt-2 break-words text-[var(--nx-muted)]">Check these steps yourself. They use conditions, templates or AI instructions: {result.review.join(", ")}.</p>}
          <Link href={`/flows/${result.id}/edit`} className="nx-workspace-button mt-3 inline-flex min-h-10">Open the copy</Link>
        </div>
      )}
      <p className="mt-4 text-xs text-[var(--nx-muted)]">Give each language its own trigger words, so only one chatbot answers. WhatsApp templates need Meta&apos;s approval in every language.</p>
    </div>
  );
}
