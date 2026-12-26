"use client";

// Side panel for one deal: edit details and custom fields, move stage
// (Lost asks why), add notes, and read the timeline.

import { phoneLabel } from "../../lib/contactIdentity";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Maximize2, MessageSquare, Trash2, X } from "lucide-react";
import { api, ApiClientError } from "../../lib/api";
import { modalProps } from "../../lib/modalProps";
import { CompanyPicker, type CompanyRef } from "../crm/CompanyPicker";
import { LOST_REASONS, inr, type DealField, type Member, type Pipeline } from "./types";

export interface DealActivity { id: string; kind: string; fromStageId: string | null; toStageId: string | null; note: string | null; actorType: string; actorUserId: string | null; createdAt: string }
export interface DealDetails {
  id: string; title: string; value: number | null; description: string | null; assigneeId: string | null;
  expectedCloseAt: string | null; dealTags: string[]; dealFields: Record<string, string | number | null> | null;
  stageId: string | null; status: string; lostReason: string | null;
  contact: { id: string; name: string; phoneNumber: string };
  assignee: { id: string; name: string } | null;
  company: CompanyRef | null;
  activities: DealActivity[]; stageNames: Record<string, string>; userNames: Record<string, string>;
}

const input = "nx-workspace-field mt-2 min-h-11 w-full rounded-lg";

export function describeActivity(a: DealActivity, d: DealDetails): string {
  const to = a.toStageId ? d.stageNames[a.toStageId] ?? "a stage" : "";
  switch (a.kind) {
    case "created": return `Created in ${to}`;
    case "won": return "Marked won";
    case "lost": return `Marked lost — ${a.note ?? ""}`;
    case "reopened": return `Reopened in ${to}`;
    case "stage": return `Moved to ${to}`;
    case "owner": return "Owner changed";
    case "updated": return `Updated ${a.note ?? ""}`;
    case "note": return a.note ?? "";
    default: return a.kind;
  }
}

