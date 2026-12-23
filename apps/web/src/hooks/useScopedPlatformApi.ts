"use client";

import { useMemo } from "react";
import { api, ApiClientError, assertBrowserSessionCurrent, getBrowserAccessToken } from "../lib/api";
import { useScopedUiSession } from "./useScopedUiSession";

/** A page's operational requests never replay under a replacement account. */
export function useScopedPlatformApi() {
  const scope = useScopedUiSession();
  const { session, isCurrent } = scope;
  const scopedApi = useMemo(() => {
    async function request<T>(method: "get" | "post" | "put" | "patch" | "delete", path: string, body?: unknown, signal?: AbortSignal, credentials?: RequestCredentials): Promise<T> {
      if (!isCurrent()) throw new ApiClientError("UNAUTHORIZED", 401, "The browser account changed. Reopen this page to continue.");
      const token = await getBrowserAccessToken(false, session);
      assertBrowserSessionCurrent(session);
      if (!token) throw new ApiClientError("UNAUTHORIZED", 401, "Sign in again to continue.");
      const options = { signal, credentials, auth: false, cache: "no-store" as const, headers: { Authorization: `Bearer ${token}` } };
      const result = method === "get" ? await api.get<T>(path, options) : method === "delete" ? await api.delete<T>(path, options) : await api[method]<T>(path, body, options);
      assertBrowserSessionCurrent(session);
      if (!isCurrent()) throw new ApiClientError("UNAUTHORIZED", 401, "The browser account changed. Reopen this page to continue.");
      return result;
    }
    return { get: <T>(path: string, options?: { signal?: AbortSignal }) => request<T>("get", path, undefined, options?.signal), post: <T>(path: string, body?: unknown, options?: { credentials?: RequestCredentials }) => request<T>("post", path, body, undefined, options?.credentials), put: <T>(path: string, body?: unknown) => request<T>("put", path, body), patch: <T>(path: string, body?: unknown) => request<T>("patch", path, body), delete: <T>(path: string) => request<T>("delete", path) };
  }, [session, isCurrent]);
  return { ...scope, api: scopedApi };
}
