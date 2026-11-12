"use client";

// Quick replies: up to 5 messages sent in order (text, photo, video,
// document, audio, buttons, list, contact card, location), with variables,
// a choice of "edit before sending" or "send as is", which WhatsApp numbers
// it shows on, and CSV import/export.

import { type ChangeEvent, type FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Download, Plus, Trash2, Upload } from "lucide-react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError, API_BASE, tokenStore } from "../../src/lib/api";

type StepType = "text" | "image" | "video" | "document" | "audio" | "buttons" | "list" | "contact" | "location";
interface Step {
  type: StepType; text?: string; url?: string; caption?: string; buttons?: string[]; header?: string; footer?: string;
  buttonLabel?: string; rows?: Array<{ title: string; description?: string }>; name?: string; phone?: string;
  latitude?: number; longitude?: number; address?: string;
}
interface Reply {
  id: string; shortcut: string; title: string; body: string; additionalMessages: string[];
  steps: Step[] | null; mode: "EDIT" | "SEND"; wabaNumberIds: string[];
}
interface NumberOption { id: string; label?: string | null; displayPhoneNumber?: string | null }
interface ImportResult { errors: Array<{ line: number; message: string }>; plan: Array<{ shortcut: string; action: string; messages: number }> }

const TYPES: Array<[StepType, string]> = [
  ["text", "Text"], ["image", "Photo"], ["video", "Video"], ["document", "Document"], ["audio", "Audio"],
  ["buttons", "Buttons"], ["list", "List"], ["contact", "Contact card"], ["location", "Location"],
];
const VARS = ["{{first_name}}", "{{name}}", "{{phone}}", "{{agent_name}}"];
const input = "mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
const blank = (type: StepType): Step =>
  type === "text" ? { type, text: "" }
  : type === "buttons" ? { type, text: "", buttons: ["", ""] }
  : type === "list" ? { type, text: "", buttonLabel: "Choose", rows: [{ title: "" }] }
  : type === "contact" ? { type, name: "", phone: "" }
  : type === "location" ? { type, latitude: 0, longitude: 0, name: "" }
  : { type, url: "", caption: "" };
const stepsOf = (r: Reply): Step[] => r.steps?.length ? r.steps : [r.body, ...r.additionalMessages].filter(Boolean).map((text) => ({ type: "text", text }));
const sample = (t?: string) => (t ?? "").replace(/\{\{first_name\}\}/g, "Asha").replace(/\{\{name\}\}/g, "Asha Rao").replace(/\{\{phone\}\}/g, "+91 98100 00000").replace(/\{\{agent_name\}\}/g, "Priya");

/** Drops empty optional bits so the API's checks see clean steps. */
function clean(s: Step): Step {
  const out: Step = { type: s.type };
  if (s.type === "text") out.text = s.text?.trim();
  if (["image", "video", "document", "audio"].includes(s.type)) { out.url = s.url?.trim(); if (s.caption?.trim()) out.caption = s.caption.trim(); }
  if (s.type === "buttons") { out.text = s.text?.trim(); out.buttons = (s.buttons ?? []).map((b) => b.trim()).filter(Boolean); }
  if (s.type === "list") { out.text = s.text?.trim(); out.buttonLabel = s.buttonLabel?.trim(); out.rows = (s.rows ?? []).filter((r) => r.title.trim()).map((r) => (r.description?.trim() ? { title: r.title.trim(), description: r.description.trim() } : { title: r.title.trim() })); }
  if (s.type === "contact") { out.name = s.name?.trim(); out.phone = s.phone?.trim(); }
  if (s.type === "location") { out.latitude = Number(s.latitude); out.longitude = Number(s.longitude); if (s.name?.trim()) out.name = s.name.trim(); }
  return out;
}

