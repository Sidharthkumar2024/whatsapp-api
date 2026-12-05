import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";

const mocks = vi.hoisted(() => ({
  redisSet: vi.fn(), redisGetDel: vi.fn(), actor: vi.fn(), upsert: vi.fn(), transaction: vi.fn(),
  apiUrl: vi.fn(), webUrl: vi.fn(), fetch: vi.fn(), account: vi.fn(), update: vi.fn(), session: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({ prisma: { user: { findFirst: mocks.actor }, socialAccount: { findFirst: mocks.account }, $transaction: mocks.transaction } }));
vi.mock("./platformSession.service", () => ({ isPlatformSessionActive: mocks.session }));
vi.mock("./productAccess.service", () => ({ assertProductEnabled: vi.fn(async () => ({ enabled: true })) }));
vi.mock("../lib/redis", () => ({ getRedis: async () => ({ set: mocks.redisSet, getDel: mocks.redisGetDel }) }));
vi.mock("./platformSettings.service", () => ({ getApiUrl: mocks.apiUrl, getWebUrl: mocks.webUrl }));

import { completeYouTubeOAuth, refreshYouTubeCommentCredentials, refreshYouTubePublisherCredentials, startYouTubeOAuth, youtubeOAuthEnabled, youtubeOAuthRedirect } from "./socialYouTubeOAuth.service";
import { YOUTUBE_COMMENT_SCOPE } from "./socialCommentCore";

const actor = { tenantId: "workspace", userId: "owner", authSessionVersion: 7 };
const allowedActor = { role: "BUSINESS_ADMIN", tenant: { parentTenant: null } };
const channelId = `UC${"x".repeat(22)}`;
const scope = "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";
const providerTokens = () => Response.json({ access_token: "fixture-access", refresh_token: "fixture-refresh", token_type: "Bearer", scope });
const providerChannel = (id = channelId) => Response.json({ items: [{ id }] });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("YOUTUBE_OAUTH_CLIENT_ID", "nexaflow-test.apps.googleusercontent.com");
  vi.stubEnv("YOUTUBE_OAUTH_CLIENT_SECRET", "fixture-client-secret");
  vi.stubGlobal("fetch", mocks.fetch);
  const states = new Map<string, string>();
  mocks.redisSet.mockImplementation(async (key: string, payload: string) => { states.set(key, payload); });
  mocks.redisGetDel.mockImplementation(async (key: string) => { const value = states.get(key); states.delete(key); return value ?? null; });
  mocks.actor.mockResolvedValue(allowedActor);
  mocks.transaction.mockImplementation(callback => callback({ user: { findFirst: mocks.actor }, socialAccount: { upsert: mocks.upsert, updateMany: mocks.update } }));
  mocks.account.mockResolvedValue({ id: "saved-channel", externalId: channelId, updatedAt: new Date("2026-12-04T10:00:00Z") });
  mocks.update.mockResolvedValue({ count: 1 }); mocks.session.mockResolvedValue(true);
  mocks.upsert.mockResolvedValue({ id: "connected-account" });
  mocks.apiUrl.mockResolvedValue("https://api.example.test");
  mocks.webUrl.mockResolvedValue("https://portal.example.test");
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("YouTube OAuth connection", () => {
  it("uses only the configured publishing client and an HTTPS callback", async () => {
    await expect(youtubeOAuthEnabled()).resolves.toBe(true);
    vi.stubEnv("YOUTUBE_OAUTH_CLIENT_SECRET", "");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "unrelated-secret");
    await expect(youtubeOAuthEnabled()).resolves.toBe(false);
    await expect(startYouTubeOAuth(actor)).rejects.toMatchObject({ statusCode: 409 });
    vi.stubEnv("YOUTUBE_OAUTH_CLIENT_SECRET", "fixture-client-secret");
    mocks.apiUrl.mockResolvedValue("http://public.example.test");
    await expect(youtubeOAuthEnabled()).resolves.toBe(false);
    expect(mocks.redisSet).not.toHaveBeenCalled();
  });

  it("binds both browser and actor, uses PKCE, and saves only the provider's channel and encrypted refresh token", async () => {
    const started = await startYouTubeOAuth(actor);
    const url = new URL(started.authorizationUrl);
    const [[key, statePayload, options]] = mocks.redisSet.mock.calls;
    const verifier = decryptToken(JSON.parse(statePayload).encryptedVerifier);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("redirect_uri")).toBe("https://api.example.test/api/v1/social/youtube/oauth/callback");
    expect(url.searchParams.get("code_challenge")).toBe(createHash("sha256").update(verifier).digest("base64url"));
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("scope")).toBe(scope);
    expect(options.EX).toBe(600);
    expect(key).not.toContain(started.state);
    expect(key).not.toContain(started.browserNonce);
    expect(statePayload).not.toContain(verifier);
    expect(started.authorizationUrl).not.toContain(started.browserNonce);

    mocks.fetch.mockResolvedValueOnce(providerTokens()).mockResolvedValueOnce(providerChannel());
    const args = { state: started.state, browserNonce: started.browserNonce, code: "fixture-code" };
    await expect(completeYouTubeOAuth({ ...args, browserNonce: "z".repeat(43) })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.fetch).not.toHaveBeenCalled();
    await expect(completeYouTubeOAuth(args)).resolves.toEqual({ accountId: "connected-account", tenantId: actor.tenantId, userId: actor.userId });
    await expect(completeYouTubeOAuth(args)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.fetch.mock.calls[0][1].body.get("code_verifier")).toBe(verifier);
    const [{ where, create, update, select }] = mocks.upsert.mock.calls[0];
    expect(where).toEqual({ tenantId_platform_handle: { tenantId: actor.tenantId, platform: "YOUTUBE", handle: channelId } });
    expect(create.externalId).toBe(channelId);
    expect(decryptToken(create.oauthRefreshToken)).toBe("fixture-refresh");
    expect(create.accessToken).toBeUndefined();
    expect(update.accessToken).toBeNull();
    expect(select).toEqual({ id: true });
    expect(mocks.actor).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: actor.userId, tenantId: actor.tenantId, authSessionVersion: actor.authSessionVersion }),
    }));
  });

  it("allows only one completion when two callbacks race", async () => {
    const started = await startYouTubeOAuth(actor);
    mocks.fetch.mockResolvedValueOnce(providerTokens()).mockResolvedValueOnce(providerChannel());
    const args = { state: started.state, browserNonce: started.browserNonce, code: "fixture-code" };
    const results = await Promise.allSettled([completeYouTubeOAuth(args), completeYouTubeOAuth(args)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it("blocks a changed actor even after the provider returns authorized tokens", async () => {
    const started = await startYouTubeOAuth(actor);
    mocks.actor.mockResolvedValueOnce(allowedActor).mockResolvedValueOnce(null);
    mocks.fetch.mockResolvedValueOnce(providerTokens()).mockResolvedValueOnce(providerChannel());
    await expect(completeYouTubeOAuth({ ...started, code: "fixture-code" })).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("requires explicit scopes, offline consent and one verified channel", async () => {
    const started = await startYouTubeOAuth(actor);
    mocks.fetch.mockResolvedValueOnce(Response.json({ access_token: "fixture-access", token_type: "Bearer", scope }));
    await expect(completeYouTubeOAuth({ ...started, code: "fixture-code" })).rejects.toMatchObject({ statusCode: 400 });
    const again = await startYouTubeOAuth(actor);
    mocks.fetch.mockResolvedValueOnce(providerTokens()).mockResolvedValueOnce(Response.json({ items: [{ id: channelId }, { id: `UC${"y".repeat(22)}` }] }));
    await expect(completeYouTubeOAuth({ ...again, code: "fixture-code" })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("constructs a fixed result destination on the configured web origin", async () => {
    await expect(youtubeOAuthRedirect("connected")).resolves.toBe("https://portal.example.test/social?youtube=connected");
  });

  it("rechecks the authorized channel whenever a scheduled upload refreshes its token", async () => {
    mocks.fetch
      .mockResolvedValueOnce(providerTokens()).mockResolvedValueOnce(providerChannel())
      .mockResolvedValueOnce(providerTokens()).mockResolvedValueOnce(providerChannel(`UC${"y".repeat(22)}`));
    const args = { channelId, encryptedRefreshToken: encryptToken("fixture-refresh") };
    await expect(refreshYouTubePublisherCredentials(args)).resolves.toEqual({ channelId, token: "fixture-access" });
    expect(mocks.fetch.mock.calls[0][1].body.get("grant_type")).toBe("refresh_token");
    await expect(refreshYouTubePublisherCredentials(args)).rejects.toMatchObject({ statusCode: 403 });
    await expect(refreshYouTubePublisherCredentials({ ...args, encryptedRefreshToken: "plaintext" })).rejects.toThrow();
    expect(mocks.fetch).toHaveBeenCalledTimes(4);
  });

  it("requires explicit comment intent and flag, not an existing upload grant", async () => {
    await expect(startYouTubeOAuth(actor, { commentAccountId: "saved-channel" })).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.account).not.toHaveBeenCalled();
    vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "true");
    const started = await startYouTubeOAuth({ ...actor, platformSessionId: "browser-session" }, { commentAccountId: "saved-channel" });
    expect(new URL(started.authorizationUrl).searchParams.get("scope")).toBe(`${scope} ${YOUTUBE_COMMENT_SCOPE}`);
    expect(mocks.session).toHaveBeenCalledWith("browser-session", actor.userId, 7);
    const state = JSON.parse(mocks.redisSet.mock.calls[0][1]); expect(state).toMatchObject({ commentAccountId: "saved-channel", commentChannelId: channelId });
    mocks.fetch.mockResolvedValueOnce(Response.json({ access_token: "comment-token", refresh_token: "comment-refresh", token_type: "Bearer", scope: `${scope} ${YOUTUBE_COMMENT_SCOPE}` })).mockResolvedValueOnce(providerChannel());
    await expect(completeYouTubeOAuth({ ...started, code: "code" })).resolves.toMatchObject({ accountId: "saved-channel", commentAccess: true });
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "saved-channel", tenantId: actor.tenantId, platform: "YOUTUBE", status: "CONNECTED", externalId: channelId, updatedAt: new Date("2026-12-04T10:00:00Z") }, data: expect.objectContaining({ oauthGrantedScopes: expect.arrayContaining([YOUTUBE_COMMENT_SCOPE]), oauthAuthorizedUserId: actor.userId }) }));
  });

  it.each(["scope", "channel", "revision", "session"])("rejects changed comment authorization: %s", async changed => {
    vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "true");
    const started = await startYouTubeOAuth({ ...actor, platformSessionId: "s" }, { commentAccountId: "saved-channel" });
    mocks.fetch.mockResolvedValueOnce(Response.json({ access_token: "access", refresh_token: "refresh", token_type: "Bearer", scope: changed === "scope" ? scope : `${scope} ${YOUTUBE_COMMENT_SCOPE}` }))
      .mockResolvedValueOnce(providerChannel(changed === "channel" ? `UC${"b".repeat(22)}` : channelId));
    if (changed === "revision") mocks.update.mockResolvedValue({ count: 0 });
    if (changed === "session") mocks.session.mockResolvedValue(false);
    await expect(completeYouTubeOAuth({ ...started, code: "code" })).rejects.toBeDefined(); expect(mocks.upsert).not.toHaveBeenCalled();
    if (changed !== "revision") expect(mocks.update).not.toHaveBeenCalled();
  });

  it("does not infer comment consent from unsolicited scopes on normal reconnect", async () => {
    const started = await startYouTubeOAuth(actor);
    mocks.fetch.mockResolvedValueOnce(Response.json({ access_token: "access", refresh_token: "refresh", token_type: "Bearer", scope: `${scope} ${YOUTUBE_COMMENT_SCOPE}` })).mockResolvedValueOnce(providerChannel());
    await completeYouTubeOAuth({ ...started, code: "code" });
    expect(mocks.upsert.mock.calls[0][0].update.oauthGrantedScopes).not.toContain(YOUTUBE_COMMENT_SCOPE);
  });

  it("requires saved comment grant and rechecks refresh scope and exact channel", async () => {
    vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "true"); const args = { channelId, encryptedRefreshToken: encryptToken("refresh"), grantedScopes: [YOUTUBE_COMMENT_SCOPE] };
    await expect(refreshYouTubeCommentCredentials({ ...args, grantedScopes: [] })).rejects.toMatchObject({ statusCode: 403 }); expect(mocks.fetch).not.toHaveBeenCalled();
    mocks.fetch.mockResolvedValueOnce(providerTokens()); await expect(refreshYouTubeCommentCredentials(args)).rejects.toMatchObject({ statusCode: 403 });
    mocks.fetch.mockResolvedValueOnce(Response.json({ access_token: "a", token_type: "Bearer", scope: YOUTUBE_COMMENT_SCOPE })).mockResolvedValueOnce(providerChannel(`UC${"b".repeat(22)}`));
    await expect(refreshYouTubeCommentCredentials(args)).rejects.toMatchObject({ statusCode: 403 });
  });
});

