"use client";

import type { FormEvent, KeyboardEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  Gauge,
  MailPlus,
  MessageCircle,
  Pencil,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { useAuth } from "../../../src/hooks/useAuth";
import { api, ApiClientError } from "../../../src/lib/api";
import { WorkforceConsole } from "../../../src/components/WorkforceConsole";

type MemberRole = "TEAM_LEAD" | "AGENT";
type MemberStatus = "ACTIVE" | "PENDING_EMAIL_VERIFICATION" | "SUSPENDED";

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
  role: MemberRole;
  status: MemberStatus;
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  assignedTeamId: string | null;
  assignedTeam: { id: string; name: string } | null;
  customRole: { id: string; name: string } | null;
}

interface CustomRoleOption {
  id: string;
  name: string;
  baseRole: MemberRole;
  numberIds: string[];
}

interface ConnectedNumber {
  id: string;
  label: string | null;
  displayPhoneNumber: string | null;
  isPrimary: boolean;
  status?: "ACTIVE" | "DISABLED";
}

const TEAM_TABS = ["members", "teams", "workforce"] as const;
type TeamTab = typeof TEAM_TABS[number];

interface Roster {
  members: Member[];
  seats: { used: number; limit: number; unlimited: boolean };
}

interface InviteResult extends Member {
  invitationSent: boolean;
}

const EMPTY_TEAM = { name: "", description: "", allowAutoAssign: true };
const EMPTY_INVITE = {
  name: "",
  email: "",
  role: "AGENT" as MemberRole,
  customRoleId: "",
  assignedTeamId: "",
};

function numberLabel(number: ConnectedNumber) {
  const identity = number.label && number.displayPhoneNumber
    ? `${number.label} · ${number.displayPhoneNumber}`
    : number.label || number.displayPhoneNumber || "WhatsApp number";
  return number.isPrimary ? `${identity} (primary)` : identity;
}

const STATUS_META: Record<
  MemberStatus,
  { label: string; className: string }
