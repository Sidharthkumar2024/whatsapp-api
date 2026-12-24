"use client";

import { useEffect, useState } from "react";
import { api } from "../../src/lib/api";

const CHOICES = [1, 2, 3, 4, 5, 7, 10];

/** Most marketing broadcasts one customer gets in 7 days (ADR-129). */
export function MarketingLimit({ canEdit }: { canEdit: boolean }) {
  const [limit, setLimit] = useState<number | null | undefined>(undefined);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api.get<{ weeklyLimit: number | null }>("/api/v1/campaigns/marketing-limit")
      .then((data) => { if (active) setLimit(data.weeklyLimit ?? null); })
      .catch(() => { /* The campaign list stays usable without this setting. */ });
    return () => { active = false; };
  }, []);

  if (limit === undefined) return null;

  async function save(weeklyLimit: number | null) {
    setSaving(true); setNote("");
    try {
      await api.put("/api/v1/campaigns/marketing-limit", { weeklyLimit });
      setLimit(weeklyLimit); setNote("Saved");
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not save the limit.");
    } finally { setSaving(false); }
  }

  const options = limit !== null && !CHOICES.includes(limit) ? [...CHOICES, limit].sort((a, b) => a - b) : CHOICES;
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 shadow-sm">
      <div className="min-w-0 flex-1 basis-64">
        <label htmlFor="marketing-limit" className="text-sm font-semibold text-[var(--nx-text)]">Weekly marketing limit per customer</label>
        <p className="mt-0.5 text-xs text-[var(--nx-muted)]">Broadcasts skip anyone who already got this many marketing messages in 7 days. Replies and order updates are not limited.</p>
      </div>
      <select id="marketing-limit" className="nx-workspace-field min-h-10 rounded-xl" disabled={!canEdit || saving}
        value={limit ?? ""} onChange={(event) => void save(event.target.value ? Number(event.target.value) : null)}>
        <option value="">No limit</option>
        {options.map((count) => <option key={count} value={count}>{count} a week</option>)}
      </select>
      <span role="status" className="text-xs text-[var(--nx-muted)]">{note}</span>
    </div>
  );
}
