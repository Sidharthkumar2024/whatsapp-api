/**
 * Phone masking for members whose custom role hides phone numbers (ADR-073).
 *
 * Wraps res.json once per request. The member's rules are only known after
 * requireAuth runs inside each router, so the check happens at send time.
 * Masked values keep the last four digits ("+•• ••••• •3210"); the server
 * refuses masked values sent back (see contacts PATCH).
 */
import type { NextFunction, Response } from "express";
import type { RequestWithAuth } from "./auth";

export const PHONE_KEYS = new Set(["phoneNumber", "phone", "contactPhone", "customerPhone", "recipientPhone", "waId", "fromPhone", "toPhone"]);
export const MASK_CHAR = "•";

export function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, "").length;
  if (digits < 7) return value;
  let seen = 0;
  return value.replace(/\d/g, (d) => (++seen > digits - 4 ? d : MASK_CHAR));
}

/** Notification titles fall back to the phone when a contact has no name. */
export function maskPhoneLabel(value: string): string {
  return /^\+?[\d ().-]+$/.test(value.trim()) ? maskPhone(value) : value;
}

export function maskPhonesDeep(value: unknown, depth = 0): unknown {
  if (depth > 12 || value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map((v) => maskPhonesDeep(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = PHONE_KEYS.has(k) && typeof v === "string" ? maskPhone(v) : maskPhonesDeep(v, depth + 1);
  }
  return out;
}

export function isMaskedValue(v: unknown): boolean {
  return typeof v === "string" && v.includes(MASK_CHAR);
}

export function maskPhonesForRestrictedRoles(req: RequestWithAuth, res: Response, next: NextFunction) {
  const json = res.json.bind(res);
  res.json = (body?: unknown) => json(req.customRole?.maskPhone ? maskPhonesDeep(body) : body);
  next();
}
