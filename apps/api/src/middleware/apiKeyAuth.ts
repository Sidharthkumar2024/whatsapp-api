import { Request, Response, NextFunction } from "express";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import {
  authenticateApiKey,
  checkApiKeyRateLimit,
  looksLikeApiKey,
  recordApiRequestLog,
  recordFailedKeyAttempt,
  rememberValidKey,
  tooManyFailedKeyAttempts,
  wasRecentlyValidKey,
  type ApiKeyQuota,
} from "../services/apiKey.service";

export interface RequestWithApiKey extends Request {
  apiKeyId?: string;
  apiKeyName?: string;
  apiKeyRateLimit?: number;
  /** ADR-088: the only WhatsApp number this key may use; null = any. */
  apiKeyNumberId?: string | null;
  tenantId?: string;
}

export function extractApiKey(req: Request): string | null {
  const explicit = req.headers["x-nexaflow-api-key"];
  if (typeof explicit === "string" && explicit.trim()) {
    return explicit.trim();
  }
  const header = req.headers.authorization;
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) return null;
  return token;
}

/**
 * True for public API calls that carry an API key. These are limited per key
 * (below) instead of by the general per-IP limiter (ADR-088).
 */
export function isPublicApiKeyRequest(req: Request): boolean {
  return req.originalUrl.startsWith("/api/public/v1/") && looksLikeApiKey(extractApiKey(req));
}

/** Rate-limit headers for one key's one-minute window (ADR-088). */
export function setRateLimitHeaders(res: Response, quota: ApiKeyQuota): void {
  res.setHeader("RateLimit-Policy", `${quota.limit};w=60`);
  res.setHeader("RateLimit-Limit", String(quota.limit));
  res.setHeader("RateLimit-Remaining", String(quota.remaining));
  res.setHeader("RateLimit-Reset", String(quota.resetSeconds));
}

function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

export async function requireApiKey(
  req: RequestWithApiKey,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const startedAt = Date.now();
  const secret = extractApiKey(req);
  if (!secret) {
    return next(
      new ApiError(
        ErrorCodes.UNAUTHORIZED,
        401,
        "API key required. Use Authorization: Bearer <key> or X-NexaFlow-API-Key.",
      ),
    );
  }

  const ip = clientIp(req);
  if (await tooManyFailedKeyAttempts(ip) && !(await wasRecentlyValidKey(secret))) {
    res.setHeader("Retry-After", "60");
    return next(new ApiError(ErrorCodes.TOO_MANY_REQUESTS, 429, "Too many requests with a wrong API key. Try again in a minute."));
  }

  try {
    let auth;
    try {
      auth = await authenticateApiKey(secret, req.method);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 401) await recordFailedKeyAttempt(ip);
      throw err;
    }
    req.apiKeyId = auth.apiKeyId;
    req.apiKeyName = auth.name;
    req.apiKeyRateLimit = auth.rateLimit;
    req.apiKeyNumberId = auth.wabaNumberId;
    req.tenantId = auth.tenantId;
    // Partner-sold BASIC plans include no developer API.
    const { isPartnerBasicPlanTenant } = await import("../services/features.service");
    if (await isPartnerBasicPlanTenant(auth.tenantId)) {
      return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "API access is not included in this plan."));
    }

    res.on("finish", () => {
      const forwarded = (req.headers["x-forwarded-for"] as string | undefined)
        ?.split(",")[0]
        ?.trim();
      void recordApiRequestLog({
        tenantId: auth.tenantId,
        apiKeyId: auth.apiKeyId,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Date.now() - startedAt,
        ipAddress: forwarded ?? req.ip ?? req.socket.remoteAddress ?? null,
        userAgent:
          (req.headers["user-agent"] as string | undefined) ?? null,
      });
    });

    const quota = await checkApiKeyRateLimit({
      apiKeyId: auth.apiKeyId,
      rateLimit: auth.rateLimit,
    });
    setRateLimitHeaders(res, quota);
    // First call of this key's minute: remember it as working (see above).
    if (quota.remaining === quota.limit - 1) void rememberValidKey(secret);
    if (!quota.allowed) {
      res.setHeader("Retry-After", String(quota.resetSeconds));
      return next(new ApiError(
        ErrorCodes.TOO_MANY_REQUESTS,
        429,
        `This API key allows ${quota.limit} requests per minute. Try again in ${quota.resetSeconds} seconds.`,
      ));
    }

    next();
  } catch (err) {
    next(err);
  }
}
