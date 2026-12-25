import type { ApiResponse, AuthTokens, AuthUserPublic } from "@nexaflow/shared";
import { acceptNewPlatformSignIn, capturePlatformSignOutState, confirmPlatformSignOut, localBrowserIdleExpired, platformBrowserSignOutBlocked, rememberPlatformSignOut } from "./browserIdle";
import { resolveApiBase } from "./apiBase";
import { decodeJwtPayload, isImpersonating } from "./jwtDecode";
import { platformWebHost } from "@nexaflow/shared";
import { reportSave } from "./saveSignal";
import { currentWebOrigin, isPlatformSessionOrigin } from "./platformOrigins";

export const API_BASE = resolveApiBase();

const ACCESS_KEY = "nx_access";
const REFRESH_KEY = "nx_refresh";
// During a support/impersonation session, the operator's original tokens are
// parked here so the persistent banner can restore them without re-login.
// Key names stay unchanged for backwards compatibility with active sessions.
const STASHED_ACCESS_KEY = "nx_admin_access";
const STASHED_REFRESH_KEY = "nx_admin_refresh";
export const AUTH_TOKEN_CHANGED_EVENT = "nexaflow:auth-token-changed";

// This identity is a client-side race guard; the API still verifies every JWT.
function tokenIdentity(token: string | null): string | null {
  if (!token) return null;
  try {
    const payload = decodeJwtPayload(token);
    if (typeof payload?.userId !== "string") return token;
    return JSON.stringify([payload.userId, payload.tenantId, payload.role, payload.platformSessionId,
      payload.authSessionVersion ?? 0, payload.actorUserId, payload.actorRole, payload.supportAccessGrantId]);
  } catch { return token; }
}
let sessionGeneration = 0;
let storageWindow: Window | undefined;
export interface BrowserSessionSnapshot { generation: number; access: string | null; refresh: string | null; identity: string | null }
export function captureBrowserSession(): BrowserSessionSnapshot {
  if (typeof window !== "undefined" && window !== storageWindow && typeof window.addEventListener === "function") {
    storageWindow = window;
    window.addEventListener("storage", event => {
      if (event.key === null || (event.key === ACCESS_KEY && tokenIdentity(event.oldValue) !== tokenIdentity(event.newValue))) sessionGeneration += 1;
    });
  }
  const access = tokenStore.getAccess();
  return { generation: sessionGeneration, access, refresh: tokenStore.getRefresh(), identity: tokenIdentity(access) };
}
function sameBrowserSession(left: BrowserSessionSnapshot, right: BrowserSessionSnapshot): boolean {
  if (left.generation !== right.generation || left.identity !== right.identity) return false;
  // Unknown/anonymous identities cannot prove rotation. Compare the entire pair,
  // including raw changes made by another tab before its storage event arrives.
  return left.identity !== null || (left.access === right.access && left.refresh === right.refresh);
}
export function browserSessionIsCurrent(session: BrowserSessionSnapshot): boolean {
  return sameBrowserSession(session, captureBrowserSession());
}
export function assertBrowserSessionCurrent(session: BrowserSessionSnapshot): void {
  if (!browserSessionIsCurrent(session)) throw new ApiClientError("SESSION_CHANGED", 409, "The browser account changed. Please try again.");
}
function bindInstalledSession(session: BrowserSessionSnapshot, access: string, refresh: string | null): void {
  const installed = { generation: sessionGeneration, access, refresh, identity: tokenIdentity(access) };
  assertBrowserSessionCurrent(installed);
  Object.assign(session, installed);
}
function sessionMatchesExactly(session: BrowserSessionSnapshot): boolean {
  return session.generation === sessionGeneration && session.access === tokenStore.getAccess() && session.refresh === tokenStore.getRefresh();
}
function restoreMatchingOperator(session: BrowserSessionSnapshot, accessToken: string): boolean {
  if (typeof window === "undefined" || !sessionMatchesExactly(session) || !isImpersonating(session.access)) return false;
  const parked = window.localStorage.getItem(STASHED_ACCESS_KEY);
  if (!parked || tokenIdentity(parked) !== tokenIdentity(accessToken)) return false;
  return tokenStore.restoreOperatorFromStash();
}
function noteTokenMutation(nextAccess: string | null): void {
  if (tokenIdentity(tokenStore.getAccess()) !== tokenIdentity(nextAccess)) {
    sessionGeneration += 1;
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(STASHED_ACCESS_KEY);
      window.localStorage.removeItem(STASHED_REFRESH_KEY);
    }
  }
}
function installPlatformAccess(accessToken: string, bootstrap = false, beforeNotify?: (installed: BrowserSessionSnapshot) => void, observedSignOut = capturePlatformSignOutState()): void {
  if (typeof window === "undefined") return;
  if (observedSignOut !== capturePlatformSignOutState()) throw new ApiClientError("SESSION_CHANGED", 409, "The browser sign-out state changed. Please try again.");
  if (!bootstrap) noteTokenMutation(accessToken);
  window.localStorage.setItem(ACCESS_KEY, accessToken);
  acceptNewPlatformSignIn(accessToken);
  window.localStorage.removeItem(REFRESH_KEY);
  beforeNotify?.(captureBrowserSession());
  window.dispatchEvent(new Event(AUTH_TOKEN_CHANGED_EVENT));
}

