import { Request, Response, NextFunction } from "express";
import { createHash } from "node:crypto";
import { getRedis } from "../lib/redis";
import { recordRateLimitSignal } from "../services/securitySignal.service";

interface RedisRateLimitOptions {
  name: string;
  windowMs: number;
  /** Requests allowed per window; a function lets the budget depend on the caller. */
  max: number | ((req: Request) => number);
  retryJitter?: boolean;
  key?: (req: Request) => string;
}

function defaultKey(req: Request): string {
  // Express calculates req.ip using the configured trust-proxy boundary.
  // Reading X-Forwarded-For directly would let a client rotate a spoofed
  // header and bypass IP-based limits whenever the API is reachable directly.
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

function evidenceIp(req: Request): string {
  const trustedProxyIp = req.ip ?? req.socket.remoteAddress ?? "unknown";
  return trustedProxyIp.slice(0, 80);
}

function evidenceRoute(req: Request): string {
  const path = req.route?.path
    ? `${req.baseUrl}${req.route.path}`
    : req.path || req.originalUrl.split("?")[0];
  return path
    .split("/")
    .map((segment) => {
      if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(segment)) return ":id";
      // Mask opaque identifiers without hiding legitimate long route names
      // such as `whatsapp-notifications`.
      if (
        segment.length >= 20
        && /^[a-z0-9_-]+$/i.test(segment)
        && /[a-z]/i.test(segment)
        && /\d/.test(segment)
      ) {
        return ":id";
      }
      return segment;
    })
    .join("/")
    .slice(0, 240);
}

function hashKey(input: string): string {
  return createHash("sha256").update(input).digest("hex").slice(0, 32);
}

export function redisRateLimit(options: RedisRateLimitOptions) {
  const windowSeconds = Math.max(1, Math.ceil(options.windowMs / 1000));

  return async (req: Request, res: Response, next: NextFunction) => {
    const bucket = Math.floor(Date.now() / options.windowMs);
    const identity = options.key?.(req) ?? defaultKey(req);
    const key = `rl:${options.name}:${bucket}:${hashKey(identity)}`;

    try {
      const redis = await getRedis();
      const current = await redis.incr(key);
      if (current === 1) {
        await redis.expire(key, windowSeconds + 2);
      }

      const max = typeof options.max === "function" ? options.max(req) : options.max;
      const remaining = Math.max(0, max - current);
      const resetSeconds =
        Math.ceil(((bucket + 1) * options.windowMs - Date.now()) / 1000);

      res.setHeader("RateLimit-Limit", String(max));
      res.setHeader("RateLimit-Remaining", String(remaining));
      res.setHeader("RateLimit-Reset", String(Math.max(1, resetSeconds)));

      if (current > max) {
        const retry = Math.max(1, resetSeconds);
        res.setHeader("Retry-After", String(retry + (options.retryJitter ? Math.floor(Math.random() * Math.min(30, retry + 1)) : 0)));
        void recordRateLimitSignal({
          limiter: options.name,
          // Never persist a custom limiter identity (it may be an email or API
          // key). Express's req.ip already honors the configured trust-proxy
          // boundary; route evidence is query-free and cardinality-normalized.
          ipAddress: evidenceIp(req),
          route: evidenceRoute(req),
          userAgent: req.headers["user-agent"],
        }).catch((err) =>
          console.warn("[security-signal] rate-limit aggregate failed", err),
        );
        res.status(429).json({
          success: false,
          error: {
            code: "TOO_MANY_REQUESTS",
            message: "Rate limit exceeded.",
          },
        });
        return;
      }

      next();
    } catch (err) {
      // Fail open: an unavailable Redis cluster should not take down the API.
      console.warn("[rate-limit] redis unavailable; allowing request", err);
      next();
    }
  };
}
