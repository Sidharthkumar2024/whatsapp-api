"use client";

// SuperAdmin — Platform Staff. Invite / suspend / reactivate / re-invite other
// platform administrators (users with no tenant). Backed by
// GET/POST/PATCH /api/v1/platform-staff. Platform admins are SUPER_ADMIN
// accounts; a suspended admin loses access on their next request.

import { FormEvent, useCallback, useEffect, useState } from "react";
import { DashboardShell } from "../../src/components/DashboardShell";
import { useAuth } from "../../src/hooks/useAuth";
import { api, ApiClientError } from "../../src/lib/api";

type PlatformRole =
  | "OWNER"
  | "OPERATIONS"
  | "FINANCE"
  | "SUPPORT"
  | "AUDITOR";

const PLATFORM_ROLES: Array<{
  value: PlatformRole;
  label: string;
  description: string;
}> = [
  { value: "OWNER", label: "Owner", description: "All platform operations and staff governance" },
  { value: "OPERATIONS", label: "Operations", description: "Tenants, providers, domains and support operations" },
  { value: "FINANCE", label: "Finance", description: "Payments, wallets, rates and reconciliation" },
  { value: "SUPPORT", label: "Support", description: "Tickets, reviews, migrations and support access" },
  { value: "AUDITOR", label: "Auditor", description: "Read-only control-plane access" },
];

