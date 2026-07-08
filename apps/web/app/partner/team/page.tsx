"use client";

import { FormEvent, useEffect, useState } from "react";
import { useAuth } from "../../../src/hooks/useAuth";
import { PartnerShell } from "../../../src/components/PartnerShell";
import { api, ApiClientError } from "../../../src/lib/api";

// Partner team management (T-030b). Owner-only — the backend gates every
// endpoint here on partnerRole=OWNER, so a non-owner gets a 403 on load and
// sees the "owner only" notice.

type PartnerRole = "OWNER" | "ADMIN" | "STAFF";

interface TeamMember {
  id: string;
  email: string;
  name: string;
  role: string;
  partnerRole: PartnerRole | null;
  status: string;
  lastLoginAt: string | null;
}

const ROLE_BLURB: Record<PartnerRole, string> = {
  OWNER: "Full access — wallet, commissions, branding, domains, team.",
  ADMIN: "Customers, demos, proposals, products, tickets. No financials/brand.",
  STAFF: "View dashboards + customers, handle support tickets.",
};

export default function PartnerTeamPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["WHITE_LABEL_ADMIN"],
  });
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);

  const [form, setForm] = useState({
    email: "",
    name: "",
    password: "",
    partnerRole: "STAFF" as PartnerRole,
  });
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      setErr(null);
      setTeam(await api.get<TeamMember[]>("/api/v1/partner/team"));
      setForbidden(false);
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 403) {
        setForbidden(true);
      } else {
        setErr(e instanceof ApiClientError ? e.message : "Load failed");
      }
    }
  }

  useEffect(() => {
    if (user) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setNotice(null);
    setBusy(true);
    try {
      await api.post("/api/v1/partner/team", {
        email: form.email.trim(),
        name: form.name.trim(),
        password: form.password,
        partnerRole: form.partnerRole,
      });
      setForm({ email: "", name: "", password: "", partnerRole: "STAFF" });
      setNotice("Team member invited.");
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Invite failed.");
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(id: string, partnerRole: PartnerRole) {
    setErr(null);
    try {
      await api.patch(`/api/v1/partner/team/${id}/role`, { partnerRole });
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Role change failed.");
    }
  }

  async function remove(m: TeamMember) {
    if (!window.confirm(`Remove ${m.name} (${m.email})?`)) return;
    setErr(null);
    try {
      await api.delete(`/api/v1/partner/team/${m.id}`);
      await load();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Remove failed.");
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  return (
    <PartnerShell user={user} signOut={signOut}>
      <h1 className="mb-2 text-2xl font-semibold">Team</h1>
      <p className="mb-6 text-sm text-slate-500">
        Partner members and their access level. Only the owner can manage the team.
      </p>

      {forbidden ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Only the partner <b>owner</b> can manage the team. Ask an owner to
          change your role if you need access.
        </div>
      ) : (
        <>
          {err && <p className="mb-4 text-sm text-red-600">{err}</p>}
          {notice && <p className="mb-4 text-sm text-emerald-700">{notice}</p>}

          <form
            onSubmit={invite}
            className="mb-6 grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-2"
          >
            <div className="sm:col-span-2 text-sm font-semibold text-slate-900">
              Invite a member
            </div>
            <input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Name"
              required
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="Email"
              required
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="Temp password (min 8)"
              required
              minLength={8}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={form.partnerRole}
              onChange={(e) => setForm({ ...form, partnerRole: e.target.value as PartnerRole })}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="STAFF">Staff</option>
              <option value="ADMIN">Admin</option>
              <option value="OWNER">Owner</option>
            </select>
            <p className="text-xs text-slate-400 sm:col-span-2">
              {ROLE_BLURB[form.partnerRole]}
            </p>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
              >
                {busy ? "Inviting…" : "Invite member"}
              </button>
            </div>
          </form>

          <ul className="space-y-2">
            {team.map((m) => {
              const isSelf = m.id === user.id;
              const role = (m.partnerRole ?? "OWNER") as PartnerRole;
              return (
                <li
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="font-medium">
                      {m.name} {isSelf && <span className="text-xs text-slate-400">(you)</span>}
                    </div>
                    <div className="truncate text-slate-500">{m.email}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={role}
                      onChange={(e) => changeRole(m.id, e.target.value as PartnerRole)}
                      disabled={isSelf}
                      title={isSelf ? "You can't change your own role" : "Change role"}
                      className="rounded-md border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-50 disabled:text-slate-400"
                    >
                      <option value="STAFF">Staff</option>
                      <option value="ADMIN">Admin</option>
                      <option value="OWNER">Owner</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => remove(m)}
                      disabled={isSelf}
                      className="rounded-md border border-red-200 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </PartnerShell>
  );
}
