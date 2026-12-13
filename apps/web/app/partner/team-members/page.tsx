"use client";

import {
  FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CheckCircle2,
  Clock3,
  Lock,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCog,
  Users,
  X,
} from "lucide-react";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { ApiClientError } from "../../../src/lib/api";
import { useScopedPlatformApi } from "../../../src/hooks/useScopedPlatformApi";
import { platformActorUiKey } from "../../../src/lib/platformNavigation";

type PartnerRole = "OWNER" | "ADMIN" | "STAFF";
type RoleFilter = "ALL" | PartnerRole;

interface TeamMember {
  id: string;
  email: string;
  name: string;
  role: string;
  partnerRole: PartnerRole | null;
  status: string;
  lastLoginAt: string | null;
  createdAt: string;
}

const ROLE_COPY: Record<PartnerRole, { label: string; description: string }> = {
  OWNER: {
    label: "Owner",
    description: "Full partner access, including billing, branding, domains, and team controls.",
  },
  ADMIN: {
    label: "Admin",
    description: "Runs the partner operations allowed by current admin guards; team lifecycle stays owner-only.",
  },
  STAFF: {
    label: "Staff",
    description: "Uses the limited partner operations allowed by current staff guards; team changes stay owner-only.",
  },
};

const FILTERS: Array<{ key: RoleFilter; label: string }> = [
  { key: "ALL", label: "All members" },
  { key: "OWNER", label: "Owners" },
  { key: "ADMIN", label: "Admins" },
  { key: "STAFF", label: "Staff" },
];

function memberRole(member: TeamMember): PartnerRole {
  return member.partnerRole ?? "OWNER";
}

function formatDate(value: string | null): string {
  if (!value) return "Never";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function statusTone(status: string): string {
  if (status === "ACTIVE") {
    return "border-emerald-400/20 bg-emerald-400/10 text-emerald-800";
  }
  if (status === "SUSPENDED") {
    return "border-rose-400/20 bg-rose-400/10 text-rose-700";
  }
  return "border-amber-400/20 bg-amber-400/10 text-amber-800";
}

function keepInviteFocus(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) return;
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
    "button,input,select,textarea,a[href],[tabindex]",
  )).filter(element => !element.matches(":disabled") && !element.hidden && element.tabIndex >= 0 &&
    element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible");
  const first = controls[0];
  const last = controls.at(-1);
  if (!first || !last) return;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export default function PartnerTeamMembersPage() {
  const auth = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });
  if (auth.loading || !auth.user) {
    return <div className="p-10 text-sm text-[var(--nx-muted)]">Loading partner team…</div>;
  }
  return <PartnerTeamMembersWorkspace key={platformActorUiKey(auth.user, auth.access?.permissions)} user={auth.user} signOut={auth.signOut} />;
}

