"use client";

// Custom roles (ADR-073, ADR-087). A role starts from Team lead or Agent and
// can only remove abilities from it, plus privacy rules, number access, a
// reply signature and a session length. Assign roles on Settings → Team.

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import Link from "next/link";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";

type Base = "TEAM_LEAD" | "AGENT";
type ChatScope = "all" | "team" | "assigned";
type CrmScope = "all" | "team" | "own" | "none";
interface Extras { crmScope: CrmScope; numberIds: string[]; signReplies: boolean; sessionHours: number | null }
interface Role extends Extras {
  id: string; name: string; baseRole: Base; permissions: string[]; chatScope: ChatScope;
  maskPhone: boolean; allowExport: boolean; memberCount: number;
}
interface BaseInfo { role: Base; permissions: Array<{ key: string; group: string; label: string }> }
interface WaNumber { id: string; label: string | null; displayPhoneNumber: string | null; isPrimary: boolean }
interface Draft extends Extras { id?: string; name: string; baseRole: Base; permissions: string[]; chatScope: ChatScope; maskPhone: boolean; allowExport: boolean }
const NO_EXTRAS: Extras = { crmScope: "all", numberIds: [], signReplies: false, sessionHours: null };
const SCOPE_LABEL: Record<ChatScope, string> = {
  all: "Sees all chats", team: "Sees their own and their team's chats", assigned: "Sees only chats assigned to them",
};
const CRM_LABEL: Record<CrmScope, string> = {
  all: "Sees all deals", team: "Sees their own and their team's deals", own: "Sees only their own deals", none: "No CRM, tasks only",
};
const numberName = (n: WaNumber) => `${n.label || n.displayPhoneNumber || "WhatsApp number"}${n.isPrimary ? " (main)" : ""}`;

const BASE_LABEL: Record<Base, string> = { TEAM_LEAD: "Team lead", AGENT: "Agent" };
type StarterDraft = Omit<Draft, "permissions" | keyof Extras> & Partial<Extras> & { permissions: string[] | "all" };
const STARTERS: Array<{ label: string; draft: StarterDraft }> = [
  { label: "Agent who can only read chats", draft: { name: "Read-only agent", baseRole: "AGENT", permissions: ["conversation:read", "contact:read"], chatScope: "assigned", maskPhone: false, allowExport: false } },
  { label: "Agent with hidden numbers", draft: { name: "Agent, numbers hidden", baseRole: "AGENT", permissions: "all", chatScope: "assigned", maskPhone: true, allowExport: false } },
  { label: "Team lead without campaigns", draft: { name: "Support lead", baseRole: "TEAM_LEAD", permissions: "all", chatScope: "all", maskPhone: false, allowExport: true } },
  { label: "Team lead for their own team", draft: { name: "Team supervisor", baseRole: "TEAM_LEAD", permissions: "all", chatScope: "team", maskPhone: false, allowExport: true } },
  { label: "Agent who signs replies", draft: { name: "Named agent", baseRole: "AGENT", permissions: "all", chatScope: "assigned", maskPhone: false, allowExport: false, signReplies: true } },
  { label: "Developer: tasks only, no deals", draft: { name: "Developer", baseRole: "AGENT", permissions: ["conversation:read"], chatScope: "assigned", maskPhone: true, allowExport: false, crmScope: "none" } },
];

