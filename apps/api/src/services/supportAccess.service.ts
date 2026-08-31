import crypto from "node:crypto";
import { ApiError, ErrorCodes, type UserRole } from "@nexaflow/shared";
import { getRedis } from "../lib/redis";

const DEFAULT_TTL_SECONDS = 10 * 60;
const DEFAULT_MAX_ATTEMPTS = 5;

export interface SupportAccessPinRecord {
  grantId: string;
  tenantId: string;
  issuedByUserId: string;
  digest: string;
  createdAt: string;
  expiresAt: string;
  attempts: number;
  maxAttempts: number;
}

export interface SupportAccessPinStatus {
  active: boolean;
  expiresAt: string | null;
  attemptsRemaining: number;
}

export type ConsumeSupportAccessResult =
  | { ok: true; grantId: string; issuedByUserId: string }
  | { ok: false; reason: "MISSING" | "INVALID" | "LOCKED" | "STALE" };

type SupportAccessFailureReason = Extract<
  ConsumeSupportAccessResult,
  { ok: false }
>["reason"];

const SUPPORT_ACCESS_FAILURE_REASONS: readonly SupportAccessFailureReason[] = [
  "MISSING",
  "INVALID",
  "LOCKED",
  "STALE",
];

function boundedNumber(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

export function supportAccessPinTtlSeconds(): number {
  return boundedNumber(
    process.env.SUPPORT_ACCESS_PIN_TTL_SECONDS,
    DEFAULT_TTL_SECONDS,
    5 * 60,
    30 * 60,
  );
}

export function supportAccessPinMaxAttempts(): number {
  return boundedNumber(
    process.env.SUPPORT_ACCESS_PIN_MAX_ATTEMPTS,
    DEFAULT_MAX_ATTEMPTS,
    3,
    10,
  );
}

export function supportAccessPinKey(tenantId: string): string {
  return `support-access:{${tenantId}}:pin`;
}

export function generateSixDigitSupportPin(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
}

function supportAccessSecret(): string {
  const secret =
    process.env.SUPPORT_ACCESS_PIN_SECRET ?? process.env.JWT_SECRET;
  if (!secret) {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      503,
      "Support access is unavailable until the server secret is configured.",
    );
  }
  return secret;
}

export function digestSupportPin(tenantId: string, pin: string): string {
  return crypto
    .createHmac("sha256", supportAccessSecret())
    .update(`${tenantId}:${pin}`)
    .digest("hex");
}

export function supportPinMatches(
  tenantId: string,
  candidate: string,
  expectedDigest: string,
): boolean {
  const actual = Buffer.from(digestSupportPin(tenantId, candidate), "hex");
  const expected = Buffer.from(expectedDigest, "hex");
  return (
    actual.length === expected.length &&
    crypto.timingSafeEqual(actual, expected)
  );
}

export function parseSupportAccessPinRecord(
  raw: string | null,
): SupportAccessPinRecord | null {
  if (!raw) return null;
  try {
    const record = JSON.parse(raw) as Partial<SupportAccessPinRecord>;
    if (
      typeof record.grantId !== "string" ||
      typeof record.tenantId !== "string" ||
      typeof record.issuedByUserId !== "string" ||
      typeof record.digest !== "string" ||
      typeof record.createdAt !== "string" ||
      typeof record.expiresAt !== "string" ||
      typeof record.attempts !== "number" ||
      typeof record.maxAttempts !== "number"
    ) {
      return null;
    }
    return record as SupportAccessPinRecord;
  } catch {
    return null;
  }
}

export function canStartPinSupportAccess(role: UserRole | undefined): boolean {
  return role === "SUPER_ADMIN" || role === "WHITE_LABEL_ADMIN";
}

export function assertCanAccessSupportTenant(args: {
  actorRole: UserRole | undefined;
  actorTenantId: string | undefined;
  targetParentTenantId: string | null;
}): void {
  if (args.actorRole === "SUPER_ADMIN") return;
  if (
    args.actorRole === "WHITE_LABEL_ADMIN" &&
    args.actorTenantId &&
    args.targetParentTenantId === args.actorTenantId
  ) {
    return;
  }
  throw new ApiError(
    ErrorCodes.MULTI_TENANT_VIOLATION,
    403,
    "This customer does not belong to your partner workspace.",
  );
}

