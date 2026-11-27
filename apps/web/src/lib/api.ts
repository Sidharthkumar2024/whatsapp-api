import type { ApiResponse, AuthTokens, AuthUserPublic } from "@nexaflow/shared";
import { resolveApiBase } from "./apiBase";
import { decodeJwtPayload, isImpersonating } from "./jwtDecode";
import { platformWebHost } from "@nexaflow/shared";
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
function installPlatformAccess(accessToken: string, bootstrap = false): void {
  if (typeof window === "undefined") return;
  if (!bootstrap) noteTokenMutation(accessToken);
  window.localStorage.setItem(ACCESS_KEY, accessToken);
  window.localStorage.removeItem(REFRESH_KEY);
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
  const parsed = text ? (JSON.parse(text) as ApiResponse<T>) : null;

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
    const message = parsed?.error?.message ?? `Request failed (${res.status})`;
    const retryAfter = Number(res.headers.get("Retry-After"));
    throw new ApiClientError(code, res.status, message, retryAfter > 0 ? retryAfter : undefined);
  }
  return parsed!.data as T;
}

export const api = {
  get: <T>(path: string, opts: FetchOpts = {}) =>
    request<T>(path, { ...opts, method: "GET" }),
  post: <T>(path: string, body?: unknown, opts: FetchOpts = {}) =>
    request<T>(path, { ...opts, method: "POST", json: body }),
  put: <T>(path: string, body?: unknown, opts: FetchOpts = {}) =>
    request<T>(path, { ...opts, method: "PUT", json: body }),
  patch: <T>(path: string, body?: unknown, opts: FetchOpts = {}) =>
    request<T>(path, { ...opts, method: "PATCH", json: body }),
  delete: <T>(path: string, opts: FetchOpts = {}) =>
    request<T>(path, { ...opts, method: "DELETE" }),
};

type PendingAccess = {
  session: BrowserSessionSnapshot;
  bootstrap?: BrowserSessionSnapshot;
  cleared?: BrowserSessionSnapshot;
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
 * The server rotates refresh tokens, so concurrent callers share one request,
 * and a failure after another tab already rotated the pair reuses that tab's
 * tokens. Returns the new access token or null.
 */
export async function refreshLocalAccessToken(): Promise<string | null> {
  const session = captureBrowserSession(), refreshToken = session.refresh;
  if (!refreshToken) return null;
  if (localRefreshRequest && sessionMatchesExactly(localRefreshRequest.session)) return localRefreshRequest.promise;
  const request: PendingAccess = { session, promise: Promise.resolve(null) };
  request.promise = fetch(`${API_BASE}/api/v1/auth/refresh`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }), cache: "no-store",
  }).then(async res => {
    const body = (await res.json().catch(() => null)) as ApiResponse<AuthTokens> | null;
    if (!browserSessionIsCurrent(session)) return null;
    const validTokens = res.ok && body?.success && typeof body.data?.accessToken === "string" && typeof body.data.refreshToken === "string" && Boolean(body.data.accessToken && body.data.refreshToken);
    if (validTokens && sessionMatchesExactly(session)) {
      if (tokenIdentity(body!.data!.accessToken) !== session.identity && !restoreMatchingOperator(session, body!.data!.accessToken)) return null;
      tokenStore.set(body!.data!);
    }
    if (!browserSessionIsCurrent(session)) return null;
    // A same-account rotation in another tab may already have replaced this pair.
    return tokenStore.getRefresh() !== refreshToken || validTokens ? tokenStore.getAccess() : null;
  }).catch(() => null).finally(() => { if (localRefreshRequest === request) localRefreshRequest = undefined; });
  localRefreshRequest = request;
  return request.promise;
}