function PartnerTeamMembersWorkspace({ user, signOut }: {
  user: NonNullable<ReturnType<typeof useAuth>["user"]>;
  signOut: () => void;
}) {
  const { api, isCurrent, invalidated } = useScopedPlatformApi();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ALL");
  const [showInvite, setShowInvite] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [membersReady, setMembersReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const inviteNameRef = useRef<HTMLInputElement>(null);
  const inviteDialogRef = useRef<HTMLDialogElement>(null);
  const readRevision = useRef(0);
  const mutationPending = useRef(false);
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    partnerRole: "STAFF" as PartnerRole,
  });

  const loadMembers = useCallback(async (signal?: AbortSignal) => {
    if (!isCurrent() || signal?.aborted) return;
    const revision = ++readRevision.current;
    const current = () => isCurrent() && !signal?.aborted && revision === readRevision.current;
    setBusy(true);
    setMembersReady(false);
    setLoadError(null);
    setError(null);
    try {
      const data = await api.get<TeamMember[]>("/api/v1/partner/team", { signal });
      if (!current()) return;
      if (!Array.isArray(data)) throw new Error("Invalid team response");
      setMembers(data);
      setMembersReady(true);
      setForbidden(false);
    } catch (cause) {
      if (!current()) return;
      if (cause instanceof ApiClientError && cause.status === 403) {
        setForbidden(true);
      } else {
        setLoadError(
          cause instanceof ApiClientError
            ? cause.message
            : "Could not load partner team members.",
        );
      }
    } finally {
      if (current()) setBusy(false);
    }
  }, [api, isCurrent]);

  useEffect(() => {
    const controller = new AbortController();
    void loadMembers(controller.signal);
    return () => controller.abort();
  }, [loadMembers]);

  useEffect(() => {
    const dialog = inviteDialogRef.current;
    if (!dialog) return;
    if (showInvite) {
      if (!dialog.open) dialog.showModal();
      inviteNameRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [showInvite]);

  const filteredMembers = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return members.filter((member) => {
      const roleMatches =
        roleFilter === "ALL" || memberRole(member) === roleFilter;
      const queryMatches =
        normalizedQuery.length === 0 ||
        member.name.toLowerCase().includes(normalizedQuery) ||
        member.email.toLowerCase().includes(normalizedQuery);
      return roleMatches && queryMatches;
    });
  }, [members, query, roleFilter]);

  const counts = useMemo(() => {
    const next: Record<RoleFilter, number> = {
      ALL: members.length,
      OWNER: 0,
      ADMIN: 0,
      STAFF: 0,
    };
    for (const member of members) {
      next[memberRole(member)] += 1;
    }
    return next;
  }, [members]);

  async function inviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !membersReady || mutationPending.current || !isCurrent()) return;
    mutationPending.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.post<TeamMember>("/api/v1/partner/team", {
        name: form.name.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        partnerRole: form.partnerRole,
      });
      if (!isCurrent()) return;
      setNotice(
        "Member created. Share the temporary password securely and ask them to rotate it after sign-in.",
      );
      setForm({ name: "", email: "", password: "", partnerRole: "STAFF" });
      setShowInvite(false);
      await loadMembers();
    } catch (cause) {
      if (!isCurrent()) return;
      setError(
        cause instanceof ApiClientError
          ? cause.message
          : "Could not create the team member.",
      );
    } finally {
      mutationPending.current = false;
      if (isCurrent()) setBusy(false);
    }
  }

  async function changeRole(memberId: string, partnerRole: PartnerRole) {
    if (busy || !membersReady || mutationPending.current || !isCurrent()) return;
    mutationPending.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.patch("/api/v1/partner/team/" + memberId + "/role", {
        partnerRole,
      });
      if (!isCurrent()) return;
      setNotice("Access role updated.");
      await loadMembers();
    } catch (cause) {
      if (!isCurrent()) return;
      setError(
        cause instanceof ApiClientError
          ? cause.message
          : "Could not update the access role.",
      );
    } finally {
      mutationPending.current = false;
      if (isCurrent()) setBusy(false);
    }
  }

  async function removeMember(member: TeamMember) {
    if (busy || !membersReady || mutationPending.current || !isCurrent()) return;
    if (!window.confirm("Remove " + member.name + " from this partner account?")) {
      return;
    }
    mutationPending.current = true;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.delete("/api/v1/partner/team/" + member.id);
      if (!isCurrent()) return;
      setNotice("Member removed.");
      await loadMembers();
    } catch (cause) {
      if (!isCurrent()) return;
      setError(
        cause instanceof ApiClientError
          ? cause.message
          : "Could not remove the team member.",
      );
    } finally {
      mutationPending.current = false;
      if (isCurrent()) setBusy(false);
    }
  }

  if (invalidated) return <p role="status" className="p-6">The browser account changed. Reopen Team &amp; access to continue.</p>;

  return (
    <PartnerShell user={user} signOut={signOut}>
      <div className="mb-7 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-700">
            Reseller portal
          </p>
          <h1 className="mt-2 text-3xl font-black tracking-tight text-[var(--nx-text)]">
            Team & access
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--nx-muted)]">
            One owner-governed roster for the reseller portal. Roles control
            customer operations, commercial data, brand settings, and team access.
          </p>
        </div>
        {!forbidden ? (
          <button
            type="button"
            onClick={() => setShowInvite(true)}
            disabled={busy || !membersReady}
            className="min-h-12 inline-flex w-fit items-center gap-2 rounded-xl bg-[#0b8560] px-4 py-2.5 text-sm font-bold text-white shadow-lg shadow-black/5 transition hover:bg-[#0b7454] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add team member
          </button>
        ) : null}
      </div>

      {loadError ? (
        <div role="alert" className="mb-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700">
          <p>{loadError}</p>
          <button type="button" onClick={() => void loadMembers()} disabled={busy} className="mt-2 min-h-10 rounded-lg border border-[var(--nx-border)] px-3 py-2 font-semibold text-[var(--nx-text)] disabled:opacity-50">
            Retry loading team members
          </button>
        </div>
      ) : null}
      {error ? (
        <div className="mb-5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="mb-5 flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {notice}
        </div>
      ) : null}

      {forbidden ? (
        <section className="rounded-2xl border border-amber-400/20 bg-amber-400/10 p-6">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-300/10 text-amber-800">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-[var(--nx-text)]">Owner access required</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-amber-800/75">
            Team lifecycle is restricted to partner owners so a staff or admin
            account cannot grant itself financial or brand-management access.
          </p>
        </section>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[15rem_minmax(0,1fr)]">
          <aside className="space-y-4">
            <section className="rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-3">
              <p className="px-2 pb-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--nx-muted)]">
                Filter by role
              </p>
              <div className="space-y-1">
                {FILTERS.map((filter) => (
                  <button
                    key={filter.key}
                    type="button"
                    onClick={() => setRoleFilter(filter.key)}
                    className={
                      "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-semibold transition " +
                      (roleFilter === filter.key
                        ? "min-h-12 bg-[#0b8560] text-white"
                        : "min-h-12 text-[var(--nx-muted)] hover:bg-[#0b7454] hover:text-white")
                    }
                  >
                    <span>{filter.label}</span>
                    <span>{counts[filter.key]}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4">
              <div className="flex items-center gap-2 text-xs font-bold text-[var(--nx-text)]">
                <ShieldCheck className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                How access works
              </div>
              <div className="mt-3 space-y-3">
                {(["OWNER", "ADMIN", "STAFF"] as PartnerRole[]).map((role) => (
                  <div key={role}>
                    <p className="text-xs font-semibold text-[var(--nx-text)]">
                      {ROLE_COPY[role].label}
                    </p>
                    <p className="mt-1 text-[11px] leading-4 text-[var(--nx-muted)]">
                      {ROLE_COPY[role].description}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </aside>

          <section className="min-w-0 overflow-hidden rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)]">
            <div className="flex flex-col gap-3 border-b border-[var(--nx-border)] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--nx-muted)]">
                <Users className="h-4 w-4" aria-hidden="true" />
                {filteredMembers.length} member{filteredMembers.length === 1 ? "" : "s"}
              </div>
              <label className="relative block sm:w-72">
                <span className="sr-only">Search team members</span>
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--nx-muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search by name or email"
                  className="min-h-12 w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] py-2 pl-9 pr-3 text-sm text-[var(--nx-text)] outline-none placeholder:text-[var(--nx-muted)] focus:border-indigo-400"
                />
              </label>
            </div>

            {busy && members.length === 0 ? (
              <div className="p-10 text-center text-sm text-[var(--nx-muted)]">Loading members…</div>
            ) : null}

            {!busy && membersReady && filteredMembers.length === 0 ? (
              <div className="p-10 text-center">
                <UserCog className="mx-auto h-7 w-7 text-[var(--nx-muted)]" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-[var(--nx-text)]">
                  No members match this view
                </p>
                <p className="mt-1 text-xs text-[var(--nx-muted)]">
                  Change the role filter or search query.
                </p>
              </div>
            ) : null}

            {filteredMembers.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <thead className="bg-[var(--nx-surface)] text-left text-[10px] uppercase tracking-[0.14em] text-[var(--nx-muted)]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Member</th>
                      <th className="px-4 py-3 font-semibold">Access role</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Last active</th>
                      <th className="px-4 py-3 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--nx-border)]">
                    {filteredMembers.map((member) => {
                      const isSelf = member.id === user.id;
                      const role = memberRole(member);
                      return (
                        <tr key={member.id} className="transition hover:bg-[var(--nx-surface-raised)]">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 text-xs font-bold text-indigo-700">
                                {member.name.slice(0, 1).toUpperCase()}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate font-semibold text-[var(--nx-text)]">
                                  {member.name}
                                  {isSelf ? (
                                    <span className="ml-2 text-[10px] font-medium text-indigo-700">
                                      You
                                    </span>
                                  ) : null}
                                </p>
                                <p className="truncate text-xs text-[var(--nx-muted)]">{member.email}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <select
                              value={role}
                              onChange={(event) =>
                                void changeRole(member.id, event.target.value as PartnerRole)
                              }
                              disabled={busy || !membersReady || isSelf}
                              aria-label={"Change role for " + member.name}
                              className="min-h-12 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--nx-text)] outline-none focus:border-indigo-400 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <option value="OWNER">Owner</option>
                              <option value="ADMIN">Admin</option>
                              <option value="STAFF">Staff</option>
                            </select>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={
                                "inline-flex rounded-full border px-2 py-1 text-[10px] font-bold uppercase tracking-wide " +
                                statusTone(member.status)
                              }
                            >
                              {member.status.replaceAll("_", " ")}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-xs text-[var(--nx-muted)]">
                            <span className="inline-flex items-center gap-1.5">
                              <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                              {formatDate(member.lastLoginAt)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => void removeMember(member)}
                              disabled={busy || !membersReady || isSelf}
                              aria-label={"Remove " + member.name}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/20 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-500/10 disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Remove
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        </div>
      )}

      <dialog
          ref={inviteDialogRef}
          aria-modal="true"
          aria-labelledby="invite-partner-title"
          onClose={() => setShowInvite(false)}
          onKeyDown={keepInviteFocus}
          className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-0 text-[var(--nx-text)] shadow-2xl backdrop:bg-black/40 backdrop:backdrop-blur-sm"
        >
        {showInvite ? (
          <form
            onSubmit={inviteMember}
            className="p-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-indigo-700">
                  Reseller access
                </p>
                <h2 id="invite-partner-title" className="mt-1 text-xl font-bold text-[var(--nx-text)]">
                  Add a team member
                </h2>
                <p className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">
                  Create the account with least-privilege access. The temporary
                  password must be shared through a secure channel.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInvite(false)}
                className="min-h-12 rounded-lg p-2 text-[var(--nx-muted)] hover:bg-[#0b7454] hover:text-white"
                aria-label="Close invite dialog"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <fieldset disabled={busy || !membersReady} className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-semibold text-[var(--nx-text)]">
                Full name
                <input
                  ref={inviteNameRef}
                  required
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  placeholder="Riya Shah"
                  className="min-h-12 mt-1.5 w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2.5 text-sm font-normal text-[var(--nx-text)] outline-none placeholder:text-[var(--nx-muted)] focus:border-indigo-400"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--nx-text)]">
                Email address
                <input
                  required
                  type="email"
                  value={form.email}
                  onChange={(event) => setForm({ ...form, email: event.target.value })}
                  placeholder="riya@agency.com"
                  className="min-h-12 mt-1.5 w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2.5 text-sm font-normal text-[var(--nx-text)] outline-none placeholder:text-[var(--nx-muted)] focus:border-indigo-400"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--nx-text)]">
                Temporary password
                <input
                  required
                  type="password"
                  minLength={8}
                  value={form.password}
                  onChange={(event) => setForm({ ...form, password: event.target.value })}
                  placeholder="Minimum 8 characters"
                  className="min-h-12 mt-1.5 w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2.5 text-sm font-normal text-[var(--nx-text)] outline-none placeholder:text-[var(--nx-muted)] focus:border-indigo-400"
                />
              </label>
              <label className="text-xs font-semibold text-[var(--nx-text)]">
                Partner role
                <select
                  value={form.partnerRole}
                  onChange={(event) =>
                    setForm({ ...form, partnerRole: event.target.value as PartnerRole })
                  }
                  className="min-h-12 mt-1.5 w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-3 py-2.5 text-sm font-normal text-[var(--nx-text)] outline-none focus:border-indigo-400"
                >
                  <option value="STAFF">Staff</option>
                  <option value="ADMIN">Admin</option>
                  <option value="OWNER">Owner</option>
                </select>
              </label>
            </fieldset>

            <div className="mt-4 rounded-xl border border-indigo-400/15 bg-indigo-400/10 p-3 text-xs leading-5 text-indigo-700">
              <strong className="text-indigo-700">
                {ROLE_COPY[form.partnerRole].label}:
              </strong>{" "}
              {ROLE_COPY[form.partnerRole].description}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowInvite(false)}
                className="rounded-xl border border-[var(--nx-border)] px-4 py-2.5 text-sm font-semibold text-[var(--nx-text)] hover:bg-[var(--nx-surface-raised)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !membersReady}
                className="min-h-12 rounded-xl bg-[#0b8560] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0b7454] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? "Creating…" : "Create member"}
              </button>
            </div>
          </form>
        ) : null}
      </dialog>
    </PartnerShell>
  );
}
