// =====================================================================
// Sign-in security (ADR-079): recent sign-ins and trusted devices.
//
// Trusted device: after a successful two-step sign-in the user may trust the
// browser for 30 days. The browser keeps a random token; only its SHA-256
// hash is stored. A valid token skips the two-step code — never the
// password. All of a user's devices are removed when the password changes or
// two-step sign-in is turned off.
//
// Recent sign-ins: each password sign-in (and failures for an existing
// account) is recorded with method, browser / OS and, when the hosting proxy
// supplies trusted geo headers, an approximate city. Kept for 90 days.
// =====================================================================
import crypto from "node:crypto";
import type { Request } from "express";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

export const TRUSTED_DEVICE_DAYS = 30;
export const MAX_TRUSTED_DEVICES = 10;
const LOGIN_EVENT_DAYS = 90;
const DAY_MS = 86_400_000;

export type SignInMethod = "password" | "password_2fa" | "trusted_device" | "google" | "google_2fa" | "passkey";

/** Pure: a short, readable browser and OS from a user-agent string. */
export function parseUserAgent(ua: string | null | undefined): { browser: string | null; os: string | null } {
  const s = ua ?? "";
  if (!s) return { browser: null, os: null };
  const browser =
    /Edg\//.test(s) ? "Edge"
    : /OPR\/|Opera/.test(s) ? "Opera"
    : /SamsungBrowser\//.test(s) ? "Samsung Internet"
    : /Firefox\//.test(s) ? "Firefox"
    : /Chrome\/|CriOS\//.test(s) ? "Chrome"
    : /Safari\//.test(s) ? "Safari"
    : /okhttp|Dart\//.test(s) ? "NexaFlow app"
    : /curl\//i.test(s) ? "Command line"
    : "Other browser";
  const os =
    /Windows NT/.test(s) ? "Windows"
    : /iPhone|iPad|iPod/.test(s) ? "iOS"
    : /Android/.test(s) ? "Android"
    : /Mac OS X|Macintosh/.test(s) ? "macOS"
    : /CrOS/.test(s) ? "ChromeOS"
    : /Linux/.test(s) ? "Linux"
    : null;
  return { browser, os };
}

export function deviceLabel(ua: string | null | undefined): string {
  const { browser, os } = parseUserAgent(ua);
  return [browser ?? "Unknown browser", os].filter(Boolean).join(" on ").slice(0, 80);
}

function header(req: Pick<Request, "get">, name: string): string | null {
  const v = req.get(name);
  if (!v) return null;
  try {
    return decodeURIComponent(v).trim().slice(0, 80) || null;
  } catch {
    return v.trim().slice(0, 80) || null;
  }
}

/**
 * Approximate location from the CDN in front of the API (Cloudflare,
 * Vercel or CloudFront). Only read when TRUST_GEO_HEADERS=true, because a
 * client could send these headers itself when nothing in front sets them.
 */
export function geoFromRequest(req: Pick<Request, "get">, trusted = process.env.TRUST_GEO_HEADERS === "true"): { city: string | null; country: string | null } {
  if (!trusted) return { city: null, country: null };
  return {
    city: header(req, "cf-ipcity") ?? header(req, "x-vercel-ip-city") ?? header(req, "cloudfront-viewer-city"),
    country: header(req, "cf-ipcountry") ?? header(req, "x-vercel-ip-country") ?? header(req, "cloudfront-viewer-country"),
  };
}

export async function recordLoginEvent(args: {
  userId: string;
  tenantId: string | null;
  ok: boolean;
  method: SignInMethod;
  reason?: "password" | "two_factor";
  req: Pick<Request, "get" | "ip">;
}): Promise<void> {
  try {
    const { browser, os } = parseUserAgent(args.req.get("user-agent"));
    const { city, country } = geoFromRequest(args.req);
    await prisma.loginEvent.create({
      data: {
        userId: args.userId, tenantId: args.tenantId, ok: args.ok, method: args.method, reason: args.reason ?? null,
        ipAddress: args.req.ip?.slice(0, 64) ?? null, browser, os, city, country,
      },
    });
    await prisma.loginEvent.deleteMany({ where: { userId: args.userId, createdAt: { lt: new Date(Date.now() - LOGIN_EVENT_DAYS * DAY_MS) } } });
  } catch (err) {
    console.warn("[sign-in] event not recorded", err instanceof Error ? err.message : err);
  }
}

/** Pure: show only the first part of an address (e.g. 203.0.113.x). */
export function maskIp(ip: string | null): string | null {
  if (!ip) return null;
  const v4 = ip.replace(/^::ffff:/, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) return v4.replace(/\.\d+$/, ".x");
  const parts = ip.split(":").filter(Boolean);
  return parts.length > 2 ? `${parts.slice(0, 3).join(":")}:…` : ip;
}

export async function listLoginEvents(userId: string, limit = 30) {
  const rows = await prisma.loginEvent.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
  });
  return rows.map((r) => ({
    id: r.id, ok: r.ok, method: r.method, reason: r.reason, browser: r.browser, os: r.os, city: r.city, country: r.country,
    ip: maskIp(r.ipAddress), createdAt: r.createdAt.toISOString(),
  }));
}

export function hashDeviceToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Trust this browser; returns the token for the browser to keep. */
export async function createTrustedDevice(userId: string, userAgent: string | null | undefined, now = new Date()): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + TRUSTED_DEVICE_DAYS * DAY_MS);
  await prisma.trustedDevice.deleteMany({ where: { userId, expiresAt: { lte: now } } });
  const existing = await prisma.trustedDevice.findMany({ where: { userId }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (existing.length >= MAX_TRUSTED_DEVICES) {
    await prisma.trustedDevice.deleteMany({ where: { userId, id: { in: existing.slice(0, existing.length - MAX_TRUSTED_DEVICES + 1).map((d) => d.id) } } });
  }
  await prisma.trustedDevice.create({ data: { userId, tokenHash: hashDeviceToken(token), label: deviceLabel(userAgent), expiresAt } });
  return { token, expiresAt };
}

/** True when the token belongs to this user and has not expired. */
export async function useTrustedDevice(userId: string, token: string | null | undefined, now = new Date()): Promise<boolean> {
  if (!token || token.length < 20 || token.length > 200) return false;
  const used = await prisma.trustedDevice.updateMany({
    where: { userId, tokenHash: hashDeviceToken(token), expiresAt: { gt: now } },
    data: { lastUsedAt: now },
  });
  return used.count === 1;
}

export async function listTrustedDevices(userId: string, now = new Date()) {
  const rows = await prisma.trustedDevice.findMany({
    where: { userId, expiresAt: { gt: now } },
    orderBy: { createdAt: "desc" },
    select: { id: true, label: true, createdAt: true, expiresAt: true, lastUsedAt: true },
  });
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), expiresAt: r.expiresAt.toISOString(), lastUsedAt: r.lastUsedAt?.toISOString() ?? null }));
}

export async function removeTrustedDevice(userId: string, id: string): Promise<void> {
  const removed = await prisma.trustedDevice.deleteMany({ where: { id, userId } });
  if (removed.count !== 1) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Device not found.");
}

/** Called when the password changes or two-step sign-in is turned off.
 *  Not best-effort: a failure must surface rather than leave devices trusted. */
export async function clearTrustedDevices(userId: string): Promise<number> {
  return (await prisma.trustedDevice.deleteMany({ where: { userId } })).count;
}
