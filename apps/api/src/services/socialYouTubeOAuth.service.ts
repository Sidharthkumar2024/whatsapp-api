import { createHash, randomBytes } from "node:crypto";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getRedis } from "../lib/redis";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import { getApiUrl, getWebUrl } from "./platformSettings.service";
import { assertSocialCommentActor } from "./socialCommentActor.service";
import { socialCommentsEnabled, YOUTUBE_COMMENT_SCOPE } from "./socialCommentCore";
import { youtubeLiveChatEnabled } from "./youtubeLiveChatCore";

const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const YOUTUBE_CHANNELS = "https://www.googleapis.com/youtube/v3/channels?part=id%2Csnippet&mine=true&maxResults=2";
const SCOPES = ["https://www.googleapis.com/auth/youtube.upload", "https://www.googleapis.com/auth/youtube.readonly"];
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
export const YOUTUBE_OAUTH_NONCE = /^[A-Za-z0-9_-]{43}$/;
export const YOUTUBE_OAUTH_TTL_SECONDS = 600;

interface YouTubeOAuthActor {
  tenantId: string;
  userId: string;
  authSessionVersion: number;
  platformSessionId?: string;
}

interface YouTubeOAuthState extends YouTubeOAuthActor {
  encryptedVerifier: string;
  redirectUri: string;
  commentAccountId?: string;
  commentChannelId?: string;
  commentAccountRevision?: string;
  automationPurpose?: "LIVE_CHAT";
}

function clientCredentials() {
  const clientId = process.env.YOUTUBE_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.YOUTUBE_OAUTH_CLIENT_SECRET?.trim();
  if (!clientId || !/^[A-Za-z0-9-]+\.apps\.googleusercontent\.com$/.test(clientId) || !clientSecret || /^your_/i.test(clientSecret)) return null;
  return { clientId, clientSecret };
}

function configuredCredentials() {
  const credentials = clientCredentials();
  if (!credentials) throw new ApiError(ErrorCodes.CONFLICT, 409, "YouTube OAuth is not configured.");
  return credentials;
}

function digest(value: string, encoding: "hex" | "base64url" = "hex") {
  return createHash("sha256").update(value).digest(encoding);
}

function stateKey(state: string, browserNonce: string) {
  return `social:youtube:oauth:${digest(`${state}:${browserNonce}`)}`;
}

async function callbackUrl() {
  try {
    const base = new URL(await getApiUrl());
    const local = base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname) && process.env.NODE_ENV !== "production";
    if ((base.protocol === "https:" || local) && !base.username && !base.password) {
      return new URL("/api/v1/social/youtube/oauth/callback", base);
    }
  } catch {
    // A malformed configured API URL leaves this connector unavailable.
  }
  return null;
}

export async function youtubeOAuthEnabled(): Promise<boolean> {
  return Boolean(clientCredentials() && await callbackUrl());
}

export async function youtubeOAuthRedirect(result: "connected" | "error", comments = false, liveChat = false) {
  return new URL(`${liveChat ? "/youtube?tab=live&" : comments ? "/social/comment-replies?" : "/social?"}youtube=${result}`, await getWebUrl()).toString();
}

async function assertActor(client: Pick<Prisma.TransactionClient, "user">, actor: YouTubeOAuthActor, comments = false) {
  await assertSocialCommentActor(actor, client, comments, comments);
}

