"use client";

// Pipeline settings: Stages (name, colour, win chance, order; Won and Lost
// stay last), Pipelines (add, rename, make default, delete if empty) and
// Deal fields (Text, Number, Date, Dropdown).

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { api, ApiClientError } from "../../lib/api";
import type { DealField, Pipeline, StageKind } from "./types";

type Tab = "stages" | "pipelines" | "fields";
interface EditStage { id?: string; name: string; color: string; winPercent: number; kind: StageKind }
const input = "nx-workspace-field min-h-10";
const button = "nx-workspace-button min-h-10 px-3";
const primary = `${button} nx-workspace-button-primary`;
const iconButton = "nx-workspace-button size-9 px-0";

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
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const open = stages.filter((s) => s.kind === "OPEN");
  const closed = stages.filter((s) => s.kind !== "OPEN");
  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    setBusy(true); setErr(null);
    try { await fn(); if (after) { dialogRef.current?.close(); after(); } } catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to save."); } finally { setBusy(false); }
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
    <dialog ref={dialogRef} onClose={onClose} onCancel={(event) => { if (busy) event.preventDefault(); }} aria-labelledby="pipeline-settings-heading" className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-[var(--nx-text)] shadow-xl backdrop:bg-slate-950/55 sm:p-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 id="pipeline-settings-heading" className="text-lg font-semibold text-[var(--nx-text)]">Pipeline settings</h2>
            <p className="mt-1 text-sm text-[var(--nx-muted)]">{pipeline.name}</p>
          </div>
          <button type="button" disabled={busy} onClick={() => dialogRef.current?.close()} aria-label="Close pipeline settings" className={iconButton}><X aria-hidden="true" className="h-4 w-4" /></button>
        </div>
        <div role="group" aria-label="Settings section" className="nx-workspace-tabs mt-4 w-fit max-w-full">
          {([["stages", "Stages"], ["pipelines", "Pipelines"], ["fields", "Deal fields"]] as const).map(([k, l]) => (
            <button key={k} aria-pressed={tab === k} type="button" onClick={() => setTab(k)} className="nx-workspace-tab min-h-8">{l}</button>
          ))}
        </div>
        {err && <p role="alert" className="mt-3 rounded-md bg-red-50 p-2 text-sm text-red-700">{err}</p>}

        {tab === "stages" && (
          <div className="mt-4 space-y-2">
            <p className="text-sm leading-5 text-[var(--nx-muted)]">Set a color and win probability for each open stage. Reports use that probability to calculate weighted pipeline value.</p>
            {[...open, ...closed].map((s, i) => (
              <div key={s.id ?? `new-${i}`} className="flex flex-wrap items-end gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-2.5">
                <label className="grid gap-1 text-xs font-medium text-[var(--nx-muted)]">Color
                  <input type="color" aria-label={`Stage ${i + 1} color`} value={s.color} onChange={(e) => patchStage(s, { color: e.target.value })} className="h-10 w-11 cursor-pointer rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1" />
                </label>
                <label className="grid min-w-24 flex-1 gap-1 text-xs font-medium text-[var(--nx-muted)]">Stage name
                  <input aria-label={`Stage ${i + 1} name`} value={s.name} maxLength={40} onChange={(e) => patchStage(s, { name: e.target.value })} className={`${input} w-full`} />
                </label>
                {s.kind === "OPEN" ? (
                  <>
                    <label className="grid gap-1 text-xs font-medium text-[var(--nx-muted)]">Win probability
                      <span className="relative block w-[6.25rem]">
                        <input type="number" min={0} max={100} aria-label={`Stage ${i + 1} win probability`} value={s.winPercent} onChange={(e) => patchStage(s, { winPercent: Math.max(0, Math.min(100, Math.trunc(Number(e.target.value) || 0))) })} className={`${input} w-full pe-8`} />
                        <span aria-hidden="true" className="pointer-events-none absolute end-2.5 top-3">%</span>
                      </span>
                    </label>
                    <div className="flex gap-1 pb-0.5">
                      <button type="button" aria-label={`Move ${s.name} up`} disabled={i === 0} onClick={() => moveOpen(i, -1)} className={iconButton}><ArrowUp aria-hidden="true" className="h-4 w-4" /></button>
                      <button type="button" aria-label={`Move ${s.name} down`} disabled={i === open.length - 1} onClick={() => moveOpen(i, 1)} className={iconButton}><ArrowDown aria-hidden="true" className="h-4 w-4" /></button>
                      <button type="button" aria-label={`Remove ${s.name}`} disabled={open.length <= 1} onClick={() => setStages((all) => all.filter((x) => x !== s))} className={`${iconButton} text-red-600`}><Trash2 aria-hidden="true" className="h-4 w-4" /></button>
                    </div>
                  </>
                ) : <span className="inline-flex min-h-10 items-center rounded-lg bg-[var(--nx-surface)] px-2.5 text-xs font-semibold text-[var(--nx-muted)]">{s.kind === "WON" ? "Won · 100%" : "Lost · 0%"}</span>}
              </div>
            ))}
            <div className="flex flex-wrap gap-2 pt-1">
              <button type="button" disabled={stages.length >= 20} onClick={() => setStages([...open, { name: `Stage ${open.length + 1}`, color: "#0ea5e9", winPercent: 50, kind: "OPEN" }, ...closed])}
                className={button}><Plus aria-hidden="true" className="h-4 w-4" /> Add stage</button>
              <button type="button" disabled={busy || stages.some((stage) => !stage.name.trim())} onClick={() => void run(() => api.put(`/api/v1/pipelines/${pipeline.id}/stages`, { stages: [...open, ...closed] }), () => onSaved())}
                className={primary}>Save stages</button>
            </div>
          </div>
        )}

        {tab === "pipelines" && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs font-semibold text-slate-600">Rename “{pipeline.name}”<input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className={`${input} mt-1 block`} /></label>
              <button type="button" disabled={busy || !name.trim()} onClick={() => void run(() => api.patch(`/api/v1/pipelines/${pipeline.id}`, { name: name.trim() }), () => onSaved())} className={button}>Rename</button>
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
                onClick={() => void run(async () => {
                  const created = await api.post<{ id: string }>("/api/v1/pipelines", { name: newPipeline.trim() });
                  dialogRef.current?.close();
                  onSaved(created.id);
                })}
                className={primary}>Add pipeline</button>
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
              <button type="button" disabled={editFields.length >= 30} onClick={() => setEditFields((all) => [...all, { key: "", label: "", type: "TEXT", options: [] }])} className={button}><Plus aria-hidden="true" className="h-4 w-4" /> Add field</button>
              <button type="button" disabled={busy || editFields.some((f) => !f.label.trim() || !f.key)}
                onClick={() => void run(() => api.put("/api/v1/pipelines/deal-fields", { fields: editFields }), () => onSaved())}
                className={primary}>Save fields</button>
            </div>
          </div>
        )}
    </dialog>
  );
}
