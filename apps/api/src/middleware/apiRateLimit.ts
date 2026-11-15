import type { Request } from "express";
import { authService } from "../services/auth.service";
import { extractToken } from "./auth";

/**
 * Who a general API request counts against.
 *
 * Signed-in requests get their own budget per user, keyed only after the
 * access token's signature verifies, so a forged or rotated token cannot
 * escape the anonymous per-IP limit. Impersonation counts against the real
 * actor. Everything else stays per IP, so a whole office behind one address
 * no longer shares a single small budget.
 */

type LimitIdentity = { kind: "user"; id: string } | { kind: "ip"; id: string };

const IDENTITY = Symbol("apiRateLimitIdentity");
type RequestWithIdentity = Request & { [IDENTITY]?: LimitIdentity };

export function apiRateLimitIdentity(req: Request): LimitIdentity {
  const cached = (req as RequestWithIdentity)[IDENTITY];
  if (cached) return cached;
  let identity: LimitIdentity = { kind: "ip", id: req.ip ?? req.socket.remoteAddress ?? "unknown" };
  const token = extractToken(req);
  if (token) {
    try {
      const payload = authService.verifyAccessToken(token);
      const userId = payload.actorUserId ?? payload.userId;
      if (userId) identity = { kind: "user", id: userId };
    } catch {
      // Invalid or expired tokens are anonymous traffic.
    }
  }
  (req as RequestWithIdentity)[IDENTITY] = identity;
  return identity;
}

export function apiRateLimitKey(req: Request): string {
  const identity = apiRateLimitIdentity(req);
  return `${identity.kind}:${identity.id}`;
}

export function apiRateLimitMax(limits: { perUser: number; perIp: number }) {
  return (req: Request) => (apiRateLimitIdentity(req).kind === "user" ? limits.perUser : limits.perIp);
}
