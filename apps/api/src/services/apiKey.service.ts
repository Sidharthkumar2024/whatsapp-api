import crypto from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, DEFAULT_API_KEY_RATE_LIMIT, ErrorCodes } from "@nexaflow/shared";
import { getRedis } from "../lib/redis";

const API_KEY_PREFIX = "nxf_live_";

export interface ApiKeySafe {
  id: string;
  tenantId: string;
  userId: string;
  name: string;
  lastUsedAt: Date | null;
  rateLimit: number;
  /** ADR-088: the only number this key sends from; null = any (main by default). */
  wabaNumberId: string | null;
  readOnly: boolean;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date | null;
  user?: {
    id: string;
    name: string;
    email: string;
  };
}

export interface ApiKeyAuthContext {
  apiKeyId: string;
  tenantId: string;
  name: string;
  rateLimit: number;
  wabaNumberId: string | null;
}

export interface ApiRequestLogSafe {
  id: string;
  tenantId: string;
  apiKeyId: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export function generateApiKeySecret(): string {
  return `${API_KEY_PREFIX}${crypto.randomBytes(32).toString("base64url")}`;
}

export function hashApiKey(key: string): string {
  return crypto.createHash("sha256").update(key).digest("hex");
}

export function looksLikeApiKey(value: string | null | undefined): boolean {
  return Boolean(value?.startsWith(API_KEY_PREFIX));
}

function sanitizeRateLimit(value: number | undefined): number {
  if (!value || !Number.isFinite(value)) return DEFAULT_API_KEY_RATE_LIMIT;
  return Math.max(60, Math.min(10_000, Math.floor(value)));
}

/** A key can only be tied to an active WhatsApp number of its own account. */
async function assertKeyNumber(tenantId: string, wabaNumberId: string | null | undefined) {
  if (!wabaNumberId) return;
  const number = await prisma.wabaNumber.findFirst({
    where: { id: wabaNumberId, tenantId, status: "ACTIVE" },
    select: { id: true },
  });
  if (!number) {
    throw new ApiError(ErrorCodes.NUMBER_NOT_FOUND, 404, "Choose an active WhatsApp number from this account.");
  }
}

function toSafeApiKey(apiKey: {
  id: string;
  tenantId: string;
  userId: string;
  name: string;
  lastUsedAt: Date | null;
  rateLimit: number;
  wabaNumberId?: string | null;
  readOnly?: boolean;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date | null;
  user?: { id: string; name: string; email: string } | null;
}): ApiKeySafe {
  return {
    id: apiKey.id,
    tenantId: apiKey.tenantId,
    userId: apiKey.userId,
    name: apiKey.name,
    lastUsedAt: apiKey.lastUsedAt,
    rateLimit: apiKey.rateLimit,
    wabaNumberId: apiKey.wabaNumberId ?? null,
    readOnly: apiKey.readOnly ?? false,
    createdAt: apiKey.createdAt,
    updatedAt: apiKey.updatedAt,
    expiresAt: apiKey.expiresAt,
    user: apiKey.user ?? undefined,
  };
}

export async function listApiKeys(tenantId: string): Promise<ApiKeySafe[]> {
  const keys = await prisma.apiKey.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    include: {
      user: {
        select: { id: true, name: true, email: true },
      },
    },
  });
  return keys.map(toSafeApiKey);
}

export async function createApiKey(input: {
  tenantId: string;
  userId: string;
  name: string;
  rateLimit?: number;
  expiresAt?: Date | null;
  wabaNumberId?: string | null;
  readOnly?: boolean;
}): Promise<{ apiKey: ApiKeySafe; secret: string }> {
  await assertKeyNumber(input.tenantId, input.wabaNumberId);
  const secret = generateApiKeySecret();
  const created = await prisma.apiKey.create({
    data: {
      tenantId: input.tenantId,
      userId: input.userId,
      keyHash: hashApiKey(secret),
      name: input.name,
      rateLimit: sanitizeRateLimit(input.rateLimit),
      expiresAt: input.expiresAt ?? null,
      wabaNumberId: input.wabaNumberId ?? null,
      readOnly: input.readOnly ?? false,
    },
    include: {
      user: {
        select: { id: true, name: true, email: true },
      },
    },
  });
  return { apiKey: toSafeApiKey(created), secret };
}