export default function QuickRepliesPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN", "TEAM_LEAD"] });
  const [items, setItems] = useState<Reply[] | null>(null);
  const [numbers, setNumbers] = useState<NumberOption[]>([]);
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<(Partial<Reply> & { steps: Step[] }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importState, setImportState] = useState<{ csv: string; name: string; replace: boolean; result: ImportResult | null } | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await api.get<Reply[]>("/api/v1/canned-replies"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load quick replies.");
    }
  }, []);
  useEffect(() => {
    if (!user) return;
    void load();
    api.get<NumberOption[]>("/api/v1/whatsapp/numbers").then(setNumbers).catch(() => setNumbers([]));
  }, [user, load]);

  const setStep = (i: number, change: Partial<Step>) => setEditor((e) => e && ({ ...e, steps: e.steps.map((s, j) => (j === i ? { ...s, ...change } : s)) }));
  const moveStep = (i: number, d: -1 | 1) => setEditor((e) => {
    if (!e) return e;
    const steps = [...e.steps];
    const j = i + d;
    if (j < 0 || j >= steps.length) return e;
    [steps[i], steps[j]] = [steps[j], steps[i]];
    return { ...e, steps };
  });

  async function save(ev: FormEvent) {
    ev.preventDefault();
    if (!editor) return;
    setBusy(true); setErr(null); setNotice(null);
    const payload = {
      shortcut: editor.shortcut?.trim().toLowerCase(), title: editor.title?.trim(),
      steps: editor.steps.map(clean), mode: editor.mode ?? "EDIT", wabaNumberIds: editor.wabaNumberIds ?? [],
    };
    try {
      if (editor.id) await api.patch(`/api/v1/canned-replies/${editor.id}`, payload);
      else await api.post("/api/v1/canned-replies", payload);
      setEditor(null); setNotice("Saved."); await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save.");
    } finally { setBusy(false); }
  }

  async function remove(r: Reply) {
    if (!window.confirm(`Delete ${r.shortcut}?`)) return;
    try { await api.delete(`/api/v1/canned-replies/${r.id}`); await load(); } catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to delete."); }
  }

  async function exportCsv() {
    const res = await fetch(`${API_BASE}/api/v1/canned-replies/export.csv`, { headers: tokenStore.getAccess() ? { Authorization: `Bearer ${tokenStore.getAccess()}` } : {}, credentials: "include" });
    if (!res.ok) { setErr("Unable to export."); return; }
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a"); a.href = url; a.download = "quick-replies.csv"; a.click(); URL.revokeObjectURL(url);
  }

  async function onImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2_000_000) { setErr("Choose a CSV under 2 MB."); return; }
    const csv = await file.text();
    setImportState({ csv, name: file.name, replace: false, result: null });
    await runImport(csv, false, true);
  }

  async function runImport(csv: string, replace: boolean, dryRun: boolean) {
    try {
      const result = await api.post<ImportResult>("/api/v1/canned-replies/import", { csv, replaceExisting: replace, dryRun });
      setImportState((s) => s && ({ ...s, replace, result }));
      if (!dryRun && result.errors.length === 0 && (result as ImportResult & { saved?: boolean }).saved) { setNotice(`Imported ${result.plan.filter((p) => p.action !== "skip").length} quick replies.`); setImportState(null); await load(); }
    } catch (e2) {
      const body = (e2 as { details?: ImportResult })?.details;
      setImportState((s) => s && ({ ...s, result: body ?? { errors: [{ line: 0, message: e2 instanceof ApiClientError ? e2.message : "Import failed." }], plan: [] } }));
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  const q = search.trim().toLowerCase();
  const shown = (items ?? []).filter((r) => !q || [r.shortcut, r.title, r.body, ...r.additionalMessages].some((t) => t.toLowerCase().includes(q)));
  const numberName = (id: string) => { const n = numbers.find((x) => x.id === id); return n ? [n.label, n.displayPhoneNumber].filter(Boolean).join(" · ") : "a number"; };

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Quick replies</h1>
          <p className="text-sm text-slate-500">Type / and the shortcut in a chat. Replies only send inside the 24-hour window.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void exportCsv()} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-sm"><Download className="h-4 w-4" /> Export</button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-sm"><Upload className="h-4 w-4" /> Import
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => void onImportFile(e)} />
          </label>
          <button type="button" onClick={() => setEditor({ shortcut: "/", title: "", mode: "EDIT", wabaNumberIds: [], steps: [blank("text")] })}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white"><Plus className="h-4 w-4" /> New quick reply</button>
        </div>
      </header>
      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {importState && (
        <section className="mb-4 rounded-lg border border-slate-200 bg-white p-4 text-sm">
          <h2 className="font-semibold text-slate-900">Import {importState.name}</h2>
          {!importState.result ? <p className="text-slate-500">Checking…</p> : (
            <>
              {importState.result.errors.length > 0 ? (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-red-700">{importState.result.errors.slice(0, 20).map((e, i) => <li key={i}>{e.line ? `Line ${e.line}: ` : ""}{e.message}</li>)}</ul>
              ) : (
                <p className="mt-1 text-slate-700">
                  {importState.result.plan.filter((p) => p.action === "create").length} new ·{" "}
                  {importState.result.plan.filter((p) => p.action === "replace").length} replaced ·{" "}
                  {importState.result.plan.filter((p) => p.action === "skip").length} skipped (same shortcut)
                </p>
              )}
              <label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={importState.replace} onChange={(e) => void runImport(importState.csv, e.target.checked, true)} /> Replace quick replies that have the same shortcut</label>
              <div className="mt-3 flex gap-2">
                <button type="button" disabled={importState.result.errors.length > 0} onClick={() => void runImport(importState.csv, importState.replace, false)} className="rounded-md bg-slate-900 px-3 py-1.5 font-semibold text-white disabled:opacity-50">Import</button>
                <button type="button" onClick={() => setImportState(null)} className="rounded-md border border-slate-300 px-3 py-1.5">Cancel</button>
              </div>
              <p className="mt-2 text-xs text-slate-500">One row per message: shortcut, title, step, mode (edit/send), numbers (all, or phone numbers), type, text, url, buttons (a | b), list_button, list_rows (Title - description | Title), contact_name, contact_phone, latitude, longitude.</p>
            </>
          )}
        </section>
      )}

      {editor && (
        <form onSubmit={save} className="mb-5 space-y-4 rounded-lg border border-slate-200 bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-600">Shortcut
              <input required value={editor.shortcut ?? ""} pattern="^/[a-z0-9_-]+$" maxLength={40} onChange={(e) => setEditor({ ...editor, shortcut: e.target.value.toLowerCase() })} className={input} placeholder="/hours" />
            </label>
            <label className="block text-xs font-semibold text-slate-600">Name
              <input required value={editor.title ?? ""} maxLength={80} onChange={(e) => setEditor({ ...editor, title: e.target.value })} className={input} placeholder="Opening hours" />
            </label>
            <fieldset className="text-xs font-semibold text-slate-600">
              <legend>When you pick it</legend>
              <label className="mt-1 flex items-center gap-2 font-normal text-slate-700"><input type="radio" checked={(editor.mode ?? "EDIT") === "EDIT"} onChange={() => setEditor({ ...editor, mode: "EDIT" })} /> Edit before sending</label>
              <label className="flex items-center gap-2 font-normal text-slate-700"><input type="radio" checked={editor.mode === "SEND"} onChange={() => setEditor({ ...editor, mode: "SEND" })} /> Send as is</label>
              <p className="mt-1 font-normal text-slate-500">Photos, buttons and other non-text messages are always sent as is.</p>
            </fieldset>
            {numbers.length > 1 && (
              <fieldset className="text-xs font-semibold text-slate-600">
                <legend>Numbers</legend>
                <label className="mt-1 flex items-center gap-2 font-normal text-slate-700"><input type="radio" checked={!editor.wabaNumberIds?.length} onChange={() => setEditor({ ...editor, wabaNumberIds: [] })} /> All numbers</label>
                {numbers.map((n) => (
                  <label key={n.id} className="flex items-center gap-2 font-normal text-slate-700">
                    <input type="checkbox" checked={editor.wabaNumberIds?.includes(n.id) ?? false}
                      onChange={(e) => setEditor({ ...editor, wabaNumberIds: e.target.checked ? [...(editor.wabaNumberIds ?? []), n.id] : (editor.wabaNumberIds ?? []).filter((x) => x !== n.id) })} />
                    {numberName(n.id)}
                  </label>
                ))}
              </fieldset>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
            <ol className="space-y-3">
              {editor.steps.map((s, i) => (
                <li key={i} className="rounded-md border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-500">{i + 1}</span>
                    <select aria-label="Message type" value={s.type} onChange={(e) => setEditor({ ...editor, steps: editor.steps.map((x, j) => (j === i ? blank(e.target.value as StepType) : x)) })} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
                      {TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                    <span className="ml-auto flex gap-1">
                      <button type="button" aria-label="Move up" onClick={() => moveStep(i, -1)} className="rounded p-1 hover:bg-slate-100"><ArrowUp className="h-4 w-4" /></button>
                      <button type="button" aria-label="Move down" onClick={() => moveStep(i, 1)} className="rounded p-1 hover:bg-slate-100"><ArrowDown className="h-4 w-4" /></button>
                      <button type="button" aria-label="Remove message" disabled={editor.steps.length === 1} onClick={() => setEditor({ ...editor, steps: editor.steps.filter((_, j) => j !== i) })} className="rounded p-1 text-red-600 hover:bg-red-50 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
                    </span>
                  </div>
                  {(s.type === "text" || s.type === "buttons" || s.type === "list") && (
                    <>
                      <textarea aria-label="Message text" rows={3} maxLength={s.type === "text" ? 4096 : 1024} value={s.text ?? ""} onChange={(e) => setStep(i, { text: e.target.value })} className={input} />
                      <p className="mt-1 flex flex-wrap gap-1">{VARS.map((v) => <button key={v} type="button" onClick={() => setStep(i, { text: `${s.text ?? ""}${v}` })} className="rounded bg-slate-100 px-1.5 text-xs text-slate-700">{v}</button>)}</p>
                    </>
                  )}
                  {["image", "video", "document", "audio"].includes(s.type) && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input aria-label="File link" value={s.url ?? ""} placeholder="https://… link to the file" onChange={(e) => setStep(i, { url: e.target.value })} className={input} />
                      {s.type !== "audio" && <input aria-label="Caption" value={s.caption ?? ""} maxLength={1024} placeholder="Caption (optional)" onChange={(e) => setStep(i, { caption: e.target.value })} className={input} />}
                    </div>
                  )}
                  {s.type === "buttons" && (
                    <div className="mt-2 grid gap-2 sm:grid-cols-3">
                      {[0, 1, 2].map((b) => (
                        <input key={b} aria-label={`Button ${b + 1}`} maxLength={20} placeholder={`Button ${b + 1}${b > 0 ? " (optional)" : ""}`} value={s.buttons?.[b] ?? ""}
                          onChange={(e) => { const next = [...(s.buttons ?? [])]; next[b] = e.target.value; setStep(i, { buttons: next }); }} className={input} />
                      ))}
                    </div>
                  )}
                  {s.type === "list" && (
                    <div className="mt-2 space-y-2">
                      <input aria-label="List button" maxLength={20} value={s.buttonLabel ?? ""} placeholder="Button text, e.g. Choose" onChange={(e) => setStep(i, { buttonLabel: e.target.value })} className={input} />
                      {(s.rows ?? []).map((r, ri) => (
                        <div key={ri} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                          <input aria-label="Row title" maxLength={24} value={r.title} placeholder="Row title" onChange={(e) => setStep(i, { rows: (s.rows ?? []).map((x, k) => (k === ri ? { ...x, title: e.target.value } : x)) })} className={input} />
                          <input aria-label="Row description" maxLength={72} value={r.description ?? ""} placeholder="Description (optional)" onChange={(e) => setStep(i, { rows: (s.rows ?? []).map((x, k) => (k === ri ? { ...x, description: e.target.value } : x)) })} className={input} />
                          <button type="button" aria-label="Remove row" onClick={() => setStep(i, { rows: (s.rows ?? []).filter((_, k) => k !== ri) })} className="mt-1 rounded p-1 text-red-600"><Trash2 className="h-4 w-4" /></button>
                        </div>
                      ))}
                      {(s.rows?.length ?? 0) < 10 && <button type="button" onClick={() => setStep(i, { rows: [...(s.rows ?? []), { title: "" }] })} className="text-xs font-semibold text-slate-700 underline">Add row</button>}
                    </div>
                  )}
                  {s.type === "contact" && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input aria-label="Contact name" maxLength={100} value={s.name ?? ""} placeholder="Name" onChange={(e) => setStep(i, { name: e.target.value })} className={input} />
                      <input aria-label="Contact phone" value={s.phone ?? ""} placeholder="+91 98xxx xxxxx" onChange={(e) => setStep(i, { phone: e.target.value })} className={input} />
                    </div>
                  )}
                  {s.type === "location" && (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <input aria-label="Place name" value={s.name ?? ""} placeholder="Place name" onChange={(e) => setStep(i, { name: e.target.value })} className={input} />
                      <input aria-label="Latitude" type="number" step="any" value={s.latitude ?? 0} onChange={(e) => setStep(i, { latitude: Number(e.target.value) })} className={input} />
                      <input aria-label="Longitude" type="number" step="any" value={s.longitude ?? 0} onChange={(e) => setStep(i, { longitude: Number(e.target.value) })} className={input} />
                    </div>
                  )}
                </li>
              ))}
              {editor.steps.length < 5 && (
                <button type="button" onClick={() => setEditor({ ...editor, steps: [...editor.steps, blank("text")] })} className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 px-3 py-1.5 text-sm text-slate-700"><Plus className="h-4 w-4" /> Add message</button>
              )}
            </ol>
            <aside aria-label="Preview" className="rounded-lg bg-[#efeae2] p-3">
              <p className="mb-2 text-xs font-semibold text-slate-600">Preview</p>
              <ul className="space-y-2">
                {editor.steps.map((s, i) => (
                  <li key={i} className="ml-auto max-w-[90%] rounded-lg rounded-tr-sm bg-[#d9fdd3] px-3 py-2 text-sm text-slate-900 shadow-sm">
                    {s.type === "text" && <p className="whitespace-pre-wrap">{sample(s.text) || "…"}</p>}
                    {["image", "video", "document", "audio"].includes(s.type) && <p>📎 {TYPES.find(([k]) => k === s.type)?.[1]}{s.caption ? ` — ${sample(s.caption)}` : ""}</p>}
                    {s.type === "buttons" && <><p className="whitespace-pre-wrap">{sample(s.text) || "…"}</p><p className="mt-1 flex flex-wrap gap-1">{(s.buttons ?? []).filter(Boolean).map((b) => <span key={b} className="rounded border border-emerald-600 px-2 text-xs text-emerald-700">{b}</span>)}</p></>}
                    {s.type === "list" && <><p className="whitespace-pre-wrap">{sample(s.text) || "…"}</p><p className="mt-1 text-xs font-semibold text-emerald-700">☰ {s.buttonLabel || "Choose"}</p></>}
                    {s.type === "contact" && <p>👤 {s.name || "Contact"} · {s.phone}</p>}
                    {s.type === "location" && <p>📍 {s.name || `${s.latitude}, ${s.longitude}`}</p>}
                  </li>
                ))}
              </ul>
            </aside>
          </div>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
            <button type="button" onClick={() => setEditor(null)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          </div>
        </form>
      )}

      <input type="search" aria-label="Search quick replies" placeholder="Search by /shortcut, name or text" value={search} onChange={(e) => setSearch(e.target.value)} className="mb-3 w-full max-w-sm rounded-md border border-slate-300 px-3 py-2 text-sm" />
      {!items ? <p className="text-sm text-slate-500">Loading…</p> : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">No quick replies yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {shown.map((r) => {
            const steps = stepsOf(r);
            return (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900"><code className="mr-2 rounded bg-slate-100 px-1.5 text-sm">{r.shortcut}</code>{r.title}</p>
                  <p className="truncate text-sm text-slate-600">{r.body}</p>
                  <p className="text-xs text-slate-500">
                    {steps.length} {steps.length === 1 ? "message" : "messages"}{steps.some((s) => s.type !== "text") ? ` · ${[...new Set(steps.map((s) => TYPES.find(([k]) => k === s.type)?.[1]))].join(", ")}` : ""}
                    {" · "}{r.mode === "SEND" ? "Sends as is" : "Edit before sending"}
                    {r.wabaNumberIds.length > 0 && ` · ${r.wabaNumberIds.map(numberName).join(", ")}`}
                  </p>
                </div>
                <div className="flex gap-3 text-sm">
                  <button type="button" onClick={() => setEditor({ ...r, steps: stepsOf(r) })} className="text-slate-700 hover:underline">Edit</button>
                  <button type="button" onClick={() => void remove(r)} className="text-red-600 hover:underline">Delete</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </DashboardShell>
  );
}
