"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { API_BASE, AUTH_TOKEN_CHANGED_EVENT, browserSessionIsCurrent, captureBrowserSession, getBrowserAccessToken, logout, tokenStore } from "../lib/api";
import { browserIdleExpired, browserIdleKey, OWNED_CALL_ACTIVITY_EVENT, platformBrowserSignOutBlocked, readBrowserIdle, WEB_IDLE_TIMEOUT_MS, WEB_IDLE_WARNING_MS, writeBrowserIdle, type BrowserIdleRecord } from "../lib/browserIdle";
import { decodeJwtPayload } from "../lib/jwtDecode";
import { isPlatformSessionOrigin, loginHref } from "../lib/platformOrigins";
import { usePortalAppearance } from "./PortalAppearance";

interface IdleView { phase: "active" | "checking" | "offline" | "locked"; remaining: number; message?: string }
interface ActivityStatus { sessionId: string; lastActivityAt: number; idleTimeoutMs: number; serverNow: number }
const initialView: IdleView = { phase: "active", remaining: WEB_IDLE_TIMEOUT_MS };

/** One root boundary covers every portal. Requests, sockets and animation do not
 * count as activity. A warning gives time to save work before access is locked. */
export function SessionIdleBoundary({ children }: { children: ReactNode }) {
  const { dark } = usePortalAppearance();
  const [view, setView] = useState<IdleView>(initialView);
  const [revision, setRevision] = useState(0);
  const revoking = useRef<{ identity: string | null; platformId: string | null } | null>(null);
  const actions = useRef<{ resume: () => void; signOut: () => void; retry: () => void }>({ resume() {}, signOut() {}, retry() {} });
  useEffect(() => {
    let observed = "";
    const changed = () => {
      const session = captureBrowserSession();
      const signature = `${session.generation}:${session.identity}:${browserIdleKey(session.access, session.refresh)}`;
      if (signature !== observed) { observed = signature; setRevision(value => value + 1); }
    };
    changed();
    window.addEventListener(AUTH_TOKEN_CHANGED_EVENT, changed);
    const storage = (event: StorageEvent) => { if (event.key === "nx_access" || event.key === "nx_refresh" || event.key === null) changed(); };
    window.addEventListener("storage", storage);
    return () => { window.removeEventListener(AUTH_TOKEN_CHANGED_EVENT, changed); window.removeEventListener("storage", storage); };
  }, []);

  useEffect(() => {
    const session = captureBrowserSession();
    const key = browserIdleKey(session.access, session.refresh);
    if (!key || !session.access) {
      if (revoking.current) {
        setView({ phase: "locked", remaining: 0, message: "The session is closed on this device. Retry sign out if the connection was interrupted." });
        actions.current.retry = () => {
          const expected = revoking.current?.platformId;
          const close = expected ? fetch(`${API_BASE}/api/v1/auth/platform-session/logout`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: expected }), signal: AbortSignal.timeout(8_000) }).then(response => { if (!response.ok) throw new Error("Sign out unavailable"); }) : Promise.resolve();
          void close.then(() => window.location.replace(loginHref())).catch(() => setView({ phase: "locked", remaining: 0, message: "Still offline. Reconnect and retry sign out." }));
        };
      } else setView(initialView);
      return;
    }
    if (revoking.current && revoking.current.identity !== session.identity) revoking.current = null;
    const payload = decodeJwtPayload(session.access);
    const platformId = isPlatformSessionOrigin() && typeof payload?.platformSessionId === "string" ? payload.platformSessionId : null;
    let record: BrowserIdleRecord = readBrowserIdle(key) ?? { lastActivityAt: Date.now(), timeoutMs: WEB_IDLE_TIMEOUT_MS };
    let disposed = false, pending = false, signingOut = false, ownedCall = false, lastSync = 0, lastTouch = 0, lastAttempt = 0, verified = !platformId;
    let currentPhase: IdleView["phase"] = platformId ? "checking" : "active";
    const current = () => !disposed && browserSessionIsCurrent(session);
    const render = (phase: IdleView["phase"] = "active", message?: string) => {
      if (phase === "active" && !verified) phase = "checking";
      currentPhase = phase;
      if (current()) setView({ phase, remaining: Math.max(0, record.lastActivityAt + record.timeoutMs - Date.now()), message });
    };
    const signOut = async () => {
      if (!current() || signingOut) return;
      revoking.current = { identity: session.identity, platformId };
      signingOut = true; record = { ...record, expired: true }; writeBrowserIdle(key, record); render("locked", "Signing out securely…");
      try {
        await logout();
        if (!tokenStore.getAccess() && revoking.current?.identity === session.identity) window.location.replace(loginHref());
      } catch {
        // Even if revocation failed, logout cleared local credentials. Do not
        // remount protected children and silently bootstrap the cookie again.
        if (!disposed) setView({ phase: "locked", remaining: 0, message: "Connection lost while signing out. Retry to close this browser session." });
      } finally { signingOut = false; }
    };
    const status = async (touch = false, force = false) => {
      if (!platformId || !current() || pending || signingOut) return;
      if (!touch && !force && lastAttempt && Date.now() - lastAttempt < 20_000) return;
      pending = true; lastAttempt = Date.now(); lastSync = Date.now();
      try {
        const access = await getBrowserAccessToken(false, session);
        if (!current()) return;
        if (!access && platformBrowserSignOutBlocked(session.access)) { await signOut(); return; }
        if (touch && !access) return;
        const response = await fetch(`${API_BASE}/api/v1/auth/platform-session/activity`, {
          method: touch ? "POST" : "GET", credentials: "include", cache: "no-store",
          headers: { ...(access ? { Authorization: `Bearer ${access}` } : {}), ...(touch ? { "Content-Type": "application/json" } : {}) },
          body: touch ? "{}" : undefined, signal: AbortSignal.timeout(8_000),
        });
        if (!current()) return;
        if (response.status === 401 || response.status === 403) { await signOut(); return; }
        if (!response.ok) throw new Error("Session check unavailable");
        const result = await response.json() as { success: boolean; data: ActivityStatus };
        if (!current()) return;
        const data = result.data;
        if (!result.success || !data || data.sessionId !== platformId) {
          // A replacement cookie belongs to another login. Clear only this
          // origin's captured tokens; never revoke the new account's cookie.
          tokenStore.clear(); window.location.replace(loginHref()); return;
        }
        const left = data.lastActivityAt + data.idleTimeoutMs - data.serverNow;
        if (!Number.isSafeInteger(data.serverNow) || !Number.isSafeInteger(data.lastActivityAt) ||
            data.idleTimeoutMs < 300_000 || data.idleTimeoutMs > WEB_IDLE_TIMEOUT_MS || left <= 0 || left > data.idleTimeoutMs) throw new Error("Invalid session deadline");
        record = { lastActivityAt: Date.now() - (data.idleTimeoutMs - left), timeoutMs: data.idleTimeoutMs };
        verified = true; writeBrowserIdle(key, record); lastSync = Date.now(); render();
      } catch {
        if (current() && (!verified || browserIdleExpired(record))) render("offline", "Your session needs a connection check. Workspace access is locked.");
      } finally { pending = false; }
    };
    const activity = () => {
      if (!current() || document.visibilityState !== "visible" || signingOut || record.expired || browserIdleExpired(record)) return;
      // Once the warning opens, only its explicit continue action can resume.
      if (record.lastActivityAt + record.timeoutMs - Date.now() <= WEB_IDLE_WARNING_MS) return;
      if (platformId) {
        if (Date.now() - lastTouch >= 15_000) { lastTouch = Date.now(); void status(true); }
      } else { record = { ...record, lastActivityAt: Date.now() }; writeBrowserIdle(key, record); render(); }
    };
    const resume = () => {
      if (!current() || browserIdleExpired(record)) { void tick(); return; }
      if (platformId) void status(true);
      else { record = { ...record, lastActivityAt: Date.now() }; writeBrowserIdle(key, record); render(); }
    };
    const tick = async () => {
      if (!current() || signingOut) return;
      const shared = readBrowserIdle(key);
      if (shared && (shared.expired || shared.lastActivityAt > record.lastActivityAt)) record = shared;
      if (browserIdleExpired(record)) {
        if (currentPhase !== "offline" && currentPhase !== "locked") render("checking");
        if (platformId && !record.expired && (pending || (lastAttempt && Date.now() - lastAttempt < 20_000))) return;
        // A different canonical origin may have extended the server lease.
        // Resolve that read-only check before deciding to log the browser out.
        if (platformId && !record.expired) await status(); else await signOut();
        return;
      }
      if (ownedCall && Date.now() - lastTouch >= 15_000) {
        // A locally owned, connected RTC call is actual ongoing work. Ringing,
        // another agent's call and polling never set this flag. A connected
        // local call remains work while the operator takes notes in another tab.
        lastTouch = Date.now();
        if (platformId) await status(true);
        else { record = { ...record, lastActivityAt: Date.now() }; writeBrowserIdle(key, record); }
      } else if (platformId && Date.now() - lastSync >= 20_000) await status();
      if (!browserIdleExpired(record)) render();
    };
    actions.current = { resume, signOut: () => { void signOut(); }, retry: () => { if (tokenStore.getAccess()) { if (platformId) { render("checking"); void status(false, true); } else void tick(); } else { void logout().then(() => window.location.replace(loginHref())).catch(() => setView({ phase: "locked", remaining: 0, message: "Still offline. Please reconnect and retry sign out." })); } } };
    const trustedActivity = (event: Event) => { if (event.isTrusted) activity(); };
    const sync = () => { void tick(); };
    const storage = (event: StorageEvent) => { if (event.key === key || event.key === null) sync(); };
    const call = (event: Event) => {
      const detail = (event as CustomEvent<{ identity?: string; active?: boolean }>).detail;
      ownedCall = detail?.identity === session.identity && detail.active === true;
    };
    for (const name of ["pointerdown", "keydown", "touchstart", "wheel"]) window.addEventListener(name, trustedActivity, { passive: true });
    window.addEventListener("storage", storage); window.addEventListener("focus", sync); window.addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", sync); window.addEventListener(OWNED_CALL_ACTIVITY_EVENT, call);
    writeBrowserIdle(key, record);
    if (platformId) { render("checking"); void status(); } else void tick();
    const timer = window.setInterval(sync, 1000);
    return () => {
      disposed = true; window.clearInterval(timer);
      for (const name of ["pointerdown", "keydown", "touchstart", "wheel"]) window.removeEventListener(name, trustedActivity);
      window.removeEventListener("storage", storage); window.removeEventListener("focus", sync); window.removeEventListener("pageshow", sync);
      document.removeEventListener("visibilitychange", sync); window.removeEventListener(OWNED_CALL_ACTIVITY_EVENT, call);
    };
  }, [revision]);

  const warning = view.phase === "active" && view.remaining <= WEB_IDLE_WARNING_MS;
  const locked = view.phase !== "active";
  return <>{view.phase !== "locked" && <div style={{ display: locked ? "none" : "contents" }} inert={locked} aria-hidden={locked}>{children}</div>}{(warning || locked) && <Dialog.Root open><Dialog.Portal>
    <Dialog.Overlay className="fixed inset-0 z-[1100] bg-black/50" />
    <Dialog.Content role="alertdialog" data-testid="session-idle-dialog" data-portal-appearance={dark ? "dark" : "light"}
      onEscapeKeyDown={event => event.preventDefault()} onInteractOutside={event => event.preventDefault()}
      className="nx-console fixed left-1/2 top-1/2 z-[1101] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-[var(--nx-border)] p-6 text-[var(--nx-text)] shadow-xl">
      <Dialog.Title className="text-lg font-semibold">{warning ? "Still working?" : view.phase === "checking" ? "Checking your session" : "Workspace locked"}</Dialog.Title>
      <Dialog.Description className="mt-2 text-sm text-[var(--nx-muted)]">{warning ? `You will be signed out in ${Math.ceil(view.remaining / 1000)} seconds after inactivity. Stay signed in to save any unfinished work.` : view.message ?? "Verifying the inactivity deadline before opening your workspace."}</Dialog.Description>
      <div className="mt-5 flex flex-wrap gap-3">{warning ? <><button type="button" className="nx-workspace-button-primary min-h-10 rounded-xl border px-4 py-2 text-sm font-semibold" onClick={() => actions.current.resume()}>Stay signed in</button><button type="button" className="nx-workspace-button min-h-10 rounded-xl border px-4 py-2 text-sm" onClick={() => actions.current.signOut()}>Sign out</button></> : (view.phase === "locked" || view.phase === "offline") && <button type="button" className="nx-workspace-button-primary min-h-10 rounded-xl border px-4 py-2 text-sm font-semibold" onClick={() => actions.current.retry()}>Retry session check / sign out</button>}</div>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>}</>;
}