export default function CustomRolesPage() {
  const { user, features, loading, signOut } = useAuth({ required: true, roles: ["BUSINESS_ADMIN"] });
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [bases, setBases] = useState<BaseInfo[]>([]);
  const [numbers, setNumbers] = useState<WaNumber[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api.get<{ roles: Role[]; bases: BaseInfo[]; numbers?: WaNumber[] }>("/api/v1/custom-roles");
      setRoles(d.roles); setBases(d.bases); setNumbers(d.numbers ?? []);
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

  function startFrom(s: StarterDraft) {
    const all = bases.find((b) => b.role === s.baseRole)?.permissions.map((p) => p.key) ?? [];
    const permissions = s.permissions === "all"
      ? all.filter((k) => !(s.name === "Support lead" && k.startsWith("campaign:")))
      : s.permissions;
    const { id: _id, ...rest } = s as StarterDraft & { id?: string };
    setDraft({ ...NO_EXTRAS, ...rest, permissions }); setErr(null); setNotice(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true); setErr(null); setNotice(null);
    const body = {
      name: draft.name, permissions: draft.permissions, chatScope: draft.chatScope, maskPhone: draft.maskPhone, allowExport: draft.allowExport,
      crmScope: draft.crmScope, numberIds: draft.numberIds, signReplies: draft.signReplies, sessionHours: draft.sessionHours,
    };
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

  if (loading || !user) return <PortalLoading />;
  const toggle = (key: string) => draft && setDraft({ ...draft, permissions: draft.permissions.includes(key) ? draft.permissions.filter((k) => k !== key) : [...draft.permissions, key] });

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <p className="mb-2 text-sm"><Link href="/settings/teams" className="text-slate-600 hover:underline">← Agents &amp; roles</Link></p>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Custom roles</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Start from Team lead or Agent and switch off what this role shouldn&apos;t do. A role can never do more than the one it starts from.
            Give roles to people on the <Link href="/settings/teams" className="font-semibold underline">Agents &amp; roles</Link> page.
          </p>
        </div>
        {!draft && (
          <button type="button" onClick={() => startFrom({ name: "", baseRole: "AGENT", permissions: "all", chatScope: "assigned", maskPhone: false, allowExport: true })}
            className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4">New role</button>
        )}
      </header>
      {err && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</p>}
      {notice && <p role="status" className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

      {draft ? (
        <form onSubmit={save} className="max-w-3xl space-y-4 rounded-xl border border-slate-200 bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-slate-600">Role name
              <input required maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="block text-xs font-semibold text-slate-600">Starts from
              <select value={draft.baseRole} disabled={!!draft.id}
                onChange={(e) => {
                  const b = e.target.value as Base;
                  setDraft({ ...draft, baseRole: b, permissions: bases.find((x) => x.role === b)?.permissions.map((p) => p.key) ?? [], chatScope: b === "AGENT" ? "assigned" : draft.chatScope, crmScope: b === "AGENT" && draft.crmScope !== "none" ? "own" : draft.crmScope });
                }}
                className="nx-workspace-field nx-workspace-select mt-1.5 min-h-10 w-full text-base disabled:opacity-60">
                <option value="AGENT">Agent</option><option value="TEAM_LEAD">Team lead</option>
              </select>
              {draft.id && <span className="mt-1 block font-normal text-slate-500">Fixed after creation. Make a new role to start from the other one.</span>}
            </label>
          </div>

          <fieldset>
            <legend className="text-sm font-semibold text-slate-900">What this role can do</legend>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              {groups.map(([group, perms]) => (
                <div key={group} className="rounded-xl border border-slate-200 p-3">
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
              <select value={draft.chatScope} disabled={draft.baseRole === "AGENT"} onChange={(e) => setDraft({ ...draft, chatScope: e.target.value as ChatScope })}
                className="nx-workspace-field nx-workspace-select mt-1.5 block min-h-10 w-full max-w-md text-base disabled:opacity-60">
                <option value="all">All chats</option>
                <option value="team">Their own and their team&apos;s chats</option>
                <option value="assigned">Only chats assigned to them</option>
              </select>
              {draft.chatScope === "team" && <span className="block text-xs text-slate-500">Team comes from each member&apos;s team on the Team page. Without a team they see only their own chats.</span>}
              {draft.baseRole === "AGENT" && <span className="block text-xs text-slate-500">Agents always see only chats assigned to them.</span>}
            </label>
            <label className="block text-sm text-slate-800">Deals and quotations they can see
              <select value={draft.baseRole === "AGENT" && draft.crmScope !== "none" ? "own" : draft.crmScope} onChange={(e) => setDraft({ ...draft, crmScope: e.target.value as CrmScope })}
                className="nx-workspace-field nx-workspace-select mt-1.5 block min-h-10 w-full max-w-md text-base">
                {draft.baseRole !== "AGENT" && <><option value="all">All deals</option><option value="team">Their own and their team&apos;s deals</option></>}
                <option value="own">Only their own deals</option>
                <option value="none">None: they only get tasks</option>
              </select>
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

          {numbers.length > 0 && (
            <fieldset className="space-y-1.5">
              <legend className="text-sm font-semibold text-slate-900">WhatsApp numbers</legend>
              <p className="text-xs text-slate-500">Leave all unticked to see chats on every number. Tick some to see only chats on those numbers.</p>
              {numbers.map((n) => (
                <label key={n.id} className="flex items-center gap-2 text-sm text-slate-800">
                  <input type="checkbox" checked={draft.numberIds.includes(n.id)}
                    onChange={() => setDraft({ ...draft, numberIds: draft.numberIds.includes(n.id) ? draft.numberIds.filter((x) => x !== n.id) : [...draft.numberIds, n.id] })} />
                  {numberName(n)}
                </label>
              ))}
            </fieldset>
          )}

          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold text-slate-900">Replies and sign-in</legend>
            <label className="flex items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={draft.signReplies} onChange={(e) => setDraft({ ...draft, signReplies: e.target.checked })} />
              Show the member&apos;s name above their Inbox replies
            </label>
            <label className="flex flex-wrap items-center gap-2 text-sm text-slate-800">
              <input type="checkbox" checked={draft.sessionHours !== null} onChange={(e) => setDraft({ ...draft, sessionHours: e.target.checked ? 8 : null })} />
              Sign them out after
              <input type="number" min={1} max={720} step={1} disabled={draft.sessionHours === null} value={draft.sessionHours ?? 8} aria-label="Hours before signing out"
                onChange={(e) => setDraft({ ...draft, sessionHours: Math.min(720, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
                className="w-20 rounded-xl border border-slate-300 px-2 py-1 text-sm disabled:bg-slate-50" />
              hours, then they sign in again
            </label>
          </fieldset>

          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="nx-workspace-button nx-workspace-button-primary min-h-10 rounded-xl px-4">{busy ? "Saving…" : draft.id ? "Save role" : "Create role"}</button>
            <button type="button" onClick={() => setDraft(null)} className="nx-workspace-button min-h-10 rounded-xl px-4">Cancel</button>
          </div>
        </form>
      ) : (
        <>
          {!roles ? <p className="text-sm text-slate-500">Loading…</p> : roles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-5 text-sm text-slate-600">
              <p>No custom roles yet. Start from one of these:</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {STARTERS.map((s) => <button key={s.label} type="button" onClick={() => startFrom(s.draft)} className="nx-workspace-button min-h-10 rounded-xl px-4">{s.label}</button>)}
              </div>
            </div>
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {roles.map((r) => {
                const all = bases.find((b) => b.role === r.baseRole)?.permissions ?? [];
                const removed = all.filter((p) => !r.permissions.includes(p.key));
                return (
                  <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{r.name}</span>
                      <span className="text-xs text-slate-500">{r.memberCount} member{r.memberCount === 1 ? "" : "s"}</span>
                    </p>
                    <p className="text-xs text-slate-500">Starts from {BASE_LABEL[r.baseRole]}</p>
                    <ul className="mt-2 space-y-0.5 text-sm text-slate-700">
                      <li>{removed.length === 0 ? `Everything a ${BASE_LABEL[r.baseRole].toLowerCase()} can do` : `Can't: ${removed.map((p) => labelFor(p.key).toLowerCase()).join(", ")}`}</li>
                      <li>{SCOPE_LABEL[r.chatScope] ?? SCOPE_LABEL.all}</li>
                      <li>{CRM_LABEL[r.baseRole === "AGENT" && r.crmScope !== "none" ? "own" : r.crmScope ?? "all"]}</li>
                      {r.numberIds?.length > 0 && <li>Only chats on {numbers.filter((n) => r.numberIds.includes(n.id)).map(numberName).join(", ") || "removed numbers"}</li>}
                      {r.signReplies && <li>Name shown above replies</li>}
                      {r.sessionHours && <li>Signed out after {r.sessionHours} hours</li>}
                      {r.maskPhone && <li>Phone numbers hidden</li>}
                      {!r.allowExport && <li>No exports</li>}
                    </ul>
                    <div className="mt-3 flex gap-2">
                      <button type="button" onClick={() => { setDraft({ id: r.id, name: r.name, baseRole: r.baseRole, permissions: r.permissions, chatScope: r.chatScope, maskPhone: r.maskPhone, allowExport: r.allowExport, crmScope: r.crmScope ?? "all", numberIds: r.numberIds ?? [], signReplies: r.signReplies ?? false, sessionHours: r.sessionHours ?? null }); setErr(null); setNotice(null); }}
                        className="nx-workspace-button min-h-10 rounded-xl px-4">Edit</button>
                      <button type="button" onClick={() => startFrom({ ...r, name: `${r.name} (copy)` })} className="nx-workspace-button min-h-10 rounded-xl px-4">Copy</button>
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
