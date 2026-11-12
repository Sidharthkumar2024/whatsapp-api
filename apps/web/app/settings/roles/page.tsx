"use client";

// Custom roles (ADR-073). A role starts from Team lead or Agent and can only
// remove abilities from it, plus privacy rules. Assign roles on Settings → Team.

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

type Base = "TEAM_LEAD" | "AGENT";
interface Role {
  id: string; name: string; baseRole: Base; permissions: string[]; chatScope: "all" | "assigned";
  maskPhone: boolean; allowExport: boolean; memberCount: number;
}
interface BaseInfo { role: Base; permissions: Array<{ key: string; group: string; label: string }> }
interface Draft { id?: string; name: string; baseRole: Base; permissions: string[]; chatScope: "all" | "assigned"; maskPhone: boolean; allowExport: boolean }

const BASE_LABEL: Record<Base, string> = { TEAM_LEAD: "Team lead", AGENT: "Agent" };
const STARTERS: Array<{ label: string; draft: Omit<Draft, "permissions"> & { permissions: string[] | "all" } }> = [
  { label: "Agent who can only read chats", draft: { name: "Read-only agent", baseRole: "AGENT", permissions: ["conversation:read", "contact:read"], chatScope: "assigned", maskPhone: false, allowExport: false } },
  { label: "Agent with hidden numbers", draft: { name: "Agent, numbers hidden", baseRole: "AGENT", permissions: "all", chatScope: "assigned", maskPhone: true, allowExport: false } },
  { label: "Team lead without campaigns", draft: { name: "Support lead", baseRole: "TEAM_LEAD", permissions: "all", chatScope: "all", maskPhone: false, allowExport: true } },
];

