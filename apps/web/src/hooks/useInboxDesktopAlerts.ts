"use client";

import { useEffect, useRef } from "react";
import { tokenStore } from "../lib/api";
import { inspectBrowserPush, type BrowserPushUser } from "../lib/browserPush";
import { isImpersonating } from "../lib/jwtDecode";

const preferencePrefix = "nx:inbox-desktop-alerts";
const recentAlertMs = 20_000;

function preferenceKey(user: BrowserPushUser) {
  return `${preferencePrefix}:${user.tenantId}:${user.id}`;
}

export function canUseInboxDesktopAlerts(user: BrowserPushUser) {
  return !!user.tenantId && typeof window !== "undefined" && window.isSecureContext &&
    "Notification" in window && !isImpersonating(tokenStore.getAccess());
}

export function inboxDesktopAlertsEnabled(user: BrowserPushUser) {
  if (!canUseInboxDesktopAlerts(user)) return false;
  try {
    return localStorage.getItem(preferenceKey(user)) === "on";
  } catch {
    return false;
  }
}

export function setInboxDesktopAlertsEnabled(user: BrowserPushUser, enabled: boolean) {
  if (!canUseInboxDesktopAlerts(user)) throw new Error("Desktop notifications are unavailable.");
  const key = preferenceKey(user);
  if (enabled) localStorage.setItem(key, "on");
  else localStorage.removeItem(key);
}

function claimAlert(user: BrowserPushUser, scope: string, before: number, unread: number) {
  const key = `${preferenceKey(user)}:recent`;
  const now = Date.now();
  try {
    const raw = localStorage.getItem(key);
    const recent = raw ? JSON.parse(raw) as { scope: string; before: number; unread: number; at: number } : null;
    if (recent?.scope === scope && recent.before === before && recent.unread === unread &&
        now >= recent.at && now - recent.at < recentAlertMs) return false;
    localStorage.setItem(key, JSON.stringify({ scope, before, unread, at: now }));
    return true;
  } catch {
    return false;
  }
}

export function useInboxDesktopAlerts(user: BrowserPushUser, scope: string, unread: number | undefined) {
  const { id, tenantId } = user;
  const previous = useRef<{ scope: string; unread: number } | null>(null);
  const currentNotice = useRef<Notification | null>(null);

  useEffect(() => () => {
    currentNotice.current?.close();
    currentNotice.current = null;
  }, [scope, id, tenantId]);

  useEffect(() => {
    const before = previous.current;
    previous.current = unread === undefined ? null : { scope, unread };
    const owner = { id, tenantId };
    if (unread === undefined || !before || before.scope !== scope || unread <= before.unread ||
        document.visibilityState !== "hidden" || !inboxDesktopAlertsEnabled(owner) ||
        Notification.permission !== "granted") return;

    const controller = new AbortController();
    const previousUnread = before.unread;
    const currentUnread = unread;
    function notify() {
      if (controller.signal.aborted || document.visibilityState !== "hidden" ||
          !inboxDesktopAlertsEnabled(owner) || Notification.permission !== "granted" ||
          !claimAlert(owner, scope, previousUnread, currentUnread)) return;
      currentNotice.current?.close();
      const notice = new Notification("Nexa Flow", {
        body: "You have a new unread WhatsApp chat.",
        tag: "nexaflow-inbox",
      });
      notice.onclick = () => {
        window.focus();
        notice.close();
      };
      currentNotice.current = notice;
    }
    // Recheck only when a scoped count increases, so Firebase being enabled
    // after the tab opened does not cause a second alert path.
    void inspectBrowserPush(owner, controller.signal).then((status) => {
      if (status.kind !== "unconfigured" || status.canDisable) return;
      if ("locks" in navigator) return navigator.locks.request(preferenceKey(owner), notify);
      return notify();
    }).catch(() => { /* The browser or push status can become unavailable. */ });
    return () => controller.abort();
  }, [id, scope, tenantId, unread]);
}
