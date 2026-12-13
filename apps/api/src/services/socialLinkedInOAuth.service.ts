import { createHash, randomBytes } from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions } from "@nexaflow/shared";
import { getRedis } from "../lib/redis";
import { encryptToken } from "../lib/tokenCrypto";
import { getApiUrl, getWebUrl } from "./platformSettings.service";
import { isPlatformSessionActive } from "./platformSession.service";

const AUTHORIZATION_URL = "https://www.linkedin.com/oauth/v2/authorization";
const TOKEN_URL = "https://www.linkedin.com/oauth/v2/accessToken";
const MEMBER_INFO_URL = "https://api.linkedin.com/v2/userinfo";
const SCOPES = ["openid", "profile", "w_member_social"];
export const LINKEDIN_OAUTH_NONCE = /^[A-Za-z0-9_-]{43}$/;
export const LINKEDIN_OAUTH_TTL_SECONDS = 600;

interface LinkedInOAuthActor {
  tenantId: string;
  userId: string;
  authSessionVersion: number;
  platformSessionId?: string;
}

interface LinkedInOAuthState extends LinkedInOAuthActor {
  redirectUri: string;
}

function credentials() {
  const clientId = process.env.LINKEDIN_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.LINKEDIN_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !/^[A-Za-z0-9_-]{4,128}$/.test(clientId) || /^your_/i.test(clientId) ||
    !clientSecret || /^your_/i.test(clientSecret)) return null;
  return { clientId, clientSecret };
}

async function callbackUrl() {
  try {
    const base = new URL(await getApiUrl());
    const localHttp = base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname) && process.env.NODE_ENV !== "production";
    if ((base.protocol === "https:" || localHttp) && !base.username && !base.password) {
      return new URL("/api/v1/social/linkedin/oauth/callback", base);
    }
  } catch {
    // A malformed platform API URL leaves this connector unavailable.
  }
  return null;
}

function stateKey(state: string, browserNonce: string) {
  const key = createHash("sha256").update(`${state}:${browserNonce}`).digest("hex");
  return `social:linkedin:oauth:${key}`;
}

export async function linkedinOAuthEnabled(): Promise<boolean> {
  return Boolean(credentials() && await callbackUrl());
}

export async function linkedinOAuthRedirect(result: "connected" | "error"): Promise<string> {
  return new URL(`/social?linkedin=${result}`, await getWebUrl()).toString();
}

async function assertActor(client: Pick<Prisma.TransactionClient, "user">, actor: LinkedInOAuthActor) {
  const user = await client.user.findFirst({
    where: { id: actor.userId, tenantId: actor.tenantId, status: "ACTIVE", authSessionVersion: actor.authSessionVersion, tenant: { status: "ACTIVE" } },
    select: {
      role: true,
      customRole: { select: { tenantId: true, permissions: true } },
      tenant: { select: { parentTenant: { select: { status: true } } } },
    },
  });
  const parent = user?.tenant?.parentTenant;
  const custom = user?.role === "TEAM_LEAD" || user?.role === "AGENT" ? user.customRole : null;
  if (!user || (parent && parent.status !== "ACTIVE") || !RolePermissions[user.role]?.includes(Permissions.SOCIAL_MANAGE) ||
    (custom && (custom.tenantId !== actor.tenantId || !custom.permissions.includes(Permissions.SOCIAL_MANAGE))) ||
    (actor.platformSessionId && !await isPlatformSessionActive(actor.platformSessionId, actor.userId, actor.authSessionVersion))) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "LinkedIn connection permissions have changed. Sign in and reconnect.");
  }
}

