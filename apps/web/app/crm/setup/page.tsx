"use client";

// Kinds of team work and who gets each one.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import { DashboardShell } from "../../../src/components/DashboardShell";
import type { WorkType } from "../../../src/components/crm/TaskComposer";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

type Form = { name: string; teamId: string; autoAssign: boolean; dueHours: string };
const BLANK: Form = { name: "", teamId: "", autoAssign: true, dueHours: "24" };
const toForm = (row: WorkType): Form => ({ name: row.name, teamId: row.teamId ?? "", autoAssign: row.autoAssign, dueHours: row.dueHours ? String(row.dueHours) : "" });
const toBody = (form: Form) => ({ name: form.name.trim(), teamId: form.teamId || null, autoAssign: form.autoAssign, dueHours: form.dueHours ? Number(form.dueHours) : null });

function Row({ initial, teams, busy, isNew, onSave, onRemove }: { initial: Form; teams: Array<{ id: string; name: string }>; busy: boolean; isNew?: boolean; onSave: (form: Form) => void; onRemove: () => void }) {
  const [form, setForm] = useState(initial);
  const changed = isNew || JSON.stringify(form) !== JSON.stringify(initial);
  const label = "block min-w-0 text-xs font-semibold text-[var(--nx-muted)]";
  const input = "nx-workspace-field mt-2 min-h-11 w-full min-w-0 rounded-lg";
  return (
    <form onSubmit={(e: FormEvent) => { e.preventDefault(); onSave(form); }} className="grid items-end gap-3 p-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_minmax(0,2fr)_minmax(0,1fr)_auto]">
      <label className={label}>Kind of work<input required maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} /></label>
      <label className={label}>Team<select value={form.teamId} onChange={(e) => setForm({ ...form, teamId: e.target.value })} className={`${input} nx-workspace-select`}><option value="">Everyone</option>{teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
      <label className={label}>Who gets it<select value={form.autoAssign ? "auto" : "manual"} onChange={(e) => setForm({ ...form, autoAssign: e.target.value === "auto" })} className={`${input} nx-workspace-select`}><option value="auto">Automatic: least busy person</option><option value="manual">A manager chooses</option></select></label>
      <label className={label}>Finish within (hours)<input type="number" min={1} max={720} value={form.dueHours} onChange={(e) => setForm({ ...form, dueHours: e.target.value })} placeholder="No limit" className={input} /></label>
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !changed || !form.name.trim()} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4">Save</button>
        <button type="button" disabled={busy} onClick={onRemove} aria-label={isNew ? "Discard" : `Remove ${initial.name}`} className="nx-workspace-button min-h-11 px-3"><Trash2 size={16} aria-hidden="true" /></button>
      </div>
    </form>
  );
}

export default function WorkSetupPage() {
  const { user, features, products, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [types, setTypes] = useState<WorkType[] | null>(null);
  const [teams, setTeams] = useState<Array<{ id: string; name: string }>>([]);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const signedIn = Boolean(user);
  const load = useCallback(async () => {
    try { setTypes(await api.get<WorkType[]>("/api/v1/crm/work-types")); }
    catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to load the kinds of work."); }
  }, []);
  useEffect(() => {
    if (!signedIn) return;
    void load();
    api.get<Array<{ id: string; name: string }>>("/api/v1/teams").then(setTeams).catch(() => setTeams([]));
  }, [signedIn, load]);
  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true); setErr(null); setNotice(null);
    try { await action(); await load(); setAdding(false); setNotice(done); }
    catch (e) { setErr(e instanceof ApiClientError ? e.message : "Unable to save this change."); }
    finally { setBusy(false); }
  }
  if (loading || !user) return <PortalLoading />;
  return (
    <DashboardShell user={user} features={features} products={products} signOut={signOut}>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Work set-up</h1>
          <p className="mt-1 text-sm text-[var(--nx-muted)]">Decide who gets each kind of work. When someone reports a bug from a chat, it goes to a developer without anyone choosing.</p>
        </div>
        <button type="button" disabled={adding} onClick={() => setAdding(true)} className="nx-workspace-button nx-workspace-button-primary min-h-11 px-4"><Plus size={16} aria-hidden="true" /> Add kind of work</button>
      </div>
      {err && <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-4 rounded-xl border border-[var(--nx-success-border)] bg-[var(--nx-success-surface)] p-3 text-sm text-[var(--nx-success-text)]">{notice}</p>}
      {!types ? !err && <p role="status" className="text-sm text-[var(--nx-muted)]">Loading…</p> : (
        <div className="nx-surface divide-y divide-[var(--nx-border)]">
          {adding && <Row isNew initial={BLANK} teams={teams} busy={busy} onRemove={() => setAdding(false)} onSave={(form) => void run(() => api.post("/api/v1/crm/work-types", toBody(form)), "Kind of work added.")} />}
          {types.map((row) => (
            <Row key={`${row.id}:${row.name}:${row.teamId}:${row.autoAssign}:${row.dueHours}`} initial={toForm(row)} teams={teams} busy={busy}
              onSave={(form) => void run(() => api.patch(`/api/v1/crm/work-types/${row.id}`, toBody(form)), "Saved.")}
              onRemove={() => { if (window.confirm(`Remove "${row.name}"? Tasks already made stay.`)) void run(() => api.delete(`/api/v1/crm/work-types/${row.id}`), "Removed."); }} />
          ))}
        </div>
      )}
      <p className="mt-4 text-sm text-[var(--nx-muted)]">Create teams such as “Developers” and add people on the <Link href="/settings/teams" className="underline underline-offset-2">Agents page</Link>. To limit who sees deals, open <Link href="/settings/roles" className="underline underline-offset-2">Roles</Link>.</p>
    </DashboardShell>
  );
}