export const tokenStore = {
  getAccess(): string | null {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(ACCESS_KEY);
  },
  getRefresh(): string | null {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(REFRESH_KEY);
  },
  set(tokens: AuthTokens): void {
    if (typeof window === "undefined") return;
    noteTokenMutation(tokens.accessToken);
    window.localStorage.setItem(ACCESS_KEY, tokens.accessToken);
    window.localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
    window.dispatchEvent(new Event(AUTH_TOKEN_CHANGED_EVENT));
  },
  setPlatformAccess(accessToken: string): void { installPlatformAccess(accessToken); },
  clear(): void {
    if (typeof window === "undefined") return;
    sessionGeneration += 1;
    window.localStorage.removeItem(ACCESS_KEY);
    window.localStorage.removeItem(REFRESH_KEY);
    window.localStorage.removeItem(STASHED_ACCESS_KEY);
    window.localStorage.removeItem(STASHED_REFRESH_KEY);
    window.dispatchEvent(new Event(AUTH_TOKEN_CHANGED_EVENT));
  },
  /**
   * Park the current access/refresh pair under "admin" slots and load
   * the impersonation access token into the primary slot. Refresh is
   * NOT replaced — the impersonation access is short-lived (15 min,
   * same as a normal access) and not refreshable.
   */
  stashOperatorAndSetImpersonation(impersonationAccessToken: string): void {
    if (typeof window === "undefined") return;
    sessionGeneration += 1;
    window.localStorage.removeItem(STASHED_ACCESS_KEY);
    window.localStorage.removeItem(STASHED_REFRESH_KEY);
    const currentAccess = window.localStorage.getItem(ACCESS_KEY);
    const currentRefresh = window.localStorage.getItem(REFRESH_KEY);
    if (currentAccess) {
      window.localStorage.setItem(STASHED_ACCESS_KEY, currentAccess);
    }
    if (currentRefresh) {
      window.localStorage.setItem(STASHED_REFRESH_KEY, currentRefresh);
    }
    window.localStorage.setItem(ACCESS_KEY, impersonationAccessToken);
    window.dispatchEvent(new Event(AUTH_TOKEN_CHANGED_EVENT));
    // Refresh slot intentionally left as the admin's — if the
    // impersonation token expires mid-session, the next refresh
    // restores the admin context (which is the right safe default).
  },
  /**
   * Restore the parked admin tokens to the primary slots. No-op when
   * no stash is present.
   */
  restoreOperatorFromStash(): boolean {
    if (typeof window === "undefined") return false;
    const stashedAccess = window.localStorage.getItem(STASHED_ACCESS_KEY);
    const stashedRefresh = window.localStorage.getItem(STASHED_REFRESH_KEY);
    if (!stashedAccess && !stashedRefresh) return false;
    sessionGeneration += 1;
    if (!stashedAccess) window.localStorage.removeItem(ACCESS_KEY);
    if (!stashedRefresh) window.localStorage.removeItem(REFRESH_KEY);
    if (stashedAccess) {
      window.localStorage.setItem(ACCESS_KEY, stashedAccess);
      window.localStorage.removeItem(STASHED_ACCESS_KEY);
    }
    if (stashedRefresh) {
      window.localStorage.setItem(REFRESH_KEY, stashedRefresh);
      window.localStorage.removeItem(STASHED_REFRESH_KEY);
    }
    window.dispatchEvent(new Event(AUTH_TOKEN_CHANGED_EVENT));
    return true;
  },
};

export class ApiClientError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
    public retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

const AUTH_CHECK_TIMEOUT_MS = 15_000;
const MAX_RETRY_AFTER_SECONDS = 24 * 60 * 60;
function retryAfterSeconds(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) return Math.min(MAX_RETRY_AFTER_SECONDS, Math.ceil(seconds));
  const instant = Date.parse(value);
  const remaining = Math.ceil((instant - Date.now()) / 1000);
  return Number.isFinite(remaining) && remaining > 0 ? Math.min(MAX_RETRY_AFTER_SECONDS, remaining) : undefined;
}
function confirmedAuthRejection(error: unknown): boolean {
  return error instanceof ApiClientError && (error.status === 401 || error.status === 403);
}
function unavailableAuthCheck(error: unknown): ApiClientError {
  return new ApiClientError("AUTH_UNAVAILABLE", error instanceof ApiClientError ? error.status : 0,
    error instanceof ApiClientError && error.status === 429
      ? "Too many session checks. Wait briefly, then retry."
      : "Session verification is temporarily unavailable. Please retry.",
    error instanceof ApiClientError ? error.retryAfterSeconds : undefined);
}

interface FetchOpts extends RequestInit {
  auth?: boolean;
  json?: unknown;
}