it.each(["OPERATIONS", "FINANCE", "SUPPORT", "AUDITOR"])("platform %s cannot begin comment OAuth but keeps the existing upload-only flow", async platformRole => {
  vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "true"); mocks.actor.mockResolvedValue({ ...allowedActor, role: "SUPER_ADMIN", platformRole });
  await expect(startYouTubeOAuth(actor, { commentAccountId: "saved-channel" })).rejects.toMatchObject({ statusCode: 403 }); expect(mocks.redisSet).not.toHaveBeenCalled(); expect(mocks.account).not.toHaveBeenCalled(); expect(mocks.fetch).not.toHaveBeenCalled();
  await expect(startYouTubeOAuth(actor)).resolves.toHaveProperty("authorizationUrl"); expect(mocks.redisSet).toHaveBeenCalledOnce();
});
it("comment OAuth callback refuses a downgraded platform owner before token exchange", async () => {
  vi.stubEnv("YOUTUBE_COMMENT_REPLIES_ENABLED", "true"); mocks.actor.mockResolvedValue({ ...allowedActor, role: "SUPER_ADMIN", platformRole: "OWNER" });
  const started = await startYouTubeOAuth(actor, { commentAccountId: "saved-channel" }); mocks.actor.mockResolvedValue({ ...allowedActor, role: "SUPER_ADMIN", platformRole: "FINANCE" });
  await expect(completeYouTubeOAuth({ ...started, code: "fixture-code" })).rejects.toMatchObject({ statusCode: 403 }); expect(mocks.fetch).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled();
});

