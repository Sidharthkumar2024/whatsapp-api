import {
  createHmac,
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { encryptToken, decryptToken } from "../lib/tokenCrypto";
import { renderOtpEmail, getSafeSmtpConfig } from "./smtpConfig.service";
import { sendEmail } from "./email.service";

// =====================================================================
// Two-Factor Authentication (TOTP, RFC 6238) — Complete Planning PDF §28
// security rule "2FA". Self-implemented with node:crypto (HMAC-SHA1), no
// external dependency. The per-user TOTP secret is stored envelope-
// encrypted (lib/tokenCrypto) in User.twoFactorSecret; User.twoFactorEnabled
// flips true only after the user confirms a valid code.
//
// This slice ships enrollment + verify + disable + status. Login-time
// enforcement and recovery codes wire in as follow-ups.
// =====================================================================

const ISSUER = "NexaFlow";
const PERIOD = 30; // seconds
const DIGITS = 6;
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

// ---------------------------------------------------------------------
// Pure TOTP primitives (unit-tested against RFC 6238 vectors)
// ---------------------------------------------------------------------

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/g, "").toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** HOTP (RFC 4226) for a counter; returns a zero-padded DIGITS-length code. */
export function hotp(secret: Buffer, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = createHmac("sha1", secret).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const bin =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return (bin % 10 ** DIGITS).toString().padStart(DIGITS, "0");
}

/** TOTP (RFC 6238) for a base32 secret at a given unix time (seconds). */
export function totp(
  base32Secret: string,
  timeSec: number = Math.floor(Date.now() / 1000),
): string {
  const counter = Math.floor(timeSec / PERIOD);
  return hotp(base32Decode(base32Secret), counter);
}

