import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole, AuthTokens } from "@nexaflow/shared";
import { encryptToken, decryptToken } from "../lib/tokenCrypto";
import { authService } from "./auth.service";
import { storeRefreshToken } from "../lib/redis";

// =====================================================================
// "Sign in with Google" (SSO login) — SuperAdmin-managed and independent
// of any other Google OAuth config. The platform's Google OAuth client
// id/secret are stored here (secret envelope-encrypted); login uses fixed
// scopes (openid email profile). State is HMAC-signed for CSRF; logins are
// link-only (the email must already match an existing user).
// =====================================================================

const CONFIG_ID = "default";
const STATE_TTL_MS = 10 * 60 * 1000;
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";

// ---------------------------------------------------------------------
// Platform Google-login config CRUD with an optional allowed-domain policy.
// ---------------------------------------------------------------------

export interface GoogleLoginConfigInput {
  clientId?: string;
  /** Optional on update: when blank/omitted, the stored secret is preserved. */
  clientSecret?: string;
  allowedDomains?: string;
  enabled?: boolean;
}

export interface SafeGoogleLoginConfig {
  clientId: string;
  allowedDomains: string;
  enabled: boolean;
  hasSecret: boolean;
  secretLast4: string | null;
  /** Computed — the redirect URI the admin must register in Google Console. */
  redirectUri: string;
}

const last4 = (s: string) => (s.length >= 4 ? s.slice(-4) : s);

/** Pure: trim + default the editable (non-secret) fields. */
export function normalizeGoogleLoginInput(input: GoogleLoginConfigInput): {
  clientId: string;
  allowedDomains: string;
  enabled: boolean;
} {
  return {
    clientId: (input.clientId ?? "").trim(),
    allowedDomains: (input.allowedDomains ?? "").trim(),
    enabled: Boolean(input.enabled),
  };
}

interface ConfigRow {
  clientId: string;
  allowedDomains: string;
  enabled: boolean;
  clientSecretCipher: string | null;
  clientSecretLast4: string | null;
}

function toSafe(row: ConfigRow): SafeGoogleLoginConfig {
  return {
    clientId: row.clientId,
    allowedDomains: row.allowedDomains,
    enabled: row.enabled,
    hasSecret: Boolean(row.clientSecretCipher),
    secretLast4: row.clientSecretLast4 ?? null,
    redirectUri: getLoginRedirectUri(),
  };
}

export async function getSafeGoogleLoginConfig(): Promise<SafeGoogleLoginConfig> {
  const row = await prisma.googleLoginConfig.findUnique({ where: { id: CONFIG_ID } });
  if (!row) {
    return {
      clientId: "",
      allowedDomains: "",
      enabled: false,
      hasSecret: false,
      secretLast4: null,
      redirectUri: getLoginRedirectUri(),
    };
  }
  return toSafe(row);
}

export async function saveGoogleLoginConfig(
  input: GoogleLoginConfigInput,
  updatedByUserId?: string,
): Promise<SafeGoogleLoginConfig> {
  const base = normalizeGoogleLoginInput(input);
  const secret = (input.clientSecret ?? "").trim();
  const secretFields = secret
    ? { clientSecretCipher: encryptToken(secret), clientSecretLast4: last4(secret) }
    : {}; // preserve existing secret when none supplied
  const row = await prisma.googleLoginConfig.upsert({
    where: { id: CONFIG_ID },
    create: { id: CONFIG_ID, ...base, ...secretFields, updatedByUserId: updatedByUserId ?? null },
    update: { ...base, ...secretFields, updatedByUserId: updatedByUserId ?? null },
  });
  return toSafe(row);
}

/** Decrypted creds when configured + enabled, else null. */
export async function getActiveGoogleLoginCreds(): Promise<
  { clientId: string; clientSecret: string; allowedDomains: string } | null
> {
  const row = await prisma.googleLoginConfig.findUnique({ where: { id: CONFIG_ID } });
  if (!row || !row.enabled || !row.clientId || !row.clientSecretCipher) return null;
  const clientSecret = decryptToken(row.clientSecretCipher);
  if (!clientSecret) return null;
  return { clientId: row.clientId, clientSecret, allowedDomains: row.allowedDomains };
}

export async function isGoogleLoginEnabled(): Promise<boolean> {
  return (await getActiveGoogleLoginCreds()) !== null;
}

// ---------------------------------------------------------------------
// OAuth flow helpers (pure where possible, for unit testing)
// ---------------------------------------------------------------------

export function getLoginRedirectUri(): string {
  const base = (process.env.API_URL || "http://localhost:3001").replace(/\/+$/, "");
  return `${base}/api/v1/auth/google/callback`;
}

function stateSecret(): string {
  return (
    process.env.GOOGLE_LOGIN_STATE_SECRET ||
    process.env.JWT_SECRET ||
    process.env.ACCESS_TOKEN_SECRET ||
    "nexaflow-dev-google-login-state"
  );
}

