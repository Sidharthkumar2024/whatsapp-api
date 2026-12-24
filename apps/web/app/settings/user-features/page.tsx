"use client";

// Settings → User features. Per-user feature control: a business admin
// (or team lead) can block individual features for individual agents.
// Overrides only restrict — a user can never gain a feature the
// workspace plan doesn't include.

import { useEffect, useState } from "react";
import { PortalLoading } from "../../../src/components/PortalLoading";
import { useAuth } from "../../../src/hooks/useAuth";
import { DashboardShell } from "../../../src/components/DashboardShell";
import { api, ApiClientError } from "../../../src/lib/api";

interface Member {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface UserFeatureRow {
  key: string;
  label: string;
  tenantEnabled: boolean;
  blocked: boolean;
  reason: string | null;
  expiresAt: string | null;
  effective: boolean;
}

interface UserFeaturesResponse {
  user: { id: string; name: string; email: string; role: string };
  features: UserFeatureRow[];
}

export default function UserFeaturesPage() {
  const { user, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN"],
  });
  const [members, setMembers] = useState<Member[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [rows, setRows] = useState<UserFeatureRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api
      .get<Member[]>("/api/v1/teams/assignable-agents")
      .then((agents) => {
        // Exclude self — the API refuses self-overrides anyway.
        setMembers(agents.filter((a) => a.id !== user.id));
      })
      .catch((e) =>
        setErr(e instanceof ApiClientError ? e.message : "Could not load users."),
      );
  }, [user]);

  useEffect(() => {
    if (!selectedId) {
      setRows([]);
      return;
    }
    setErr(null);
    api
      .get<UserFeaturesResponse>(`/api/v1/user-features/${selectedId}`)
      .then((data) => setRows(data.features))
      .catch((e) =>
        setErr(
          e instanceof ApiClientError ? e.message : "Could not load features.",
        ),
      );
  }, [selectedId]);

  async function toggle(row: UserFeatureRow) {
    if (!selectedId) return;
    setBusyKey(row.key);
    setErr(null);
    setNotice(null);
    try {
      await api.patch(`/api/v1/user-features/${selectedId}`, {
        featureKey: row.key,
        // blocked → restore inherit; not blocked → block
        enabled: row.blocked ? null : false,
        reason: row.blocked ? null : "Disabled by admin",
      });
      const data = await api.get<UserFeaturesResponse>(
        `/api/v1/user-features/${selectedId}`,
      );
      setRows(data.features);
      setNotice(
        row.blocked
          ? `${row.label} restored for this user.`
          : `${row.label} blocked for this user.`,
      );
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Update failed.");
    } finally {
      setBusyKey(null);
    }
  }

  if (loading || !user) {
    return <PortalLoading />;
  }

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6">
        <h1 className="text-2xl font-semibold">User feature control</h1>
        <p className="text-sm text-slate-500">
          Block specific platform features for individual team members.
          Overrides can only restrict — they never grant features outside
          your plan.
        </p>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {err}
        </div>
      )}
      {notice && (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <div className="mb-6 max-w-md">
        <label className="block text-xs font-medium text-slate-600">
          Team member
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">— Select a user —</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} ({m.email}) — {m.role}
              </option>
            ))}
          </select>
        </label>
      </div>

      {selectedId && rows.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Feature</th>
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3">This user</th>
                <th className="px-4 py-3 text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.key}>
                  <td className="px-4 py-3 font-medium">{row.label}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        row.tenantEnabled
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {row.tenantEnabled ? "Enabled" : "Disabled (plan)"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${
                        row.effective
                          ? "bg-emerald-50 text-emerald-700"
                          : row.blocked
                            ? "bg-red-50 text-red-700"
                            : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {row.effective
                        ? "Available"
                        : row.blocked
                          ? "Blocked by admin"
                          : "Unavailable"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {row.tenantEnabled && (
                      <button
                        onClick={() => void toggle(row)}
                        disabled={busyKey === row.key}
                        className={`rounded-md border px-3 py-1 text-xs font-medium disabled:opacity-50 ${
                          row.blocked
                            ? "border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                            : "border-red-300 text-red-700 hover:bg-red-50"
                        }`}
                      >
                        {busyKey === row.key
                          ? "Saving…"
                          : row.blocked
                            ? "Restore"
                            : "Block"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedId && rows.length === 0 && !err && (
        <p className="text-sm text-slate-500">Loading features…</p>
      )}
    </DashboardShell>
  );
}