it("keeps live-chat authorization separate from comment enablement with the existing force-ssl grant", async () => {
  await expect(startYouTubeOAuth(actor, { liveChatAccountId: "saved-channel" })).rejects.toMatchObject({ statusCode: 403 });
  expect(mocks.redisSet).not.toHaveBeenCalled(); vi.stubEnv("YOUTUBE_LIVE_CHAT_ENABLED", "true");
  const started = await startYouTubeOAuth(actor, { liveChatAccountId: "saved-channel" });
  expect(new URL(started.authorizationUrl).searchParams.get("scope")).toBe(`${scope} ${YOUTUBE_COMMENT_SCOPE}`);
  expect(JSON.parse(mocks.redisSet.mock.calls[0][1])).toMatchObject({ commentAccountId: "saved-channel", commentChannelId: channelId, automationPurpose: "LIVE_CHAT" });
  mocks.fetch.mockResolvedValueOnce(Response.json({ access_token: "live-token", refresh_token: "live-refresh", token_type: "Bearer", scope: `${scope} ${YOUTUBE_COMMENT_SCOPE}` })).mockResolvedValueOnce(providerChannel());
  await expect(completeYouTubeOAuth({ ...started, code: "code" })).resolves.toMatchObject({ accountId: "saved-channel", liveChatAccess: true });
  expect(mocks.upsert).not.toHaveBeenCalled(); expect(mocks.update).toHaveBeenCalledOnce();
  await expect(youtubeOAuthRedirect("connected", false, true)).resolves.toBe("https://portal.example.test/youtube?tab=live&youtube=connected");
});

