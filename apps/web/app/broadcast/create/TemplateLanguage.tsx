"use client";

import { Languages } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, ApiClientError } from "@/lib/api";
import { languageName, TEMPLATE_LANGUAGES } from "@/lib/templateLanguages";

interface Version { id: string; name: string; language: string; status: string; category: string; templateType?: string | null }

const STATUS: Record<string, string> = {
  DRAFT: "Draft, not sent to Meta", SUBMITTED: "In Meta review", PENDING: "In Meta review", REJECTED: "Rejected by Meta", FLAGGED: "Unavailable",
};

/** Which language of the chosen template this campaign sends, and a way to add another one. */
export function TemplateLanguage<T extends Version>({ template, versions, canAdd, label = "Message language", onSelect, onAdded }: {
  template: T;
  /** Every saved version of the account's templates, in any status. */
  versions: readonly T[];
  canAdd: boolean;
  label?: string;
  onSelect: (id: string) => void;
  onAdded: (version: T) => void;
}) {
  const [language, setLanguage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<{ id: string; language: string } | null>(null);

  const same = versions.filter((version) => version.name === template.name);
  const approved = same.filter((version) => version.status === "APPROVED")
    .sort((a, b) => languageName(a.language).localeCompare(languageName(b.language)));
  const waiting = same.filter((version) => version.status !== "APPROVED");
  const missing = TEMPLATE_LANGUAGES.filter(([code]) => !same.some((version) => version.language === code));
  const canTranslate = canAdd && (template.templateType ?? "CUSTOM") === "CUSTOM" && template.category !== "AUTHENTICATION";

  async function add() {
    if (!language || busy) return;
    setBusy(true);
    setError(null);
    try {
      const version = await api.post<T>(`/api/v1/templates/${encodeURIComponent(template.id)}/clone`, { language, translate: true });
      onAdded(version);
      setAdded({ id: version.id, language });
      setLanguage("");
    } catch (reason) {
      setError(reason instanceof ApiClientError ? reason.message : "Couldn't translate this template. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
      <label className="grid gap-1.5 text-sm font-semibold text-[var(--nx-text)]">
        <span className="flex items-center gap-2"><Languages size={16} aria-hidden="true" className="text-[var(--ag-green-strong)]" /> {label}</span>
        <select value={template.id} onChange={(event) => onSelect(event.target.value)} className="nx-workspace-field nx-workspace-select min-h-10 w-full rounded-xl font-normal">
          {approved.map((version) => <option key={version.id} value={version.id}>{languageName(version.language)}</option>)}
        </select>
      </label>
      <p className="text-xs text-[var(--nx-muted)]">
        {approved.length > 1 ? "Everyone in this campaign gets the message in this language." : "This template is approved in one language so far."}
      </p>
      {waiting.length > 0 && (
        <ul aria-label="Languages not ready yet" className="flex flex-wrap gap-2">
          {waiting.map((version) => (
            <li key={version.id} className="rounded-xl bg-[var(--nx-surface-raised)] px-2.5 py-1 text-xs text-[var(--nx-muted)]">
              {languageName(version.language)} · {STATUS[version.status] ?? version.status.toLowerCase()}
            </li>
          ))}
        </ul>
      )}
      {canTranslate && missing.length > 0 && (
        <div className="border-t border-[var(--nx-border)] pt-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid min-w-44 flex-1 gap-1.5 text-xs font-medium text-[var(--nx-muted)]">
              Add another language
              <select value={language} disabled={busy} onChange={(event) => setLanguage(event.target.value)} className="nx-workspace-field nx-workspace-select min-h-10 w-full rounded-xl text-sm">
                <option value="">Choose a language</option>
                {missing.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              </select>
            </label>
            <button type="button" disabled={!language || busy} onClick={() => void add()} className="nx-workspace-button min-h-10 rounded-xl px-4">
              {busy ? "Translating…" : "Translate with AI"}
            </button>
          </div>
          <p className="mt-2 text-xs text-[var(--nx-muted)]">Creates a draft. Check it, then submit it to Meta; you can send it once Meta approves it.</p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {added && (
        <p role="status" className="text-sm text-[var(--nx-text)]">
          {languageName(added.language)} draft saved. <Link href={`/templates?draft=${encodeURIComponent(added.id)}`} className="font-semibold underline">Review the draft</Link>
        </p>
      )}
    </div>
  );
}