async function request<T>(path: string, opts: FetchOpts = {}, retried = false, session = captureBrowserSession()): Promise<T> {
  const headers = new Headers(opts.headers ?? {});
  if (opts.json !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  if (opts.auth !== false) {
    const token = await getBrowserAccessToken(false, session);
    assertBrowserSessionCurrent(session);
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }

  assertBrowserSessionCurrent(session);
  const res = await fetch(`${API_BASE}${path}`, {
    ...opts,
    headers,
    body: opts.json !== undefined ? JSON.stringify(opts.json) : opts.body,
  });

  const text = await res.text();
  assertBrowserSessionCurrent(session);
  let parsed: ApiResponse<T> | null = null;
  try { parsed = text ? JSON.parse(text) as ApiResponse<T> : null; }
  catch {
    if (res.ok) throw new ApiClientError("INVALID_RESPONSE", res.status, "The server returned an unreadable response. Please retry.");
  }

  const hasData = parsed !== null && Object.prototype.hasOwnProperty.call(parsed, "data");
  // An access token can expire between the freshness check and the server.
  // Renew it once with the refresh token and replay the request.
  if (res.status === 401 && parsed?.error?.code === "TOKEN_EXPIRED" && opts.auth !== false && !retried &&
      !isPlatformSessionOrigin() && await refreshLocalAccessToken()) {
    assertBrowserSessionCurrent(session);
    return request<T>(path, opts, true, session);
  }
  if (!res.ok || !parsed?.success || !hasData) {
    const code = parsed?.error?.code ?? "UNKNOWN";
    // The API names the missing permission key; people need to know what to do.
    const message = res.status === 403 && parsed?.error?.message?.startsWith("Missing required permission")
      ? "Your role does not include this. Ask your account admin for access."
      : parsed?.error?.message ?? `Request failed (${res.status})`;
    throw new ApiClientError(code, res.status, message, retryAfterSeconds(res.headers.get("Retry-After")));
  }
  return parsed!.data as T;
}

/** Reads stay silent. A write reports how it ended to the shared confirmation card. */
async function write<T>(path: string, opts: FetchOpts): Promise<T> {
  reportSave({ phase: "start" });
  try {
    const data = await request<T>(path, opts);
    reportSave({ phase: "ok" });
    return data;
  } catch (error) {
    reportSave({ phase: "failed", message: error instanceof ApiClientError ? error.message : "That did not go through. Check your connection and try again." });
    throw error;
  }
}

export const api = {
  get: <T>(path: string, opts: FetchOpts = {}) =>
    request<T>(path, { ...opts, method: "GET" }),
  post: <T>(path: string, body?: unknown, opts: FetchOpts = {}) =>
    write<T>(path, { ...opts, method: "POST", json: body }),
  put: <T>(path: string, body?: unknown, opts: FetchOpts = {}) =>
    write<T>(path, { ...opts, method: "PUT", json: body }),
  patch: <T>(path: string, body?: unknown, opts: FetchOpts = {}) =>
    write<T>(path, { ...opts, method: "PATCH", json: body }),
  delete: <T>(path: string, opts: FetchOpts = {}) =>
    write<T>(path, { ...opts, method: "DELETE" }),
};

type PendingAccess = {
  session: BrowserSessionSnapshot;
  bootstrap?: BrowserSessionSnapshot;
  cleared?: BrowserSessionSnapshot;
  temporaryError?: ApiClientError;
  reattachOrigins?: Set<BrowserSessionSnapshot>;
  reattached?: BrowserSessionSnapshot;
  promise: Promise<string | null>;
};
let browserAccessRequest: PendingAccess | undefined;

function accessTokenIsFresh(token: string): boolean {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp, platformSessionId } = JSON.parse(window.atob(payload)) as { exp?: number; platformSessionId?: string };
    return Boolean(platformSessionId) && typeof exp === "number" && exp > Date.now() / 1000 + 10;
  } catch {
    return false;
  }
}

/** Client race check only: /platform-session/access authenticates the cookie.
 * Only a normal account's fresh new session may reattach an opted-in auth gate.
 * Ordinary requests continue to use the full identity, including the session ID.
 */
function samePrincipalReplacement(previous: string | null, next: string): boolean {
  const left = decodeJwtPayload(previous), right = decodeJwtPayload(next);
  if (!left || !right || !accessTokenIsFresh(next)) return false;
  const roles = ["SUPER_ADMIN", "WHITE_LABEL_ADMIN", "BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"];
  for (const claims of [left, right]) {
    if (typeof claims.userId !== "string" || !claims.userId || typeof claims.tenantId !== "string" || !claims.tenantId ||
        !roles.includes(claims.role ?? "") || typeof claims.platformSessionId !== "string" || !claims.platformSessionId ||
        typeof claims.authSessionVersion !== "number" || !Number.isSafeInteger(claims.authSessionVersion) || claims.authSessionVersion < 0 ||
        (claims.tokenUse !== undefined && claims.tokenUse !== "access") ||
        [claims.actorUserId, claims.actorRole, claims.actorAuthSessionVersion, claims.supportAccessGrantId].some(value => value !== undefined)) return false;
  }
  return left.userId === right.userId && left.tenantId === right.tenantId && left.role === right.role &&
    left.authSessionVersion === right.authSessionVersion && left.platformSessionId !== right.platformSessionId;
}

/** Seconds left on a JWT, or null when it cannot be read. */
function secondsLeft(token: string): number | null {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const { exp } = JSON.parse(window.atob(payload)) as { exp?: number };
    return typeof exp === "number" ? exp - Date.now() / 1000 : null;
  } catch {
    return null;
  }
}

let localRefreshRequest: PendingAccess | undefined;

/**
 * Renew the access token with the stored refresh token (origins without the
 * platform cookie session, such as white-label domains and local development).
 * The server rotates refresh tokens. Share one request in this tab and, when
 * available, hold an origin-wide browser lock until the rotated pair is saved.
 * A waiting tab then uses that pair instead of replaying its revoked refresh.
 */