/** Verify a token within ±window steps to tolerate clock drift. */
export function verifyTotp(
  base32Secret: string,
  token: string,
  timeSec: number = Math.floor(Date.now() / 1000),
  window = 1,
): boolean {
  const candidate = (token ?? "").trim();
  if (!/^\d{6}$/.test(candidate)) return false;
  const secret = base32Decode(base32Secret);
  const counter = Math.floor(timeSec / PERIOD);
  for (let drift = -window; drift <= window; drift++) {
    const expected = hotp(secret, counter + drift);
    const a = Buffer.from(expected);
    const b = Buffer.from(candidate);
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  return false;
}

/** Random base32 TOTP secret (default 20 bytes = 160 bits, per RFC). */
export function generateSecret(bytes = 20): string {
  return base32Encode(randomBytes(bytes));
}

export function buildOtpauthUrl(
  base32Secret: string,
  accountLabel: string,
  issuer = ISSUER,
): string {
  // Encode issuer + account separately, keeping the ":" separator literal
  // (the conventional otpauth label format authenticator apps expect).
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountLabel)}`;
  const params = new URLSearchParams({
    secret: base32Secret,
    issuer,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(PERIOD),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// ---------------------------------------------------------------------
// DB-backed enrollment lifecycle (per authenticated user)
// ---------------------------------------------------------------------

export interface TwoFactorStatus {
  enabled: boolean;
  pending: boolean;
  method: "TOTP" | "EMAIL";
  recoveryCodesRemaining: number;
}

/** Returned when 2FA is enabled — carries the one-time-visible recovery codes. */
export interface EnableResult extends TwoFactorStatus {
  recoveryCodes: string[];
}

export async function getStatus(userId: string): Promise<TwoFactorStatus> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      twoFactorEnabled: true,
      twoFactorSecret: true,
      twoFactorMethod: true,
      emailOtpExpiresAt: true,
    },
  });
  if (!user) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "User not found.");
  const pending =
    !user.twoFactorEnabled &&
    (user.twoFactorMethod === "EMAIL"
      ? Boolean(user.emailOtpExpiresAt)
      : Boolean(user.twoFactorSecret));
  const recoveryCodesRemaining = user.twoFactorEnabled
    ? await prisma.twoFactorRecoveryCode.count({ where: { userId, usedAt: null } })
    : 0;
  return {
    enabled: user.twoFactorEnabled,
    pending,
    method: user.twoFactorMethod,
    recoveryCodesRemaining,
  };
}

export interface EnrollmentChallenge {
  secret: string;
  otpauthUrl: string;
}

/**
 * Begin enrollment: generate a fresh secret, store it encrypted (not yet
 * enabled), and return the secret + otpauth URL for the authenticator app.
 * Shown once; the client must confirm with a valid code to enable.
 */
export async function beginEnrollment(userId: string): Promise<EnrollmentChallenge> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, twoFactorEnabled: true },
  });
  if (!user) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "User not found.");
  if (user.twoFactorEnabled) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Two-factor authentication is already enabled. Disable it first to re-enroll.",
    );
  }
  const secret = generateSecret();
  await prisma.user.update({
    where: { id: userId },
    data: { twoFactorSecret: encryptToken(secret) },
  });
  return { secret, otpauthUrl: buildOtpauthUrl(secret, user.email) };
}

/** Confirm enrollment by verifying a code against the pending secret. */
export async function confirmEnrollment(
  userId: string,
  token: string,
): Promise<EnableResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { twoFactorSecret: true, twoFactorEnabled: true },
  });
  if (!user) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "User not found.");
  if (user.twoFactorEnabled) {
    const remaining = await prisma.twoFactorRecoveryCode.count({
      where: { userId, usedAt: null },
    });
    return {
      enabled: true,
      pending: false,
      method: "TOTP",
      recoveryCodesRemaining: remaining,
      recoveryCodes: [],
    };
  }
  if (!user.twoFactorSecret) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Start enrollment before confirming.",
    );
  }
  const secret = decryptToken(user.twoFactorSecret);
  if (!verifyTotp(secret, token)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Invalid verification code.");
  }
  await prisma.user.update({
    where: { id: userId },
    data: { twoFactorEnabled: true, twoFactorMethod: "TOTP" },
  });
  const recoveryCodes = await issueRecoveryCodes(userId);
  return {
    enabled: true,
    pending: false,
    method: "TOTP",
    recoveryCodesRemaining: recoveryCodes.length,
    recoveryCodes,
  };
}

/** Disable 2FA after verifying a current code; clears the secret. */
export async function disable(
  userId: string,
  token: string,
): Promise<TwoFactorStatus> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { twoFactorEnabled: true },
  });
  if (!user) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "User not found.");
  if (!user.twoFactorEnabled) {
    return { enabled: false, pending: false, method: "TOTP", recoveryCodesRemaining: 0 };
  }
  // verifyUserToken is method-aware (TOTP code, emailed OTP, or a recovery
  // code) and consumes the email code / recovery code on success.
  if (!(await verifyUserToken(userId, token))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Invalid verification code.");
  }
  await prisma.user.update({
    where: { id: userId },
    data: {
      twoFactorEnabled: false,
      twoFactorSecret: null,
      twoFactorMethod: "TOTP",
      emailOtpCodeHash: null,
      emailOtpExpiresAt: null,
      emailOtpAttempts: 0,
    },
  });
  await prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } });
  return { enabled: false, pending: false, method: "TOTP", recoveryCodesRemaining: 0 };
}

/**
 * Verify an enrolled factor or a recovery code. A required method means the
 * caller already issued a challenge and must reject a changed enrollment.
 */
export async function verifyUserToken(
  userId: string,
  token: string,
  requiredMethod?: "TOTP" | "EMAIL",
): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      twoFactorEnabled: true,
      twoFactorMethod: true,
      twoFactorSecret: true,
    },
  });
  if (!user?.twoFactorEnabled) return requiredMethod === undefined;
  if (requiredMethod && requiredMethod !== user.twoFactorMethod) return false;
  const candidate = (token ?? "").trim();
  // A 6-digit value is a primary-factor code; anything else is treated as a
  // recovery code (which is consumed on a match).
  if (!/^\d{6}$/.test(candidate)) {
    return consumeRecoveryCode(userId, candidate);
  }
  if (user.twoFactorMethod === "EMAIL") return verifyEmailOtp(userId, candidate);
  if (!user.twoFactorSecret) return false;
  return verifyTotp(decryptToken(user.twoFactorSecret), candidate);
}

export type TwoFactorGate = "not_required" | "code_required" | "invalid_code" | "ok";

/**
 * Pure login-gate decision: given whether the account has 2FA enabled, the
 * code the client supplied, and whether that code verified, decide what the
 * login handler should do. Keeps the route logic trivial + unit-testable.
 */
export function gateTwoFactor(
  enabled: boolean,
  code: string | null | undefined,
  codeValid: boolean,
): TwoFactorGate {
  if (!enabled) return "not_required";
  if (!code || !code.trim()) return "code_required";
  return codeValid ? "ok" : "invalid_code";
}

// =====================================================================
// Email-OTP second factor — a one-time numeric code mailed via the
// platform SMTP (smtpConfig) using the admin-editable OTP template. The
// code is stored only as a SHA-256 hash with a short TTL + attempt cap;
// verifying a correct code consumes it. EMAIL is an alternative to TOTP:
// User.twoFactorMethod selects which factor verifyUserToken checks.
// =====================================================================

const EMAIL_OTP_DIGITS = 6;
const EMAIL_OTP_TTL_MIN = 10;
const EMAIL_OTP_MAX_ATTEMPTS = 5;
const EMAIL_OTP_RESEND_COOLDOWN_SEC = 30;

/** Cryptographically-random numeric OTP (unbiased; node:crypto randomInt). */
export function generateNumericOtp(digits = EMAIL_OTP_DIGITS): string {
  let out = "";
  for (let i = 0; i < digits; i++) out += String(randomInt(0, 10));
  return out;
}

/** SHA-256 hex of a code — codes are stored hashed, never raw. */
export function hashOtp(code: string): string {
  return createHash("sha256").update((code ?? "").trim()).digest("hex");
}

export type EmailOtpResult = "ok" | "none" | "expired" | "locked" | "invalid";

/**
 * Pure decision for an email OTP attempt — no DB. Returns "ok" only for a
 * well-formed, unexpired, unlocked code matching the stored hash. Exported
 * for unit testing.
 */
export function evaluateEmailOtp(
  state: { hash: string | null; expiresAt: Date | null; attempts: number },
  code: string,
  now: number = Date.now(),
): EmailOtpResult {
  if (!state.hash || !state.expiresAt) return "none";
  if (now > state.expiresAt.getTime()) return "expired";
  if (state.attempts >= EMAIL_OTP_MAX_ATTEMPTS) return "locked";
  const candidate = (code ?? "").trim();
  if (!new RegExp(`^\\d{${EMAIL_OTP_DIGITS}}$`).test(candidate)) return "invalid";
  const a = Buffer.from(hashOtp(candidate), "hex");
  const b = Buffer.from(state.hash, "hex");
  if (a.length === b.length && timingSafeEqual(a, b)) return "ok";
  return "invalid";
}

/** Verify + consume an email OTP for a user. Bumps attempts on a wrong code. */
async function verifyEmailOtp(userId: string, code: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      emailOtpCodeHash: true,
      emailOtpExpiresAt: true,
      emailOtpAttempts: true,
    },
  });
  if (!user) return false;
  const result = evaluateEmailOtp(
    {
      hash: user.emailOtpCodeHash,
      expiresAt: user.emailOtpExpiresAt,
      attempts: user.emailOtpAttempts,
    },
    code,
  );
  if (result === "ok") {
    await prisma.user.update({
      where: { id: userId },
      data: { emailOtpCodeHash: null, emailOtpExpiresAt: null, emailOtpAttempts: 0 },
    });
    return true;
  }
  if (result === "invalid") {
    await prisma.user.update({
      where: { id: userId },
      data: { emailOtpAttempts: { increment: 1 } },
    });
  }
  return false;
}

/**
 * Generate a fresh email OTP, store its hash (TTL + reset attempts), and mail
 * it via the platform SMTP using the admin OTP template. `force` skips the
 * resend cooldown (used for explicit user-triggered sends / enrollment).
 */
export async function issueAndSendEmailOtp(
  userId: string,
  force = false,
): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  if (!user) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "User not found.");
  const code = generateNumericOtp();
  const codeHash = hashOtp(code);
  const expiresAt = new Date(Date.now() + EMAIL_OTP_TTL_MIN * 60_000);
  const claimed = await prisma.user.updateMany({
    where: {
      id: userId,
      ...(force ? {} : {
        OR: [
          { emailOtpExpiresAt: null },
          { emailOtpExpiresAt: { lte: new Date(expiresAt.getTime() - EMAIL_OTP_RESEND_COOLDOWN_SEC * 1000) } },
        ],
      }),
    },
    data: {
      emailOtpCodeHash: codeHash,
      emailOtpExpiresAt: expiresAt,
      emailOtpAttempts: 0,
    },
  });
  if (claimed.count === 0) return false;
  try {
    const cfg = await getSafeSmtpConfig();
    const rendered = renderOtpEmail(
      { subject: cfg.otpSubject, body: cfg.otpTemplate },
      { code, minutes: EMAIL_OTP_TTL_MIN, appName: cfg.fromName || "NexaFlow" },
    );
    await sendEmail({
      to: user.email,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      authentication: true,
    });
  } catch (error) {
    // Release only this failed delivery's claim, preserving any newer code.
    await prisma.user.updateMany({
      where: { id: userId, emailOtpCodeHash: codeHash, emailOtpExpiresAt: expiresAt },
      data: { emailOtpCodeHash: null, emailOtpExpiresAt: null, emailOtpAttempts: 0 },
    }).catch(() => undefined);
    throw error;
  }
  return true;
}

/** Begin email-OTP enrollment: switch the method to EMAIL + send a code. */
export async function beginEmailEnrollment(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { twoFactorEnabled: true },
  });
  if (!user) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "User not found.");
  if (user.twoFactorEnabled) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Two-factor authentication is already enabled. Disable it first to re-enroll.",
    );
  }
  await prisma.user.update({
    where: { id: userId },
    data: { twoFactorMethod: "EMAIL", twoFactorSecret: null },
  });
  await issueAndSendEmailOtp(userId, true);
}

/** Confirm email-OTP enrollment by verifying a mailed code; enables 2FA. */
export async function confirmEmailEnrollment(
  userId: string,
  code: string,
): Promise<EnableResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { twoFactorEnabled: true },
  });
  if (!user) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "User not found.");
  if (user.twoFactorEnabled) {
    const remaining = await prisma.twoFactorRecoveryCode.count({
      where: { userId, usedAt: null },
    });
    return {
      enabled: true,
      pending: false,
      method: "EMAIL",
      recoveryCodesRemaining: remaining,
      recoveryCodes: [],
    };
  }
  if (!(await verifyEmailOtp(userId, code))) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Invalid or expired verification code.",
    );
  }
  await prisma.user.update({
    where: { id: userId },
    data: { twoFactorEnabled: true, twoFactorMethod: "EMAIL" },
  });
  const recoveryCodes = await issueRecoveryCodes(userId);
  return {
    enabled: true,
    pending: false,
    method: "EMAIL",
    recoveryCodesRemaining: recoveryCodes.length,
    recoveryCodes,
  };
}

/** Explicit (re)send for the current user — only valid when EMAIL is the method. */
export async function sendEmailOtpForUser(userId: string): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { twoFactorMethod: true },
  });
  if (!user || user.twoFactorMethod !== "EMAIL") {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Email OTP is not the active two-factor method.",
    );
  }
  await issueAndSendEmailOtp(userId, true);
}

/** If the user's active factor is EMAIL, issue+send a login OTP. No-op for TOTP. */
export async function maybeSendLoginOtp(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { twoFactorEnabled: true, twoFactorMethod: true },
  });
  if (!user?.twoFactorEnabled || user.twoFactorMethod !== "EMAIL") return false;
  return issueAndSendEmailOtp(userId);
}

// =====================================================================
// 2FA recovery codes — single-use fallbacks shown once at enable time and
// stored hashed. Logging in with one (instead of a TOTP / email code)
// consumes it, so losing the device no longer means losing the account.
// =====================================================================

const RECOVERY_CODE_COUNT = 10;

/** Generate N formatted recovery codes (e.g. "a1b2c-d3e4f"). Plaintext — show once. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const hex = randomBytes(5).toString("hex"); // 10 hex chars
    codes.push(`${hex.slice(0, 5)}-${hex.slice(5)}`);
  }
  return codes;
}

/** Normalize input: lowercase + strip non-alphanumerics (dash/space tolerant). */
export function normalizeRecoveryCode(input: string): string {
  return (input ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** SHA-256 of the normalized code — codes are stored hashed, never raw. */
export function hashRecoveryCode(input: string): string {
  return createHash("sha256").update(normalizeRecoveryCode(input)).digest("hex");
}

/** Replace any existing recovery codes with a fresh set; returns the plaintext. */
export async function issueRecoveryCodes(userId: string): Promise<string[]> {
  const codes = generateRecoveryCodes();
  await prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } });
  await prisma.twoFactorRecoveryCode.createMany({
    data: codes.map((c) => ({ userId, codeHash: hashRecoveryCode(c) })),
  });
  return codes;
}

/** Regenerate recovery codes (invalidates the old set). Requires 2FA enabled. */
export async function regenerateRecoveryCodes(userId: string): Promise<string[]> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { twoFactorEnabled: true },
  });
  if (!user) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "User not found.");
  if (!user.twoFactorEnabled) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Enable two-factor authentication before generating recovery codes.",
    );
  }
  return issueRecoveryCodes(userId);
}

/** Consume one matching unused recovery code; true if one was spent. */
async function consumeRecoveryCode(userId: string, input: string): Promise<boolean> {
  if (!normalizeRecoveryCode(input)) return false;
  const codeHash = hashRecoveryCode(input);
  const match = await prisma.twoFactorRecoveryCode.findFirst({
    where: { userId, codeHash, usedAt: null },
    select: { id: true },
  });
  if (!match) return false;
  // Mark used; the usedAt filter guards against a double-spend race.
  const res = await prisma.twoFactorRecoveryCode.updateMany({
    where: { id: match.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  return res.count === 1;
}