it("cannot complete live re-consent if the channel or installation flag changed", async () => {
  vi.stubEnv("YOUTUBE_LIVE_CHAT_ENABLED", "true");
  const started = await startYouTubeOAuth(actor, { liveChatAccountId: "saved-channel" });
  vi.stubEnv("YOUTUBE_LIVE_CHAT_ENABLED", "false");
  await expect(completeYouTubeOAuth({ ...started, code: "code" })).rejects.toMatchObject({ statusCode: 403 }); expect(mocks.fetch).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled();
});

it.each(["LIVE_CHAT", "COMMENTS"])("rechecks %s installation consent after provider roundtrips before storing the grant", async purpose => {
  const live = purpose === "LIVE_CHAT", flag = live ? "YOUTUBE_LIVE_CHAT_ENABLED" : "YOUTUBE_COMMENT_REPLIES_ENABLED";
  vi.stubEnv(flag, "true");
  const started = await startYouTubeOAuth(actor, live ? { liveChatAccountId: "saved-channel" } : { commentAccountId: "saved-channel" });
  mocks.fetch.mockResolvedValueOnce(Response.json({ access_token: "access", refresh_token: "refresh", token_type: "Bearer", scope: `${scope} ${YOUTUBE_COMMENT_SCOPE}` }))
    .mockImplementationOnce(async () => { vi.stubEnv(flag, "false"); return providerChannel(); });
  await expect(completeYouTubeOAuth({ ...started, code: "code" })).rejects.toMatchObject({ statusCode: 403 });
  expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.upsert).not.toHaveBeenCalled();
});