export async function issueSupportAccessPin(args: {
  tenantId: string;
  issuedByUserId: string;
}): Promise<{ pin: string; expiresAt: string; maxAttempts: number }> {
  const pin = generateSixDigitSupportPin();
  const ttlSeconds = supportAccessPinTtlSeconds();
  const maxAttempts = supportAccessPinMaxAttempts();
  const now = new Date();
  const record: SupportAccessPinRecord = {
    grantId: crypto.randomUUID(),
    tenantId: args.tenantId,
    issuedByUserId: args.issuedByUserId,
    digest: digestSupportPin(args.tenantId, pin),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlSeconds * 1000).toISOString(),
    attempts: 0,
    maxAttempts,
  };

  try {
    const redis = await getRedis();
    await redis.set(
      supportAccessPinKey(args.tenantId),
      JSON.stringify(record),
      {
        EX: ttlSeconds,
      },
    );
  } catch {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      503,
      "Support access is temporarily unavailable. Please retry.",
    );
  }

  return { pin, expiresAt: record.expiresAt, maxAttempts };
}

export async function getSupportAccessPinStatus(
  tenantId: string,
): Promise<SupportAccessPinStatus> {
  try {
    const redis = await getRedis();
    const record = parseSupportAccessPinRecord(
      await redis.get(supportAccessPinKey(tenantId)),
    );
    if (!record || new Date(record.expiresAt).getTime() <= Date.now()) {
      return { active: false, expiresAt: null, attemptsRemaining: 0 };
    }
    return {
      active: true,
      expiresAt: record.expiresAt,
      attemptsRemaining: Math.max(0, record.maxAttempts - record.attempts),
    };
  } catch {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      503,
      "Support access status is temporarily unavailable.",
    );
  }
}

export async function revokeSupportAccessPin(
  tenantId: string,
): Promise<boolean> {
  try {
    const redis = await getRedis();
    return (await redis.del(supportAccessPinKey(tenantId))) > 0;
  } catch {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      503,
      "Support access could not be revoked. Please retry.",
    );
  }
}

const INVALID_ATTEMPT_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 'MISSING' end
local record = cjson.decode(raw)
if record.grantId ~= ARGV[1] then return 'STALE' end
record.attempts = record.attempts + 1
if record.attempts >= record.maxAttempts then
  redis.call('DEL', KEYS[1])
  return 'LOCKED'
end
local ttl = redis.call('TTL', KEYS[1])
if ttl <= 0 then
  redis.call('DEL', KEYS[1])
  return 'MISSING'
end
redis.call('SET', KEYS[1], cjson.encode(record), 'EX', ttl)
return 'INVALID'
`;

const CONSUME_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local record = cjson.decode(raw)
if record.grantId ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
return 1
`;

export async function consumeSupportAccessPin(args: {
  tenantId: string;
  pin: string;
}): Promise<ConsumeSupportAccessResult> {
  try {
    const redis = await getRedis();
    const key = supportAccessPinKey(args.tenantId);
    const record = parseSupportAccessPinRecord(await redis.get(key));
    if (!record || new Date(record.expiresAt).getTime() <= Date.now()) {
      if (record) await redis.del(key);
      return { ok: false, reason: "MISSING" };
    }

    if (!supportPinMatches(args.tenantId, args.pin, record.digest)) {
      const rawResult = String(
        await redis.eval(INVALID_ATTEMPT_SCRIPT, {
          keys: [key],
          arguments: [record.grantId],
        }),
      );
      const reason = SUPPORT_ACCESS_FAILURE_REASONS.includes(
        rawResult as SupportAccessFailureReason,
      )
        ? (rawResult as SupportAccessFailureReason)
        : "INVALID";
      return {
        ok: false,
        reason,
      };
    }

    const consumed = Number(
      await redis.eval(CONSUME_SCRIPT, {
        keys: [key],
        arguments: [record.grantId],
      }),
    );
    if (consumed !== 1) return { ok: false, reason: "STALE" };
    return {
      ok: true,
      grantId: record.grantId,
      issuedByUserId: record.issuedByUserId,
    };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      503,
      "Support access is temporarily unavailable. Please retry.",
    );
  }
}
