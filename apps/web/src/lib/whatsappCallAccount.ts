import { api, getBrowserAccessToken, tokenStore } from "./api";
export interface CallAccount { key: string; userId: string; tenantId: string; role: string }
/** Identity is only a client-side race guard. The API verifies the JWT and permissions on every request. */
export function callTokenAccount(token: string | null): CallAccount | null {
  try {
    if (!token) return null;
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(part)) as { userId?: string; tenantId?: string; role?: string; actorUserId?: string };
    if (claims.actorUserId || !claims.userId || !claims.tenantId || !["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"].includes(claims.role ?? "")) return null;
    return { key: `${claims.tenantId}:${claims.userId}:${claims.role}`, userId: claims.userId, tenantId: claims.tenantId, role: claims.role! };
  } catch { return null; }
}
export function callAccountIsCurrent(account: CallAccount): boolean { return callTokenAccount(tokenStore.getAccess())?.key === account.key; }
/** Fresh same-account bearer, with auth replay explicitly disabled for every signalling operation. */
export async function callAccountRequest<T>(account: CallAccount, valid: () => boolean, method: "get" | "post" | "put", path: string, body?: unknown): Promise<T> {
  const token = await getBrowserAccessToken();
  const current = () => valid() && callAccountIsCurrent(account);
  if (!current() || callTokenAccount(token)?.key !== account.key) throw new Error("The call account changed.");
  const options = { auth: false, cache: "no-store" as const, headers: { Authorization: `Bearer ${token}` } };
  const result = method === "get" ? await api.get<T>(path, options) : method === "post" ? await api.post<T>(path, body, options) : await api.put<T>(path, body, options);
  if (!current()) throw new Error("The call account changed.");
  return result;
}
