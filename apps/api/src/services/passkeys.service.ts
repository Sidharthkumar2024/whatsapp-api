import { createHash, randomBytes } from "node:crypto";
import { isIP } from "node:net";
import type { Request } from "express";
import { ApiError, ErrorCodes, TenantStatus, TenantType, UserRole, UserStatus } from "@nexaflow/shared";
import type { Prisma } from "@nexaflow/db";
import { getRedis } from "../lib/redis";
import { getSplitWebOrigins, loginWebOrigin, workspaceWebOrigin } from "../lib/webOrigins";
import type { RequestWithAuth } from "../middleware/auth";

export const PASSKEY_TTL = 120;
export const PASSKEY_LIMIT = 10;
export const passkeyAlgorithms = [-7, -257];

export const passkeyUserSelect = {
  id: true,
  tenantId: true,
  role: true,
  status: true,
  name: true,
  email: true,
  password: true,
  authSessionVersion: true,
  twoFactorEnabled: true,
  twoFactorMethod: true,
  twoFactorSecret: true,
  tenant: { select: { status: true, type: true, domain: true, parentTenantId: true } },
} satisfies Prisma.UserSelect;

export type PasskeyUser = Prisma.UserGetPayload<{ select: typeof passkeyUserSelect }>;

export const passkeyPublicSelect = {
  id: true, name: true, createdAt: true, lastUsedAt: true,
} satisfies Prisma.UserPasskeySelect;

export const passkeySecret = () => randomBytes(32).toString("base64url");
export const passkeyHash = (value: string) => createHash("sha256").update(value).digest("base64url");

export const invalidPasskey = () =>
  new ApiError(ErrorCodes.INVALID_CREDENTIALS, 401, "Passkey sign-in could not be verified. Try again or use your password.");

export const invalidEnrollment = () =>
  new ApiError(ErrorCodes.BAD_REQUEST, 400, "This passkey setup could not be verified. Start again from Security.");

export function passkeyOrigins() {
  if (process.env.PASSKEYS_ENABLED !== "true") return null;
  const split = getSplitWebOrigins();
  if (process.env.NEXTEDLY_SPLIT_ORIGINS === "true" && !split) return null;
  const loginOrigin = loginWebOrigin();
  const managementOrigin = workspaceWebOrigin();
  try {
    const login = new URL(loginOrigin);
    const management = new URL(managementOrigin);
    if (login.origin !== loginOrigin || management.origin !== managementOrigin) return null;
    const secure = (url: URL) => !isIP(url.hostname.replace(/^\[|\]$/g, "")) && (url.protocol === "https:" ||
      (process.env.NODE_ENV !== "production" && url.protocol === "http:" && url.hostname === "localhost"));
    if (!secure(login) || !secure(management)) return null;
    return { loginOrigin, managementOrigin, rpId: split ? new URL(split.home).hostname : login.hostname };
  } catch {
    return null;
  }
}

export function requirePasskeyOrigin(req: Request, operation: "login" | "management") {
  const config = passkeyOrigins();
  const origin = config?.[operation === "login" ? "loginOrigin" : "managementOrigin"];
  if (!config || !origin || req.get("Origin") !== origin) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Passkeys are unavailable on this site.");
  }
  return { origin, rpId: config.rpId };
}

export function eligiblePasskeyUser(user: PasskeyUser | null | undefined): user is PasskeyUser & { tenantId: string } {
  return !!user?.tenantId && user.role === UserRole.BUSINESS_ADMIN && user.status === UserStatus.ACTIVE &&
    user.tenant?.status === TenantStatus.ACTIVE && user.tenant.type === TenantType.DIRECT &&
    user.tenant.domain === null && user.tenant.parentTenantId === null;
}

export function managementSession(req: RequestWithAuth) {
  if (!req.userId || !req.tenantId || req.userRole !== UserRole.BUSINESS_ADMIN || req.impersonating) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Passkeys are available to direct workspace owners.");
  }
  const bearer = req.get("Authorization");
  if (!bearer) throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Sign in again to manage passkeys.");
  return req.platformSessionId ?? passkeyHash(bearer);
}

export function securityStamp(user: PasskeyUser) {
  return passkeyHash(JSON.stringify([user.password, user.twoFactorEnabled, user.twoFactorMethod, user.twoFactorSecret]));
}

export function isTopLevelCeremony(clientDataJSON: string): boolean {
  try {
    const data: { crossOrigin?: unknown; topOrigin?: unknown } = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString("utf8"));
    return (data.crossOrigin === undefined || data.crossOrigin === false) && data.topOrigin === undefined;
  } catch {
    return false;
  }
}

type Purpose = "login" | "registration" | "second-factor";

export async function savePasskeyStep<T>(purpose: Purpose, binding: string, data: T, ttl = PASSKEY_TTL) {
  const id = passkeySecret();
  const redis = await getRedis();
  await redis.set(`auth:passkey:${purpose}:${id}:${passkeyHash(binding)}`, JSON.stringify(data), { EX: ttl });
  return id;
}

export async function readPasskeyStep<T>(purpose: Purpose, id: string, binding: string, consume = true): Promise<T | null> {
  const redis = await getRedis();
  const key = `auth:passkey:${purpose}:${id}:${passkeyHash(binding)}`;
  const value = consume ? await redis.getDel(key) : await redis.get(key);
  return value ? JSON.parse(value) as T : null;
}

export async function takePasskeyAttempt(purpose: "management" | "second-factor", userId: string) {
  const redis = await getRedis();
  const key = `auth:passkey:attempts:${purpose}:${userId}`;
  const transaction = redis.multi();
  transaction.incr(key);
  transaction.expire(key, 300, "NX");
  const [attempts] = await transaction.exec();
  if (Number(attempts) > 10) {
    throw new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Too many security checks. Please wait five minutes and try again.");
  }
}
