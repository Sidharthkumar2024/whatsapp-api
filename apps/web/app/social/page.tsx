"use client";

// Social — connect FB / Instagram / LinkedIn / X / YouTube / TikTok accounts and
// schedule posts across them. Accounts section + post composer/queue. The publish
// worker (live dispatch) lands in the next slice.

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

interface Post {
  id: string;
  captionPreview: string;
  mediaCount: number;
  targetCount: number;
  scheduledAt: string | null;
  status: string;
  createdAt: string;
}

const LABELS: Record<string, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  LINKEDIN: "LinkedIn",
  X: "X",
  YOUTUBE: "YouTube",
  TIKTOK: "TikTok",
};

const STATUS_STYLES: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-500",
  SCHEDULED: "bg-indigo-50 text-indigo-700",
  PUBLISHING: "bg-amber-50 text-amber-700",
  PUBLISHED: "bg-emerald-50 text-emerald-700",
  FAILED: "bg-red-50 text-red-700",
};

export default function SocialPage() {
  const { user, features, loading, signOut } = useAuth({
    required: true,
    roles: ["BUSINESS_ADMIN", "TEAM_LEAD"],
  });
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [err, setErr] = useState<string | null>(null);

  // connect-account form
  const [connecting, setConnecting] = useState(false);
  const [platform, setPlatform] = useState("FACEBOOK");
  const [handle, setHandle] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [busy, setBusy] = useState(false);

  // post composer
  const [caption, setCaption] = useState("");
  const [targets, setTargets] = useState<Set<string>>(new Set());
  const [scheduledAt, setScheduledAt] = useState("");
  const [postBusy, setPostBusy] = useState(false);

  async function refresh() {
    try {
      setErr(null);
      const [accs, plats, ps] = await Promise.all([
        api.get<Account[]>("/api/v1/social/accounts"),
        api.get<string[]>("/api/v1/social/platforms"),
        api.get<Post[]>("/api/v1/social/posts"),
      ]);
      setAccounts(accs);
      setPlatforms(plats);
      setPosts(ps);
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to load social data.");
    }
  }
  useEffect(() => {
    if (user) void refresh();
  }, [user]);

  async function connect() {
    if (!handle.trim()) return setErr("Enter the account handle.");
    setBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/social/accounts", {
        platform,
        handle: handle.trim(),
        accessToken: accessToken.trim() || undefined,
      });
      setHandle("");
      setAccessToken("");
      setConnecting(false);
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

  async function removeAccount(id: string) {
    if (!confirm("Remove this account?")) return;
    try {
      await api.delete(`/api/v1/social/accounts/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to remove the account.");
    }
  }

  function toggleTarget(id: string) {
    setTargets((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  async function savePost() {
    if (!caption.trim()) return setErr("Write a caption.");
    setPostBusy(true);
    setErr(null);
    try {
      await api.post("/api/v1/social/posts", {
        caption: caption.trim(),
        targetAccountIds: [...targets],
        scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
      });
      setCaption("");
      setTargets(new Set());
      setScheduledAt("");
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to save the post.");
    } finally {
      setPostBusy(false);
    }
  }

  async function removePost(id: string) {
    if (!confirm("Delete this post?")) return;
    try {
      await api.delete(`/api/v1/social/posts/${id}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to delete the post.");
    }
  }

  async function publishNow(id: string) {
    try {
      await api.post(`/api/v1/social/posts/${id}/publish`, {});
      await refresh();
    } catch (e) {
      setErr(e instanceof ApiClientError ? e.message : "Unable to publish the post.");
    }
  }

  if (loading || !user) return <div className="p-10 text-sm text-slate-500">Loading…</div>;

  return (
    <DashboardShell user={user} features={features} signOut={signOut}>
      <header className="mb-4">
        <h1 className="text-2xl font-semibold text-slate-950">Social</h1>
        <p className="max-w-2xl text-sm text-slate-500">
          Connect your social accounts and schedule posts across Facebook, Instagram, LinkedIn, X,
          YouTube and TikTok from one place.
        </p>
      </header>

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>
      )}

      {/* Accounts */}
      <section className="mb-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Accounts</h2>
          {!connecting && (
            <button
              onClick={() => setConnecting(true)}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              Connect account
            </button>
          )}
        </div>

        {connecting && (
          <div className="mb-4 rounded-lg border border-slate-200 bg-white p-4">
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
            <div className="mt-3 flex items-center gap-2">
              <button
                onClick={connect}
                disabled={busy}
                className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                Connect
              </button>
              <button onClick={() => setConnecting(false)} className="text-sm text-slate-500 hover:underline">
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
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
                <button onClick={() => removeAccount(a.id)} className="text-red-600 hover:underline">
                  Remove
                </button>
              </div>
            </div>
          ))}
          {accounts.length === 0 && !connecting && (
            <div className="col-span-full rounded-lg border border-dashed border-slate-200 bg-white p-6 text-center text-sm text-slate-400">
              No accounts connected yet.
            </div>
          )}
        </div>
      </section>

      {/* Composer */}
      <section className="mb-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">
          Schedule a post
        </h2>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <textarea
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="What do you want to share?"
            rows={3}
            className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
          />
          <p className="mt-3 mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">
            Post to {targets.size > 0 && `(${targets.size})`}
          </p>
          <div className="flex flex-wrap gap-2">
            {accounts.length === 0 && (
              <span className="text-xs text-slate-400">Connect an account first.</span>
            )}
            {accounts.map((a) => (
              <button
                key={a.id}
                onClick={() => toggleTarget(a.id)}
                className={`rounded-full border px-3 py-1 text-xs ${
                  targets.has(a.id)
                    ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                {LABELS[a.platform] ?? a.platform} · {a.handle}
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label className="text-xs text-slate-500">
              Schedule for{" "}
              <input
                type="datetime-local"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="rounded-md border border-slate-300 px-2 py-1 text-sm"
              />
            </label>
            <button
              onClick={savePost}
              disabled={postBusy}
              className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {scheduledAt ? "Schedule post" : "Save draft"}
            </button>
          </div>
        </div>
      </section>

      {/* Queue */}
      <section>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Posts</h2>
        <div className="space-y-2">
          {posts.map((p) => (
            <div
              key={p.id}
              className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm text-slate-800">{p.captionPreview || "(no caption)"}</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  {p.targetCount} target{p.targetCount === 1 ? "" : "s"}
                  {p.scheduledAt && ` · ${new Date(p.scheduledAt).toLocaleString()}`}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    STATUS_STYLES[p.status] ?? "bg-slate-100 text-slate-500"
                  }`}
                >
                  {p.status.toLowerCase()}
                </span>
                {p.status !== "PUBLISHED" && p.status !== "PUBLISHING" && (
                  <button
                    onClick={() => publishNow(p.id)}
                    className="text-xs font-medium text-emerald-700 hover:underline"
                  >
                    Publish now
                  </button>
                )}
                <button
                  onClick={() => removePost(p.id)}
                  className="text-xs text-red-600 hover:underline"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
          {posts.length === 0 && (
            <div className="rounded-lg border border-dashed border-slate-200 bg-white p-6 text-center text-sm text-slate-400">
              No posts yet. Compose one above.
            </div>
          )}
        </div>
      </section>
    </DashboardShell>
  );
}
