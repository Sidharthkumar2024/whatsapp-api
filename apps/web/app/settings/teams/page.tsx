"use client";

// Settings → Teams. Organise agents into groups; assign conversations to a
// team. Create / edit / delete teams and manage their members.

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface Team {
  id: string;
  name: string;
  description: string | null;
  allowAutoAssign: boolean;
  agentCount: number;
}

interface Member {
  id: string;
  name: string;
  email: string;
  role: string;
}

const EMPTY = { name: "", description: "", allowAutoAssign: true };

export default function TeamsSettingsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [teams, setTeams] = useState<Team[]>([]);
  const [agents, setAgents] = useState<Member[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [managing, setManaging] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  async function refresh() {
    try {
      setErr(null);
      const [t, a] = await Promise.all([
        api.get<Team[]>("/api/v1/teams"),
        api.get<Member[]>("/api/v1/teams/assignable-agents"),
      ]);
      setTeams(t);
      setAgents(a);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load teams.");
    }
  }

  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function reset() {
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY);
  }

  function startEdit(t: Team) {
    setEditingId(t.id);
    setForm({ name: t.name, description: t.description ?? "", allowAutoAssign: t.allowAutoAssign });
    setShowForm(true);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const payload = {
        name: form.name,
        description: form.description || undefined,
        allowAutoAssign: form.allowAutoAssign,
      };
      if (editingId) await api.patch(`/api/v1/teams/${editingId}`, payload);
      else await api.post("/api/v1/teams", payload);
      reset();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the team.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this team? Conversations stay, but lose this team assignment.")) return;
    try {
      await api.delete(`/api/v1/teams/${id}`);
      if (managing === id) setManaging(null);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the team.");
    }
  }

  async function openManage(id: string) {
    setManaging(id);
    setErr(null);
    try {
      const detail = await api.get<{ members: Member[] }>(`/api/v1/teams/${id}`);
      setSelected(new Set(detail.members.map((m) => m.id)));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load team members.");
    }
  }

  async function saveMembers(id: string) {
    setBusy(true);
    setErr(null);
    try {
      await api.put(`/api/v1/teams/${id}/agents`, { agentIds: [...selected] });
      setManaging(null);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update members.");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Teams</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Teams let you organise agents into groups based on their responsibilities. An agent can
            belong to multiple teams, and you can assign conversations to specific teams.
          </p>
        </div>
        <button
          onClick={() => (showForm ? reset() : setShowForm(true))}
          className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          {showForm ? "Cancel" : "Create new team"}
        </button>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}

      {showForm && (
        <form onSubmit={submit} className="mb-6 max-w-xl space-y-4 rounded-lg border border-slate-200 bg-white p-5">
          <div>
            <label className="block text-sm font-medium text-slate-700">Team name</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Example: Sales, Customer Support"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Team description</label>
            <input
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Short description about this team."
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.allowAutoAssign}
              onChange={(e) => setForm((f) => ({ ...f, allowAutoAssign: e.target.checked }))}
            />
            Allow auto assign for this team.
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {busy ? "Saving…" : editingId ? "Update team" : "Create team"}
          </button>
        </form>
      )}

      {teams.length === 0 && !showForm ? (
        <p className="py-16 text-center text-sm text-slate-500">
          There are no teams created on this account.
        </p>
      ) : (
        <div className="space-y-3">
          {teams.map((t) => (
            <div key={t.id} className="rounded-lg border border-slate-200 bg-white">
              <div className="flex items-center justify-between px-5 py-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-900">{t.name}</span>
                    {t.allowAutoAssign && (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                        Auto-assign
                      </span>
                    )}
                  </div>
                  {t.description && <div className="text-sm text-slate-500">{t.description}</div>}
                  <div className="mt-0.5 text-xs text-slate-400">
                    {t.agentCount} {t.agentCount === 1 ? "agent" : "agents"}
                  </div>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <button onClick={() => openManage(t.id)} className="text-emerald-700 hover:underline">
                    Manage agents
                  </button>
                  <button onClick={() => startEdit(t)} className="text-slate-700 hover:underline">
                    Edit
                  </button>
                  <button onClick={() => remove(t.id)} className="text-red-600 hover:underline">
                    Delete
                  </button>
                </div>
              </div>

              {managing === t.id && (
                <div className="border-t border-slate-100 px-5 py-4">
                  <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                    Team members
                  </p>
                  {agents.length === 0 ? (
                    <p className="text-sm text-slate-500">No agents available to add.</p>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {agents.map((a) => (
                        <label key={a.id} className="flex items-center gap-2 text-sm text-slate-700">
                          <input
                            type="checkbox"
                            checked={selected.has(a.id)}
                            onChange={(e) =>
                              setSelected((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(a.id);
                                else next.delete(a.id);
                                return next;
                              })
                            }
                          />
                          <span>
                            {a.name} <span className="text-slate-400">· {a.email}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 flex gap-2">
                    <button
                      onClick={() => saveMembers(t.id)}
                      disabled={busy}
                      className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      {busy ? "Saving…" : "Save members"}
                    </button>
                    <button
                      onClick={() => setManaging(null)}
                      className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
                    >
                      Close
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </DashboardShell>
  );
}
