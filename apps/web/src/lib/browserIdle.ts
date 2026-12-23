import { platformOriginsFor } from "@nexaflow/shared";
import { decodeJwtPayload } from "./jwtDecode";

export const WEB_IDLE_TIMEOUT_MS = 10 * 60_000;
export const WEB_IDLE_WARNING_MS = 60_000;
export const OWNED_CALL_ACTIVITY_EVENT = "nexaflow:owned-call-activity";
export interface BrowserIdleRecord { lastActivityAt: number; timeoutMs: number; expired?: boolean }

/** Display/race-guard identity only; the API validates the actual credentials. */
export function browserIdleKey(access: string | null, refresh: string | null): string | null {
  const payload = decodeJwtPayload(access);
  if (!payload?.userId) return null;
  if (typeof payload.platformSessionId === "string") return `nx_idle:platform:${payload.platformSessionId}`;
  const original = decodeJwtPayload(refresh);
  // ss is preserved by refresh rotation. An older refresh's iat is used only
  // when ss is unavailable; the saved record still survives access rotation.
  return `nx_idle:local:${JSON.stringify([payload.actorUserId ?? payload.userId, payload.tenantId, payload.role, payload.authSessionVersion ?? 0, original?.ss ?? (typeof original?.iat === "number" ? original.iat * 1000 : (payload.iat ?? 0) * 1000)])}`;
}
export function readBrowserIdle(key: string): BrowserIdleRecord | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? "null") as BrowserIdleRecord | null;
    return value && Number.isSafeInteger(value.lastActivityAt) && value.lastActivityAt > 0 &&
      value.timeoutMs >= 5 * 60_000 && value.timeoutMs <= WEB_IDLE_TIMEOUT_MS ? value : null;
  } catch { return null; }
}
export function writeBrowserIdle(key: string, value: BrowserIdleRecord): void {
  try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* In-memory deadline still applies. */ }
}
export function browserIdleExpired(record: BrowserIdleRecord, now = Date.now()): boolean {
  return Boolean(record.expired) || now < record.lastActivityAt || now - record.lastActivityAt >= record.timeoutMs;
}
/** Local/custom-domain refresh must not restart an expired browser on reload. */
export function localBrowserIdleExpired(access: string | null, refresh: string | null): boolean {
  const key = browserIdleKey(access, refresh);
  const record = key ? readBrowserIdle(key) : null;
  return record ? browserIdleExpired(record) : false;
}

const PLATFORM_SIGN_OUT_KEY = "nx_idle:platform-sign-out";
const PLATFORM_SIGN_OUT_COOKIE_PREFIX = "nx_idle_sign_out_";
function platformSignOutDomain(): string | null {
  if (typeof window === "undefined") return null;
  const origins = platformOriginsFor(window.location?.origin ?? "");
  return origins ? new URL(origins.login).hostname.replace(/^login\./, "") : null;
}
function blockedPlatformIds(): string[] {
  const ids: string[] = [];
  try { const local = window.localStorage.getItem(PLATFORM_SIGN_OUT_KEY); if (local) ids.push(local); } catch { /* Shared cookie can still protect canonical origins. */ }
  try {
    if (platformSignOutDomain()) for (const item of document.cookie.split(";")) {
      const [name, value] = item.trim().split("=");
      const id = name.startsWith(PLATFORM_SIGN_OUT_COOKIE_PREFIX) ? name.slice(PLATFORM_SIGN_OUT_COOKIE_PREFIX.length) : "";
      if (value === "1" && /^[A-Za-z0-9_-]{1,128}$/.test(id)) ids.push(id);
    }
  } catch { /* Same-origin marker survives restricted cookie access. */ }
  return ids;
}
/** Client race guard across sibling origins; contains non-secret ids only. */
export function capturePlatformSignOutState(): string {
  return JSON.stringify([...new Set(blockedPlatformIds())].sort());
}

/** A failed revocation must remain signed out across redirects/reloads, including
 * canonical sibling origins. The shared marker is only a non-secret session id. */
export function rememberPlatformSignOut(access: string | null): void {
  const id = decodeJwtPayload(access)?.platformSessionId;
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return;
  try { window.localStorage.setItem(PLATFORM_SIGN_OUT_KEY, id); } catch { /* Shared cookie is the cross-origin fallback. */ }
  const domain = platformSignOutDomain();
  try { if (domain) document.cookie = `${PLATFORM_SIGN_OUT_COOKIE_PREFIX}${id}=1; Domain=${domain}; Path=/; SameSite=Strict; Secure; Max-Age=86400`; } catch { /* Local fallback remains; revocation must still run. */ }
}
export function platformBrowserSignOutBlocked(access: string | null): boolean {
  const ids = blockedPlatformIds();
  if (!ids.length) return false;
  const installed = decodeJwtPayload(access)?.platformSessionId;
  return typeof installed !== "string" || ids.includes(installed);
}
/** Only a newly established, different browser login releases the old block. */
export function acceptNewPlatformSignIn(access: string): void {
  const ids = blockedPlatformIds();
  const installed = decodeJwtPayload(access)?.platformSessionId;
  if (!ids.length || typeof installed !== "string" || ids.includes(installed)) return;
  try { window.localStorage.removeItem(PLATFORM_SIGN_OUT_KEY); } catch { /* Shared marker cleanup still applies. */ }
  const domain = platformSignOutDomain();
  try {
    if (domain) for (const id of new Set(ids)) document.cookie = `${PLATFORM_SIGN_OUT_COOKIE_PREFIX}${id}=; Domain=${domain}; Path=/; SameSite=Strict; Secure; Max-Age=0`;
  } catch { /* Cleanup must not fail an explicit sign-in. */ }
}

/** Confirmed server revocation can release only the captured session's marker. */
export function confirmPlatformSignOut(access: string | null): void {
  const id = decodeJwtPayload(access)?.platformSessionId;
  if (typeof id !== "string") return;
  try { if (window.localStorage.getItem(PLATFORM_SIGN_OUT_KEY) === id) window.localStorage.removeItem(PLATFORM_SIGN_OUT_KEY); } catch { /* Best effort after confirmed revocation. */ }
  try {
    const domain = platformSignOutDomain();
    if (domain) document.cookie = `${PLATFORM_SIGN_OUT_COOKIE_PREFIX}${id}=; Domain=${domain}; Path=/; SameSite=Strict; Secure; Max-Age=0`;
  } catch { /* Retaining a marker is safer than failing logout. */ }
}
