// Mobile API client. Mirrors the web client (apps/web/src/lib/api.ts) but
// uses the native secure store and reads the API origin from the build environment.

import { AxiosError, create as createAxiosClient, type AxiosRequestConfig, type InternalAxiosRequestConfig } from "axios";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { PARTNER_APP_BRAND } from "./appBrand";
import { shouldSkipAuthRefresh } from "./authRefresh";

const ACCESS_KEY = "nx_access";
const REFRESH_KEY = "nx_refresh";
let credentialStorageUnsafe = false;

export const API_BASE = PARTNER_APP_BRAND?.apiOrigin || process.env.EXPO_PUBLIC_API_URL?.trim() ||
  (__DEV__ ? "http://localhost:3001" : "https://api.nexadly.com");

async function getStored(key: string): Promise<string | null> {
  if (Platform.OS === "web") return AsyncStorage.getItem(key);
  const secureValue = await SecureStore.getItemAsync(key);
  if (secureValue) return secureValue;
  const legacyValue = await AsyncStorage.getItem(key);
  if (legacyValue) {
    await SecureStore.setItemAsync(key, legacyValue);
    await AsyncStorage.removeItem(key);
  }
  return legacyValue;
}

async function setStored(key: string, value: string): Promise<void> {
  if (Platform.OS === "web") {
    await AsyncStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function removeStored(keys: string[]): Promise<void> {
  credentialStorageUnsafe = true;
  if (Platform.OS === "web") {
    await AsyncStorage.multiRemove(keys);
    credentialStorageUnsafe = false;
    return;
  }
  await settleStorage([...keys.map((key) => SecureStore.deleteItemAsync(key)), AsyncStorage.multiRemove(keys)]);
  credentialStorageUnsafe = false;
}
async function settleStorage(operations: Promise<unknown>[]): Promise<void> {
  // Keep the queue locked until every native write settles, even if one fails.
  // Promise.all would release early while a sibling write can still overwrite a later account.
  const results = await Promise.allSettled(operations);
  const failed = results.find((result): result is PromiseRejectedResult => result.status === "rejected");
  if (failed) throw failed.reason;
}

// ---------------------------------------------------------------------------
// Token store — AsyncStorage replaces window.localStorage from the web side.
// ---------------------------------------------------------------------------

let sessionGeneration = 0;
let storageQueue: Promise<void> = Promise.resolve();
function withTokenStorage<T>(operation: () => Promise<T>): Promise<T> {
  const result = storageQueue.then(operation, operation);
  storageQueue = result.then(() => undefined, () => undefined);
  return result;
}
export const authSession = { generation: () => sessionGeneration, begin: () => ++sessionGeneration };
const currentGeneration = (generation: number) => generation === sessionGeneration;
async function readToken(key: string): Promise<string | null> {
  const generation = sessionGeneration;
  return withTokenStorage(async () => {
    if (!currentGeneration(generation) || credentialStorageUnsafe) return null;
    const value = await getStored(key);
    return currentGeneration(generation) && !credentialStorageUnsafe ? value : null;
  });
}
async function writeTokens(generation: number, tokens: SessionTokens, expectedRefresh?: string): Promise<boolean> {
  return withTokenStorage(async () => {
    if (!currentGeneration(generation)) return false;
    if (expectedRefresh !== undefined && await getStored(REFRESH_KEY) !== expectedRefresh) return false;
    if (!currentGeneration(generation)) return false;
    credentialStorageUnsafe = true;
    try {
      await settleStorage([setStored(ACCESS_KEY, tokens.accessToken), setStored(REFRESH_KEY, tokens.refreshToken)]);
      credentialStorageUnsafe = false;
    } catch (error) {
      // Wait for sibling writes, then remove the partial pair before releasing the queue.
      // If the native store also refuses cleanup, readers remain blocked in this process.
      await removeStored([ACCESS_KEY, REFRESH_KEY]).catch(() => undefined);
      throw error;
    }
    return currentGeneration(generation);
  });
}
async function clearTokens(generation: number, expectedRefresh?: string): Promise<boolean> {
  return withTokenStorage(async () => {
    if (!currentGeneration(generation)) return false;
    if (expectedRefresh !== undefined && await getStored(REFRESH_KEY) !== expectedRefresh) return false;
    if (!currentGeneration(generation)) return false;
    await removeStored([ACCESS_KEY, REFRESH_KEY]);
    return currentGeneration(generation);
  });
}
export const tokenStore = {
  getAccess: () => readToken(ACCESS_KEY),
  getRefresh: () => readToken(REFRESH_KEY),
  async set(tokens: { accessToken: string; refreshToken: string }) { await writeTokens(authSession.begin(), tokens); },
  async clear() { await clearTokens(authSession.begin()); },
};

// ---------------------------------------------------------------------------
// ApiClientError — same shape as the web client so handler code can be
// shared between the two surfaces with minor adaptation.
// ---------------------------------------------------------------------------

export class ApiClientError extends Error {
  constructor(
    public code: string,
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Axios instance with a request interceptor that attaches the access token
// and a response interceptor that converts the API's error envelope to
// ApiClientError.
// ---------------------------------------------------------------------------

export const NATIVE_PARTNER_ORIGIN_HEADERS = PARTNER_APP_BRAND && Platform.OS !== "web"
  ? { Origin: PARTNER_APP_BRAND.portalOrigin } : undefined;

const http = createAxiosClient({
  baseURL: API_BASE,
  timeout: 20_000,
  headers: NATIVE_PARTNER_ORIGIN_HEADERS,
});
const refreshHttp = createAxiosClient({ timeout: 20_000, headers: NATIVE_PARTNER_ORIGIN_HEADERS });

interface RetryableConfig extends InternalAxiosRequestConfig {
  _nexaFlowRetried?: boolean;
  _nexaFlowGeneration?: number;
  _nexaFlowNoReplay?: boolean;
  _nexaFlowIsCurrent?: () => boolean;
}

interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn?: number;
}

let refreshInFlight: { generation: number; refreshToken: string; promise: Promise<SessionTokens | null> } | null = null;
export async function refreshAccessToken(): Promise<SessionTokens | null> {
  const generation = sessionGeneration;
  const refreshToken = await tokenStore.getRefresh();
  if (!refreshToken || !currentGeneration(generation)) return null;
  if (refreshInFlight?.generation === generation && refreshInFlight.refreshToken === refreshToken) return refreshInFlight.promise;
  const entry = { generation, refreshToken, promise: Promise.resolve<SessionTokens | null>(null) };
  entry.promise = (async () => {
    try {
      const response = await refreshHttp.post<{ success: boolean; data?: SessionTokens }>(`${API_BASE}/api/v1/auth/refresh`, { refreshToken });
      const next = response.data.data;
      if (!response.data.success || !next?.accessToken || !next.refreshToken) return null;
      return await writeTokens(generation, next, refreshToken) ? next : null;
    } catch {
      await clearTokens(generation, refreshToken);
      return null;
    } finally { if (refreshInFlight === entry) refreshInFlight = null; }
  })();
  refreshInFlight = entry;
  return entry.promise;
}

http.interceptors.request.use(async (config) => {
  const once = config as RetryableConfig;
  once._nexaFlowGeneration ??= sessionGeneration;
  const generation = once._nexaFlowGeneration;
  if (!currentGeneration(generation)) throw new ApiClientError("ACCOUNT_CHANGED", 0, "Account changed before submission.");
  if (once._nexaFlowIsCurrent && !once._nexaFlowIsCurrent()) throw new ApiClientError("ACCOUNT_CHANGED", 0, "Account changed before submission.");
  const token = once._nexaFlowNoReplay ? null : await tokenStore.getAccess();
  if (once._nexaFlowIsCurrent && !once._nexaFlowIsCurrent()) throw new ApiClientError("ACCOUNT_CHANGED", 0, "Account changed before submission.");
  if (!currentGeneration(generation)) throw new ApiClientError("ACCOUNT_CHANGED", 0, "Account changed before submission.");
  if (token) {
    config.headers = config.headers ?? {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

http.interceptors.response.use(
  (response) => {
    const generation = (response.config as RetryableConfig | undefined)?._nexaFlowGeneration;
    if (generation !== undefined && !currentGeneration(generation)) throw new ApiClientError("RESPONSE_ACCOUNT_CHANGED", 0, "The earlier account's request may have completed. Check its conversation before retrying.");
    return response;
  },
  async (error: AxiosError<{ error?: { code?: string; message?: string } }>) => {
    if (error instanceof ApiClientError) return Promise.reject(error);
    const status = error.response?.status ?? 0;
    const code = error.response?.data?.error?.code ?? "UNKNOWN";
    const message =
      error.response?.data?.error?.message ?? error.message ?? "Request failed";
    const config = error.config as RetryableConfig | undefined;
    const skipRefresh = shouldSkipAuthRefresh(config?.url);
    if (config?._nexaFlowGeneration !== undefined && !currentGeneration(config._nexaFlowGeneration)) return Promise.reject(new ApiClientError("RESPONSE_ACCOUNT_CHANGED", 0, "The earlier account's request was dispatched. Check its result before retrying."));
    if (status === 401 && code !== "TWO_FACTOR_REQUIRED" && config && !config._nexaFlowRetried && !config._nexaFlowNoReplay && !skipRefresh) {
      config._nexaFlowRetried = true;
      const refreshed = await refreshAccessToken();
      if (refreshed && config._nexaFlowGeneration === sessionGeneration) {
        config.headers.Authorization = `Bearer ${refreshed.accessToken}`;
        return http.request(config);
      }
    }
    return Promise.reject(new ApiClientError(code, status, message));
  },
);

// ---------------------------------------------------------------------------
// Public helpers
// ---------------------------------------------------------------------------

async function unwrap<T>(p: Promise<{ data: { success?: boolean; data?: T } }>): Promise<T> {
  const { data } = await p;
  if (!data.success) {
    throw new ApiClientError("UNKNOWN", 0, "Request failed");
  }
  return data.data as T;
}

export interface CursorPage<T> { data: T[]; nextCursor: string | null; hasMore: boolean }

async function unwrapPage<T>(response: Promise<{ data: unknown }>): Promise<CursorPage<T>> {
  const { data: envelope } = await response;
  if (!envelope || typeof envelope !== "object" || !("success" in envelope) || envelope.success !== true || !("data" in envelope) || !Array.isArray(envelope.data) || !("pagination" in envelope) || !envelope.pagination || typeof envelope.pagination !== "object") {
    throw new ApiClientError("INVALID_PAGE", 502, "Chat pagination could not be verified. Try refreshing.");
  }
  const pagination = envelope.pagination as Record<string, unknown>;
  const cursor = pagination.nextCursor;
  if (!(cursor === null || (typeof cursor === "string" && cursor.length > 0 && cursor.length <= 2048)) || ("hasMore" in pagination && (typeof pagination.hasMore !== "boolean" || pagination.hasMore !== (cursor !== null)))) {
    throw new ApiClientError("INVALID_PAGE", 502, "Chat pagination could not be verified. Try refreshing.");
  }
  return { data: envelope.data as T[], nextCursor: cursor, hasMore: cursor !== null };
}

export const api = {
  getPage: <T>(path: string) => unwrapPage<T>(http.get(path, { _nexaFlowGeneration: sessionGeneration } as AxiosRequestConfig)),
  get: <T>(path: string) => unwrap<T>(http.get(path, { _nexaFlowGeneration: sessionGeneration } as AxiosRequestConfig)),
  post: <T>(path: string, body?: unknown) => unwrap<T>(http.post(path, body, { _nexaFlowGeneration: sessionGeneration } as AxiosRequestConfig)),
  // Calling pins a verified same-account bearer before dispatch. A 401 must not
  // replay signalling, and neither storage awaits nor responses may cross accounts.
  requestOnce: async <T>(method: "get" | "post" | "delete", path: string, body: unknown, token: string, isCurrent: () => boolean): Promise<T> => {
    if (!isCurrent()) throw new ApiClientError("ACCOUNT_CHANGED", 0, "The call account changed.");
    const config: AxiosRequestConfig & { _nexaFlowNoReplay: boolean; _nexaFlowIsCurrent: () => boolean; _nexaFlowGeneration: number } = {
      headers: { Authorization: `Bearer ${token}` }, _nexaFlowNoReplay: true, _nexaFlowIsCurrent: isCurrent, _nexaFlowGeneration: sessionGeneration,
    };
    const result = await unwrap<T>(method === "get" ? http.get(path, config) : method === "delete" ? http.delete(path, { ...config, data: body }) : http.post(path, body, config));
    if (!isCurrent()) throw new ApiClientError("RESPONSE_ACCOUNT_CHANGED", 0, "The earlier account's call command may have completed.");
    return result;
  },
  // No interceptor refresh/replay for a non-idempotent text submission.
  postOnce: async <T>(path: string, body: unknown, isCurrent: () => boolean): Promise<T> => {
    const generation = sessionGeneration;
    const token = await tokenStore.getAccess();
    if (!isCurrent()) throw new ApiClientError("ACCOUNT_CHANGED", 0, "Account changed before submission.");
    if (!token) throw new ApiClientError("UNAUTHENTICATED", 401, "Sign in again before submitting this message.");
    const config: AxiosRequestConfig & { _nexaFlowNoReplay: boolean; _nexaFlowIsCurrent: () => boolean; _nexaFlowGeneration: number } = {
      headers: { Authorization: `Bearer ${token}` }, _nexaFlowNoReplay: true, _nexaFlowIsCurrent: isCurrent, _nexaFlowGeneration: generation,
    };
    return unwrap<T>(http.post(path, body, config));
  },
  patch: <T>(path: string, body?: unknown) => unwrap<T>(http.patch(path, body, { _nexaFlowGeneration: sessionGeneration } as AxiosRequestConfig)),
  // axios accepts a body on DELETE via the `data` config field — required
  // for endpoints like /devices that take fcmToken in the body.
  delete: <T>(path: string, body?: unknown) =>
    unwrap<T>(http.delete(path, { ...(body !== undefined ? { data: body } : {}), _nexaFlowGeneration: sessionGeneration } as AxiosRequestConfig)),
};

export async function uploadMobileMedia(input: {
  uri: string;
  fileName: string;
  mimeType: string;
  kind: "image" | "video" | "audio" | "document";
}): Promise<{ url: string; mimeType: string }> {
  const generation = sessionGeneration;
  const assertCurrent = () => { if (!currentGeneration(generation)) throw new ApiClientError("ACCOUNT_CHANGED", 0, "Account changed during upload."); };
  const token = await tokenStore.getAccess();
  assertCurrent();
  const source = await fetch(input.uri);
  const blob = await source.blob();
  assertCurrent();
  if (!token) throw new ApiClientError("UNAUTHENTICATED", 401, "Sign in again before uploading media.");
  const query = `?kind=${input.kind}&fileName=${encodeURIComponent(input.fileName)}`;
  const response = await fetch(`${API_BASE}/api/v1/media/upload${query}`, {
    method: "POST",
    headers: {
      "Content-Type": input.mimeType || "application/octet-stream",
      ...NATIVE_PARTNER_ORIGIN_HEADERS,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: blob,
  });
  assertCurrent();
  const parsed = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        data?: { url: string; mimeType: string };
        error?: { code?: string; message?: string };
      }
    | null;
  assertCurrent();
  if (!response.ok || !parsed?.success || !parsed.data) {
    throw new ApiClientError(
      parsed?.error?.code ?? "UPLOAD_FAILED",
      response.status,
      parsed?.error?.message ?? `Upload failed (${response.status}).`,
    );
  }
  return {
    url: parsed.data.url.startsWith("http")
      ? parsed.data.url
      : `${API_BASE}${parsed.data.url}`,
    mimeType: parsed.data.mimeType,
  };
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: string;
  tenantId: string | null;
}

interface LoginResult {
  accessToken: string;
  refreshToken: string;
  expiresIn?: number;
  user: AuthUser;
}

export async function login(
  email: string,
  password: string,
  twoFactorCode?: string,
): Promise<LoginResult & { sessionGeneration: number }> {
  const generation = authSession.begin();
  await clearTokens(generation);
  if (!currentGeneration(generation)) throw new ApiClientError("ACCOUNT_CHANGED", 0, "A newer sign-in has started.");
  const data = await api.post<LoginResult>("/api/v1/auth/login", {
    email,
    password,
    ...(twoFactorCode ? { twoFactorCode } : {}),
  });
  if (!await writeTokens(generation, data)) throw new ApiClientError("ACCOUNT_CHANGED", 0, "A newer sign-in has started.");
  return { ...data, sessionGeneration: generation };
}

export async function fetchMe(): Promise<AuthUser | null> {
  try {
    const data = await api.get<{ user: AuthUser }>("/api/v1/auth/me");
    return data.user;
  } catch {
    return null;
  }
}

export async function logout(): Promise<void> {
  const generation = authSession.begin();
  // Serialize the snapshot and local clear, before any network cleanup. A later
  // login queues its own writes afterward; this logout cannot clear that account.
  const previous = await withTokenStorage(async () => {
    // A later intent can advance the epoch while this slot waits, but its writes
    // are behind this slot. Still capture/revoke the pair being signed out.
    const accessToken = await getStored(ACCESS_KEY), refreshToken = await getStored(REFRESH_KEY);
    await removeStored([ACCESS_KEY, REFRESH_KEY]);
    return { accessToken, refreshToken };
  });
  // Revoke only the captured refresh session, even if another account signs in
  // while device cleanup waits. This endpoint uses the body refresh token, not B's bearer.
  const revocation = previous.refreshToken
    ? refreshHttp.post(`${API_BASE}/api/v1/auth/logout`, { refreshToken: previous.refreshToken }, { withCredentials: false }).then(() => undefined, () => undefined)
    : Promise.resolve();
  const isCurrent = () => currentGeneration(generation);
  try {
    const { unregisterThisDevice } = await import("./push");
    if (previous.accessToken && isCurrent()) await unregisterThisDevice({ accessToken: previous.accessToken, isCurrent });
  } catch { /* best-effort old-account device cleanup */ }
  await revocation; // No auth replay or late response mutation; offline revocation remains best effort.
}
