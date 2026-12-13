import crypto from "node:crypto";
import { AdsOAuthProvider, Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptTokenIfNeeded, encryptToken } from "../lib/tokenCrypto";
import {
  getApiUrl,
  getMetaAppCredentials,
  getWebUrl,
} from "./platformSettings.service";
import { saveGoogleAdsConnection } from "./googleAds.service";
import { saveMetaAdsConnection } from "./metaAds.service";

// Keep new Ads consent/token requests on the same default generation as the
// platform Meta Graph client. An explicitly reviewed override remains honored.
const META_GRAPH_VERSION = process.env.META_GRAPH_VERSION || "v25.0";
const META_GRAPH_BASE = `https://graph.facebook.com/${META_GRAPH_VERSION}`;
const META_AUTH_BASE = `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth`;
const GOOGLE_AUTH_BASE = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const STATE_TTL_MS = 10 * 60 * 1000;

type OAuthMetadata = {
  adAccountId?: string;
  customerId?: string;
  loginCustomerId?: string;
};

function sha256(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function base64UrlSha256(value: string) {
  return crypto.createHash("sha256").update(value).digest("base64url");
}

function nonPlaceholder(value: string | null | undefined) {
  const normalized = value?.trim();
  return Boolean(normalized && !normalized.startsWith("your_") && !normalized.startsWith("YOUR_"));
}

function googleCredentials() {
  const clientId = process.env.GOOGLE_ADS_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET?.trim();
  if (!nonPlaceholder(clientId) || !nonPlaceholder(clientSecret)) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Google Ads OAuth is not configured by the platform administrator.",
    );
  }
  return { clientId: clientId!, clientSecret: clientSecret! };
}

async function callbackUrl(provider: AdsOAuthProvider) {
  const base = (await getApiUrl()).replace(/\/+$/, "");
  const slug = provider === AdsOAuthProvider.META_ADS ? "meta" : "google";
  return `${base}/api/v1/ads-oauth/${slug}/callback`;
}

async function createOAuthState(args: {
  tenantId: string;
  userId: string;
  provider: AdsOAuthProvider;
  metadata: OAuthMetadata;
  codeVerifier?: string;
}) {
  const rawState = crypto.randomBytes(32).toString("base64url");
  await prisma.adsOAuthState.create({
    data: {
      tenantId: args.tenantId,
      userId: args.userId,
      provider: args.provider,
      stateHash: sha256(rawState),
      codeVerifierEncrypted: args.codeVerifier
        ? encryptToken(args.codeVerifier)
        : null,
      metadata: args.metadata as Prisma.InputJsonValue,
      expiresAt: new Date(Date.now() + STATE_TTL_MS),
    },
  });
  // Best-effort hygiene; consumed rows remain briefly for security forensics.
  void prisma.adsOAuthState
    .deleteMany({
      where: { expiresAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
    })
    .catch(() => undefined);
  return rawState;
}

export function buildMetaAdsAuthorizationUrl(args: {
  appId: string;
  redirectUri: string;
  state: string;
}) {
  const params = new URLSearchParams({
    client_id: args.appId,
    redirect_uri: args.redirectUri,
    response_type: "code",
    state: args.state,
    scope: [
      "ads_read",
      "ads_management",
      "business_management",
      "pages_show_list",
      "leads_retrieval",
    ].join(","),
  });
  return `${META_AUTH_BASE}?${params.toString()}`;
}

export function buildGoogleAdsAuthorizationUrl(args: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}) {
  const params = new URLSearchParams({
    client_id: args.clientId,
    redirect_uri: args.redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/adwords",
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent select_account",
    state: args.state,
    code_challenge: args.codeChallenge,
    code_challenge_method: "S256",
  });
  return `${GOOGLE_AUTH_BASE}?${params.toString()}`;
}

export async function getAdsOAuthReadiness() {
  const meta = await getMetaAppCredentials();
  return {
    metaAds: nonPlaceholder(meta.appId) && nonPlaceholder(meta.appSecret),
    googleAds:
      nonPlaceholder(process.env.GOOGLE_ADS_CLIENT_ID) &&
      nonPlaceholder(process.env.GOOGLE_ADS_CLIENT_SECRET) &&
      nonPlaceholder(process.env.GOOGLE_ADS_DEVELOPER_TOKEN),
  };
}

export async function startMetaAdsOAuth(args: {
  tenantId: string;
  userId: string;
  adAccountId: string;
}) {
  const credentials = await getMetaAppCredentials();
  if (!nonPlaceholder(credentials.appId) || !nonPlaceholder(credentials.appSecret)) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "Meta Ads OAuth is not configured by the platform administrator.",
    );
  }
  const redirectUri = await callbackUrl(AdsOAuthProvider.META_ADS);
  const state = await createOAuthState({
    tenantId: args.tenantId,
    userId: args.userId,
    provider: AdsOAuthProvider.META_ADS,
    metadata: { adAccountId: args.adAccountId.trim() },
  });
  return {
    authorizationUrl: buildMetaAdsAuthorizationUrl({
      appId: credentials.appId!,
      redirectUri,
      state,
    }),
    expiresInSeconds: STATE_TTL_MS / 1000,
  };
}

