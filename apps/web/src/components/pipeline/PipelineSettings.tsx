"use client";

// Pipeline settings: Stages (name, colour, win chance, order; Won and Lost
// stay last), Pipelines (add, rename, make default, delete if empty) and
// Deal fields (Text, Number, Date, Dropdown).

import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { api, ApiClientError } from "../../lib/api";
import type { DealField, Pipeline, StageKind } from "./types";

type Tab = "stages" | "pipelines" | "fields";
interface EditStage { id?: string; name: string; color: string; winPercent: number; kind: StageKind }
const input = "rounded-md border border-slate-300 px-2 py-1.5 text-sm";

export function PipelineSettings({ pipeline, pipelines, fields, onClose, onSaved }: {
  pipeline: Pipeline; pipelines: Pipeline[]; fields: DealField[]; onClose: () => void; onSaved: (selectId?: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("stages");
  const [stages, setStages] = useState<EditStage[]>(pipeline.stages.map(({ id, name, color, winPercent, kind }) => ({ id, name, color, winPercent, kind })));
  const [name, setName] = useState(pipeline.name);
  const [newPipeline, setNewPipeline] = useState("");
  const [editFields, setEditFields] = useState<DealField[]>(fields);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = stages.filter((s) => s.kind === "OPEN");
  const closed = stages.filter((s) => s.kind !== "OPEN");
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true); setErr(null);
    try { await fn(); after?.(); } catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to save."); } finally { setBusy(false); }
  };
  const moveOpen = (i: number, d: -1 | 1) => {
    const next = [...open];
    const j = i + d;
    if (j < 0 || j >= next.length) return;
    [next[i], next[j]] = [next[j], next[i]];
    setStages([...next, ...closed]);
  };
  const patchStage = (s: EditStage, change: Partial<EditStage>) => setStages((all) => all.map((x) => (x === s ? { ...x, ...change } : x)));

  return (
    <div role="dialog" aria-modal="true" aria-label="Pipeline settings" className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">Pipeline settings</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded p-1 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </div>
        <div role="tablist" className="mt-3 flex gap-2">
          {([["stages", "Stages"], ["pipelines", "Pipelines"], ["fields", "Deal fields"]] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => setTab(k)}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold ${tab === k ? "bg-slate-900 text-white" : "border border-slate-300 text-slate-700"}`}>{l}</button>
          ))}
        </div>
        {err && <p role="alert" className="mt-3 rounded-md bg-red-50 p-2 text-sm text-red-700">{err}</p>}

        {tab === "stages" && (
          <div className="mt-4 space-y-2">
            <p className="text-xs text-slate-500">Stages of <strong>{pipeline.name}</strong>. Win chance feeds the weighted value in Reports. Won and Lost always come last.</p>
            {[...open, ...closed].map((s, i) => (
              <div key={s.id ?? `new-${i}`} className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 p-2">
                <input type="color" aria-label="Colour" value={s.color} onChange={(e) => patchStage(s, { color: e.target.value })} className="h-8 w-8 rounded" />
                <input aria-label="Stage name" value={s.name} maxLength={40} onChange={(e) => patchStage(s, { name: e.target.value })} className={`${input} min-w-0 flex-1`} />
                {s.kind === "OPEN" ? (
                  <>
                    <label className="text-xs text-slate-600"><input type="number" min={0} max={100} aria-label="Win chance" value={s.winPercent} onChange={(e) => patchStage(s, { winPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })} className={`${input} w-16`} /> %</label>
                    <button type="button" aria-label="Move up" onClick={() => moveOpen(i, -1)} className="rounded p-1 hover:bg-slate-100"><ArrowUp className="h-4 w-4" /></button>
                    <button type="button" aria-label="Move down" onClick={() => moveOpen(i, 1)} className="rounded p-1 hover:bg-slate-100"><ArrowDown className="h-4 w-4" /></button>
                    <button type="button" aria-label="Remove stage" disabled={open.length <= 1} onClick={() => setStages((all) => all.filter((x) => x !== s))} className="rounded p-1 text-red-600 hover:bg-red-50 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
                  </>
                ) : <span className="text-xs font-semibold text-slate-500">{s.kind === "WON" ? "Won · 100%" : "Lost · 0%"}</span>}
              </div>
            ))}
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" disabled={stages.length >= 20} onClick={() => setStages([...open, { name: `Stage ${open.length + 1}`, color: "#0ea5e9", winPercent: 50, kind: "OPEN" }, ...closed])}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm"><Plus className="h-4 w-4" /> Add stage</button>
              <button type="button" disabled={busy} onClick={() => void run(() => api.put(`/api/v1/pipelines/${pipeline.id}/stages`, { stages: [...open, ...closed] }), () => onSaved())}
                className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Save stages</button>
            </div>
          </div>
        )}

        {tab === "pipelines" && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-semibold text-slate-600">Rename “{pipeline.name}”<input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className={`${input} mt-1 block`} /></label>
              <button type="button" disabled={busy || !name.trim()} onClick={() => void run(() => api.patch(`/api/v1/pipelines/${pipeline.id}`, { name: name.trim() }), () => onSaved())} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Rename</button>
            </div>
            <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">
              {pipelines.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span>{p.name}{p.isDefault && <span className="ml-2 rounded bg-emerald-50 px-1.5 text-xs text-emerald-700">Default</span>} <span className="text-xs text-slate-500">{p._count?.leads ?? 0} deals</span></span>
                  <span className="flex gap-2">
                    {!p.isDefault && <button type="button" onClick={() => void run(() => api.patch(`/api/v1/pipelines/${p.id}`, { isDefault: true }), () => onSaved())} className="text-xs text-slate-700 hover:underline">Make default</button>}
                    {!p.isDefault && <button type="button" onClick={() => window.confirm(`Delete ${p.name}?`) && void run(() => api.delete(`/api/v1/pipelines/${p.id}`), () => onSaved())} className="text-xs text-red-600 hover:underline">Delete</button>}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-semibold text-slate-600">New pipeline<input value={newPipeline} maxLength={60} placeholder="e.g. Renewals" onChange={(e) => setNewPipeline(e.target.value)} className={`${input} mt-1 block`} /></label>
              <button type="button" disabled={busy || !newPipeline.trim()}
                onClick={() => void run(async () => { const p = await api.post<{ id: string }>("/api/v1/pipelines", { name: newPipeline.trim() }); setNewPipeline(""); onSaved(p.id); })}
                className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Add pipeline</button>
            </div>
          </div>
        )}

        {tab === "fields" && (
          <div className="mt-4 space-y-2">
            <p className="text-xs text-slate-500">Extra details to keep on every deal, like “Service” or “Event date”.</p>
            {editFields.map((f, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 p-2">
                <input aria-label="Field name" value={f.label} maxLength={60} placeholder="Field name"
                  onChange={(e) => setEditFields((all) => all.map((x, j) => (j === i ? { ...x, label: e.target.value, key: x.key || e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "f_$1").slice(0, 40) } : x)))}
                  className={`${input} min-w-0 flex-1`} />
                <select aria-label="Field type" value={f.type} onChange={(e) => setEditFields((all) => all.map((x, j) => (j === i ? { ...x, type: e.target.value as DealField["type"] } : x)))} className={input}>
                  <option value="TEXT">Text</option><option value="NUMBER">Number</option><option value="DATE">Date</option><option value="DROPDOWN">Dropdown</option>
                </select>
                {f.type === "DROPDOWN" && (
                  <input aria-label="Options" value={f.options.join(", ")} placeholder="Options, comma separated"
                    onChange={(e) => setEditFields((all) => all.map((x, j) => (j === i ? { ...x, options: e.target.value.split(",").map((o) => o.trim()).filter(Boolean) } : x)))}
                    className={`${input} w-full`} />
                )}
                <button type="button" aria-label="Remove field" onClick={() => setEditFields((all) => all.filter((_, j) => j !== i))} className="rounded p-1 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={editFields.length >= 30} onClick={() => setEditFields((all) => [...all, { key: "", label: "", type: "TEXT", options: [] }])} className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm"><Plus className="h-4 w-4" /> Add field</button>
              <button type="button" disabled={busy || editFields.some((f) => !f.label.trim() || !f.key)}
                onClick={() => void run(() => api.put("/api/v1/pipelines/deal-fields", { fields: editFields }), () => onSaved())}
                className="rounded-md bg-slate-900 px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Save fields</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