/** Pure: HMAC-sign a CSRF state token (payload carries a nonce + issue time). */
export function signLoginState(secret: string, nonce: string, issuedAt: number): string {
  const payload = Buffer.from(JSON.stringify({ n: nonce, t: issuedAt })).toString("base64url");
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

/** Pure: verify signature + freshness (rejects tampered, expired, or future-skewed). */
export function verifyLoginState(
  secret: string,
  state: string,
  now: number,
  ttlMs: number = STATE_TTL_MS,
): boolean {
  const parts = (state ?? "").split(".");
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const obj = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { t?: unknown };
    if (typeof obj.t !== "number") return false;
    const age = now - obj.t;
    return age >= -60_000 && age <= ttlMs;
  } catch {
    return false;
  }
}

export function makeLoginState(): string {
  return signLoginState(stateSecret(), randomBytes(16).toString("hex"), Date.now());
}

export function checkLoginState(state: string): boolean {
  return verifyLoginState(stateSecret(), state, Date.now());
}

const PENDING_2FA_TTL_MS = 5 * 60 * 1000;

/**
 * Pure: sign a short-lived "2FA pending" token after SSO. It only authorizes
 * SUBMITTING a second factor for `userId` — it is NOT a session token. Even if
 * leaked, it grants nothing without a valid TOTP/email/recovery code.
 */
export function signPendingTwoFactor(secret: string, userId: string, issuedAt: number): string {
  const payload = Buffer.from(JSON.stringify({ u: userId, t: issuedAt, p: "2fa" })).toString(
    "base64url",
  );
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

/** Pure: verify a pending-2FA token; returns the userId only when valid + fresh. */
export function verifyPendingTwoFactor(
  secret: string,
  token: string,
  now: number,
  ttlMs: number = PENDING_2FA_TTL_MS,
): { valid: boolean; userId?: string } {
  const parts = (token ?? "").split(".");
  if (parts.length !== 2) return { valid: false };
  const [payload, sig] = parts;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { valid: false };
  try {
    const obj = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      u?: unknown;
      t?: unknown;
      p?: unknown;
    };
    if (obj.p !== "2fa" || typeof obj.u !== "string" || typeof obj.t !== "number") {
      return { valid: false };
    }
    const age = now - obj.t;
    if (age < -60_000 || age > ttlMs) return { valid: false };
    return { valid: true, userId: obj.u };
  } catch {
    return { valid: false };
  }
}

export function makePendingTwoFactorToken(userId: string): string {
  return signPendingTwoFactor(stateSecret(), userId, Date.now());
}

/** Returns the userId for a valid, unexpired pending-2FA token, else null. */
export function readPendingTwoFactorToken(token: string): string | null {
  const r = verifyPendingTwoFactor(stateSecret(), token, Date.now());
  return r.valid ? r.userId ?? null : null;
}

/** Pure: build the Google consent URL for SSO login. */
export function buildGoogleLoginUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    access_type: "online",
    include_granted_scopes: "true",
    prompt: "select_account",
    state: opts.state,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

/** Pure: parse a comma-separated email-domain allowlist. */
export function parseAllowedDomains(csv: string): string[] {
  return (csv ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
}

/** Pure: true when no allowlist is set, or the email's domain is on it. */
export function isEmailDomainAllowed(email: string, csv: string): boolean {
  const domains = parseAllowedDomains(csv);
  if (domains.length === 0) return true;
  const at = (email ?? "").toLowerCase().lastIndexOf("@");
  if (at < 0) return false;
  return domains.includes(email.toLowerCase().slice(at + 1));
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  picture: string | null;
}

/** Exchange an auth code for the Google profile (token exchange + userinfo). */
export async function exchangeCodeForGoogleUser(
  code: string,
  creds: { clientId: string; clientSecret: string },
  redirectUri: string,
): Promise<GoogleIdentity> {
  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }).toString(),
  });
  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    error_description?: string;
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      tokenJson.error_description || "Google token exchange failed.",
    );
  }
  const infoRes = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` },
  });
  const info = (await infoRes.json().catch(() => ({}))) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    picture?: string;
  };
  if (!infoRes.ok || !info.sub || !info.email) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Could not fetch the Google profile.");
  }
  return {
    sub: info.sub,
    email: info.email.toLowerCase(),
    emailVerified: Boolean(info.email_verified),
    name: info.name ?? null,
    picture: info.picture ?? null,
  };
}

/** Issue our access + refresh tokens for a user (mirrors auth.routes issueTokens). */
export async function issueTokensForUser(
  userId: string,
  role: UserRole,
  tenantId: string | null,
): Promise<AuthTokens> {
  const accessToken = authService.generateAccessToken(userId, role, tenantId ?? undefined);
  const { token: refreshToken, jti } = authService.generateRefreshToken(userId);
  await storeRefreshToken(jti, userId, authService.refreshTokenTtl);
  return {
    accessToken,
    refreshToken,
    expiresIn: authService.accessTokenTtl,
  };
}