export async function updateApiKey(input: {
  tenantId: string;
  id: string;
  name?: string;
  rateLimit?: number;
  expiresAt?: Date | null;
  wabaNumberId?: string | null;
}): Promise<ApiKeySafe> {
  await assertKeyNumber(input.tenantId, input.wabaNumberId);
  const existing = await prisma.apiKey.findFirst({
    where: { id: input.id, tenantId: input.tenantId },
    select: { id: true },
  });
  if (!existing) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "API key not found.");
  }

  const updated = await prisma.apiKey.update({
    where: { id: existing.id },
    data: {
      name: input.name,
      rateLimit:
        input.rateLimit === undefined
          ? undefined
          : sanitizeRateLimit(input.rateLimit),
      expiresAt: input.expiresAt === undefined ? undefined : input.expiresAt,
      wabaNumberId: input.wabaNumberId === undefined ? undefined : input.wabaNumberId,
    },
    include: {
      user: {
        select: { id: true, name: true, email: true },
      },
    },
  });
  return toSafeApiKey(updated);
}

export async function revokeApiKey(input: {
  tenantId: string;
  id: string;
}): Promise<ApiKeySafe> {
  const existing = await prisma.apiKey.findFirst({
    where: { id: input.id, tenantId: input.tenantId },
  });
  if (!existing) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "API key not found.");
  }

  await prisma.apiKey.delete({ where: { id: existing.id } });
  return toSafeApiKey(existing);
}

export async function authenticateApiKey(
  secret: string,
  method = "GET",
): Promise<ApiKeyAuthContext> {
  if (!looksLikeApiKey(secret)) {
    throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Invalid API key.");
  }

  const apiKey = await prisma.apiKey.findUnique({
    where: { keyHash: hashApiKey(secret) },
    select: {
      id: true,
      tenantId: true,
      name: true,
      rateLimit: true,
      expiresAt: true,
      wabaNumberId: true,
      readOnly: true,
      tenant: {
        select: { status: true, parentTenant: { select: { status: true } } },
      },
    },
  });
  if (!apiKey) {
    throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "Invalid API key.");
  }
  if (apiKey.expiresAt && apiKey.expiresAt.getTime() <= Date.now()) {
    throw new ApiError(ErrorCodes.UNAUTHORIZED, 401, "API key has expired.");
  }
  if (apiKey.tenant.status !== "ACTIVE") {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Tenant is not active.");
  }
  if (apiKey.readOnly && !["GET", "HEAD", "OPTIONS"].includes(method)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This API key can only read. Create a key with read and write access.");
  }
  if (apiKey.tenant.parentTenant && apiKey.tenant.parentTenant.status !== "ACTIVE" && !["GET", "HEAD", "OPTIONS"].includes(method)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This account is read-only while its provider is paused.");
  }

  void prisma.apiKey
    .update({
      where: { id: apiKey.id },
      data: { lastUsedAt: new Date() },
    })
    .catch((err) => console.error("[api-key] failed to update lastUsedAt", err));

  return {
    apiKeyId: apiKey.id,
    tenantId: apiKey.tenantId,
    name: apiKey.name,
    rateLimit: apiKey.rateLimit,
    wabaNumberId: apiKey.wabaNumberId ?? null,
  };
}

export interface ApiKeyQuota {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the current one-minute window resets. */
  resetSeconds: number;
}

/**
 * Per-key fixed one-minute window (ADR-088). Only requests with a valid key
 * reach this, so failed sign-ins never use a key's budget. Never throws.
 */
export async function checkApiKeyRateLimit(input: {
  apiKeyId: string;
  rateLimit: number;
}, now = Date.now()): Promise<ApiKeyQuota> {
  const limit = Math.max(60, Math.min(10_000, Math.floor(input.rateLimit)));
  const windowMs = 60_000;
  const bucket = Math.floor(now / windowMs);
  const resetSeconds = Math.max(1, Math.ceil(((bucket + 1) * windowMs - now) / 1000));

  try {
    const redis = await getRedis();
    const key = `rl:api-key:{${input.apiKeyId}}:${bucket}`;
    const current = await redis.incr(key);
    if (current === 1) {
      await redis.expire(key, 62);
    }
    return { allowed: current <= limit, limit, remaining: Math.max(0, limit - current), resetSeconds };
  } catch (err) {
    // Fail open: an unavailable Redis cluster should not take down customer integrations.
    console.warn("[api-key] redis unavailable for per-key rate limit", err);
    return { allowed: true, limit, remaining: limit, resetSeconds };
  }
}