export async function getBrowserAccessToken(
  force = false,
  origin?: BrowserSessionSnapshot,
  options: { acceptSessionClear?: boolean } = {},
): Promise<string | null> {
  const session = captureBrowserSession(), local = session.access;
  if (origin && !sameBrowserSession(origin, session)) return null;
  if (!isPlatformSessionOrigin()) {
    if (!local) return null;
    const left = secondsLeft(local);
    if ((force || (left !== null && left < 30)) && session.refresh) {
      const renewed = await refreshLocalAccessToken();
      return browserSessionIsCurrent(session) ? renewed ?? tokenStore.getAccess() : null;
    }
    return local;
  }
  if (!force && local && (accessTokenIsFresh(local) || (isImpersonating(local) && (secondsLeft(local) ?? 0) > 10))) return local;
  if (browserAccessRequest && sessionMatchesExactly(browserAccessRequest.session)) {
    return finishBrowserAccess(browserAccessRequest, origin, options.acceptSessionClear);
  }
  const request: PendingAccess = { session, promise: Promise.resolve(null) };
  request.promise = api.post<{ accessToken: string }>("/api/v1/auth/platform-session/access", {}, {
    auth: false, credentials: "include", cache: "no-store",
  }).then(({ accessToken }) => {
    if (!browserSessionIsCurrent(session)) return null;
    if (typeof accessToken !== "string" || !accessToken) return null;
    if (sessionMatchesExactly(session)) {
      const bootstrap = session.access === null && session.refresh === null;
      if (!bootstrap && tokenIdentity(accessToken) !== session.identity) {
        // A cookie may have changed in another split-origin tab. Never silently
        // adopt its principal/session; only an explicit parked-operator return is safe.
        if (!restoreMatchingOperator(session, accessToken)) return null;
        installPlatformAccess(accessToken);
        return null;
      }
      installPlatformAccess(accessToken, bootstrap);
      if (bootstrap) request.bootstrap = { generation: session.generation, access: accessToken, refresh: null, identity: tokenIdentity(accessToken) };
    }
    return browserSessionIsCurrent(request.bootstrap ?? session) ? tokenStore.getAccess() : null;
  }).catch(() => {
    if (sessionMatchesExactly(session) && (session.access !== null || session.refresh !== null)) {
      // Keep proof of this request's own clear, without adopting a different
      // clear or account replacement triggered by the storage event handlers.
      request.cleared = { generation: session.generation + 1, access: null, refresh: null, identity: null };
      tokenStore.clear();
    }
    return browserSessionIsCurrent(session) ? tokenStore.getAccess() : null;
  }).finally(() => { if (browserAccessRequest === request) browserAccessRequest = undefined; });
  browserAccessRequest = request;
  return finishBrowserAccess(request, origin, options.acceptSessionClear);
}

async function finishBrowserAccess(
  request: PendingAccess,
  origin?: BrowserSessionSnapshot,
  acceptSessionClear?: boolean,
): Promise<string | null> {
  const token = await request.promise;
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
  tokenStore.setPlatformAccess(accessToken);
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
  path: "upload" | "flow-upload" | "campaign-upload" | "catalog-upload",
): Promise<{ url: string; mimeType: string }> {
  const session = captureBrowserSession();
  const token = await getBrowserAccessToken(false, session);
  assertBrowserSessionCurrent(session);
  const qs = `?kind=${kind}&fileName=${encodeURIComponent(file.name || "file")}`;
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
    url: resolveMediaUrl(parsed.data.url),
    mimeType: parsed.data.mimeType,
  };
}

function resolveMediaUrl(url: string) {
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
  const revocation = (platform
    ? api.post("/api/v1/auth/platform-session/logout", {}, { auth: false, credentials: "include" })
    : api.post("/api/v1/auth/logout", { refreshToken: session.refresh }, { auth: false }))
    .then(() => undefined, error => error as unknown);
  if (typeof window !== "undefined" && "serviceWorker" in navigator && "caches" in window) {
    await import("./browserPush").then(({ disableBrowserPushForSignOut }) => {
      if (browserSessionIsCurrent(session)) return disableBrowserPushForSignOut(session);
    }).catch(() => undefined);
  }
  const error = await revocation;
  if (!browserSessionIsCurrent(session)) return;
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
  try {
    const { user } = await api.get<MeResponse>("/api/v1/auth/me");
    return user;
  } catch {
    return null;
  }
}

export async function fetchMeFull(platformAccess?: { token: string; session: BrowserSessionSnapshot }): Promise<MeResponse | null> {
  try {
    const me = platformAccess
      ? await request<MeResponse>("/api/v1/auth/me", {
        method: "GET", auth: false, headers: { Authorization: `Bearer ${platformAccess.token}` },
      }, false, platformAccess.session)
      : await api.get<MeResponse>("/api/v1/auth/me");
    try {
      if (me.readOnlyReason) window.sessionStorage.setItem(READ_ONLY_REASON_KEY, me.readOnlyReason);
      else window.sessionStorage.removeItem(READ_ONLY_REASON_KEY);
    } catch {
      // Storage can be unavailable; the API still refuses changes.
    }
    return me;
  } catch {
    return null;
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