export default function CustomRolesPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [bases, setBases] = useState<BaseInfo[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api.get<{ roles: Role[]; bases: BaseInfo[] }>("/api/v1/custom-roles");
      setRoles(d.roles); setBases(d.bases);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load roles.");
    }
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  const base = useMemo(() => bases.find((b) => b.role === draft?.baseRole), [bases, draft?.baseRole]);
  const groups = useMemo(() => {
    const out = new Map<string, BaseInfo["permissions"]>();
    for (const p of base?.permissions ?? []) out.set(p.group, [...(out.get(p.group) ?? []), p]);
    return [...out.entries()];
  }, [base]);
  const labelFor = (key: string) => bases.flatMap((b) => b.permissions).find((p) => p.key === key)?.label ?? key;

  function startFrom(s: (typeof STARTERS)[number]["draft"]) {
    const all = bases.find((b) => b.role === s.baseRole)?.permissions.map((p) => p.key) ?? [];
    const permissions = s.permissions === "all"
      ? all.filter((k) => !(s.name === "Support lead" && k.startsWith("campaign:")))
      : s.permissions;
    setDraft({ ...s, permissions }); setErr(null); setNotice(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true); setErr(null); setNotice(null);
    const body = { name: draft.name, permissions: draft.permissions, chatScope: draft.chatScope, maskPhone: draft.maskPhone, allowExport: draft.allowExport };
    try {
      if (draft.id) await api.put(`/api/v1/custom-roles/${draft.id}`, body);
      else await api.post("/api/v1/custom-roles", { ...body, baseRole: draft.baseRole });
      setNotice(draft.id ? "Role saved. Members with this role get the change on their next action." : "Role created. Give it to members on the Team page.");
      setDraft(null);
      await load();
    } catch (e2) {
      setErr(e2 instanceof ApiClientError ? e2.message : "Unable to save the role.");
    } finally { setBusy(false); }
  }

  async function remove(r: Role) {
    if (!window.confirm(`Delete the role "${r.name}"?`)) return;
    setBusy(true); setErr(null); setNotice(null);
    try {
      await api.delete(`/api/v1/custom-roles/${r.id}`);
      setNotice("Role deleted.");
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the role.");
    } finally { setBusy(false); }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  const toggle = (key: string) => draft && setDraft({ ...draft, permissions: draft.permissions.includes(key) ? draft.permissions.filter((k) => k !== key) : [...draft.permissions, key] });

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <p className="mb-2 text-sm"><Link href="/settings/teams" className="text-slate-600 hover:underline">← Team</Link></p>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Custom roles</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Start from Team lead or Agent and switch off what this role shouldn&apos;t do. A role can never do more than the one it starts from.
            Give roles to people on the <Link href="/settings/teams" className="font-semibold underline">Team</Link> page.
          </p>
        </div>
        {!draft && (
          <button type="button" onClick={() => startFrom({ name: "", baseRole: "AGENT", permissions: "all", chatScope: "assigned", maskPhone: false, allowExport: true })}
            className="rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white">New role</button>
        )}
      </header>
      {err && <p role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {draft ? (
        <form onSubmit={save} className="max-w-3xl space-y-4 rounded-lg border border-slate-200 bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-600">Role name
              <input required maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="block text-xs font-semibold text-slate-600">Starts from
              <select value={draft.baseRole} disabled={!!draft.id}
                onChange={(e) => {
                  const b = e.target.value as Base;
                  setDraft({ ...draft, baseRole: b, permissions: bases.find((x) => x.role === b)?.permissions.map((p) => p.key) ?? [], chatScope: b === "AGENT" ? "assigned" : draft.chatScope });
                }}
                className="mt-1 w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm disabled:bg-slate-50">
                <option value="AGENT">Agent</option><option value="TEAM_LEAD">Team lead</option>
              </select>
              {draft.id && <span className="mt-1 block font-normal text-slate-500">Fixed after creation. Make a new role to start from the other one.</span>}
            </label>
          </div>

          <fieldset>
            <legend className="text-sm font-semibold text-slate-900">What this role can do</legend>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              {groups.map(([group, perms]) => (
                <div key={group} className="rounded-md border border-slate-200 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{group}</p>
                  {perms.map((p) => (
                    <label key={p.key} className="mt-1.5 flex items-center gap-2 text-sm text-slate-800">
                      <input type="checkbox" checked={draft.permissions.includes(p.key)} onChange={() => toggle(p.key)} /> {p.label}
                    </label>
                  ))}
                </div>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-900">Privacy</legend>
            <label className="block text-sm text-slate-800">Chats they can see
              <select value={draft.chatScope} disabled={draft.baseRole === "AGENT"} onChange={(e) => setDraft({ ...draft, chatScope: e.target.value === "assigned" ? "assigned" : "all" })}
                className="ml-2 rounded-md border border-slate-300 px-2 py-1 text-sm disabled:bg-slate-50">
                <option value="all">All chats</option><option value="assigned">Only chats assigned to them</option>
              </select>
              {draft.baseRole === "AGENT" && <span className="block text-xs text-slate-500">Agents always see only chats assigned to them.</span>}
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={draft.maskPhone} onChange={(e) => setDraft({ ...draft, maskPhone: e.target.checked, allowExport: e.target.checked ? false : draft.allowExport })} />
              Hide customer phone numbers (shows only the last 4 digits)
            </label>
            <label className="flex items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={draft.allowExport} disabled={draft.maskPhone} onChange={(e) => setDraft({ ...draft, allowExport: e.target.checked })} />
              Can download exports (contacts, reports, campaign results)
            </label>
            {draft.maskPhone && <p className="text-xs text-slate-500">Exports are always off when phone numbers are hidden.</p>}
          </fieldset>

          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : draft.id ? "Save role" : "Create role"}</button>
            <button type="button" onClick={() => setDraft(null)} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          </div>
        </form>
      ) : (
        <>
          {!roles ? <p className="text-sm text-slate-500">Loading…</p> : roles.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 p-5 text-sm text-slate-600">
              <p>No custom roles yet. Start from one of these:</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {STARTERS.map((s) => <button key={s.label} type="button" onClick={() => startFrom(s.draft)} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">{s.label}</button>)}
              </div>
            </div>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {roles.map((r) => {
                const all = bases.find((b) => b.role === r.baseRole)?.permissions ?? [];
                const removed = all.filter((p) => !r.permissions.includes(p.key));
                return (
                  <li key={r.id} className="rounded-lg border border-slate-200 bg-white p-4">
                    <p className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{r.name}</span>
                      <span className="text-xs text-slate-500">{r.memberCount} member{r.memberCount === 1 ? "" : "s"}</span>
                    </p>
                    <p className="text-xs text-slate-500">Starts from {BASE_LABEL[r.baseRole]}</p>
                    <ul className="mt-2 space-y-0.5 text-sm text-slate-700">
                      <li>{removed.length === 0 ? `Everything a ${BASE_LABEL[r.baseRole].toLowerCase()} can do` : `Can't: ${removed.map((p) => labelFor(p.key).toLowerCase()).join(", ")}`}</li>
                      <li>{r.chatScope === "assigned" ? "Sees only chats assigned to them" : "Sees all chats"}</li>
                      {r.maskPhone && <li>Phone numbers hidden</li>}
                      {!r.allowExport && <li>No exports</li>}
                    </ul>
                    <div className="mt-3 flex gap-2">
                      <button type="button" onClick={() => { setDraft({ id: r.id, name: r.name, baseRole: r.baseRole, permissions: r.permissions, chatScope: r.chatScope, maskPhone: r.maskPhone, allowExport: r.allowExport }); setErr(null); setNotice(null); }}
                        className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Edit</button>
                      <button type="button" onClick={() => startFrom({ ...r, name: `${r.name} (copy)` })} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">Copy</button>
                      <button type="button" disabled={busy || r.memberCount > 0} title={r.memberCount > 0 ? "Give its members another role first" : undefined} onClick={() => void remove(r)}
                        className="rounded-md border border-red-200 px-3 py-1.5 text-sm text-red-700 disabled:opacity-40">Delete</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </DashboardShell>
  );
}