export async function startGoogleAdsOAuth(args: {
  tenantId: string;
  userId: string;
  customerId: string;
  loginCustomerId?: string;
}) {
  const credentials = googleCredentials();
  const redirectUri = await callbackUrl(AdsOAuthProvider.GOOGLE_ADS);
  const verifier = crypto.randomBytes(48).toString("base64url");
  const state = await createOAuthState({
    tenantId: args.tenantId,
    userId: args.userId,
    provider: AdsOAuthProvider.GOOGLE_ADS,
    metadata: {
      customerId: args.customerId.trim(),
      ...(args.loginCustomerId?.trim()
        ? { loginCustomerId: args.loginCustomerId.trim() }
        : {}),
    },
    codeVerifier: verifier,
  });
  return {
    authorizationUrl: buildGoogleAdsAuthorizationUrl({
      clientId: credentials.clientId,
      redirectUri,
      state,
      codeChallenge: base64UrlSha256(verifier),
    }),
    expiresInSeconds: STATE_TTL_MS / 1000,
  };
}

async function consumeOAuthState(rawState: string, provider: AdsOAuthProvider) {
  if (!rawState || rawState.length > 256) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "OAuth state is invalid.");
  }
  const stateHash = sha256(rawState);
  const row = await prisma.adsOAuthState.findUnique({ where: { stateHash } });
  const now = new Date();
  if (
    !row ||
    row.provider !== provider ||
    row.consumedAt ||
    row.expiresAt <= now
  ) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "OAuth state is invalid, expired, or already used.",
    );
  }
  const consumed = await prisma.adsOAuthState.updateMany({
    where: {
      id: row.id,
      provider,
      consumedAt: null,
      expiresAt: { gt: now },
    },
    data: { consumedAt: now },
  });
  if (consumed.count !== 1) {
    throw new ApiError(
      ErrorCodes.CONFLICT,
      409,
      "This OAuth callback has already been consumed.",
    );
  }
  return row;
}

async function readJson(response: Response) {
  const text = await response.text();
  try {
    return text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      502,
      "The OAuth provider returned an invalid response.",
    );
  }
}

export async function completeMetaAdsOAuth(args: {
  state: string;
  code: string;
}) {
  const state = await consumeOAuthState(args.state, AdsOAuthProvider.META_ADS);
  const metadata = state.metadata as OAuthMetadata;
  if (!metadata.adAccountId) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Ad account ID is missing from OAuth state.");
  }
  const credentials = await getMetaAppCredentials();
  if (!credentials.appId || !credentials.appSecret) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Meta Ads OAuth is no longer configured.");
  }
  const redirectUri = await callbackUrl(AdsOAuthProvider.META_ADS);
  const exchange = new URL(`${META_GRAPH_BASE}/oauth/access_token`);
  exchange.search = new URLSearchParams({
    client_id: credentials.appId,
    client_secret: credentials.appSecret,
    redirect_uri: redirectUri,
    code: args.code,
  }).toString();
  const shortResponse = await fetch(exchange, { signal: AbortSignal.timeout(15_000) });
  const short = await readJson(shortResponse);
  if (!shortResponse.ok || typeof short.access_token !== "string") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Meta authorization-code exchange failed.");
  }

  const longExchange = new URL(`${META_GRAPH_BASE}/oauth/access_token`);
  longExchange.search = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: credentials.appId,
    client_secret: credentials.appSecret,
    fb_exchange_token: short.access_token,
  }).toString();
  const longResponse = await fetch(longExchange, { signal: AbortSignal.timeout(15_000) });
  const long = await readJson(longResponse);
  const accessToken =
    longResponse.ok && typeof long.access_token === "string"
      ? long.access_token
      : short.access_token;
  const expiresIn =
    typeof long.expires_in === "number"
      ? long.expires_in
      : typeof short.expires_in === "number"
        ? short.expires_in
        : null;
  const connection = await saveMetaAdsConnection({
    tenantId: state.tenantId,
    accessToken,
    adAccountId: metadata.adAccountId,
    authMethod: "OAUTH",
    tokenExpiresAt: expiresIn
      ? new Date(Date.now() + expiresIn * 1000)
      : null,
  });
  return {
    tenantId: state.tenantId,
    userId: state.userId,
    connectionId: connection.id,
  };
}

export async function completeGoogleAdsOAuth(args: {
  state: string;
  code: string;
}) {
  const state = await consumeOAuthState(args.state, AdsOAuthProvider.GOOGLE_ADS);
  const metadata = state.metadata as OAuthMetadata;
  if (!metadata.customerId || !state.codeVerifierEncrypted) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Google Ads OAuth state is incomplete.");
  }
  const verifier = decryptTokenIfNeeded(state.codeVerifierEncrypted);
  if (!verifier) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Google PKCE verifier is unavailable.");
  }
  const credentials = googleCredentials();
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: args.code,
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      redirect_uri: await callbackUrl(AdsOAuthProvider.GOOGLE_ADS),
      grant_type: "authorization_code",
      code_verifier: verifier,
    }).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const tokens = await readJson(response);
  if (!response.ok || typeof tokens.refresh_token !== "string") {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Google did not return an offline refresh token. Reconnect and grant consent again.",
    );
  }
  const connection = await saveGoogleAdsConnection({
    tenantId: state.tenantId,
    refreshToken: tokens.refresh_token,
    customerId: metadata.customerId,
    loginCustomerId: metadata.loginCustomerId,
    authMethod: "OAUTH",
  });
  return {
    tenantId: state.tenantId,
    userId: state.userId,
    connectionId: connection.id,
  };
}

export async function adsOAuthRedirect(provider: "meta" | "google", outcome: string) {
  const web = (await getWebUrl()).replace(/\/+$/, "");
  const page = provider === "meta" ? "meta-ads" : "google-ads";
  return `${web}/${page}?oauth=${encodeURIComponent(outcome)}`;
}
