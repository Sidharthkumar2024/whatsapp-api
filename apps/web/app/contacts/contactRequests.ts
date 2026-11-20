import type { ApiResponse } from "@nexaflow/shared";
import { ApiClientError, API_BASE, getBrowserAccessToken, captureBrowserSession, assertBrowserSessionCurrent } from "../../src/lib/api";

export async function contactsRequest<T>(path: string, options: RequestInit = {}) {
  const session = captureBrowserSession();
  async function send(token: string | null) {
    assertBrowserSessionCurrent(session);
    if (!token) throw new ApiClientError("UNAUTHORIZED", 401, "Sign in to manage contacts.");
    const response = await fetch(`${API_BASE}${path}`, { ...options, headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json().catch(() => null) as ApiResponse<T> | null;
    assertBrowserSessionCurrent(session);
    return { response, body };
  }

  let { response, body } = await send(await getBrowserAccessToken(false, session));
  if (response.status === 401 && body?.error?.code === "TOKEN_EXPIRED") {
    ({ response, body } = await send(await getBrowserAccessToken(true, session)));
  }
  if (!response.ok || !body?.success) {
    throw new ApiClientError(body?.error?.code ?? "UNKNOWN", response.status,
      body?.error?.message ?? `Contact request failed (${response.status}).`);
  }
  return body;
}
