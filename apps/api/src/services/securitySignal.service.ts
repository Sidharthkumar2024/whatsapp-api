import { createHash } from "node:crypto";
import { prisma } from "@nexaflow/db";

const BUCKET_MS = 5 * 60 * 1000;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
let lastCleanupAt = 0;

function bucketStart(now: Date): Date {
  return new Date(Math.floor(now.getTime() / BUCKET_MS) * BUCKET_MS);
}

function scheduleRetentionCleanup(now: Date): void {
  if (now.getTime() - lastCleanupAt < CLEANUP_INTERVAL_MS) return;
  lastCleanupAt = now.getTime();
  void prisma.securitySignal.deleteMany({
    where: { lastSeenAt: { lt: new Date(now.getTime() - RETENTION_MS) } },
  }).catch((error) => {
    // Best effort: evidence collection and request limiting must stay available
    // when cleanup temporarily cannot reach the database.
    console.warn("[security-signal] retention cleanup failed", error);
  });
}

/**
 * Store a bounded aggregate, never one DB row per rejected request. This path
 * is best-effort because monitoring must not make rate limiting unavailable.
 */
export async function recordRateLimitSignal(input: {
  limiter: string;
  ipAddress: string;
  route: string;
  userAgent?: string | null;
}): Promise<void> {
  const now = new Date();
  const route = input.route.slice(0, 240);
  const fingerprint = createHash("sha256")
    .update(`${input.limiter}:${input.ipAddress}`)
    .digest("hex")
    .slice(0, 32);

  await prisma.securitySignal.upsert({
    where: {
      kind_fingerprint_route_bucketStart: {
        kind: "RATE_LIMIT_BLOCK",
        fingerprint,
        route,
        bucketStart: bucketStart(now),
      },
    },
    create: {
      kind: "RATE_LIMIT_BLOCK",
      fingerprint,
      ipAddress: input.ipAddress,
      route,
      bucketStart: bucketStart(now),
      metadata: {
        limiter: input.limiter,
        userAgent: input.userAgent?.slice(0, 300) ?? null,
      },
    },
    update: {
      hitCount: { increment: 1 },
      lastSeenAt: now,
    },
  });
  scheduleRetentionCleanup(now);
}

/**
 * Aggregate login failures without storing an email address or one row per
 * attempt. This also covers unknown-account and invalid-2FA attempts, which
 * cannot be represented honestly in the tenant-scoped AuditLog.
 */
export async function recordLoginFailureSignal(input: {
  ipAddress: string;
  reason: "UNKNOWN_ACCOUNT" | "PASSWORD" | "THROTTLED" | "TWO_FACTOR";
  userAgent?: string | null;
}): Promise<void> {
  const now = new Date();
  const route = "/api/v1/auth/login";
  const fingerprint = createHash("sha256")
    .update(`login:${input.ipAddress}`)
    .digest("hex")
    .slice(0, 32);
  await prisma.securitySignal.upsert({
    where: {
      kind_fingerprint_route_bucketStart: {
        kind: "LOGIN_FAILURE",
        fingerprint,
        route,
        bucketStart: bucketStart(now),
      },
    },
    create: {
      kind: "LOGIN_FAILURE",
      fingerprint,
      ipAddress: input.ipAddress.slice(0, 80),
      route,
      bucketStart: bucketStart(now),
      metadata: {
        latestReason: input.reason,
        userAgent: input.userAgent?.slice(0, 300) ?? null,
      },
    },
    update: {
      hitCount: { increment: 1 },
      lastSeenAt: now,
      metadata: {
        latestReason: input.reason,
        userAgent: input.userAgent?.slice(0, 300) ?? null,
      },
    },
  });
  scheduleRetentionCleanup(now);
}
