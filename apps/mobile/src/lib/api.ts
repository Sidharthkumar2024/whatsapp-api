// Mobile API client. Mirrors the web client (apps/web/src/lib/api.ts) but
// uses AsyncStorage for token persistence and reads the API base URL from
// the EXPO_PUBLIC_API_URL env var (set in app.json under `expo.extra` or
// via EAS secrets).

import { AxiosError, create as createAxiosClient, type InternalAxiosRequestConfig } from "axios";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { shouldSkipAuthRefresh } from "./authRefresh";

const ACCESS_KEY = "nx_access";
const REFRESH_KEY = "nx_refresh";

export const API_BASE =
  process.env.EXPO_PUBLIC_API_URL ?? "http://localhost:3001";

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
  if (Platform.OS === "web") {
    await AsyncStorage.multiRemove(keys);
    return;
  }
  await Promise.all(keys.map((key) => SecureStore.deleteItemAsync(key)));
  await AsyncStorage.multiRemove(keys);
}

// ---------------------------------------------------------------------------
// Token store — AsyncStorage replaces window.localStorage from the web side.
// ---------------------------------------------------------------------------

export const tokenStore = {
  async getAccess(): Promise<string | null> {
    return getStored(ACCESS_KEY);
  },
  async getRefresh(): Promise<string | null> {
    return getStored(REFRESH_KEY);
  },
  async set(tokens: { accessToken: string; refreshToken: string }) {
    await Promise.all([
      setStored(ACCESS_KEY, tokens.accessToken),
      setStored(REFRESH_KEY, tokens.refreshToken),
    ]);
  },
  async clear() {
    await removeStored([ACCESS_KEY, REFRESH_KEY]);
  },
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

const http = createAxiosClient({
  baseURL: API_BASE,
  timeout: 20_000,
});
const refreshHttp = createAxiosClient({ timeout: 20_000 });

interface RetryableConfig extends InternalAxiosRequestConfig {
  _nexaFlowRetried?: boolean;
}

interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn?: number;
}

let refreshPromise: Promise<SessionTokens | null> | null = null;

export async function refreshAccessToken(): Promise<SessionTokens | null> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const refreshToken = await tokenStore.getRefresh();
    if (!refreshToken) return null;
    try {
      const response = await refreshHttp.post<{
        success: boolean;
        data?: SessionTokens;
      }>(`${API_BASE}/api/v1/auth/refresh`, { refreshToken });
      const next = response.data.data;
      if (!response.data.success || !next?.accessToken || !next.refreshToken) return null;
      await tokenStore.set(next);
      return next;
    } catch {
      await tokenStore.clear();
      return null;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

http.interceptors.request.use(async (config) => {
  const token = await tokenStore.getAccess();
  if (token) {
    config.headers = config.headers ?? {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

http.interceptors.response.use(
  (response) => response,
  async (error: AxiosError<{ error?: { code?: string; message?: string } }>) => {
    const status = error.response?.status ?? 0;
    const code = error.response?.data?.error?.code ?? "UNKNOWN";
    const message =
      error.response?.data?.error?.message ?? error.message ?? "Request failed";
    const config = error.config as RetryableConfig | undefined;
    const skipRefresh = shouldSkipAuthRefresh(config?.url);
    if (status === 401 && code !== "TWO_FACTOR_REQUIRED" && config && !config._nexaFlowRetried && !skipRefresh) {
      config._nexaFlowRetried = true;
      const refreshed = await refreshAccessToken();
      if (refreshed) {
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

export const api = {
  get: <T>(path: string) => unwrap<T>(http.get(path)),
  post: <T>(path: string, body?: unknown) => unwrap<T>(http.post(path, body)),
  patch: <T>(path: string, body?: unknown) => unwrap<T>(http.patch(path, body)),
  // axios accepts a body on DELETE via the `data` config field — required
  // for endpoints like /devices that take fcmToken in the body.
  delete: <T>(path: string, body?: unknown) =>
    unwrap<T>(http.delete(path, body !== undefined ? { data: body } : undefined)),
};

export async function uploadMobileMedia(input: {
  uri: string;
  fileName: string;
  mimeType: string;
  kind: "image" | "video" | "audio" | "document";
}): Promise<{ url: string; mimeType: string }> {
  const token = await tokenStore.getAccess();
  const source = await fetch(input.uri);
  const blob = await source.blob();
  const query = `?kind=${input.kind}&fileName=${encodeURIComponent(input.fileName)}`;
  const response = await fetch(`${API_BASE}/api/v1/media/upload${query}`, {
    method: "POST",
    headers: {
      "Content-Type": input.mimeType || "application/octet-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: blob,
  });
  const parsed = (await response.json().catch(() => null)) as
    | {
        success?: boolean;
        data?: { url: string; mimeType: string };
        error?: { code?: string; message?: string };
      }
    | null;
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
): Promise<LoginResult> {
  const data = await api.post<LoginResult>("/api/v1/auth/login", {
    email,
    password,
    ...(twoFactorCode ? { twoFactorCode } : {}),
  });
  await tokenStore.set({
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
  });
  return data;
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
  // Best-effort unregister of this device's FCM token from the server so
  // a logged-out user stops receiving push for this tenant. We don't
  // block logout on it.
  try {
    const { unregisterThisDevice } = await import("./push");
    await unregisterThisDevice();
  } catch {
    // ignore
  }
  try {
    const refreshToken = await tokenStore.getRefresh();
    await api.post("/api/v1/auth/logout", { refreshToken });
  } catch {
    // ignore — local clear is the important part
  }
  await tokenStore.clear();
}