export async function startYouTubeOAuth(actor: YouTubeOAuthActor, options?: { commentAccountId: string } | { liveChatAccountId: string }) {
  const { clientId } = configuredCredentials();
  const redirect = await callbackUrl();
  if (!redirect) throw new ApiError(ErrorCodes.CONFLICT, 409, "YouTube OAuth requires a valid public HTTPS callback URL.");
  await assertActor(prisma, actor, Boolean(options));
  let commentState: Pick<YouTubeOAuthState, "commentAccountId" | "commentChannelId" | "commentAccountRevision"> = {};
  const liveChat = Boolean(options && "liveChatAccountId" in options);
  if (options) {
    if (liveChat ? !youtubeLiveChatEnabled() : !socialCommentsEnabled()) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "YouTube automatic replies are not enabled on this installation.");
    const account = await prisma.socialAccount.findFirst({ where: { id: "liveChatAccountId" in options ? options.liveChatAccountId : options.commentAccountId, tenantId: actor.tenantId, platform: "YOUTUBE", status: "CONNECTED" }, select: { id: true, externalId: true, updatedAt: true } });
    if (!account?.externalId || !CHANNEL_ID.test(account.externalId)) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Connected YouTube channel not found.");
    commentState = { commentAccountId: account.id, commentChannelId: account.externalId, commentAccountRevision: account.updatedAt.toISOString() };
  }
  const state = randomBytes(32).toString("base64url");
  const browserNonce = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const redirectUri = redirect.toString();
  const payload: YouTubeOAuthState = { ...actor, ...commentState, ...(liveChat && { automationPurpose: "LIVE_CHAT" as const }), encryptedVerifier: encryptToken(verifier), redirectUri };
  const redis = await getRedis();
  await redis.set(stateKey(state, browserNonce), JSON.stringify(payload), { EX: YOUTUBE_OAUTH_TTL_SECONDS });
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: [...SCOPES, ...(options ? [YOUTUBE_COMMENT_SCOPE] : [])].join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: digest(verifier, "base64url"),
    code_challenge_method: "S256",
  });
  return { authorizationUrl: `${GOOGLE_AUTH}?${params}`, browserNonce, state, secure: redirect.protocol === "https:" };
}

async function exchangeToken(fields: Record<string, string>) {
  const { clientId, clientSecret } = configuredCredentials();
  const response = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    body: new URLSearchParams({ ...fields, client_id: clientId, client_secret: clientSecret }),
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
  const body = await response.json().catch(() => null) as { access_token?: unknown; refresh_token?: unknown; token_type?: unknown; scope?: unknown } | null;
  if (!response.ok || typeof body?.access_token !== "string" || !body.access_token || body.access_token.length > 10000 || typeof body.token_type !== "string" || body.token_type.toLowerCase() !== "bearer") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "YouTube authorization could not be verified. Reconnect the channel.");
  }
  return { token: body.access_token, refreshToken: body.refresh_token, scope: body.scope };
}

async function verifiedChannel(token: string) {
  const response = await fetch(YOUTUBE_CHANNELS, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
  });
  const body = await response.json().catch(() => null) as { items?: unknown; nextPageToken?: unknown } | null;
  const node = Array.isArray(body?.items) && body.items.length === 1 ? body.items[0] : null;
  if (!response.ok || body?.nextPageToken || typeof node?.id !== "string" || !CHANNEL_ID.test(node.id)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect and authorize a single YouTube channel.");
  }
  return node.id as string;
}

