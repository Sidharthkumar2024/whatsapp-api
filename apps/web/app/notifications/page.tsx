"use client";

// In-app notification center — per-user feed backed by /api/v1/notifications.
// A user only ever sees their own notifications (server-scoped to the caller).

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../src/hooks/useAuth";
import { DashboardShell } from "../../src/components/DashboardShell";
import { refreshHeaderNotifications } from "../../src/components/HeaderAccountActions";
import { BrowserPushSettings } from "../../src/components/BrowserPushSettings";
import { api, ApiClientError } from "../../src/lib/api";

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  linkUrl: string | null;
  read: boolean;
  createdAt: string;
}

interface NotificationList {
  items: NotificationItem[];
  unreadCount: number;
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function NotificationsPage() {
  const { user, loading, signOut } = useAuth({ required: true });

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      const qs = unreadOnly ? "?unreadOnly=true" : "";
      const data = await api.get<NotificationList>(`/api/v1/notifications${qs}`);
      setItems(data.items);
      setUnread(data.unreadCount);
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? `Failed to load notifications: ${e.message}`
          : "Failed to load notifications.",
      );
    } finally {
      setBusy(false);
    }
  }, [unreadOnly]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  async function markRead(id: string) {
    // Optimistic — reflect immediately, then reconcile the unread count.
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    setUnread((u) => Math.max(0, u - 1));
    try {
      await api.post(`/api/v1/notifications/${id}/read`, {});
      refreshHeaderNotifications();
    } catch {
      void load();
    }
  }

  async function markAllRead() {
    setBusy(true);
    try {
      await api.post(`/api/v1/notifications/read-all`, {});
      refreshHeaderNotifications();
      await load();
    } catch (e) {
      setErr(
        e instanceof ApiClientError
          ? `Failed to mark all read: ${e.message}`
          : "Failed to mark all read.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return <div className="p-10 text-sm text-slate-500">Loading…</div>;
  }

  const shown = unreadOnly ? items.filter((n) => !n.read) : items;
  const showBrowserSettings = user.role === "BUSINESS_ADMIN" || user.role === "TEAM_LEAD" || user.role === "AGENT";

  return (
    <DashboardShell user={user} signOut={signOut}>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
          {unread > 0 && (
            <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-xs font-semibold text-white">
              {unread} unread
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => setUnreadOnly(e.target.checked)}
              className="rounded border-slate-300"
            />
            Unread only
          </label>
          <button
            type="button"
            onClick={() => void markAllRead()}
            disabled={busy || unread === 0}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            Mark all read
          </button>
        </div>
      </header>

      {showBrowserSettings && <BrowserPushSettings key={`${user.tenantId}:${user.id}`} user={user} />}

      {err && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {err}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        {shown.length === 0 && !busy && (
          <div className="px-4 py-12 text-center text-sm text-slate-500">
            {unreadOnly ? "No unread notifications." : "You're all caught up."}
          </div>
        )}
        <ul className="divide-y divide-slate-100">
          {shown.map((n) => {
            const inner = (
              <div className="flex items-start gap-3">
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                    n.read ? "bg-transparent" : "bg-indigo-500"
                  }`}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-3">
                    <p
                      className={`truncate text-sm ${
                        n.read ? "text-slate-600" : "font-semibold text-slate-900"
                      }`}
                    >
                      {n.title}
                    </p>
                    <span className="shrink-0 text-[11px] text-slate-400">
                      {formatDateTime(n.createdAt)}
                    </span>
                  </div>
                  {n.body && (
                    <p className="mt-0.5 text-sm text-slate-500">{n.body}</p>
                  )}
                </div>
              </div>
            );
            return (
              <li key={n.id} className={n.read ? "" : "bg-indigo-50/40"}>
                {n.linkUrl ? (
                  <a
                    href={n.linkUrl}
                    onClick={() => {
                      if (!n.read) void markRead(n.id);
                    }}
                    className="block px-4 py-3 hover:bg-slate-50"
                  >
                    {inner}
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      if (!n.read) void markRead(n.id);
                    }}
                    className="block w-full px-4 py-3 text-left hover:bg-slate-50"
                  >
                    {inner}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </DashboardShell>
  );
}