> = {
  ACTIVE: {
    label: "Active",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  PENDING_EMAIL_VERIFICATION: {
    label: "Invite pending",
    className: "border-amber-200 bg-amber-50 text-amber-700",
  },
  SUSPENDED: {
    label: "Suspended",
    className: "border-slate-200 bg-slate-100 text-slate-600",
  },
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiClientError ? error.message : fallback;
}

function formatLastSeen(value: string | null): string {
  if (!value) return "Never signed in";
  return `Last seen ${new Date(value).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  })}`;
}

export default function TeamsSettingsPage() {
  const { user, features, products, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [activeTab, setActiveTab] = useState<TeamTab>("members");
  const tabsRef = useRef<Partial<Record<TeamTab, HTMLButtonElement | null>>>({});
  const [teams, setTeams] = useState<Team[]>([]);
  const [roster, setRoster] = useState<Roster>({
    members: [],
    seats: { used: 0, limit: 0, unlimited: true },
  });
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>("load");
  const [showInvite, setShowInvite] = useState(false);
  const [invite, setInvite] = useState(EMPTY_INVITE);
  const [showTeamForm, setShowTeamForm] = useState(false);
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [teamForm, setTeamForm] = useState(EMPTY_TEAM);
  const [customRoles, setCustomRoles] = useState<CustomRoleOption[]>([]);
  const [connectedNumbers, setConnectedNumbers] = useState<ConnectedNumber[] | null>(null);
  const [rolesError, setRolesError] = useState(false);

  const canManageMember = useCallback(
    (member: Member) =>
      user?.role === "BUSINESS_ADMIN" || member.role === "AGENT",
    [user?.role],
  );

  const refresh = useCallback(async () => {
    try {
      setError(null);
      const [teamRows, memberRoster] = await Promise.all([
        api.get<Team[]>("/api/v1/teams"),
        api.get<Roster>("/api/v1/teams/members"),
      ]);
      setTeams(teamRows);
      setRoster(memberRoster);
      if (user?.role === "BUSINESS_ADMIN") {
        setRolesError(false);
        void api.get<{ roles: CustomRoleOption[]; numbers: ConnectedNumber[] }>("/api/v1/custom-roles").then(({ roles, numbers }) => {
          setCustomRoles(roles);
          setConnectedNumbers((numbers ?? []).filter((number) => number.status !== "DISABLED"));
        }).catch(() => {
          setCustomRoles([]);
          setConnectedNumbers(null);
          setRolesError(true);
        });
      }
    } catch (error) {
      setError(errorMessage(error, "Unable to load team settings."));
    } finally {
      setBusyKey(null);
    }
  }, [user?.role]);

  useEffect(() => {
    if (user) void refresh();
  }, [refresh, user]);

  const filteredMembers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return roster.members;
    return roster.members.filter((member) =>
      [member.name, member.email, member.role, member.assignedTeam?.name ?? ""]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
  }, [roster.members, search]);

  const activeCount = roster.members.filter(
    (member) => member.status === "ACTIVE",
  ).length;
  const pendingCount = roster.members.filter(
    (member) => member.status === "PENDING_EMAIL_VERIFICATION",
  ).length;

  const invitedRole = customRoles.find((role) => role.id === invite.customRoleId);
  const numberIds = invitedRole?.numberIds ?? [];
  const accessibleNumbers = connectedNumbers?.filter((number) => !numberIds.length || numberIds.includes(number.id));

  function moveTab(event: KeyboardEvent<HTMLButtonElement>, tab: TeamTab) {
    const index = TEAM_TABS.indexOf(tab);
    const next = ({
      ArrowRight: (index + 1) % TEAM_TABS.length,
      ArrowLeft: (index + TEAM_TABS.length - 1) % TEAM_TABS.length,
      Home: 0,
      End: TEAM_TABS.length - 1,
    } as Record<string, number>)[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActiveTab(TEAM_TABS[next]);
    tabsRef.current[TEAM_TABS[next]]?.focus({ preventScroll: true });
  }

  async function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusyKey("invite");
    setError(null);
    setNotice(null);
    try {
      const result = await api.post<InviteResult>("/api/v1/teams/members/invite", {
        name: invite.name.trim(),
        email: invite.email.trim(),
        role: user?.role === "TEAM_LEAD" ? "AGENT" : invitedRole?.baseRole ?? invite.role,
        ...(user?.role === "BUSINESS_ADMIN" && invite.customRoleId ? { customRoleId: invite.customRoleId } : {}),
        assignedTeamId: invite.assignedTeamId || null,
      });
      setInvite(EMPTY_INVITE);
      setShowInvite(false);
      setNotice(
        result.invitationSent
          ? "Invitation sent. The member can activate the account from the email link."
          : "Member created, but email delivery failed. Use Resend when email delivery is available.",
      );
      await refresh();
    } catch (error) {
      setError(errorMessage(error, "Unable to invite the member."));
    } finally {
      setBusyKey(null);
    }
  }

  async function updateMember(
    member: Member,
    patch: Partial<Pick<Member, "role" | "status" | "assignedTeamId">> & { customRoleId?: string | null },
  ) {
    setBusyKey(member.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await api.patch<Member>(
        `/api/v1/teams/members/${member.id}`,
        patch,
      );
      setRoster((current) => ({
        ...current,
        members: current.members.map((row) =>
          row.id === updated.id ? updated : row,
        ),
      }));
      setNotice(`${member.name}'s access was updated.`);
    } catch (error) {
      setError(errorMessage(error, "Unable to update the member."));
      await refresh();
    } finally {
      setBusyKey(null);
    }
  }

  async function resendInvite(member: Member) {
    setBusyKey(member.id);
    setError(null);
    setNotice(null);
    try {
      await api.post(`/api/v1/teams/members/${member.id}/resend-invite`, {});
      setNotice(`A fresh invitation was sent to ${member.email}.`);
    } catch (error) {
      setError(errorMessage(error, "Unable to resend the invitation."));
    } finally {
      setBusyKey(null);
    }
  }

  function resetTeamForm() {
    setShowTeamForm(false);
    setEditingTeamId(null);
    setTeamForm(EMPTY_TEAM);
  }

  function editTeam(team: Team) {
    setEditingTeamId(team.id);
    setTeamForm({
      name: team.name,
      description: team.description ?? "",
      allowAutoAssign: team.allowAutoAssign,
    });
    setShowTeamForm(true);
  }

  async function submitTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusyKey("team-form");
    setError(null);
    setNotice(null);
    try {
      const payload = {
        name: teamForm.name.trim(),
        description: teamForm.description.trim() || null,
        allowAutoAssign: teamForm.allowAutoAssign,
      };
      if (editingTeamId) {
        await api.patch(`/api/v1/teams/${editingTeamId}`, payload);
      } else {
        await api.post("/api/v1/teams", payload);
      }
      setNotice(editingTeamId ? "Team updated." : "Team created.");
      resetTeamForm();
      await refresh();
    } catch (error) {
      setError(errorMessage(error, "Unable to save the team."));
    } finally {
      setBusyKey(null);
    }
  }

  async function deleteTeam(team: Team) {
    if (
      !window.confirm(
        `Delete ${team.name}? Members will keep their account access and lose this team assignment.`,
      )
    ) {
      return;
    }
    setBusyKey(team.id);
    setError(null);
    setNotice(null);
    try {
      await api.delete(`/api/v1/teams/${team.id}`);
      setNotice(`${team.name} was deleted.`);
      await refresh();
    } catch (error) {
      setError(errorMessage(error, "Unable to delete the team."));
    } finally {
      setBusyKey(null);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  const seatLabel = roster.seats.unlimited
    ? `${roster.seats.used} used · unlimited`
    : `${roster.seats.used} of ${roster.seats.limit} used`;

  return (
    <DashboardShell
      user={user}
      features={features}
      products={products}
      signOut={signOut}
    >
      <div className="mx-auto max-w-7xl">
        <header className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">
              Account access
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">
              Team
            </h1>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-500">
              Invite staff, assign a primary team, control access, and keep agent seats within plan limits.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowInvite(true);
              setActiveTab("members");
            }}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-950 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Invite member
          </button>
        </header>

        <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard icon={Users} label="Team members" value={roster.members.length} />
          <SummaryCard icon={CheckCircle2} label="Active now" value={activeCount} />
          <SummaryCard icon={MailPlus} label="Pending invites" value={pendingCount} />
          <SummaryCard icon={Gauge} label="Agent seats" value={seatLabel} compact />
        </section>

        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            {error}
          </div>
        )}
        {notice && (
          <div role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {notice}
          </div>
        )}

        <div role="tablist" aria-label="Team settings views" className="sticky top-14 z-10 mb-4 flex w-fit max-w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-1 shadow-sm">
          {TEAM_TABS.map((tab) => (
            <button
              key={tab}
              ref={(element) => { tabsRef.current[tab] = element; }}
              id={`team-tab-${tab}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              aria-controls={`team-panel-${tab}`}
              tabIndex={activeTab === tab ? 0 : -1}
              onClick={() => setActiveTab(tab)}
              onKeyDown={(event) => moveTab(event, tab)}
              className={`min-h-9 rounded-lg px-2.5 text-sm font-semibold capitalize transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] sm:px-4 ${
                activeTab === tab
                  ? "bg-[var(--nx-control-selected)] text-[var(--ag-green-strong)]"
                  : "text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)]"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div id={`team-panel-${activeTab}`} role="tabpanel" aria-labelledby={`team-tab-${activeTab}`} className="min-h-[calc(100dvh-7.5rem)]">
        {activeTab === "members" ? (
          <section className="space-y-4">
            {showInvite && (
              <form
                onSubmit={submitInvite}
                className="rounded-2xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-4 text-[var(--nx-text)] shadow-sm sm:p-5"
              >
                <div className="mb-4 flex items-start justify-between gap-4">
                  <div>
                    <h2 className="font-semibold">Invite a team member</h2>
                    <p className="mt-1 text-sm text-[var(--nx-muted)]">
                      The invitation email includes a password setup link that expires in 48 hours.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowInvite(false)}
                    className="rounded-lg px-2.5 py-1.5 text-sm font-semibold text-[var(--nx-muted)] hover:bg-[var(--nx-surface-raised)] hover:text-[var(--nx-text)]"
                  >
                    Close
                  </button>
                </div>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  <Field label="Full name">
                    <input
                      required
                      autoComplete="name"
                      value={invite.name}
                      onChange={(event) => setInvite((value) => ({ ...value, name: event.target.value }))}
                      className="team-input"
                      placeholder="Aarav Sharma"
                    />
                  </Field>
                  <Field label="Work email">
                    <input
                      required
                      type="email"
                      autoComplete="email"
                      value={invite.email}
                      onChange={(event) => setInvite((value) => ({ ...value, email: event.target.value }))}
                      className="team-input"
                      placeholder="aarav@company.com"
                    />
                  </Field>
                  <Field label="Access role">
                    <select
                      value={user.role === "TEAM_LEAD" ? "AGENT" : invite.customRoleId ? `custom:${invite.customRoleId}` : invite.role}
                      onChange={(event) => {
                        const selected = event.target.value;
                        setInvite((value) => selected.startsWith("custom:")
                          ? { ...value, customRoleId: selected.slice(7) }
                          : { ...value, customRoleId: "", role: selected as MemberRole });
                      }}
                      disabled={user.role === "TEAM_LEAD"}
                      className="team-input disabled:opacity-60"
                    >
                      <option value="AGENT">{user.role === "TEAM_LEAD" ? "Agent" : "Agent (default)"}</option>
                      {user.role === "BUSINESS_ADMIN" && <>
                        <option value="TEAM_LEAD">Team lead (default)</option>
                        {customRoles.length > 0 && <optgroup label="Custom roles">
                          {customRoles.map((role) => <option key={role.id} value={`custom:${role.id}`}>{role.name}</option>)}
                        </optgroup>}
                      </>}
                    </select>
                  </Field>
                  <Field label="Primary team">
                    <select
                      value={invite.assignedTeamId}
                      onChange={(event) => setInvite((value) => ({ ...value, assignedTeamId: event.target.value }))}
                      className="team-input"
                    >
                      <option value="">No team yet</option>
                      {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                    </select>
                  </Field>
                </div>
                {user.role === "BUSINESS_ADMIN" && (
                  <section aria-labelledby="invite-number-access" className="mt-4 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-raised)] p-3 sm:p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 id="invite-number-access" className="inline-flex items-center gap-2 text-sm font-semibold">
                        <MessageCircle aria-hidden="true" className="size-4 text-[var(--ag-green-strong)]" /> WhatsApp Business number access
                      </h3>
                      <Link href="/settings/roles" className="text-xs font-semibold text-[var(--ag-green-strong)] underline-offset-2 hover:underline">Manage custom roles</Link>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-[var(--nx-muted)]">Choose a role to control access to the connected WhatsApp Business API numbers in this workspace.</p>
                    <div className="mt-2 space-y-1.5" aria-live="polite">
                      <p className="text-sm font-medium">{numberIds.length ? "Selected connected numbers" : "All connected numbers"}</p>
                      {accessibleNumbers?.length ? (
                        <ul className="flex flex-wrap gap-1.5" aria-label="Accessible WhatsApp Business numbers">
                          {accessibleNumbers.map((number) => <li key={number.id} className="max-w-full break-words rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] px-2 py-1 text-xs font-medium">{numberLabel(number)}</li>)}
                        </ul>
                      ) : <p className="text-xs text-[var(--nx-muted)]">{rolesError ? "Unable to load custom roles and numbers." : connectedNumbers === null ? "Loading connected numbers…" : "No active numbers for this role."}</p>}
                    </div>
                  </section>
                )}
                <button
                  type="submit"
                  disabled={busyKey === "invite" || Boolean(invite.customRoleId && !invitedRole)}
                  className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ag-green-strong)] disabled:opacity-50"
                >
                  <MailPlus className="h-4 w-4" aria-hidden="true" />
                  {busyKey === "invite" ? "Sending…" : "Send invitation"}
                </button>
              </form>
            )}

            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="flex flex-col justify-between gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center">
                <div>
                  <h2 className="font-semibold text-slate-950">People and access</h2>
                  <p className="text-xs text-slate-500">
                    Each member can have one primary team.
                    {user.role === "BUSINESS_ADMIN" && <> <Link href="/settings/roles" className="font-semibold text-emerald-700 hover:underline">Manage custom roles</Link></>}
                  </p>
                </div>
                <label className="relative block sm:w-72">
                  <span className="sr-only">Search members</span>
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" aria-hidden="true" />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search name, email, role…"
                    className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                  />
                </label>
              </div>

              {busyKey === "load" ? (
                <div className="p-10 text-center text-sm text-slate-500">Loading team members…</div>
              ) : filteredMembers.length === 0 ? (
                <div className="p-10 text-center">
                  <Users className="mx-auto h-9 w-9 text-slate-300" aria-hidden="true" />
                  <p className="mt-3 text-sm font-medium text-slate-700">No matching members</p>
                  <p className="mt-1 text-xs text-slate-500">Invite your first agent or change the search.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredMembers.map((member) => {
                    const manageable = canManageMember(member);
                    const status = STATUS_META[member.status];
                    return (
                      <article key={member.id} className="grid gap-4 p-4 lg:grid-cols-[minmax(220px,1.4fr)_160px_190px_160px] lg:items-center">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white">
                              {member.name.slice(0, 1).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <h3 className="truncate text-sm font-semibold text-slate-950">{member.name}</h3>
                              <p className="truncate text-xs text-slate-500">{member.email}</p>
                            </div>
                          </div>
                          <p className="ml-11 mt-1 text-[11px] text-slate-400">{formatLastSeen(member.lastLoginAt)}</p>
                        </div>

                        <select
                          aria-label={`Role for ${member.name}`}
                          value={member.customRole ? `custom:${member.customRole.id}` : member.role}
                          disabled={!manageable || user.role !== "BUSINESS_ADMIN" || busyKey === member.id}
                          onChange={(event) => {
                            const v = event.target.value;
                            void updateMember(member, v.startsWith("custom:") ? { customRoleId: v.slice(7) } : { role: v as MemberRole, customRoleId: null });
                          }}
                          className="team-input disabled:bg-slate-50 disabled:text-slate-500"
                        >
                          <option value="AGENT">Agent</option>
                          <option value="TEAM_LEAD">Team lead</option>
                          {member.customRole && !customRoles.some((r) => r.id === member.customRole?.id) && (
                            <option value={`custom:${member.customRole.id}`}>{member.customRole.name}</option>
                          )}
                          {customRoles.length > 0 && (
                            <optgroup label="Custom roles">
                              {customRoles.map((r) => <option key={r.id} value={`custom:${r.id}`}>{r.name}</option>)}
                            </optgroup>
                          )}
                        </select>

                        <select
                          aria-label={`Primary team for ${member.name}`}
                          value={member.assignedTeamId ?? ""}
                          disabled={!manageable || busyKey === member.id}
                          onChange={(event) => void updateMember(member, { assignedTeamId: event.target.value || null })}
                          className="team-input disabled:bg-slate-50 disabled:text-slate-500"
                        >
                          <option value="">No primary team</option>
                          {teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                        </select>

                        <div className="flex items-center justify-between gap-2 lg:justify-end">
                          <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${status.className}`}>
                            {status.label}
                          </span>
                          {member.status === "PENDING_EMAIL_VERIFICATION" ? (
                            <button
                              type="button"
                              disabled={!manageable || busyKey === member.id}
                              onClick={() => void resendInvite(member)}
                              className="text-xs font-semibold text-emerald-700 hover:text-emerald-900 disabled:opacity-40"
                            >
                              Resend
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={!manageable || busyKey === member.id}
                              onClick={() => void updateMember(member, { status: member.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" })}
                              className={`text-xs font-semibold disabled:opacity-40 ${member.status === "ACTIVE" ? "text-rose-600 hover:text-rose-800" : "text-emerald-700 hover:text-emerald-900"}`}
                            >
                              {member.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        ) : activeTab === "teams" ? (
          <section className="space-y-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="font-semibold text-slate-950">Routing teams</h2>
                <p className="text-sm text-slate-500">Group members for ownership and round-robin conversation routing.</p>
              </div>
              <button
                type="button"
                onClick={() => (showTeamForm ? resetTeamForm() : setShowTeamForm(true))}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Users className="h-4 w-4" aria-hidden="true" />
                {showTeamForm ? "Cancel" : "Create team"}
              </button>
            </div>

            {showTeamForm && (
              <form onSubmit={submitTeam} className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm md:grid-cols-2">
                <Field label="Team name">
                  <input
                    required
                    value={teamForm.name}
                    onChange={(event) => setTeamForm((value) => ({ ...value, name: event.target.value }))}
                    className="team-input"
                    placeholder="Customer Support"
                  />
                </Field>
                <Field label="Description">
                  <input
                    value={teamForm.description}
                    onChange={(event) => setTeamForm((value) => ({ ...value, description: event.target.value }))}
                    className="team-input"
                    placeholder="Handles inbound customer conversations"
                  />
                </Field>
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={teamForm.allowAutoAssign}
                    onChange={(event) => setTeamForm((value) => ({ ...value, allowAutoAssign: event.target.checked }))}
                    className="h-4 w-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                  Allow round-robin auto assignment
                </label>
                <div className="md:text-right">
                  <button
                    type="submit"
                    disabled={busyKey === "team-form"}
                    className="rounded-lg bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    {busyKey === "team-form" ? "Saving…" : editingTeamId ? "Save changes" : "Create team"}
                  </button>
                </div>
              </form>
            )}

            {teams.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                Create a team, then assign members from the Members tab.
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {teams.map((team) => (
                  <article key={team.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                        <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <button
                        type="button"
                        onClick={() => editTeam(team)}
                        className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label={`Edit ${team.name}`}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <h3 className="mt-4 font-semibold text-slate-950">{team.name}</h3>
                    <p className="mt-1 min-h-10 text-sm text-slate-500">{team.description || "No description yet."}</p>
                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
                      <span className="font-medium text-slate-600">{team.agentCount} {team.agentCount === 1 ? "member" : "members"}</span>
                      <span className={team.allowAutoAssign ? "text-emerald-700" : "text-slate-400"}>
                        {team.allowAutoAssign ? "Auto-assign on" : "Manual routing"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteTeam(team)}
                      disabled={busyKey === team.id}
                      className="mt-4 text-xs font-semibold text-rose-600 hover:text-rose-800 disabled:opacity-40"
                    >
                      Delete team
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : (
          <WorkforceConsole currentUserRole={user.role as "BUSINESS_ADMIN" | "TEAM_LEAD"} />
        )}
        </div>
      </div>
      <style jsx>{`
        :global(.team-input) {
          width: 100%;
          min-height: 2.5rem;
          border-radius: 0.75rem;
          border: 1px solid var(--nx-border-strong);
          background: var(--nx-surface);
          padding: 0.55rem 0.75rem;
          font-size: 0.875rem;
          color: var(--nx-text);
          outline: none;
        }
        :global(.team-input:focus-visible) {
          border-color: var(--ag-green-strong);
          box-shadow: 0 0 0 2px var(--nx-control-selected);
        }
      `}</style>
    </DashboardShell>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-[var(--nx-muted)]">{label}</span>
      {children}
    </label>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  value,
  compact = false,
}: {
  icon: typeof Users;
  label: string;
  value: string | number;
  compact?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</span>
        <Icon className="h-4 w-4 text-slate-400" aria-hidden="true" />
      </div>
      <div className={`mt-3 font-semibold text-slate-950 ${compact ? "text-lg" : "text-3xl"}`}>{value}</div>
    </div>
  );
}
