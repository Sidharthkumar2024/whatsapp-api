import { createHash, randomBytes } from "node:crypto";
import { DevicePlatform, prisma } from "@nexaflow/db";
import { getRedis, isRefreshTokenActive, revokeRefreshToken } from "../lib/redis";
import { splitBrowserNamespace } from "../lib/webOrigins";
import { isAccessSessionCurrent } from "./auth.service";

export const PLATFORM_SESSION_TTL = 24 * 60 * 60;

interface SessionRecord {
  userId: string;
  refreshId: string;
  authSessionVersion?: number;
  /** Original password/Google/passkey sign-in time; never reset by renewal. */
  sessionStartedAt?: number;
}

/** Legacy cookies without a start time cannot prove a capped session's age. */
export function platformSessionRoleTtl(user: {
  role: string; tenantId: string | null;
  customRole?: { tenantId: string; sessionHours: number | null } | null;
}, sessionStartedAt: number | undefined, now = Date.now()): number {
  const custom = user.customRole;
  if (!["AGENT", "TEAM_LEAD"].includes(user.role) || !custom || custom.tenantId !== user.tenantId || !custom.sessionHours) return PLATFORM_SESSION_TTL;
  if (!Number.isSafeInteger(sessionStartedAt) || sessionStartedAt! <= 0 || sessionStartedAt! > now) return 0;
  return Math.max(0, Math.floor((sessionStartedAt! + custom.sessionHours * 3_600_000 - now) / 1000));
}

const hashCookie = (secret: string) => createHash("sha256").update(secret).digest("base64url");

export function platformSessionCookieName(): string {
  return `__Host-${splitBrowserNamespace() ?? "nextedly"}-session`;
}

function sessionKey(id: string): string | null {
  const namespace = splitBrowserNamespace();
  return namespace ? `auth:${namespace}-session:${id}` : null;
}

export function platformSessionId(cookieHeader: string | undefined): string | null {
  const prefix = `${platformSessionCookieName()}=`;
  const matches = (cookieHeader ?? "").split(";").map((part) => part.trim()).filter((part) => part.startsWith(prefix));
  const secret = matches.length === 1 ? matches[0].slice(prefix.length) : "";
  return /^[A-Za-z0-9_-]{43}$/.test(secret) ? hashCookie(secret) : null;
}

export async function readPlatformSession(id: string): Promise<SessionRecord | null> {
  const key = sessionKey(id);
  if (!key) return null;
  const redis = await getRedis();
  const value = await redis.get(key);
  return value ? JSON.parse(value) as SessionRecord : null;
}

export async function isPlatformSessionActive(id: string, userId: string, authSessionVersion?: number): Promise<boolean> {
  const session = await readPlatformSession(id);
  if (session?.userId !== userId || !await isRefreshTokenActive(session.refreshId)) return false;
  const storedVersion = session.authSessionVersion ?? 0;
  return authSessionVersion === undefined
    ? isAccessSessionCurrent({ userId, authSessionVersion: storedVersion })
    : authSessionVersion === storedVersion;
}

export async function createPlatformSession(userId: string, refreshId: string, ttl: number, authSessionVersion: number, sessionStartedAt = Date.now()) {
  const secret = randomBytes(32).toString("base64url");
  const id = hashCookie(secret);
  const key = sessionKey(id);
  if (!key) throw new Error("Browser sessions require configured split web origins.");
  const redis = await getRedis();
  await redis.set(key, JSON.stringify({ userId, refreshId, authSessionVersion, sessionStartedAt }), { EX: ttl });
  return { secret, id };
}

export async function endPlatformSession(id: string, preservedRefreshId?: string): Promise<void> {
  const key = sessionKey(id);
  if (!key) return;
  const redis = await getRedis();
  const value = await redis.getDel(key);
  if (!value) return;
  const session = JSON.parse(value) as SessionRecord;
  if (session.refreshId !== preservedRefreshId) await revokeRefreshToken(session.refreshId);
  // The shared API session covers all portal origins. Match the old binding
  // so a token registered to a newer session while logging out survives.
  await prisma.userDevice.deleteMany({
    where: { userId: session.userId, platform: DevicePlatform.WEB, platformSessionId: id },
  }).catch(() => console.warn("[push] Could not remove browser devices for the ended session."));
}
