import { createHash, createPublicKey, randomBytes, type JsonWebKey } from "node:crypto";
import jwt from "jsonwebtoken";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole, AuthTokens } from "@nexaflow/shared";
import { encryptToken, decryptToken } from "../lib/tokenCrypto";
import { authService } from "./auth.service";
import { getRedis, storeRefreshToken } from "../lib/redis";
import { splitBrowserNamespace } from "../lib/webOrigins";

// =====================================================================
// "Sign in with Google" (SSO login) — SuperAdmin-managed and independent
// of any other Google OAuth config. The platform's Google OAuth client
// id/secret are stored here (secret envelope-encrypted); login uses fixed
// scopes (openid email profile). Only explicitly linked subjects can log in.
// =====================================================================

const CONFIG_ID = "default";
const STATE_TTL = 10 * 60;
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_KEYS_URL = "https://www.googleapis.com/oauth2/v3/certs";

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
  if (base.enabled && !base.clientId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter a Google OAuth client ID before enabling sign-in.");
  }
  if (base.enabled && !secret) {
    const saved = await prisma.googleLoginConfig.findUnique({
      where: { id: CONFIG_ID },
      select: { clientSecretCipher: true },
    });
    if (!saved?.clientSecretCipher) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter a Google OAuth client secret before enabling sign-in.");
    }
  }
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

export const googleLoginProof = (value: string): string =>
  createHash("sha256").update(value).digest("base64url");

export const newGoogleLoginSecret = (): string => randomBytes(32).toString("base64url");

type GoogleLoginPurpose = "oauth" | "link" | "link-complete" | "handoff" | "signup-handoff" | "2fa";

function googleLoginStepKey(purpose: GoogleLoginPurpose, key: string): string {
  const prefix = splitBrowserNamespace() === "nexadly" ? "auth:google:nexadly" : "auth:google";
  return `${prefix}:${purpose}:${googleLoginProof(key)}`;
}

export async function saveGoogleLoginStep<T>(
  purpose: GoogleLoginPurpose,
  key: string,
  data: T,
  ttl = STATE_TTL,
): Promise<void> {
  const redis = await getRedis();
  await redis.set(googleLoginStepKey(purpose, key), JSON.stringify(data), { EX: ttl });
}

export async function readGoogleLoginStep<T>(
  purpose: GoogleLoginPurpose,
  key: string,
  consume = true,
): Promise<T | null> {
  const redis = await getRedis();
  const redisKey = googleLoginStepKey(purpose, key);
  const data = consume ? await redis.getDel(redisKey) : await redis.get(redisKey);
  return data ? JSON.parse(data) as T : null;
}

/** Pure: build the Google consent URL for SSO login. */
export function buildGoogleLoginUrl(opts: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  verifier: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: "code",
    scope: "openid email profile",
    access_type: "online",
    prompt: "select_account",
    state: opts.state,
    nonce: opts.nonce,
    code_challenge: googleLoginProof(opts.verifier),
    code_challenge_method: "S256",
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
  hostedDomain?: string;
}

export function isGoogleAuthoritativeEmail(identity: GoogleIdentity): boolean {
  return identity.emailVerified &&
    (identity.email.endsWith("@gmail.com") || Boolean(identity.hostedDomain));
}

let googleKeys: { keys: (JsonWebKey & { kid: string })[]; expiresAt: number } | undefined;

async function getGoogleKey(kid: string): Promise<JsonWebKey> {
  let key = googleKeys?.keys.find((entry) => entry.kid === kid);
  if (!key || !googleKeys || googleKeys.expiresAt <= Date.now()) {
    const response = await fetch(GOOGLE_KEYS_URL, {
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("Unable to fetch Google signing keys.");
    const { keys } = await response.json() as { keys: (JsonWebKey & { kid: string })[] };
    const maxAge = Number(response.headers.get("cache-control")?.match(/max-age=(\d+)/)?.[1] ?? 0);
    googleKeys = { keys, expiresAt: Date.now() + Math.min(maxAge, 3600) * 1000 };
    key = keys.find((entry) => entry.kid === kid);
  }
  if (!key || key.kty !== "RSA") throw new Error("Unknown Google signing key.");
  return key;
}

/** Exchange a code and validate the signed OpenID Connect identity. */
export async function exchangeCodeForGoogleUser(
  code: string,
  creds: { clientId: string; clientSecret: string },
  redirectUri: string,
  verifier: string,
  nonce: string,
): Promise<GoogleIdentity> {
  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: verifier,
    }).toString(),
  });
  const invalid = () => new ApiError(ErrorCodes.INVALID_CREDENTIALS, 401, "Google sign-in could not be verified.");
  const { id_token: idToken } = (await tokenRes.json().catch(() => ({}))) as { id_token?: string };
  if (!tokenRes.ok || typeof idToken !== "string") throw invalid();
  const header = jwt.decode(idToken, { complete: true })?.header;
  if (header?.alg !== "RS256" || !header.kid) throw invalid();

  const key = createPublicKey({ key: await getGoogleKey(header.kid), format: "jwk" });
  const info = jwt.verify(idToken, key, {
    algorithms: ["RS256"],
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: creds.clientId,
  });
  if (typeof info === "string" || typeof info.sub !== "string" || !info.sub ||
      typeof info.email !== "string" || !info.email || typeof info.exp !== "number" ||
      info.nonce !== nonce || (info.azp !== undefined && info.azp !== creds.clientId)) {
    throw invalid();
  }
  return {
    sub: info.sub,
    email: info.email.toLowerCase(),
    emailVerified: info.email_verified === true,
    name: typeof info.name === "string" ? info.name : null,
    picture: typeof info.picture === "string" ? info.picture : null,
    ...(typeof info.hd === "string" && info.hd.trim() && { hostedDomain: info.hd.trim().toLowerCase() }),
  };
}

/** Issue our access + refresh tokens for a user (mirrors auth.routes issueTokens). */
export async function issueTokensForUser(
  userId: string,
  role: UserRole,
  tenantId: string | null,
  authSessionVersion: number,
): Promise<AuthTokens> {
  const accessToken = authService.generateAccessToken(userId, role, tenantId ?? undefined, undefined, authSessionVersion);
  const { token: refreshToken, jti } = authService.generateRefreshToken(userId, undefined, authSessionVersion);
  await storeRefreshToken(jti, userId, authService.refreshTokenTtl);
  return {
    accessToken,
    refreshToken,
    expiresIn: authService.accessTokenTtl,
  };
}
