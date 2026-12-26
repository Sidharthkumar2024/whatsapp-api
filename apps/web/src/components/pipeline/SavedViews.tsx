"use client";

// Keep a set of pipeline filters under a name.
import { useEffect, useState } from "react";
import { BookmarkPlus, Trash2 } from "lucide-react";
import { api, ApiClientError } from "../../lib/api";

export interface PipelineFilters { search: string; ownerId: string; status: string; tag: string }
interface View { id: string; name: string; pipelineId: string | null; filters: Partial<PipelineFilters>; shared: boolean; mine: boolean }
const NONE: PipelineFilters = { search: "", ownerId: "", status: "", tag: "" };

export function SavedViews({ filters, pipelineId, role, onApply, onError }: {
  filters: PipelineFilters; pipelineId: string; role: string; onApply: (filters: PipelineFilters, pipelineId: string | null) => void; onError: (message: string) => void;
}) {
  const [views, setViews] = useState<View[]>([]);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get<View[]>("/api/v1/crm/views").then(setViews).catch(() => setViews([])); }, []);

  const same = (view: View) => (Object.keys(NONE) as Array<keyof PipelineFilters>).every((key) => (view.filters[key] ?? "") === filters[key]) && (!view.pipelineId || view.pipelineId === pipelineId);
  const active = views.find(same);
  const filtered = Object.values(filters).some(Boolean);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    try { await action(); } catch (e) { onError(e instanceof ApiClientError ? e.message : "Unable to save the view."); } finally { setBusy(false); }
  }
  const save = () => void run(async () => {
    const view = await api.post<View>("/api/v1/crm/views", { name: name.trim(), pipelineId: pipelineId || null, filters, shared });
    setViews((rows) => [...rows.filter((row) => row.id !== view.id), view]); setNaming(false); setName(""); setShared(false);
  });
  const remove = (view: View) => { if (window.confirm(`Remove the view "${view.name}"?`)) void run(async () => { await api.delete(`/api/v1/crm/views/${view.id}`); setViews((rows) => rows.filter((row) => row.id !== view.id)); }); };

  if (views.length === 0 && !filtered) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      {views.length > 0 && <button type="button" aria-pressed={!filtered} onClick={() => onApply(NONE, null)} className="nx-filter-chip">All deals</button>}
      {views.map((view) => <button key={view.id} type="button" aria-pressed={active?.id === view.id} onClick={() => onApply({ ...NONE, ...view.filters }, view.pipelineId)} className="nx-filter-chip">{view.name}{view.shared ? " (shared)" : ""}</button>)}
      {active && (active.mine || role === "BUSINESS_ADMIN") && <button type="button" disabled={busy} onClick={() => remove(active)} aria-label={`Remove the view ${active.name}`} className="nx-workspace-button min-h-10 px-3"><Trash2 size={16} aria-hidden="true" /></button>}
      {filtered && !active && (naming ? (
        <form onSubmit={(e) => { e.preventDefault(); save(); }} className="flex flex-wrap items-center gap-2">
          <input autoFocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} aria-label="View name" placeholder="Name this view" className="nx-workspace-field min-h-10" />
          {role !== "AGENT" && <label className="flex min-h-10 items-center gap-2 text-sm text-[var(--nx-text)]"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Share with the team</label>}
          <button type="submit" disabled={busy || !name.trim()} className="nx-workspace-button nx-workspace-button-primary min-h-10">Save</button>
          <button type="button" onClick={() => setNaming(false)} className="nx-workspace-button min-h-10">Cancel</button>
        </form>
      ) : <button type="button" onClick={() => setNaming(true)} className="nx-workspace-button min-h-10"><BookmarkPlus size={16} aria-hidden="true" /> Save this view</button>)}
    </div>
  );
}
