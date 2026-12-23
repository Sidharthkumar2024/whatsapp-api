"use client";

// Contacts → Groups. Static, named collections of contacts for targeting.

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";
import { contactDisplayName, contactIdentityLabel } from "../../src/lib/contactIdentity";
import { modalProps } from "../../src/lib/modalProps";

interface Group {
  id: string;
  name: string;
  description: string | null;
  color: string;
  memberCount: number;
}
interface Member {
  contactId: string;
  name: string;
  phoneNumber: string;
  channel?: string;
}
interface Contact {
  id: string;
  name: string;
  phoneNumber: string;
  channel?: string;
}

const COLORS = ["#64748b", "#ef4444", "#f59e0b", "#10b981", "#3b82f6", "#8b5cf6", "#ec4899"];
const EMPTY = { name: "", description: "", color: "#64748b" };

export default function ContactGroupsPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [items, setItems] = useState<Group[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  // member management
  const [manage, setManage] = useState<Group | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [contactResults, setContactResults] = useState<{ key: string; contacts: Contact[]; error?: string } | null>(null);
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [searchAttempt, setSearchAttempt] = useState(0);
  const groupId = manage?.id;
  const searchTerm = search.trim();
  const searchKey = `${user?.tenantId ?? ""}:${user?.id ?? ""}:${groupId ?? ""}:${searchAttempt}:${searchTerm}`;

  useEffect(() => {
    if (!groupId || !user?.id) return;
    const request = new AbortController();
    void api.get<Member[]>(`/api/v1/contact-groups/${groupId}/members`, { signal: request.signal })
      .then(items => { if (!request.signal.aborted) setMembers(items); })
      .catch(error => {
        if (!request.signal.aborted) setErr(error instanceof ApiClientError ? error.message : "Unable to load members.");
      });
    return () => request.abort();
  }, [groupId, user?.id, user?.tenantId]);

  useEffect(() => {
    if (!groupId || !user?.tenantId) return;
    const request = new AbortController();
    const params = new URLSearchParams({ limit: "100" });
    if (searchTerm) params.set("search", searchTerm);
    const timer = window.setTimeout(() => {
      void api.get<Contact[]>(`/api/v1/contacts?${params}`, { signal: request.signal })
        .then(contacts => {
          if (!request.signal.aborted) setContactResults({ key: searchKey, contacts });
        })
        .catch(error => {
          if (!request.signal.aborted) setContactResults({ key: searchKey, contacts: [], error: error instanceof ApiClientError ? error.message : "Unable to search contacts." });
        });
    }, searchTerm ? 250 : 0);
    return () => { window.clearTimeout(timer); request.abort(); };
  }, [groupId, user?.tenantId, searchKey, searchTerm]);

  async function refresh() {
    try {
      setErr(null);
      setItems(await api.get<Group[]>("/api/v1/contact-groups"));
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load groups.");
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
  function startEdit(g: Group) {
    setEditingId(g.id);
    setForm({ name: g.name, description: g.description ?? "", color: g.color });
    setShowForm(true);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const payload = { name: form.name, description: form.description || undefined, color: form.color };
      if (editingId) await api.patch(`/api/v1/contact-groups/${editingId}`, payload);
      else await api.post("/api/v1/contact-groups", payload);
      reset();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the group.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this group? Contacts are not deleted.")) return;
    try {
      await api.delete(`/api/v1/contact-groups/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the group.");
    }
  }

  function openManage(g: Group) {
    setManage(g);
    setMembers([]);
    setPick(new Set());
    setSearch("");
    setContactResults(null);
  }

  async function addPicked() {
    if (!manage || pick.size === 0) return;
    try {
      await api.post(`/api/v1/contact-groups/${manage.id}/members`, { contactIds: [...pick] });
      const mem = await api.get<Member[]>(`/api/v1/contact-groups/${manage.id}/members`);
      setMembers(mem);
      setPick(new Set());
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to add members.");
    }
  }

  async function removeMember(contactId: string) {
    if (!manage) return;
    try {
      await api.delete(`/api/v1/contact-groups/${manage.id}/members/${contactId}`);
      setMembers((m) => m.filter((x) => x.contactId !== contactId));
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to remove member.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  const memberIds = new Set(members.map((m) => m.contactId));
  const currentResults = contactResults?.key === searchKey ? contactResults : null;
  const pickable = currentResults?.contacts.filter(c => !memberIds.has(c.id)) ?? [];

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Contact Groups</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Organize contacts into static groups for targeting and broadcasts.
          </p>
        </div>
        <button
          onClick={() => (showForm ? reset() : setShowForm(true))}
          className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
        >
          {showForm ? "Cancel" : "New group"}
        </button>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {showForm && (
        <form onSubmit={submit} className="mb-6 grid max-w-2xl gap-3 rounded-lg border border-slate-200 bg-white p-5">
          <div>
            <label className="block text-sm font-medium text-slate-700">Name</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="e.g. VIP customers, Newsletter"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Description</label>
            <input
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Optional"
              className="mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Color</label>
            <div className="mt-1 flex gap-2">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, color: c }))}
                  className={`h-7 w-7 rounded-full ${form.color === c ? "ring-2 ring-offset-2 ring-slate-900" : ""}`}
                  style={{ backgroundColor: c }}
                  aria-label={c}
                />
              ))}
            </div>
          </div>
          <div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {busy ? "Saving…" : editingId ? "Update" : "Create"}
            </button>
          </div>
        </form>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((g) => (
          <div key={g.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-2">
              <span className="h-3 w-3 rounded-full" style={{ backgroundColor: g.color }} />
              <h3 className="font-medium text-slate-900">{g.name}</h3>
            </div>
            {g.description && <p className="mt-1 text-xs text-slate-500">{g.description}</p>}
            <p className="mt-2 text-sm text-slate-600">{g.memberCount} members</p>
            <div className="mt-3 flex items-center gap-3 text-xs">
              <button onClick={() => openManage(g)} className="text-emerald-700 hover:underline">
                Members
              </button>
              <button onClick={() => startEdit(g)} className="text-slate-700 hover:underline">
                Edit
              </button>
              <button onClick={() => remove(g.id)} className="text-red-600 hover:underline">
                Delete
              </button>
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="col-span-full rounded-lg border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
            No groups yet. Create one to bundle contacts for targeted broadcasts.
          </div>
        )}
      </div>

      {manage && (
        <div {...modalProps(`Members of ${manage.name}`, () => setManage(null))} className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => setManage(null)}>
          <div className="max-h-[85vh] w-full max-w-lg overflow-auto rounded-lg bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold text-slate-900">Members — {manage.name}</h2>
              <button onClick={() => setManage(null)} className="text-sm text-slate-500 hover:underline">
                Close
              </button>
            </div>

            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Current ({members.length})
            </h3>
            <div className="mb-4 max-h-40 divide-y divide-slate-100 overflow-auto rounded-md border border-slate-200">
              {members.map((m) => (
                <div key={m.contactId} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span>
                    {contactDisplayName(m)} <span className="text-[var(--nx-muted)]">{contactIdentityLabel(m)}</span>
                  </span>
                  <button onClick={() => removeMember(m.contactId)} className="text-xs text-red-600 hover:underline">
                    Remove
                  </button>
                </div>
              ))}
              {members.length === 0 && <p className="px-3 py-2 text-sm text-slate-400">No members yet.</p>}
            </div>

            <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Add contacts</h3>
            <input
              type="search"
              aria-label="Search contacts to add"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              maxLength={80}
              placeholder="Search contacts…"
              className="mb-2 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="max-h-48 divide-y divide-slate-100 overflow-auto rounded-md border border-slate-200">
              {pickable.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={pick.has(c.id)}
                    onChange={(e) =>
                      setPick((p) => {
                        const n = new Set(p);
                        if (e.target.checked) n.add(c.id);
                        else n.delete(c.id);
                        return n;
                      })
                    }
                  />
                  {contactDisplayName(c)} <span className="text-[var(--nx-muted)]">{contactIdentityLabel(c)}</span>
                </label>
              ))}
              {!currentResults && <p role="status" className="px-3 py-2 text-sm text-[var(--nx-muted)]">Searching contacts…</p>}
              {currentResults?.error && <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm"><p role="alert">{currentResults.error}</p><button type="button" className="nx-workspace-button min-h-9" onClick={() => setSearchAttempt(value => value + 1)}>Retry search</button></div>}
              {currentResults && !currentResults.error && pickable.length === 0 && <p className="px-3 py-2 text-sm text-[var(--nx-muted)]">No matching contacts.</p>}
            </div>
            <button
              onClick={addPicked}
              disabled={pick.size === 0}
              className="mt-3 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              Add {pick.size > 0 ? `${pick.size} ` : ""}selected
            </button>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