export async function refreshLocalAccessToken(options: { reportTemporaryFailures?: boolean } = {}): Promise<string | null> {
  const session = captureBrowserSession(), refreshToken = session.refresh;
  if (!refreshToken) return null;
  if (localRefreshRequest && sessionMatchesExactly(localRefreshRequest.session)) return finishLocalAccess(localRefreshRequest, options.reportTemporaryFailures);
  const request: PendingAccess = { session, promise: Promise.resolve(null) };
  const signal = AbortSignal.timeout(AUTH_CHECK_TIMEOUT_MS);
  const renew = async (): Promise<string | null> => {
    if (!browserSessionIsCurrent(session)) return null;
    if (!sessionMatchesExactly(session)) return tokenStore.getAccess();
    const res = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }), cache: "no-store", signal,
    });
    const body = (await res.json().catch(() => null)) as ApiResponse<AuthTokens> | null;
    if (!browserSessionIsCurrent(session)) return null;
    const validTokens = res.ok && body?.success && typeof body.data?.accessToken === "string" && typeof body.data.refreshToken === "string" && Boolean(body.data.accessToken && body.data.refreshToken);
    if (!validTokens && res.status !== 401 && res.status !== 403 && sessionMatchesExactly(session)) {
      request.temporaryError = unavailableAuthCheck(new ApiClientError("AUTH_UNAVAILABLE", res.status,
        "Session renewal could not be confirmed.", retryAfterSeconds(res.headers.get("Retry-After"))));
    }
    if (validTokens && sessionMatchesExactly(session)) {
      if (tokenIdentity(body!.data!.accessToken) !== session.identity && !restoreMatchingOperator(session, body!.data!.accessToken)) return null;
      tokenStore.set(body!.data!);
    }
    if (!browserSessionIsCurrent(session)) return null;
    // A same-account rotation in another tab may already have replaced this pair.
    return tokenStore.getRefresh() !== refreshToken || validTokens ? tokenStore.getAccess() : null;
  };
  const renewAcrossTabs = async () => {
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    return locks ? locks.request(`nexaflow:auth-refresh:${API_BASE}`, { signal }, renew) : renew();
  };
  request.promise = renewAcrossTabs().catch(error => {
    if (sessionMatchesExactly(session)) request.temporaryError = unavailableAuthCheck(error);
    return null;
  }).finally(() => { if (localRefreshRequest === request) localRefreshRequest = undefined; });
  localRefreshRequest = request;
  return finishLocalAccess(request, options.reportTemporaryFailures);
}

async function finishLocalAccess(request: PendingAccess, reportTemporaryFailures?: boolean): Promise<string | null> {
  const token = await request.promise;
  if (reportTemporaryFailures && request.temporaryError && browserSessionIsCurrent(request.session)) throw request.temporaryError;
  return token;
}

export async function getBrowserAccessToken(
  force = false,
  origin?: BrowserSessionSnapshot,
  options: { acceptSessionClear?: boolean; reportTemporaryFailures?: boolean; acceptSamePrincipalReattachment?: boolean } = {},
): Promise<string | null> {
  const session = captureBrowserSession(), local = session.access;
  if (origin && !sameBrowserSession(origin, session)) return null;
  if (!isPlatformSessionOrigin()) {
    if (!local || localBrowserIdleExpired(local, session.refresh)) return null;
    const left = secondsLeft(local);
    if ((force || (left !== null && left < 30)) && session.refresh) {
      const renewed = await refreshLocalAccessToken(options);
      return browserSessionIsCurrent(session) ? renewed ?? tokenStore.getAccess() : null;
    }
    return local;
  }
  if (local && platformBrowserSignOutBlocked(local)) return null;
  if (!force && local && (accessTokenIsFresh(local) || (isImpersonating(local) && (secondsLeft(local) ?? 0) > 10))) return local;
  if (browserAccessRequest && sessionMatchesExactly(browserAccessRequest.session)) {
    return finishBrowserAccess(browserAccessRequest, origin, options.acceptSessionClear, options.reportTemporaryFailures, options.acceptSamePrincipalReattachment);
  }
  const observedSignOut = capturePlatformSignOutState();
  const request: PendingAccess = { session, promise: Promise.resolve(null) };
  request.promise = api.post<{ accessToken: string }>("/api/v1/auth/platform-session/access", {}, {
    auth: false, credentials: "include", cache: "no-store", signal: AbortSignal.timeout(AUTH_CHECK_TIMEOUT_MS),
  }).then(({ accessToken }) => {
    if (!browserSessionIsCurrent(session)) return null;
    if (typeof accessToken !== "string" || !accessToken) {
      if (sessionMatchesExactly(session)) request.temporaryError = unavailableAuthCheck(null);
      return null;
    }
    // A read-only cookie lookup may return an old session after an offline
    // signout. Never install that captured session. A verified different login
    // can release stale origin-local markers on sibling portals.
    if (observedSignOut !== capturePlatformSignOutState() || platformBrowserSignOutBlocked(accessToken)) return null;
    if (sessionMatchesExactly(session)) {
      const bootstrap = session.access === null && session.refresh === null;
      if (!bootstrap && tokenIdentity(accessToken) !== session.identity) {
        const gates = [...(request.reattachOrigins ?? [])].filter(gate => sameBrowserSession(gate, session) && browserSessionIsCurrent(gate));
        if (gates.length && samePrincipalReplacement(session.access, accessToken)) {
          installPlatformAccess(accessToken, false, installed => {
            request.reattached = installed;
            // Publish the receipt before synchronous auth listeners run. Only
            // these explicit gates adopt it; old action snapshots stay invalid.
            for (const gate of gates) Object.assign(gate, installed);
          }, observedSignOut);
          return request.reattached && browserSessionIsCurrent(request.reattached) ? accessToken : null;
        }
        // A cookie may have changed in another split-origin tab. Never silently
        // adopt its principal/session; only an explicit parked-operator return is safe.
        if (!restoreMatchingOperator(session, accessToken)) return null;
        installPlatformAccess(accessToken, false, undefined, observedSignOut);
        return null;
      }
      installPlatformAccess(accessToken, bootstrap, undefined, observedSignOut);
      if (bootstrap) request.bootstrap = { generation: session.generation, access: accessToken, refresh: null, identity: tokenIdentity(accessToken) };
    }
    return browserSessionIsCurrent(request.bootstrap ?? session) ? tokenStore.getAccess() : null;
  }).catch(error => {
    if (confirmedAuthRejection(error) && sessionMatchesExactly(session) && (session.access !== null || session.refresh !== null)) {
      // Keep proof of this request's own clear, without adopting a different
      // clear or account replacement triggered by the storage event handlers.
      request.cleared = { generation: session.generation + 1, access: null, refresh: null, identity: null };
      tokenStore.clear();
    } else if (!confirmedAuthRejection(error) && sessionMatchesExactly(session)) {
      request.temporaryError = unavailableAuthCheck(error);
    }
    return browserSessionIsCurrent(session) ? tokenStore.getAccess() : null;
  }).finally(() => { if (browserAccessRequest === request) browserAccessRequest = undefined; });
  browserAccessRequest = request;
  return finishBrowserAccess(request, origin, options.acceptSessionClear, options.reportTemporaryFailures, options.acceptSamePrincipalReattachment);
}