/** Wrong-key attempts allowed per IP per minute before answering 429 (ADR-088). */
export const MAX_FAILED_KEY_ATTEMPTS_PER_MINUTE = 30;

function failedKeyBucket(ip: string, now: number): string {
  const ipHash = crypto.createHash("sha256").update(ip).digest("hex").slice(0, 32);
  return `rl:api-key-fail:${ipHash}:${Math.floor(now / 60_000)}`;
}

/**
 * Requests with an API key skip the general per-IP limiter, so guessing keys
 * gets its own cap: after 30 wrong keys in a minute an IP gets 429 without a
 * database lookup. Fails open if Redis is down, like the per-key limit.
 */
export async function tooManyFailedKeyAttempts(ip: string, now = Date.now()): Promise<boolean> {
  try {
    const value = await (await getRedis()).get(failedKeyBucket(ip, now));
    return Number(value ?? 0) >= MAX_FAILED_KEY_ATTEMPTS_PER_MINUTE;
  } catch {
    return false;
  }
}

/**
 * Keys that signed in successfully in the last 10 minutes keep working from
 * an address that is blocked for wrong keys, so one bad client can't lock out
 * a working integration on the same address. Stored as a hash of the hash.
 */
function validKeyMarker(secret: string): string {
  return `api-key-ok:${crypto.createHash("sha256").update(`ok:${hashApiKey(secret)}`).digest("hex").slice(0, 40)}`;
}

export async function rememberValidKey(secret: string): Promise<void> {
  try {
    await (await getRedis()).set(validKeyMarker(secret), "1", { EX: 600 });
  } catch {
    // Best effort.
  }
}

export async function wasRecentlyValidKey(secret: string): Promise<boolean> {
  try {
    return (await (await getRedis()).get(validKeyMarker(secret))) === "1";
  } catch {
    return false;
  }
}

export async function recordFailedKeyAttempt(ip: string, now = Date.now()): Promise<void> {
  try {
    const redis = await getRedis();
    const key = failedKeyBucket(ip, now);
    if ((await redis.incr(key)) === 1) await redis.expire(key, 62);
  } catch {
    // Best effort.
  }
}

export async function recordApiRequestLog(input: {
  tenantId: string;
  apiKeyId: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  ipAddress?: string | null;
  userAgent?: string | null;
}): Promise<void> {
  try {
    await prisma.apiRequestLog.create({
      data: {
        tenantId: input.tenantId,
        apiKeyId: input.apiKeyId,
        method: input.method,
        path: input.path,
        statusCode: input.statusCode,
        durationMs: input.durationMs,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent ?? null,
      },
    });
  } catch (err) {
    console.error("[api-key] failed to write request log", err);
  }
}

export async function getApiUsageSummary(tenantId: string): Promise<{
  totalLast7Days: number;
  byDay: Array<{ date: string; count: number; errors: number }>;
}> {
  const since = new Date();
  since.setDate(since.getDate() - 6);
  since.setHours(0, 0, 0, 0);

  const logs = await prisma.apiRequestLog.findMany({
    where: { tenantId, createdAt: { gte: since } },
    select: { createdAt: true, statusCode: true },
  });

  const byDay = new Map<string, { count: number; errors: number }>();
  for (let i = 0; i < 7; i++) {
    const d = new Date(since);
    d.setDate(since.getDate() + i);
    byDay.set(d.toISOString().slice(0, 10), { count: 0, errors: 0 });
  }
  for (const log of logs) {
    const key = log.createdAt.toISOString().slice(0, 10);
    const row = byDay.get(key);
    if (!row) continue;
    row.count += 1;
    if (log.statusCode >= 400) row.errors += 1;
  }

  return {
    totalLast7Days: logs.length,
    byDay: [...byDay.entries()].map(([date, v]) => ({ date, ...v })),
  };
}

export async function listApiRequestLogs(input: {
  tenantId: string;
  apiKeyId: string;
  limit?: number;
}): Promise<ApiRequestLogSafe[]> {
  const existing = await prisma.apiKey.findFirst({
    where: { id: input.apiKeyId, tenantId: input.tenantId },
    select: { id: true },
  });
  if (!existing) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "API key not found.");
  }

  return prisma.apiRequestLog.findMany({
    where: { tenantId: input.tenantId, apiKeyId: input.apiKeyId },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(input.limit ?? 50, 1), 100),
  });
}
