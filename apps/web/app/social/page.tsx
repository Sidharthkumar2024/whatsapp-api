"use client";

// Social — connect FB / Instagram / LinkedIn / X / YouTube / TikTok accounts for
// multi-platform post scheduling. This view manages connected accounts; the post
// composer + scheduled queue land in following slices.

import { useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { api, ApiClientError } from "../../src/lib/api";

interface Account {
  id: string;
  platform: string;
  handle: string;
  status: string;
  hasToken: boolean;
  connectedAt: string | null;
}

const LABELS: Record<string, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  LINKEDIN: "LinkedIn",
  X: "X",
  YOUTUBE: "YouTube",
  TIKTOK: "TikTok",
};

export default function SocialPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [platform, setPlatform] = useState("FACEBOOK");
  const [handle, setHandle] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    try {
      setErr(null);
      const [accs, plats] = await Promise.all([
        api.get<Account[]>("/api/v1/social/accounts"),
        api.get<string[]>("/api/v1/social/platforms"),
      ]);
      setAccounts(accs);
      setPlatforms(plats);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load social accounts.");
    }
  }
  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  function resetForm() {
    setHandle("");
    setAccessToken("");
    setConnecting(false);
  }

  async function connect() {
    if (!handle.trim()) {
      setErr("Enter the account handle.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/social/accounts", {
        platform,
        handle: handle.trim(),
        accessToken: accessToken.trim() || undefined,
      });
      resetForm();
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to connect the account.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(a: Account) {
    const next = a.status === "CONNECTED" ? "DISCONNECTED" : "CONNECTED";
    try {
      await api.patch(`/api/v1/social/accounts/${a.id}`, { status: next });
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to update the account.");
    }
  }

  async function remove(id: string) {
    if (!confirm("Remove this account?")) return;
    try {
      await api.delete(`/api/v1/social/accounts/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to remove the account.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">Social</h1>
          <p className="max-w-2xl text-sm text-slate-500">
            Connect your social accounts to schedule and publish posts across Facebook, Instagram,
            LinkedIn, X, YouTube and TikTok from one place.
          </p>
        </div>
        {!connecting && (
          <button
            onClick={() => setConnecting(true)}
            className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Connect account
          </button>
        )}
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {connecting && (
        <div className="mb-6 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="mb-3 font-medium text-slate-900">Connect a social account</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value)}
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              {(platforms.length ? platforms : Object.keys(LABELS)).map((p) => (
                <option key={p} value={p}>
                  {LABELS[p] ?? p}
                </option>
              ))}
            </select>
            <input
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
              placeholder="Account handle (e.g. @acmecorp)"
              className="rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder="Access token (optional — required to publish)"
              className="rounded-md border border-slate-300 px-3 py-2 text-sm sm:col-span-2"
            />
          </div>
          <div className="mt-4 flex items-center gap-2">
            <button
              onClick={connect}
              disabled={busy}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              Connect
            </button>
            <button onClick={resetForm} className="text-sm text-slate-500 hover:underline">
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {accounts.map((a) => (
          <div key={a.id} className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                  {LABELS[a.platform] ?? a.platform}
                </p>
                <h3 className="font-medium text-slate-900">{a.handle}</h3>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  a.status === "CONNECTED"
                    ? "bg-emerald-50 text-emerald-700"
                    : a.status === "ERROR"
                      ? "bg-red-50 text-red-700"
                      : "bg-slate-100 text-slate-500"
                }`}
              >
                {a.status.toLowerCase()}
              </span>
            </div>
            {!a.hasToken && (
              <p className="mt-2 text-xs text-amber-600">No access token — add one to publish.</p>
            )}
            <div className="mt-3 flex items-center gap-3 border-t border-slate-100 pt-2 text-xs">
              <button onClick={() => toggleStatus(a)} className="text-slate-600 hover:underline">
                {a.status === "CONNECTED" ? "Disconnect" : "Reconnect"}
              </button>
              <button onClick={() => remove(a.id)} className="text-red-600 hover:underline">
                Remove
              </button>
            </div>
          </div>
        ))}
        {accounts.length === 0 && !connecting && (
          <div className="col-span-full rounded-lg border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
            No social accounts connected. Connect one to start scheduling posts.
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
