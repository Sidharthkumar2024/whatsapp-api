import type { ApiResponse } from "@nexaflow/shared";
import { ApiClientError, API_BASE, getBrowserAccessToken } from "../../src/lib/api";

export async function contactsRequest<T>(path: string, options: RequestInit = {}) {
  async function send(token: string | null) {
    if (!token) throw new ApiClientError("UNAUTHORIZED", 401, "Sign in to manage contacts.");
    const response = await fetch(`${API_BASE}${path}`, { ...options, headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json().catch(() => null) as ApiResponse<T> | null;
    return { response, body };
  }

  let { response, body } = await send(await getBrowserAccessToken());
  if (response.status === 401 && body?.error?.code === "TOKEN_EXPIRED") {
    ({ response, body } = await send(await getBrowserAccessToken(true)));
  }
  if (!response.ok || !body?.success) {
    throw new ApiClientError(body?.error?.code ?? "UNKNOWN", response.status,
      body?.error?.message ?? `Contact request failed (${response.status}).`);
  }
  return body;
}
