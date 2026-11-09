import { createHash, randomBytes } from "node:crypto";
import { getRedis, isRefreshTokenActive, revokeRefreshToken } from "../lib/redis";

export const PLATFORM_SESSION_COOKIE = "__Host-nextedly-session";
export const PLATFORM_SESSION_TTL = 24 * 60 * 60;

interface SessionRecord {
  userId: string;
  refreshId: string;
}

const sessionKey = (id: string) => `auth:nextedly-session:${id}`;
const hashCookie = (secret: string) => createHash("sha256").update(secret).digest("base64url");

export function platformSessionId(cookieHeader: string | undefined): string | null {
  const prefix = `${PLATFORM_SESSION_COOKIE}=`;
  const matches = (cookieHeader ?? "").split(";").map((part) => part.trim()).filter((part) => part.startsWith(prefix));
  const secret = matches.length === 1 ? matches[0].slice(prefix.length) : "";
  return /^[A-Za-z0-9_-]{43}$/.test(secret) ? hashCookie(secret) : null;
}

export async function readPlatformSession(id: string): Promise<SessionRecord | null> {
  const redis = await getRedis();
  const value = await redis.get(sessionKey(id));
  return value ? JSON.parse(value) as SessionRecord : null;
}

export async function isPlatformSessionActive(id: string, userId: string): Promise<boolean> {
  const session = await readPlatformSession(id);
  return session?.userId === userId && await isRefreshTokenActive(session.refreshId);
}

export async function createPlatformSession(userId: string, refreshId: string, ttl: number) {
  const secret = randomBytes(32).toString("base64url");
  const id = hashCookie(secret);
  const redis = await getRedis();
  await redis.set(sessionKey(id), JSON.stringify({ userId, refreshId }), { EX: ttl });
  return { secret, id };
}

export async function endPlatformSession(id: string, preservedRefreshId?: string): Promise<void> {
  const redis = await getRedis();
  const value = await redis.getDel(sessionKey(id));
  if (!value) return;
  const session = JSON.parse(value) as SessionRecord;
  if (session.refreshId !== preservedRefreshId) await revokeRefreshToken(session.refreshId);
}