interface PlatformStaff {
  id: string;
  email: string;
  name: string;
  status: string;
  platformRole: PlatformRole;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

interface PlatformStaffRoster {
  staff: PlatformStaff[];
  activeCount: number;
  activeOwnerCount: number;
  seatPolicy: {
    maxSeats: number;
    occupiedSeats: number;
    availableSeats: number;
  };
}

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

const STATUS_STYLE: Record<string, string> = {
  ACTIVE: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  PENDING_EMAIL_VERIFICATION: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  SUSPENDED: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
};

export default function PlatformStaffPage() {
  const { user, features, loading, signOut } = useAuth({ roles: ["SUPER_ADMIN"] });
  const [roster, setRoster] = useState<PlatformStaffRoster | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [inviteRole, setInviteRole] = useState<PlatformRole>("SUPPORT");
  const [maxSeats, setMaxSeats] = useState("10");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [staffSearch, setStaffSearch] = useState("");
  const [staffStatus, setStaffStatus] = useState("ALL");
  const [staffRole, setStaffRole] = useState("ALL");

  const load = useCallback(async () => {
    try {
      const next = await api.get<PlatformStaffRoster>("/api/v1/platform-staff");
      setRoster(next);
      setMaxSeats(String(next.seatPolicy.maxSeats));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Failed to load platform staff.");
    }
  }, []);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  const invite = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!email.trim() || !name.trim() || busy) return;
      setBusy("invite");
      setError(null);
      setNotice(null);
      try {
        const created = await api.post<PlatformStaff & { invitationSent: boolean }>(
          "/api/v1/platform-staff/invite",
          { email: email.trim(), name: name.trim(), platformRole: inviteRole },
        );
        setEmail("");
        setName("");
        setNotice(
          created.invitationSent
            ? `Invitation sent to ${created.email}.`
            : `${created.email} created, but the invite email failed — use “Resend”.`,
        );
        await load();
      } catch (e) {
        setError(e instanceof ApiClientError ? e.message : "Failed to invite.");
      } finally {
        setBusy(null);
      }
    },
    [email, name, inviteRole, busy, load],
  );

  const updateSeatPolicy = useCallback(async () => {
    const parsed = Number(maxSeats);
    if (!Number.isInteger(parsed) || parsed < 1 || busy) return;
    setBusy("policy");
    setError(null);
    setNotice(null);
    try {
      await api.patch("/api/v1/platform-staff/policy", { maxSeats: parsed });
      setNotice(`Platform seat limit updated to ${parsed}.`);
      await load();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Failed to update seat policy.");
    } finally {
      setBusy(null);
    }
  }, [maxSeats, busy, load]);

  const setStatus = useCallback(
    async (s: PlatformStaff, status: "ACTIVE" | "SUSPENDED") => {
      setBusy(s.id);
      setError(null);
      setNotice(null);
      try {
        await api.patch(`/api/v1/platform-staff/${s.id}`, { status });
        await load();
      } catch (e) {
        setError(e instanceof ApiClientError ? e.message : "Failed to update.");
      } finally {
        setBusy(null);
      }
    },
    [load],
  );

  const setRole = useCallback(
    async (s: PlatformStaff, platformRole: PlatformRole) => {
      setBusy(s.id);
      setError(null);
      setNotice(null);
      try {
        await api.patch(`/api/v1/platform-staff/${s.id}`, { platformRole });
        setNotice(`${s.name} is now ${platformRole.toLowerCase()}.`);
        await load();
      } catch (e) {
        setError(e instanceof ApiClientError ? e.message : "Failed to update role.");
      } finally {
        setBusy(null);
      }
    },
    [load],
  );

  const resend = useCallback(
    async (s: PlatformStaff) => {
      setBusy(s.id);
      setError(null);
      setNotice(null);
      try {
        await api.post(`/api/v1/platform-staff/${s.id}/resend-invite`);
        setNotice(`Invitation re-sent to ${s.email}.`);
      } catch (e) {
        setError(e instanceof ApiClientError ? e.message : "Failed to resend invite.");
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  if (loading || !user) return null;

  const effectiveRole = user.platformRole ?? "OWNER";
  const canManage = effectiveRole === "OWNER";
  const filteredStaff = roster?.staff.filter(staff => (staffRole === "ALL" || staff.platformRole === staffRole) && (staffStatus === "ALL" || staff.status === staffStatus) && `${staff.name} ${staff.email}`.toLowerCase().includes(staffSearch.trim().toLowerCase())) ?? [];

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
        <header>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Platform staff
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Govern least-privilege platform operators. Every mutation is
            category-scoped and audited; unclassified sensitive actions remain
            owner-only.
            {roster && (
              <span className="ml-1 font-medium text-slate-700 dark:text-slate-300">
                {roster.activeCount} active · {roster.activeOwnerCount} owner
                {roster.activeOwnerCount === 1 ? "" : "s"}.
              </span>
            )}
          </p>
        </header>

        {roster && (
          <section className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Governed seat policy
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Active and pending operators consume a seat. Suspended operators do not.
                {" "}{roster.seatPolicy.occupiedSeats} occupied · {roster.seatPolicy.availableSeats} available.
              </p>
            </div>
            <div className="flex items-end gap-2">
              <label className="text-xs text-slate-500 dark:text-slate-400">
                Maximum seats
                <input
                  type="number"
                  min={Math.max(1, roster.seatPolicy.occupiedSeats)}
                  max={250}
                  value={maxSeats}
                  onChange={(event) => setMaxSeats(event.target.value)}
                  disabled={!canManage || busy === "policy"}
                  className="mt-1 block w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-800"
                />
              </label>
              {canManage && (
                <button
                  type="button"
                  onClick={() => void updateSeatPolicy()}
                  disabled={busy === "policy" || Number(maxSeats) === roster.seatPolicy.maxSeats}
                  className="rounded-lg border border-indigo-200 px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-500/30 dark:text-indigo-300 dark:hover:bg-indigo-500/10"
                >
                  {busy === "policy" ? "Saving…" : "Save limit"}
                </button>
              )}
            </div>
          </section>
        )}

        {error && (
          <div className="rounded-lg bg-rose-50 px-4 py-2 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-lg bg-emerald-50 px-4 py-2 text-sm text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
            {notice}
          </div>
        )}

        {canManage ? <form
          onSubmit={invite}
          className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-[1fr_1fr_0.8fr_auto] sm:items-end dark:border-slate-800 dark:bg-slate-900"
        >
          <label className="flex-1 text-sm">
            <span className="text-slate-600 dark:text-slate-400">Full name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Jane Operator"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <label className="text-sm">
            <span className="text-slate-600 dark:text-slate-400">Operator role</span>
            <select
              value={inviteRole}
              onChange={(event) => setInviteRole(event.target.value as PlatformRole)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              {PLATFORM_ROLES.map((role) => (
                <option key={role.value} value={role.value}>{role.label}</option>
              ))}
            </select>
          </label>
          <label className="flex-1 text-sm">
            <span className="text-slate-600 dark:text-slate-400">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@yourcompany.com"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </label>
          <button
            type="submit"
            disabled={busy === "invite" || !email.trim() || !name.trim()}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {busy === "invite" ? "Inviting…" : "Invite admin"}
          </button>
        </form> : (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800 dark:border-indigo-500/20 dark:bg-indigo-500/10 dark:text-indigo-200">
            Signed in as {effectiveRole.toLowerCase()}. The roster is read-only; only a platform owner can manage roles, invitations and seats.
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {PLATFORM_ROLES.map((role) => (
            <div key={role.value} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{role.label}</p>
              <p className="mt-1 text-[11px] leading-4 text-slate-500 dark:text-slate-400">{role.description}</p>
            </div>
          ))}
        </div>

        <section aria-label="Platform staff filters" className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
          <label className="grid gap-1 text-[var(--nx-text)]">Search staff<input type="search" className="nx-workspace-field min-h-11" value={staffSearch} onChange={event => setStaffSearch(event.target.value)} placeholder="Name or email" /></label>
          <label className="grid gap-1 text-[var(--nx-text)]">Status<select aria-label="Filter staff status" className="nx-workspace-field nx-workspace-select min-h-11" value={staffStatus} onChange={event => setStaffStatus(event.target.value)}><option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="PENDING_EMAIL_VERIFICATION">Invitation pending</option></select></label>
          <label className="grid gap-1 text-[var(--nx-text)]">Role<select aria-label="Filter staff role" className="nx-workspace-field nx-workspace-select min-h-11" value={staffRole} onChange={event => setStaffRole(event.target.value)}><option value="ALL">All roles</option>{PLATFORM_ROLES.map(role => <option key={role.value} value={role.value}>{role.label}</option>)}</select></label>
          <button type="button" className="nx-workspace-button min-h-11 self-end px-3" disabled={!staffSearch && staffStatus === "ALL" && staffRole === "ALL"} onClick={() => { setStaffSearch(""); setStaffStatus("ALL"); setStaffRole("ALL"); }}>Clear staff filters</button>
          <p role="status" className="text-xs text-[var(--nx-muted)] sm:col-span-2 lg:col-span-4">{filteredStaff.length} of {roster?.staff.length ?? 0} staff shown</p>
        </section>
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
          <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-800">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-900 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Role</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">Last login</th>
                <th className="px-4 py-2.5 font-medium">Added</th>
                <th className="px-4 py-2.5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800/60 dark:bg-slate-900">
              {filteredStaff.map((s) => {
                const pending = s.status === "PENDING_EMAIL_VERIFICATION";
                const suspended = s.status === "SUSPENDED";
                const self = s.id === user.id;
                return (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {s.name} {self && <span className="text-xs text-slate-400">(you)</span>}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">{s.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      {canManage && !self ? (
                        <select
                          value={s.platformRole}
                          onChange={(event) => void setRole(s, event.target.value as PlatformRole)}
                          disabled={busy === s.id}
                          aria-label={`Role for ${s.name}`}
                          className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        >
                          {PLATFORM_ROLES.map((role) => (
                            <option key={role.value} value={role.value}>{role.label}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="rounded-full bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
                          {s.platformRole.toLowerCase()}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          STATUS_STYLE[s.status] ?? "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {s.status.replace(/_/g, " ").toLowerCase()}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                      {fmtDate(s.lastLoginAt)}
                    </td>
                    <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                      {fmtDate(s.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        {canManage && pending && (
                          <button
                            onClick={() => void resend(s)}
                            disabled={busy === s.id}
                            className="rounded-md border border-slate-300 px-2.5 py-1 text-xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            Resend invite
                          </button>
                        )}
                        {canManage && !self && !pending && (
                          <button
                            onClick={() => void setStatus(s, suspended ? "ACTIVE" : "SUSPENDED")}
                            disabled={busy === s.id}
                            className={`rounded-md px-2.5 py-1 text-xs font-medium disabled:opacity-50 ${
                              suspended
                                ? "bg-emerald-600 text-white hover:bg-emerald-500"
                                : "bg-rose-600 text-white hover:bg-rose-500"
                            }`}
                          >
                            {suspended ? "Reactivate" : "Suspend"}
                          </button>
                        )}
                        {!canManage && (
                          <span className="text-xs text-slate-400">Read only</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {roster && filteredStaff.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                    {roster.staff.length ? "No staff match these filters." : "No platform staff yet."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardShell>
  );
}