async function finishBrowserAccess(
  request: PendingAccess,
  origin?: BrowserSessionSnapshot,
  acceptSessionClear?: boolean,
  reportTemporaryFailures?: boolean,
  acceptSamePrincipalReattachment?: boolean,
): Promise<string | null> {
  if (acceptSamePrincipalReattachment && origin && sameBrowserSession(origin, request.session)) {
    (request.reattachOrigins ??= new Set()).add(origin);
  }
  const token = await request.promise;
  if (request.reattached) {
    return origin && request.reattachOrigins?.has(origin) && sameBrowserSession(origin, request.reattached) && browserSessionIsCurrent(origin) ? token : null;
  }
  if (reportTemporaryFailures && request.temporaryError && browserSessionIsCurrent(request.session)) throw request.temporaryError;
  if (!origin || browserSessionIsCurrent(origin)) return token;
  if (!sameBrowserSession(origin, request.session)) return null;
  if (token && request.bootstrap && browserSessionIsCurrent(request.bootstrap) && tokenIdentity(token) === request.bootstrap.identity) {
    // Only callers that joined this successful empty-storage bootstrap may adopt it.
    Object.assign(origin, request.bootstrap);
    return token;
  }
  if (!token && acceptSessionClear && request.cleared && browserSessionIsCurrent(request.cleared)) {
    // An auth gate can redirect after this clear. An account-scoped request
    // must still discard its action when the originating session is gone.
    Object.assign(origin, request.cleared);
  }
  return null;
}

export async function saveSignInTokens(tokens: AuthTokens, session = captureBrowserSession()): Promise<void> {
  const observedSignOut = capturePlatformSignOutState();
  assertBrowserSessionCurrent(session);
  if (platformWebHost(currentWebOrigin()) !== "login") {
    tokenStore.set(tokens);
    bindInstalledSession(session, tokens.accessToken, tokens.refreshToken);
    return;
  }
  const { accessToken } = await api.post<{ accessToken: string }>("/api/v1/auth/platform-session/establish", {
    refreshToken: tokens.refreshToken,
  }, {
    auth: false,
    credentials: "include",
    headers: { Authorization: `Bearer ${tokens.accessToken}` },
  });
  assertBrowserSessionCurrent(session);
  installPlatformAccess(accessToken, false, undefined, observedSignOut);
  bindInstalledSession(session, accessToken, null);
}

/**
 * Upload a file to send in a conversation, returning an absolute, publicly
 * servable URL. The /media/file route is public (unguessable id) so Meta can
 * fetch it; the reply endpoint requires an absolute URL. Raw-bytes POST — the
 * JSON api.post path can't carry binary.
 */
export async function uploadInboxMedia(
  file: File,
  kind: "image" | "video" | "audio" | "document",
): Promise<{ url: string; mimeType: string }> {
  return uploadWhatsAppMedia(file, kind, "upload");
}

export async function uploadCatalogImage(file: File) {
  return uploadWhatsAppMedia(file, "image", "catalog-upload");
}

export async function uploadEmailImage(file: File) {
  return uploadWhatsAppMedia(file, "image", "email-upload", false);
}

export async function uploadSocialPostImage(file: File, target?: "linkedin") {
  return uploadWhatsAppMedia(file, "image", "social-upload", true, target);
}

export async function uploadSocialPostVideo(file: File, target: boolean | "linkedin" = false) {
  return uploadWhatsAppMedia(file, "video", "social-video-upload", true, target === "linkedin" ? target : target ? "youtube" : undefined);
}

export async function loadSocialPostImage(reference: string, signal: AbortSignal): Promise<Blob> {
  const match = /^nexaflow-social:\/\/([a-z\d_-]+)\/([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}\.jpg)$/i.exec(reference);
  if (!match) throw new Error("Private image reference is invalid.");
  const session = captureBrowserSession();
  const token = await getBrowserAccessToken(false, session);
  assertBrowserSessionCurrent(session);
  const response = await fetch(`${API_BASE}/api/v1/media/social-private/${encodeURIComponent(match[1])}/${encodeURIComponent(match[2])}`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal, cache: "no-store" });
  assertBrowserSessionCurrent(session);
  if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "image/jpeg") throw new Error("Private image is unavailable.");
  const blob = await response.blob();
  assertBrowserSessionCurrent(session);
  if (blob.size > 5 * 1024 * 1024) throw new Error("Image preview exceeds the size limit.");
  return blob;
}

