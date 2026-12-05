import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptToken } from "../lib/tokenCrypto";

const mocks = vi.hoisted(() => ({
  set: vi.fn(), getDel: vi.fn(), actor: vi.fn(), upsert: vi.fn(), transaction: vi.fn(),
  apiUrl: vi.fn(), webUrl: vi.fn(), sessionActive: vi.fn(), fetch: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma: { user: { findFirst: mocks.actor }, $transaction: mocks.transaction } }));
vi.mock("../lib/redis", () => ({ getRedis: async () => ({ set: mocks.set, getDel: mocks.getDel }) }));
vi.mock("./platformSettings.service", () => ({ getApiUrl: mocks.apiUrl, getWebUrl: mocks.webUrl }));
vi.mock("./platformSession.service", () => ({ isPlatformSessionActive: mocks.sessionActive }));

import { completeLinkedInOAuth, linkedinOAuthEnabled, linkedinOAuthRedirect, startLinkedInOAuth } from "./socialLinkedInOAuth.service";

const actor = { tenantId: "workspace-a", userId: "owner", authSessionVersion: 7, platformSessionId: "browser-session" };
const allowed = { role: "BUSINESS_ADMIN", tenant: { parentTenant: null } };
const granted = { access_token: "demo-token", expires_in: 3600, scope: "openid profile w_member_social" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("LINKEDIN_OAUTH_CLIENT_ID", "demo-client");
  vi.stubEnv("LINKEDIN_OAUTH_CLIENT_SECRET", "demo-secret");
  vi.stubGlobal("fetch", mocks.fetch);
  const states = new Map<string, string>();
  mocks.set.mockImplementation(async (key: string, value: string) => { states.set(key, value); });
  mocks.getDel.mockImplementation(async (key: string) => { const value = states.get(key); states.delete(key); return value ?? null; });
  mocks.actor.mockResolvedValue(allowed);
  mocks.sessionActive.mockResolvedValue(true);
  mocks.transaction.mockImplementation(callback => callback({ user: { findFirst: mocks.actor }, socialAccount: { upsert: mocks.upsert } }));
  mocks.upsert.mockResolvedValue({ id: "linkedin-account" });
  mocks.apiUrl.mockResolvedValue("https://api.example.test");
  mocks.webUrl.mockResolvedValue("https://portal.example.test");
});

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

async function start() {
  const run = await startLinkedInOAuth(actor);
  return { ...run, code: "provider-code" };
}

function replyWithMember() {
  mocks.fetch.mockResolvedValueOnce(Response.json(granted)).mockResolvedValueOnce(Response.json({ sub: "some_member" }));
}

describe("LinkedIn OAuth member publishing", () => {
  it("requires dedicated client credentials and a secure platform callback", async () => {
    await expect(linkedinOAuthEnabled()).resolves.toBe(true);
    vi.stubEnv("LINKEDIN_OAUTH_CLIENT_SECRET", "");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "unrelated-secret");
    await expect(linkedinOAuthEnabled()).resolves.toBe(false);
    await expect(start()).rejects.toMatchObject({ statusCode: 409 });
    vi.stubEnv("LINKEDIN_OAUTH_CLIENT_SECRET", "demo-secret");
    mocks.apiUrl.mockResolvedValue("http://remote.example.test");
    await expect(linkedinOAuthEnabled()).resolves.toBe(false);
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("binds one browser and saves the verified member with encrypted access and expiration", async () => {
    const started = await start();
    const url = new URL(started.authorizationUrl);
    expect(url.origin + url.pathname).toBe("https://www.linkedin.com/oauth/v2/authorization");
    expect(url.searchParams.get("scope")).toBe("openid profile w_member_social");
    expect(url.searchParams.get("redirect_uri")).toBe("https://api.example.test/api/v1/social/linkedin/oauth/callback");
    expect(url.searchParams.get("state")).toBe(started.state);
    expect(url.searchParams.has("client_secret")).toBe(false);
    expect(started.authorizationUrl).not.toContain(started.browserNonce);
    const [[key, , options]] = mocks.set.mock.calls;
    expect(key).not.toContain(started.state);
    expect(key).not.toContain(started.browserNonce);
    expect(options).toEqual({ EX: 600 });

    replyWithMember();
    await expect(completeLinkedInOAuth({ ...started, browserNonce: "x".repeat(43) })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.fetch).not.toHaveBeenCalled();
    const before = Date.now();
    await expect(completeLinkedInOAuth(started)).resolves.toEqual({ accountId: "linkedin-account", tenantId: "workspace-a", userId: "owner" });
    await expect(completeLinkedInOAuth(started)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    const [[tokenUrl, tokenRequest], [memberUrl, memberRequest]] = mocks.fetch.mock.calls;
    expect(tokenUrl).toBe("https://www.linkedin.com/oauth/v2/accessToken");
    expect(tokenRequest.body.get("client_secret")).toBe("demo-secret");
    expect(tokenRequest.body.get("redirect_uri")).toBe(url.searchParams.get("redirect_uri"));
    expect(memberUrl).toBe("https://api.linkedin.com/v2/userinfo");
    expect(memberRequest.headers).toEqual({ Authorization: "Bearer demo-token" });
    const [{ where, create, update, select }] = mocks.upsert.mock.calls[0];
    expect(where).toEqual({ tenantId_platform_handle: { tenantId: "workspace-a", platform: "LINKEDIN", handle: "urn:li:person:some_member" } });
    expect(create.externalId).toBe("urn:li:person:some_member");
    expect(create.oauthAccessExpiresAt.getTime()).toBeGreaterThanOrEqual(before + 3_600_000);
    expect(create.accessToken).not.toBe("demo-token");
    expect(decryptToken(create.accessToken)).toBe("demo-token");
    expect(update).toMatchObject({ status: "CONNECTED", oauthRefreshToken: null });
    expect(select).toEqual({ id: true });
  });

  it("allows just one winner when callbacks race", async () => {
    const started = await start();
    replyWithMember();
    const result = await Promise.allSettled([completeLinkedInOAuth(started), completeLinkedInOAuth(started)]);
    expect(result.filter(item => item.status === "fulfilled")).toHaveLength(1);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it.each([
    { ...granted, expires_in: 0 },
    { ...granted, scope: "openid profile" },
  ])("rejects tokens without valid expiry or member posting consent", async token => {
    const started = await start();
    mocks.fetch.mockResolvedValueOnce(Response.json(token));
    await expect(completeLinkedInOAuth(started)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("accepts only a provider-derived member, not an organization or supplied URN", async () => {
    const started = await start();
    mocks.fetch.mockResolvedValueOnce(Response.json(granted)).mockResolvedValueOnce(Response.json({ sub: "urn:li:organization:123" }));
    await expect(completeLinkedInOAuth(started)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("blocks a revoked login session or a lost permission before persisting", async () => {
    const revoked = await start();
    mocks.sessionActive.mockResolvedValueOnce(false);
    await expect(completeLinkedInOAuth(revoked)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.fetch).not.toHaveBeenCalled();

    const demoted = await start();
    mocks.actor.mockResolvedValueOnce(allowed).mockResolvedValueOnce({ ...allowed, role: "AGENT" });
    replyWithMember();
    await expect(completeLinkedInOAuth(demoted)).rejects.toMatchObject({ statusCode: 403 });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("redirects only to the configured portal with the fixed result", async () => {
    await expect(linkedinOAuthRedirect("connected")).resolves.toBe("https://portal.example.test/social?linkedin=connected");
  });
});
