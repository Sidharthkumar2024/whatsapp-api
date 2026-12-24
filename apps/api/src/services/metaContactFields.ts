import { whatsAppUserIdOf } from "../lib/whatsappUserId";
import { createHash } from "node:crypto";

// =====================================================================
// Pure helpers for mapping Meta Lead Ad form data → Contact fields, normalizing
// phone numbers, and hashing them for Custom Audience upload. Extracted from
// metaAds.service (which pulls in BullMQ/Prisma) so they can be unit-tested in
// isolation — they parse arbitrary operator-named form fields, so edge cases
// matter.
// =====================================================================

export interface MetaFieldDatum {
  name: string;
  values: string[];
}

export interface ExtractedContact {
  name: string | null;
  phoneNumber: string | null;
  email: string | null;
  raw: Record<string, string>;
}

/**
 * Best-effort mapper from Meta's free-form field labels to Contact columns.
 * Meta's defaults are predictable (full_name, phone_number, email) but
 * operators can rename them, so we match on common substrings.
 */
export function extractContactFields(fields: MetaFieldDatum[]): ExtractedContact {
  const raw: Record<string, string> = {};
  for (const f of fields) {
    const value = (f.values?.[0] ?? "").trim();
    if (value) raw[f.name] = value;
  }
  const lowerKeys = Object.keys(raw).reduce<Record<string, string>>((acc, k) => {
    acc[k.toLowerCase()] = raw[k];
    return acc;
  }, {});

  const findFirst = (...patterns: string[]): string | null => {
    for (const key of Object.keys(lowerKeys)) {
      if (patterns.some((p) => key.includes(p))) return lowerKeys[key];
    }
    return null;
  };

  const phoneNumber = findFirst("phone", "mobile", "whatsapp");
  const email = findFirst("email");
  const fullName =
    findFirst("full_name", "full name") ??
    ([findFirst("first_name", "first name"), findFirst("last_name", "last name")]
      .filter(Boolean)
      .join(" ")
      .trim() ||
      findFirst("name"));

  return {
    name: fullName || null,
    phoneNumber: phoneNumber || null,
    email: email || null,
    raw,
  };
}

/** Normalize to E.164 (keeps a leading +, adds one if absent); null if invalid. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) {
    return /^\+\d{7,15}$/.test(digits) ? digits : null;
  }
  return /^\d{7,15}$/.test(digits) ? `+${digits}` : null;
}

/**
 * Hash a phone number per Meta's Customer File Schema: digits only (drop the
 * leading +), SHA-256 hex lowercased. Null for an empty input.
 */
export function hashPhoneForMeta(phoneNumber: string): string | null {
  if (whatsAppUserIdOf(phoneNumber)) return null; // a user ID is not a telephone number
  const digits = phoneNumber.replace(/\D/g, "");
  if (!digits) return null;
  return createHash("sha256").update(digits).digest("hex").toLowerCase();
}