export async function startLinkedInOAuth(actor: LinkedInOAuthActor) {
  const config = credentials();
  const redirect = await callbackUrl();
  if (!config || !redirect) throw new ApiError(ErrorCodes.CONFLICT, 409, "LinkedIn OAuth is not configured with a valid callback URL.");
  await assertActor(prisma, actor);

  const state = randomBytes(32).toString("base64url");
  const browserNonce = randomBytes(32).toString("base64url");
  const redirectUri = redirect.toString();
  const payload: LinkedInOAuthState = { ...actor, redirectUri };
  await (await getRedis()).set(stateKey(state, browserNonce), JSON.stringify(payload), { EX: LINKEDIN_OAUTH_TTL_SECONDS });

  const params = new URLSearchParams({ response_type: "code", client_id: config.clientId, redirect_uri: redirectUri, scope: SCOPES.join(" "), state });
  return { authorizationUrl: `${AUTHORIZATION_URL}?${params}`, state, browserNonce, secure: redirect.protocol === "https:" };
}

function authorizationFailure(): ApiError {
  return new ApiError(ErrorCodes.BAD_REQUEST, 400, "LinkedIn authorization could not be verified. Allow member publishing access and reconnect.");
}

export async function completeLinkedInOAuth(args: { state: string; browserNonce: string; code: string }) {
  if (!LINKEDIN_OAUTH_NONCE.test(args.state) || !LINKEDIN_OAUTH_NONCE.test(args.browserNonce) || !args.code || args.code.length > 4096) {
    throw authorizationFailure();
  }
  const raw = await (await getRedis()).getDel(stateKey(args.state, args.browserNonce));
  if (!raw) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "LinkedIn authorization expired or was already used.");
  const actor = JSON.parse(raw) as LinkedInOAuthState;
  const config = credentials();
  if (!config || (await callbackUrl())?.toString() !== actor.redirectUri) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "The LinkedIn callback configuration changed. Start again.");
  }
  await assertActor(prisma, actor);

  const tokenResponse = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "authorization_code", code: args.code, redirect_uri: actor.redirectUri, client_id: config.clientId, client_secret: config.clientSecret }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const token = await tokenResponse.json().catch(() => null) as { access_token?: unknown; expires_in?: unknown; scope?: unknown } | null;
  if (!tokenResponse.ok || typeof token?.access_token !== "string" || !token.access_token || token.access_token.length > 10000 ||
    typeof token.expires_in !== "number" || !Number.isSafeInteger(token.expires_in) || token.expires_in <= 0 || token.expires_in > 31_536_000 ||
    typeof token.scope !== "string") throw authorizationFailure();
  const scope = token.scope.split(/[\s,]+/);
  if (!SCOPES.every(item => scope.includes(item))) throw authorizationFailure();
  const oauthAccessExpiresAt = new Date(Date.now() + token.expires_in * 1000);

  const profileResponse = await fetch(MEMBER_INFO_URL, {
    headers: { Authorization: `Bearer ${token.access_token}` },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const profile = await profileResponse.json().catch(() => null) as { sub?: unknown } | null;
  if (!profileResponse.ok || typeof profile?.sub !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(profile.sub) || oauthAccessExpiresAt.getTime() <= Date.now()) {
    throw authorizationFailure();
  }
  const authorUrn = `urn:li:person:${profile.sub}`;
  const accessToken = encryptToken(token.access_token);

  const account = await prisma.$transaction(async tx => {
    await assertActor(tx, actor);
    const data = { externalId: authorUrn, accessToken, oauthAccessExpiresAt, oauthGrantedScopes: SCOPES, oauthAuthorizedUserId: actor.userId,
      oauthGrantedAt: new Date(), status: "CONNECTED" as const, connectedAt: new Date() };
    return tx.socialAccount.upsert({
      where: { tenantId_platform_handle: { tenantId: actor.tenantId, platform: "LINKEDIN", handle: authorUrn } },
      create: { tenantId: actor.tenantId, platform: "LINKEDIN", handle: authorUrn, ...data },
      update: { ...data, oauthRefreshToken: null },
      select: { id: true },
    });
  });
  return { accountId: account.id, tenantId: actor.tenantId, userId: actor.userId };
}
