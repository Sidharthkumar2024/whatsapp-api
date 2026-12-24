"use client";

// Super Admin → Announcements: a message inside the portals, now or at a set time.

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { PortalLoading } from "../../src/components/PortalLoading";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";
import { canEditPlatformOperations } from "../../src/lib/platformNavigation";

interface Announcement { id: string; title: string; body: string; audience: string; tone: string; startsAt: string; endsAt: string | null }
const AUDIENCES = [["DIRECT_CUSTOMERS", "Our own customers"], ["PARTNERS", "Partners"], ["EVERYONE", "Everyone, including partners’ customers"]] as const;
const EMPTY = { title: "", body: "", audience: "DIRECT_CUSTOMERS", tone: "INFO", startsAt: "", endsAt: "" };
const input = "nx-workspace-field block min-h-10 w-full rounded-xl px-3 text-sm";
/** datetime-local works in the browser's own time zone. */
const toLocal = (iso: string | null) => iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : "";
const toIso = (local: string) => local ? new Date(local).toISOString() : null;
const show = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const stateOf = (row: Announcement) => row.endsAt && Date.parse(row.endsAt) <= Date.now() ? "Ended" : Date.parse(row.startsAt) > Date.now() ? "Scheduled" : "Showing now";
const messageOf = (e: unknown) => e instanceof ApiClientError ? e.message : "Something went wrong. Try again.";

export default function AnnouncementsPage() {
  const { user, loading, signOut } = useAuth({ required: true, roles: ["SUPER_ADMIN"] });
  const [rows, setRows] = useState<Announcement[] | null>(null);
  const [draft, setDraft] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try { setRows(await api.get<Announcement[]>("/api/v1/admin/announcements")); } catch (e) { setError(messageOf(e)); }
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);

  if (loading || !user) return <PortalLoading />;
  const canWrite = canEditPlatformOperations(user.platformRole);
  const set = (values: Partial<typeof EMPTY>) => setDraft((current) => ({ ...current, ...values }));

  async function run(action: () => Promise<unknown>, done: string) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await action();
      setDraft(EMPTY); setEditing(null); setNotice(done);
      await load();
    } catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const body = { ...draft, startsAt: toIso(draft.startsAt), endsAt: toIso(draft.endsAt) };
    const later = body.startsAt && Date.parse(body.startsAt) > Date.now();
    void run(() => editing ? api.put(`/api/v1/admin/announcements/${editing}`, body) : api.post("/api/v1/admin/announcements", body), editing ? "Announcement updated." : later ? "Announcement scheduled." : "Announcement is showing now.");
  }

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6"><h1 className="text-2xl font-semibold tracking-tight text-[var(--nx-text)]">Announcements</h1><p className="mt-1 max-w-2xl text-sm text-[var(--nx-muted)]">Tell customers or partners about new features and planned maintenance, at the top of their portal.</p></header>
      {error && <p role="alert" className="mb-4 rounded-xl border border-[var(--nx-danger-border)] bg-[var(--nx-danger-surface)] p-3 text-sm text-[var(--nx-danger-text)]">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-xl border border-[var(--nx-control-selected-border)] bg-[var(--nx-live-soft)] p-3 text-sm text-[var(--nx-text)]">{notice}</p>}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <form onSubmit={save} className="nx-surface p-5">
          <fieldset disabled={busy || !canWrite} className="min-w-0 space-y-4">
            <h2 className="text-lg font-semibold text-[var(--nx-text)]">{editing ? "Edit announcement" : "New announcement"}</h2>
            {!canWrite && <p className="text-sm text-[var(--nx-muted)]">Your role can read announcements. Changes need Owner or Operations access.</p>}
            <label className="block text-sm font-medium">Title<input required minLength={3} maxLength={120} value={draft.title} onChange={(event) => set({ title: event.target.value })} className={`${input} mt-1.5`} /></label>
            <label className="block text-sm font-medium">Message<textarea required minLength={3} maxLength={600} rows={4} value={draft.body} onChange={(event) => set({ body: event.target.value })} className={`${input} mt-1.5 py-2`} /></label>
            <label className="block text-sm font-medium">Who sees it<select value={draft.audience} onChange={(event) => set({ audience: event.target.value })} className={`${input} mt-1.5`}>{AUDIENCES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            {draft.audience === "EVERYONE" && <p className="text-xs text-[var(--nx-muted)]">Partners’ customers know the partner’s brand, so do not name our company here.</p>}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.tone === "IMPORTANT"} onChange={(event) => set({ tone: event.target.checked ? "IMPORTANT" : "INFO" })} className="size-4 accent-[#126641]" />Mark as important</label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium">Show from<input type="datetime-local" value={draft.startsAt} onChange={(event) => set({ startsAt: event.target.value })} className={`${input} mt-1.5`} /><span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">Empty means now</span></label>
              <label className="block text-sm font-medium">Until<input type="datetime-local" value={draft.endsAt} onChange={(event) => set({ endsAt: event.target.value })} className={`${input} mt-1.5`} /><span className="mt-1 block text-xs font-normal text-[var(--nx-muted)]">Empty means until deleted</span></label>
            </div>
            <div className="flex flex-wrap gap-2"><button className="nx-workspace-button nx-workspace-button-primary min-h-10 px-4">{busy ? "Saving…" : editing ? "Save changes" : draft.startsAt ? "Schedule" : "Publish now"}</button>{editing && <button type="button" onClick={() => { setEditing(null); setDraft(EMPTY); }} className="nx-workspace-button min-h-10 px-4">Cancel</button>}</div>
          </fieldset>
        </form>
        <section aria-label="All announcements" className="nx-surface divide-y divide-[var(--nx-border)]">
          {!rows && !error && <p role="status" className="p-6 text-sm text-[var(--nx-muted)]">Loading announcements…</p>}
          {rows?.length === 0 && <p className="p-10 text-center text-sm text-[var(--nx-muted)]">Nothing announced yet.</p>}
          {rows?.map((row) => (
            <article key={row.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3"><h3 className="font-semibold text-[var(--nx-text)]">{row.title}</h3><span className={`rounded-md px-2 py-0.5 text-xs font-medium ${stateOf(row) === "Showing now" ? "bg-[var(--nx-live-soft)] text-[var(--ag-green-strong)]" : "bg-[var(--nx-surface-raised)] text-[var(--nx-muted)]"}`}>{stateOf(row)}</span></div>
              <p className="mt-1 whitespace-pre-line text-sm text-[var(--nx-text)]">{row.body}</p>
              <p className="mt-2 text-xs text-[var(--nx-muted)]">{AUDIENCES.find(([value]) => value === row.audience)?.[1]} · {show(row.startsAt)}{row.endsAt ? ` to ${show(row.endsAt)}` : ""}</p>
              {canWrite && <div className="mt-3 flex gap-2"><button type="button" disabled={busy} onClick={() => { setEditing(row.id); setDraft({ title: row.title, body: row.body, audience: row.audience, tone: row.tone, startsAt: toLocal(row.startsAt), endsAt: toLocal(row.endsAt) }); window.scrollTo({ top: 0 }); }} className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs" aria-label={`Edit ${row.title}`}>Edit</button><button type="button" disabled={busy} onClick={() => { if (window.confirm(`Delete “${row.title}”? People will stop seeing it.`)) void run(() => api.delete(`/api/v1/admin/announcements/${row.id}`), "Announcement deleted."); }} className="nx-workspace-button min-h-8 rounded-lg px-3 text-xs" aria-label={`Delete ${row.title}`}>Delete</button></div>}
            </article>
          ))}
        </section>
      </div>
    </DashboardShell>
  );
}