export async function completeYouTubeOAuth(args: { state: string; browserNonce: string; code: string }) {
  if (!YOUTUBE_OAUTH_NONCE.test(args.state) || !YOUTUBE_OAUTH_NONCE.test(args.browserNonce) || !args.code || args.code.length > 4096) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "YouTube sign-in could not be verified.");
  }
  const redis = await getRedis();
  const raw = await redis.getDel(stateKey(args.state, args.browserNonce));
  if (!raw) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "YouTube sign-in expired or was already used.");
  const actor = JSON.parse(raw) as YouTubeOAuthState;
  if ((await callbackUrl())?.toString() !== actor.redirectUri) throw new ApiError(ErrorCodes.CONFLICT, 409, "The YouTube callback configuration changed. Start again.");
  await assertActor(prisma, actor, Boolean(actor.commentAccountId));
  if (actor.commentAccountId && (actor.automationPurpose === "LIVE_CHAT" ? !youtubeLiveChatEnabled() : !socialCommentsEnabled())) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "YouTube comment replies are disabled.");
  const { token, refreshToken, scope } = await exchangeToken({
    grant_type: "authorization_code",
    code: args.code,
    code_verifier: decryptToken(actor.encryptedVerifier),
    redirect_uri: actor.redirectUri,
  });
  const requestedScopes = [...SCOPES, ...(actor.commentAccountId ? [YOUTUBE_COMMENT_SCOPE] : [])];
  if (typeof refreshToken !== "string" || !refreshToken || refreshToken.length > 10000 || typeof scope !== "string" || !requestedScopes.every(s => scope.split(/\s+/).includes(s))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Allow upload and channel access for scheduled YouTube publishing.");
  }
  const channelId = await verifiedChannel(token);
  if (actor.commentAccountId && channelId !== actor.commentChannelId) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Authorize the same saved YouTube channel for comment replies.");
  const oauthRefreshToken = encryptToken(refreshToken);
  const account = await prisma.$transaction(async tx => {
    await assertActor(tx, actor, Boolean(actor.commentAccountId));
    if (actor.commentAccountId && (actor.automationPurpose === "LIVE_CHAT" ? !youtubeLiveChatEnabled() : !socialCommentsEnabled())) {
      throw new ApiError(ErrorCodes.FORBIDDEN, 403, "YouTube automatic replies were disabled during authorization. Start again after setup is enabled.");
    }
    const grant = { oauthGrantedScopes: requestedScopes, oauthAuthorizedUserId: actor.userId, oauthGrantedAt: new Date() };
    if (actor.commentAccountId) {
      const updated = await tx.socialAccount.updateMany({ where: { id: actor.commentAccountId, tenantId: actor.tenantId, platform: "YOUTUBE", status: "CONNECTED",
        externalId: actor.commentChannelId, updatedAt: new Date(actor.commentAccountRevision!) },
        data: { ...grant, oauthRefreshToken, accessToken: null, connectedAt: new Date() } });
      if (updated.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "The YouTube connection changed. Start authorization again.");
      return { id: actor.commentAccountId };
    }
    return tx.socialAccount.upsert({
      where: { tenantId_platform_handle: { tenantId: actor.tenantId, platform: "YOUTUBE", handle: channelId } },
      create: { tenantId: actor.tenantId, platform: "YOUTUBE", handle: channelId, externalId: channelId, oauthRefreshToken, ...grant, connectedAt: new Date() },
      update: { externalId: channelId, accessToken: null, oauthRefreshToken, ...grant, status: "CONNECTED", connectedAt: new Date() },
      select: { id: true },
    });
  });
  return { accountId: account.id, tenantId: actor.tenantId, userId: actor.userId, ...(actor.commentAccountId && (actor.automationPurpose === "LIVE_CHAT" ? { liveChatAccess: true } : { commentAccess: true })) };
}

export async function refreshYouTubePublisherCredentials(args: { channelId: string; encryptedRefreshToken: string }) {
  if (!CHANNEL_ID.test(args.channelId)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "A verified YouTube channel is required.");
  const { token } = await exchangeToken({ grant_type: "refresh_token", refresh_token: decryptToken(args.encryptedRefreshToken) });
  const channelId = await verifiedChannel(token);
  if (channelId !== args.channelId) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This authorization belongs to a different YouTube channel.");
  return { token, channelId };
}

export async function refreshYouTubeCommentCredentials(args: { channelId: string; encryptedRefreshToken: string; grantedScopes: string[] }) {
  if (!socialCommentsEnabled() || !CHANNEL_ID.test(args.channelId) || !args.grantedScopes.includes(YOUTUBE_COMMENT_SCOPE)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Re-authorize this YouTube channel for public comment replies.");
  }
  return refreshYouTubeScopedAutomationCredentials(args);
}

export async function refreshYouTubeLiveChatCredentials(args: { channelId: string; encryptedRefreshToken: string; grantedScopes: string[] }) {
  if (!youtubeLiveChatEnabled() || !CHANNEL_ID.test(args.channelId) || !args.grantedScopes.includes(YOUTUBE_COMMENT_SCOPE)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Authorize this exact YouTube channel for live chat replies.");
  }
  return refreshYouTubeScopedAutomationCredentials(args);
}

async function refreshYouTubeScopedAutomationCredentials(args: { channelId: string; encryptedRefreshToken: string; grantedScopes: string[] }) {
  const { token, scope } = await exchangeToken({ grant_type: "refresh_token", refresh_token: decryptToken(args.encryptedRefreshToken) });
  if (typeof scope === "string" && !scope.split(/\s+/).includes(YOUTUBE_COMMENT_SCOPE)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "YouTube comment permission is no longer granted.");
  const channelId = await verifiedChannel(token);
  if (channelId !== args.channelId) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "This authorization belongs to a different YouTube channel.");
  return { token, channelId };
}