export async function uploadAdCreativeImage(file: File) {
  return uploadWhatsAppMedia(file, "image", "ad-creative-upload", false);
}

export type AdImageVariantFormat = "FEED" | "STORY" | "SQUARE";

export interface AdImageVariant {
  id: string;
  url: string;
  mimeType: string;
  width: number;
  height: number;
}

export async function generateAdImageVariants(
  file: File, format: AdImageVariantFormat, brief: string, signal: AbortSignal,
): Promise<{ model: string; format: AdImageVariantFormat; variants: AdImageVariant[] }> {
  const session = captureBrowserSession();
  const token = await getBrowserAccessToken(false, session);
  assertBrowserSessionCurrent(session);
  const response = await fetch(`${API_BASE}/api/v1/ad-creative/variants?format=${format}`, {
    method: "POST",
    headers: {
      "Content-Type": file.type,
      "X-Nexa-Creative-Brief": encodeURIComponent(brief),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: file,
    signal,
  });
  const payload = await response.json().catch(() => null) as ApiResponse<{
    model: string; format: AdImageVariantFormat; variants: AdImageVariant[];
  }> | null;
  assertBrowserSessionCurrent(session);
  if (!response.ok || !payload?.success || !payload.data) {
    throw new ApiClientError(
      payload?.error?.code ?? "UNKNOWN",
      response.status,
      payload?.error?.message ?? "Image variants could not be generated.",
    );
  }
  return payload.data;
}

export async function uploadFlowMedia(file: File, kind: "image" | "video" | "audio" | "document" | "sticker") {
  return uploadWhatsAppMedia(file, kind, "flow-upload");
}

export interface FlowMediaAsset {
  id: string;
  url: string;
  fileName: string;
  sizeBytes: number;
}

export async function listFlowMedia(kind: Parameters<typeof uploadFlowMedia>[1], signal: AbortSignal) {
  const assets = await api.get<FlowMediaAsset[]>(`/api/v1/media/flow-library?kind=${kind}`, { signal });
  return assets.map((asset) => ({ ...asset, url: resolveMediaUrl(asset.url) }));
}

export async function uploadCampaignGif(file: File) {
  return uploadWhatsAppMedia(file, "gif", "campaign-upload");
}

async function uploadWhatsAppMedia(
  file: File,
  kind: "image" | "video" | "audio" | "document" | "sticker" | "gif",
  path: "upload" | "flow-upload" | "campaign-upload" | "catalog-upload" | "email-upload" | "social-upload" | "social-video-upload" | "ad-creative-upload",
  absoluteUrl = true,
  target?: "youtube" | "linkedin",
): Promise<{ url: string; mimeType: string }> {
  const session = captureBrowserSession();
  const token = await getBrowserAccessToken(false, session);
  assertBrowserSessionCurrent(session);
  const qs = `?kind=${kind}&fileName=${encodeURIComponent(file.name || "file")}${target ? `&target=${target}` : ""}`;
  const res = await fetch(`${API_BASE}/api/v1/media/${path}${qs}`, {
    method: "POST",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: file,
  });
  const parsed = await res.json().catch(() => null) as ApiResponse<{ url: string; mimeType: string }> | null;
  assertBrowserSessionCurrent(session);
  if (!res.ok || !parsed?.success || !parsed.data) {
    throw new ApiClientError(
      parsed?.error?.code ?? "UNKNOWN",
      res.status,
      parsed?.error?.message ?? `Upload failed (${res.status})`,
    );
  }
  // storeMedia returns a relative /api/v1/media/file/... path; absolutize it.
  return {
    url: absoluteUrl ? resolveMediaUrl(parsed.data.url) : parsed.data.url,
    mimeType: parsed.data.mimeType,
  };
}

export function resolveMediaUrl(url: string) {
  return url.startsWith("/") ? `${API_BASE}${url}` : url;
}

// ----------------------------------------------------------------------------
// Auth helpers
// ----------------------------------------------------------------------------

export interface LoginResult extends AuthTokens {
  user: AuthUserPublic;
}

// Trusted devices (ADR-079): the browser keeps one token per account that
// lets it skip the two-step code for 30 days. Stored per email.
const TRUSTED_DEVICE_KEY = "nx_trusted_devices";

function readTrustedDevices(): Record<string, string> {
  try {
    const raw = localStorage.getItem(TRUSTED_DEVICE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeTrustedDevice(email: string, token: string | null) {
  try {
    const all = readTrustedDevices();
    if (token) all[email] = token;
    else delete all[email];
    localStorage.setItem(TRUSTED_DEVICE_KEY, JSON.stringify(all));
  } catch {
    // Storage blocked: the user just gets asked for the code next time.
  }
}

export async function login(
  email: string,
  password: string,
  twoFactorCode?: string,
  options: { rememberDevice?: boolean; session?: BrowserSessionSnapshot } = {},
): Promise<LoginResult> {
  const session = options.session ?? captureBrowserSession();
  assertBrowserSessionCurrent(session);
  const key = email.trim().toLowerCase();
  const trustedDeviceToken = twoFactorCode ? undefined : readTrustedDevices()[key];
  let data: LoginResult & { trustedDevice?: { token: string } };
  try {
    data = await api.post<LoginResult & { trustedDevice?: { token: string } }>(
      "/api/v1/auth/login",
      {
        email,
        password,
        ...(twoFactorCode && { twoFactorCode }),
        ...(trustedDeviceToken && { trustedDeviceToken }),
        ...(twoFactorCode && options.rememberDevice ? { rememberDevice: true } : {}),
      },
      { auth: false },
    );
  } catch (err) {
    // The stored token was refused (expired or removed): forget it.
    if (browserSessionIsCurrent(session) && trustedDeviceToken && err instanceof ApiClientError && err.code === "TWO_FACTOR_REQUIRED") writeTrustedDevice(key, null);
    throw err;
  }
  assertBrowserSessionCurrent(session);
  if (data.trustedDevice?.token) writeTrustedDevice(key, data.trustedDevice.token);
  const { trustedDevice: _device, ...result } = data;
  assertBrowserSessionCurrent(session);
  await saveSignInTokens(result, session);
  return result;
}

export async function signup(payload: {
  email: string;
  password: string;
  name: string;
  companyName: string;
  selectedPlanName?: string;
  /** Partner referral code from /signup?ref=CODE. */
  referralCode?: string;
}): Promise<{
  user: AuthUserPublic;
  selectedPlan?: {
    id: string;
    name: string;
    displayName: string;
  } | null;
  message: string;
}> {
  return api.post<{
    user: AuthUserPublic;
    selectedPlan?: {
      id: string;
      name: string;
      displayName: string;
    } | null;
    message: string;
  }>("/api/v1/auth/signup", payload, { auth: false });
}

export async function logout(): Promise<void> {
  // Invalidate pending renewals immediately and start revoking the captured session
  // before asynchronous push cleanup can let another account replace the cookie.
  sessionGeneration += 1;
  const session = captureBrowserSession();
  const platform = isPlatformSessionOrigin();
  if (platform) rememberPlatformSignOut(session.access);
  const revocation = (platform
    ? api.post("/api/v1/auth/platform-session/logout", { sessionId: decodeJwtPayload(session.access)?.platformSessionId }, { auth: false, credentials: "include" })
    : api.post("/api/v1/auth/logout", { refreshToken: session.refresh }, { auth: false }))
    .then(() => undefined, error => error as unknown);
  if (typeof window !== "undefined" && "serviceWorker" in navigator && "caches" in window) {
    await import("./browserPush").then(({ disableBrowserPushForSignOut }) => {
      if (browserSessionIsCurrent(session)) return disableBrowserPushForSignOut(session);
    }).catch(() => undefined);
  }
  const error = await revocation;
  if (!browserSessionIsCurrent(session)) return;
  if (platform && !error) confirmPlatformSignOut(session.access);
  tokenStore.clear();
  const cleared = captureBrowserSession();
  try {
    const { clearAllAutoSave } = await import("../hooks/useAutoSave");
    if (browserSessionIsCurrent(cleared)) clearAllAutoSave();
  } catch { /* Draft cleanup is best effort. */ }
  if (platform && error) throw error;
}

export interface MeResponse {
  user: AuthUserPublic;
  access?: { permissions: string[] } | null;
  features?: Record<string, boolean>;
  products?: Record<string, boolean>;
  productAccess?: ProductAccessItem[];
  /** Set when the partner that sold this account is paused; the account is read-only. */
  readOnlyReason?: string | null;
}

export const READ_ONLY_REASON_KEY = "nx_read_only_reason";

export interface ProductAddOnAccess {
  key: string;
  name: string;
  description: string | null;
  priceInPaisa: number;
  billingCycle: string;
  isActive: boolean;
}

export interface ProductAccessItem {
  key: string;
  name: string;
  category: string;
  description?: string | null;
  routeHref: string | null;
  featureKey: string | null;
  icon?: string | null;
  enabled: boolean;
  limits?: unknown | null;
  source?: string;
  disabledReason?: string | null;
  addOns?: ProductAddOnAccess[];
}

export interface CustomerProductAccessResponse {
  products: ProductAccessItem[];
  productsByKey: Record<string, boolean>;
  features: Record<string, boolean>;
  terminology: {
    public: string;
    internal: string;
  };
}

export async function fetchMe(): Promise<AuthUserPublic | null> {
  return (await fetchMeFull())?.user ?? null;
}

export async function fetchMeFull(platformAccess?: { token: string; session: BrowserSessionSnapshot }): Promise<MeResponse | null> {
  try {
    const me = platformAccess
      ? await request<MeResponse>("/api/v1/auth/me", {
        method: "GET", auth: false, headers: { Authorization: `Bearer ${platformAccess.token}` }, signal: AbortSignal.timeout(AUTH_CHECK_TIMEOUT_MS),
      }, false, platformAccess.session)
      : await api.get<MeResponse>("/api/v1/auth/me", { signal: AbortSignal.timeout(AUTH_CHECK_TIMEOUT_MS) });
    if (!me?.user || typeof me.user.id !== "string" || !me.user.id ||
        !["SUPER_ADMIN", "WHITE_LABEL_ADMIN", "BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"].includes(me.user.role)) {
      throw new ApiClientError("INVALID_RESPONSE", 502, "Session details could not be verified.");
    }
    try {
      if (me.readOnlyReason) window.sessionStorage.setItem(READ_ONLY_REASON_KEY, me.readOnlyReason);
      else window.sessionStorage.removeItem(READ_ONLY_REASON_KEY);
    } catch {
      // Storage can be unavailable; the API still refuses changes.
    }
    return me;
  } catch (error) {
    if (confirmedAuthRejection(error)) return null;
    if (error instanceof ApiClientError && error.code === "SESSION_CHANGED") throw error;
    throw unavailableAuthCheck(error);
  }
}

export async function fetchCustomerProductAccess(): Promise<CustomerProductAccessResponse | null> {
  try {
    return await api.get<CustomerProductAccessResponse>(
      "/api/v1/products/customer-access",
    );
  } catch {
    return null;
  }
}

export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
  direction: "LTR" | "RTL";
  isLaunchLanguage: boolean;
}

export interface TenantLanguageSettings {
  setting: {
    tenantId: string;
    languageCode: string;
    locale: string;
    direction: "LTR" | "RTL";
    allowAutoTranslate: boolean;
    requireApprovalForSensitive: boolean;
    canUpdatePreference: boolean;
  };
  policy: {
    source: "customer" | "partner" | "platform";
    defaultLanguageCode: string;
    allowedLanguages: string[];
    allowCustomerOverride: boolean;
  };
  languages: LanguageOption[];
}

export async function fetchLanguageSettings(): Promise<TenantLanguageSettings> {
  return api.get<TenantLanguageSettings>("/api/v1/language-settings");
}

export async function updateLanguagePreference(
  languageCode: string,
  locale?: string,
): Promise<TenantLanguageSettings> {
  return api.patch<TenantLanguageSettings>("/api/v1/language-settings", {
    languageCode,
    locale,
  });
}

export interface CurrencyOption {
  code: string;
  name: string;
  symbol: string;
  minorUnit: number;
  isLaunchCurrency: boolean;
}

export interface TenantCurrencySettings {
  setting: {
    tenantId: string;
    currencyCode: string;
    locale: string;
    symbol: string;
    minorUnit: number;
    showConvertedAmounts: boolean;
    canUpdatePreference: boolean;
  };
  policy: {
    source: "customer" | "partner" | "platform";
    defaultCurrencyCode: string;
    settlementCurrencyCode: string;
    allowedCurrencies: string[];
    passThroughCustomerCurrency: boolean;
  };
  currencies: CurrencyOption[];
}

export async function fetchCurrencySettings(): Promise<TenantCurrencySettings> {
  return api.get<TenantCurrencySettings>("/api/v1/currency-settings");
}

export async function updateCurrencyPreference(
  currencyCode: string,
  locale?: string,
): Promise<TenantCurrencySettings> {
  return api.patch<TenantCurrencySettings>("/api/v1/currency-settings", {
    currencyCode,
    locale,
  });
}

export async function requestPasswordReset(email: string): Promise<void> {
  await api.post(
    "/api/v1/auth/request-password-reset",
    { email },
    { auth: false },
  );
}

export async function resendVerification(
  email: string,
): Promise<{ message: string }> {
  return api.post<{ message: string }>(
    "/api/v1/auth/resend-verification",
    { email },
    { auth: false },
  );
}

export async function resetPassword(
  token: string,
  newPassword: string,
): Promise<void> {
  await api.post(
    "/api/v1/auth/reset-password",
    { token, newPassword },
    { auth: false },
  );
}

export async function verifyEmail(token: string): Promise<void> {
  await api.post("/api/v1/auth/verify-email", { token }, { auth: false });
}

// ----------------------------------------------------------------------------
// Impersonation helpers
// ----------------------------------------------------------------------------

export interface ImpersonationStartResult {
  accessToken: string;
  expiresInSeconds: number;
  target: {
    id: string;
    name: string;
    email: string;
    role: string;
  };
  tenant: { id: string; name: string };
  method?: "DIRECT" | "CUSTOMER_PIN";
}

/**
 * SUPER_ADMIN flow: mint an impersonation access token, stash the
 * admin's original tokens so the banner's "Return to admin" can swap
 * back, then load the impersonation token into the primary slot.
 */
export async function startImpersonation(args: {
  targetTenantId: string;
  targetUserId?: string;
  reason?: string;
}): Promise<ImpersonationStartResult> {
  const session = captureBrowserSession();
  const result = await api.post<ImpersonationStartResult>(
    "/api/v1/admin/impersonate/start",
    args,
  );
  assertBrowserSessionCurrent(session);
  tokenStore.stashOperatorAndSetImpersonation(result.accessToken);
  return result;
}

export async function startCustomerPinSupportAccess(args: {
  targetTenantId: string;
  pin: string;
  reason: string;
}): Promise<ImpersonationStartResult> {
  const session = captureBrowserSession();
  const result = await api.post<ImpersonationStartResult>(
    "/api/v1/support-access/verify",
    args,
  );
  assertBrowserSessionCurrent(session);
  tokenStore.stashOperatorAndSetImpersonation(result.accessToken);
  return result;
}

/**
 * Best-effort exit. POSTs /exit so the audit trail records the close,
 * then restores the parked admin tokens. The server-side audit row is
 * non-critical to user flow — if the POST fails (network, expired
 * token), we still swap the tokens locally so the operator regains
 * their admin context.
 */
export async function exitImpersonation(): Promise<void> {
  const session = captureBrowserSession();
  if (!isImpersonating(session.access)) return;
  try {
    await api.post("/api/v1/admin/impersonate/exit");
  } catch {
    // Swallow — audit row is best-effort; the swap below is what
    // matters for the operator.
  }
  if (browserSessionIsCurrent(session) && isImpersonating(tokenStore.getAccess())) tokenStore.restoreOperatorFromStash();
}