export function DealPanel({ dealId, pipelines, fields, members, canAssign, onClose, onChanged, onDeleted, fullPageLink = true }: {
  dealId: string; pipelines: Pipeline[]; fields: DealField[]; members: Member[]; canAssign: boolean;
  onClose: () => void; onChanged: () => void; onDeleted?: () => void; fullPageLink?: boolean;
}) {
  const [deal, setDeal] = useState<DealDetails | null>(null);
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [company, setCompany] = useState<CompanyRef | null>(null);
  const [note, setNote] = useState("");
  const [lostFor, setLostFor] = useState<string | null>(null);
  const [lostReason, setLostReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api.get<DealDetails>(`/api/v1/deals/${dealId}`);
      setDeal(d);
      setCompany(d.company);
      setForm({
        title: d.title, value: d.value ?? "", assigneeId: d.assigneeId ?? "", expectedCloseAt: d.expectedCloseAt?.slice(0, 10) ?? "",
        dealTags: d.dealTags.join(", "), description: d.description ?? "", ...Object.fromEntries(fields.map((f) => [`f_${f.key}`, d.dealFields?.[f.key] ?? ""])),
      });
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load the deal.");
    }
  }, [dealId, fields]);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    setBusy(true); setErr(null);
    try {
      await api.patch(`/api/v1/deals/${dealId}`, {
        title: String(form.title).trim(),
        value: form.value === "" ? null : Number(form.value),
        ...(canAssign ? { assigneeId: form.assigneeId ? String(form.assigneeId) : null } : {}),
        expectedCloseAt: form.expectedCloseAt ? String(form.expectedCloseAt) : null,
        dealTags: String(form.dealTags).split(",").map((t) => t.trim()).filter(Boolean),
        description: String(form.description).trim() || null,
        companyId: company?.id ?? null,
        ...(fields.length ? { dealFields: Object.fromEntries(fields.map((f) => [f.key, form[`f_${f.key}`] === "" ? null : form[`f_${f.key}`] as string])) } : {}),
      });
      await load(); onChanged();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save.");
    } finally { setBusy(false); }
  }

  async function move(stageId: string, reason?: string) {
    const target = pipelines.flatMap((p) => p.stages).find((s) => s.id === stageId);
    if (target?.kind === "LOST" && !reason) { setLostFor(stageId); setLostReason(""); return; }
    setBusy(true); setErr(null);
    try {
      await api.post(`/api/v1/deals/${dealId}/move`, { stageId, ...(reason ? { lostReason: reason } : {}) });
      setLostFor(null); await load(); onChanged();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to move the deal.");
    } finally { setBusy(false); }
  }

  async function addNote() {
    if (!note.trim()) return;
    try {
      await api.post(`/api/v1/deals/${dealId}/notes`, { note: note.trim() });
      setNote(""); await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to add the note.");
    }
  }

  async function remove() {
    if (!deal || !window.confirm(`Delete “${deal.title}”?`)) return;
    setBusy(true);
    setErr(null);
    try {
      await api.delete(`/api/v1/deals/${dealId}`);
      if (onDeleted) { onDeleted(); return; }
      onChanged();
      onClose();
    } catch (error) {
      setErr(error instanceof ApiClientError ? error.message : "Unable to delete the deal.");
    } finally {
      setBusy(false);
    }
  }

  const set = (k: string, v: unknown) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="fixed inset-0 z-40 bg-slate-950/40">
    <aside {...modalProps("Deal", onClose)} className="outline-none absolute inset-y-0 end-0 flex w-full max-w-xl flex-col border-s border-[var(--nx-border)] bg-[var(--nx-surface)] shadow-2xl">
      <div className="flex items-center justify-between border-b border-[var(--nx-border)] px-4 py-3">
        <h2 className="truncate text-base font-semibold text-[var(--nx-text)]">{deal?.title ?? "Deal"}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="nx-workspace-button size-10 px-0"><X className="h-4 w-4" /></button>
      </div>
      {!deal ? <p className="p-4 text-sm text-[var(--nx-muted)]">{err ?? "Loading…"}</p> : (
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {err && <p role="alert" className="rounded-xl bg-red-50 p-2 text-sm text-red-700">{err}</p>}
          <p className="text-sm text-[var(--nx-muted)]">
            {deal.contact.name} · {phoneLabel(deal.contact.phoneNumber)}
          </p>
          <label className="block text-xs font-semibold text-[var(--nx-muted)]">Stage
            <select value={deal.stageId ?? ""} disabled={busy} onChange={(e) => void move(e.target.value)} className="nx-workspace-field nx-workspace-select mt-2 min-h-10 w-full rounded-xl">
              {pipelines.map((p) => (
                <optgroup key={p.id} label={p.name}>
                  {p.stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          {deal.lostReason && <p className="text-xs text-red-700">Lost: {deal.lostReason}</p>}
          {lostFor && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3">
              <p className="text-sm font-medium text-red-800">Why was it lost?</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {LOST_REASONS.map((r) => <button key={r} type="button" onClick={() => setLostReason(r)} className="rounded-full border border-red-200 bg-white px-2 py-0.5 text-xs text-red-800">{r}</button>)}
              </div>
              <input value={lostReason} onChange={(e) => setLostReason(e.target.value)} maxLength={200} placeholder="Reason" className={input} />
              <div className="mt-2 flex gap-2">
                <button type="button" disabled={!lostReason.trim() || busy} onClick={() => void move(lostFor, lostReason.trim())} className="rounded-xl bg-red-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50">Mark lost</button>
                <button type="button" onClick={() => setLostFor(null)} className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm">Cancel</button>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-2 block text-xs font-semibold text-[var(--nx-muted)]">Title<input value={String(form.title ?? "")} onChange={(e) => set("title", e.target.value)} className={input} /></label>
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">Value (₹)<input type="number" min={0} value={String(form.value ?? "")} onChange={(e) => set("value", e.target.value)} className={input} /></label>
            <label className="block text-xs font-semibold text-[var(--nx-muted)]">Expected close<input type="date" value={String(form.expectedCloseAt ?? "")} onChange={(e) => set("expectedCloseAt", e.target.value)} className={input} /></label>
            {canAssign && (
              <label className="col-span-2 block text-xs font-semibold text-[var(--nx-muted)]">Owner
                <select value={String(form.assigneeId ?? "")} onChange={(e) => set("assigneeId", e.target.value)} className="nx-workspace-field nx-workspace-select mt-2 min-h-10 w-full rounded-xl">
                  <option value="">No owner</option>
                  {/* The current owner may be an admin who isn't in the agent list. */}
                  {deal.assignee && !members.some((m) => m.id === deal.assignee!.id) && (
                    <option value={deal.assignee.id}>{deal.assignee.name}</option>
                  )}
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
            )}
            <div className="col-span-2 text-xs font-semibold text-[var(--nx-muted)]">Company<CompanyPicker value={company} onChange={setCompany} disabled={busy} /></div>
            <label className="col-span-2 block text-xs font-semibold text-[var(--nx-muted)]">Tags (comma)<input value={String(form.dealTags ?? "")} onChange={(e) => set("dealTags", e.target.value)} className={input} /></label>
            {fields.map((f) => (
              <label key={f.key} className="block text-xs font-semibold text-[var(--nx-muted)]">{f.label}
                {f.type === "DROPDOWN" ? (
                  <select value={String(form[`f_${f.key}`] ?? "")} onChange={(e) => set(`f_${f.key}`, e.target.value)} className="nx-workspace-field nx-workspace-select mt-2 min-h-11 w-full rounded-lg">
                    <option value="">—</option>
                    {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <input type={f.type === "NUMBER" ? "number" : f.type === "DATE" ? "date" : "text"} value={String(form[`f_${f.key}`] ?? "")} onChange={(e) => set(`f_${f.key}`, e.target.value)} className={input} />
                )}
              </label>
            ))}
            <label className="col-span-2 block text-xs font-semibold text-[var(--nx-muted)]">Notes<textarea rows={3} value={String(form.description ?? "")} onChange={(e) => set("description", e.target.value)} className={input} /></label>
          </div>

          <section aria-labelledby="deal-activity" className="border-t border-[var(--nx-border)] pt-3">
            <h3 id="deal-activity" className="text-sm font-semibold text-[var(--nx-text)]">Activity</h3>
            <div className="mt-2 flex gap-2">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note…" maxLength={2000} className="nx-workspace-field min-h-10 min-w-0 flex-1" />
              <button type="button" onClick={() => void addNote()} className="nx-workspace-button min-h-10" disabled={!note.trim()}>Add</button>
            </div>
            <ol className="mt-3 space-y-2">
              {deal.activities.map((a) => (
                <li key={a.id} className="text-sm">
                  <p className="text-[var(--nx-text)]">{describeActivity(a, deal)}</p>
                  <p className="text-xs text-[var(--nx-muted)]">
                    {new Date(a.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} ·{" "}
                    {a.actorType === "user" ? (a.actorUserId ? deal.userNames[a.actorUserId] ?? "Team" : "Team") : a.actorType === "api" ? "API" : "Automation"}
                  </p>
                </li>
              ))}
            </ol>
          </section>
          <p className="text-xs text-slate-400">Value {inr(deal.value)}</p>
        </div>
      )}
      {deal && <footer className="flex flex-wrap items-center gap-2 border-t border-[var(--nx-border)] p-4">
        <a href={`/dashboard/inbox?contact=${deal.contact.id}`} className="nx-workspace-button min-h-10"><MessageSquare size={16} aria-hidden="true" /> Open chat</a>
        {fullPageLink && <Link href={`/deals/${deal.id}`} className="nx-workspace-button min-h-10"><Maximize2 size={16} aria-hidden="true" /> Full page</Link>}
        {canAssign && <button type="button" disabled={busy} onClick={() => void remove()} className="nx-workspace-button nx-action-danger min-h-10"><Trash2 size={16} aria-hidden="true" /> Delete</button>}
        <button type="button" onClick={onClose} className="nx-workspace-button ms-auto min-h-10">Close</button>
        <button type="button" disabled={busy} onClick={() => void save()} className="nx-workspace-button nx-workspace-button-primary min-h-10">{busy ? "Saving…" : "Save"}</button>
      </footer>}
    </aside>
    </div>
  );
}
