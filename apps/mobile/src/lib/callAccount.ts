import { toByteArray } from "base64-js";
import { api, refreshAccessToken, tokenStore, type AuthUser } from "./api";

export interface CallAccount { key: string; userId: string; tenantId: string; role: string }
const roles = ["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"];
export function callAccount(user: Pick<AuthUser, "id" | "tenantId" | "role"> | null): CallAccount | null {
  if (!user?.id || !user.tenantId || !roles.includes(user.role)) return null;
  return { key: `${user.tenantId}:${user.id}:${user.role}`, userId: user.id, tenantId: user.tenantId, role: user.role };
}
/** A race guard, not JWT verification. The API remains the authority. */
export function callTokenClaims(token: string | null): { account: CallAccount; expiresAt: number } | null {
  try {
    if (!token || token.length > 32_768) return null;
    let payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    payload += "=".repeat((4 - payload.length % 4) % 4);
    const claims = JSON.parse(String.fromCharCode(...toByteArray(payload))) as { userId?: string; tenantId?: string; role?: string; actorUserId?: string; exp?: number };
    if (claims.actorUserId || typeof claims.userId !== "string" || typeof claims.tenantId !== "string" || typeof claims.role !== "string") return null;
    const account = callAccount({ id: claims.userId, tenantId: claims.tenantId, role: claims.role });
    return account && typeof claims.exp === "number" && Number.isFinite(claims.exp) ? { account, expiresAt: claims.exp * 1000 } : null;
  } catch { return null; }
}
export async function callRequest<T>(account: CallAccount, isCurrent: () => boolean, method: "get" | "post", path: string, body?: unknown): Promise<T> {
  let token = await tokenStore.getAccess();
  let claims = callTokenClaims(token);
  if (!isCurrent() || claims?.account.key !== account.key) throw new Error("The call account changed. Sign in again.");
  if (claims.expiresAt <= Date.now() + 15_000) {
    const next = await refreshAccessToken();
    token = next?.accessToken ?? null; claims = callTokenClaims(token);
  }
  if (!token || !isCurrent() || claims?.account.key !== account.key || claims.expiresAt <= Date.now()) throw new Error("Sign in again before answering a call.");
  return api.requestOnce<T>(method, path, body, token, isCurrent);
}
