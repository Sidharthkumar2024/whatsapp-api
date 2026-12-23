import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decryptToken } from "../lib/tokenCrypto";

const mocks = vi.hoisted(() => ({ set: vi.fn(), get: vi.fn(), getDel: vi.fn(), actor: vi.fn(), transaction: vi.fn(), find: vi.fn(), create: vi.fn(), update: vi.fn(),
  api: vi.fn(), web: vi.fn(), credentials: vi.fn(), session: vi.fn(), channel: vi.fn(), product: vi.fn(), audit: vi.fn(), capacity: vi.fn(), lock: vi.fn(), fetch: vi.fn() }));
vi.mock("@nexaflow/db", () => ({ prisma: { user: { findFirst: mocks.actor }, $transaction: mocks.transaction } }));
vi.mock("../lib/redis", () => ({ getRedis: async () => ({ set: mocks.set, get: mocks.get, getDel: mocks.getDel }) }));
vi.mock("./platformSettings.service", () => ({ getApiUrl: mocks.api, getWebUrl: mocks.web, getMetaAppCredentials: mocks.credentials }));
vi.mock("./platformSession.service", () => ({ isPlatformSessionActive: mocks.session }));
vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: mocks.channel }));
vi.mock("./planConnectionLimits.service", () => ({ assertNativeConnectionCapacity: mocks.capacity }));
vi.mock("./planEntitlements.service", () => ({ lockPlanConnectionTenant: mocks.lock }));
vi.mock("./productAccess.service", () => ({ assertProductEnabled: mocks.product }));
vi.mock("./audit.service", () => ({ logAudit: mocks.audit }));
import { completeMetaConnect, getMetaConnectAttempt, metaConnectReadiness, selectMetaConnectAsset, startMetaConnect, type MetaPublishPlatform } from "./socialMetaOAuth.service";

const actor = { tenantId: "tenant-a", userId: "owner", authSessionVersion: 3, platformSessionId: "browser-a" };
const allowed = { role: "BUSINESS_ADMIN", customRole: null, tenant: { parentTenant: null } };
const page = { id: "101", name: "Business Page", access_token: "page-secret", tasks: ["CREATE_CONTENT"],
  instagram_business_account: { id: "202", username: "professional", account_type: "BUSINESS" } };
const allScopes = ["pages_show_list", "pages_read_engagement", "pages_read_user_content", "pages_manage_posts", "instagram_basic", "instagram_content_publish"];
let values: Map<string, string>;
let provider: { appId: string; scopes: string[]; pages: unknown[]; granted: string[]; granular?: { scope: string; target_ids: string[] }[]; valid?: boolean };

beforeEach(() => {
  vi.resetAllMocks(); vi.stubGlobal("fetch", mocks.fetch); values = new Map();
  mocks.set.mockImplementation(async (key: string, data: string) => { values.set(key, data); return "OK"; });
  mocks.get.mockImplementation(async (key: string) => values.get(key) ?? null);
  mocks.getDel.mockImplementation(async (key: string) => { const value = values.get(key); values.delete(key); return value ?? null; });
  mocks.api.mockResolvedValue("https://api.example.test"); mocks.web.mockResolvedValue("https://portal.example.test");
  mocks.credentials.mockResolvedValue({ appId: "123456", appSecret: "app-secret" }); mocks.actor.mockResolvedValue(allowed); mocks.session.mockResolvedValue(true);
  mocks.find.mockResolvedValue([]); mocks.create.mockResolvedValue({ id: "saved-account" }); mocks.update.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation(fn => fn({ user: { findFirst: mocks.actor }, socialAccount: { findMany: mocks.find, create: mocks.create, updateMany: mocks.update } }));
  provider = { appId: "123456", scopes: allScopes, granted: allScopes, pages: [page] };
  mocks.fetch.mockImplementation(async (input: URL | string) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/oauth/access_token")) return Response.json({ access_token: "user-secret" });
    if (url.pathname.endsWith("/debug_token")) return Response.json({ data: { app_id: provider.appId, user_id: "444", is_valid: provider.valid ?? true, scopes: provider.scopes, granular_scopes: provider.granular } });
    if (url.pathname.endsWith("/me/permissions")) return Response.json({ data: provider.granted.map(permission => ({ permission, status: "granted" })) });
    if (url.pathname.endsWith("/me/accounts")) return Response.json({ data: provider.pages });
    throw new Error("Unexpected provider destination");
  });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.useRealTimers(); });

async function authorized(platform: MetaPublishPlatform = "FACEBOOK") {
  const started = await startMetaConnect(actor, platform, "channels");
  const redirect = await completeMetaConnect({ state: started.state, browserNonce: started.browserNonce, code: "provider-code" });
  return { ...started, redirect };
}

describe("Meta publishing connection", () => {
  it("reports missing platform configuration without exposing credentials", async () => {
    await expect(metaConnectReadiness()).resolves.toEqual({ configured: true, missing: [], callbackUrl: "https://api.example.test/api/v1/social/meta/oauth/callback" });
    mocks.credentials.mockResolvedValue({ appId: "placeholder", appSecret: "your_secret" }); mocks.api.mockResolvedValue("http://outside.example.test");
    const readiness = await metaConnectReadiness(); expect(readiness.configured).toBe(false); expect(readiness.missing).toContain("Meta app ID");
    expect(JSON.stringify(readiness)).not.toContain("your_secret"); await expect(startMetaConnect(actor, "FACEBOOK")).rejects.toMatchObject({ statusCode: 409 });
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it("binds state to browser, actor and purpose while requesting only publishing permissions", async () => {
    const started = await startMetaConnect(actor, "INSTAGRAM", "channels"); const url = new URL(started.authorizationUrl);
    expect(url.origin + url.pathname).toBe("https://www.facebook.com/v25.0/dialog/oauth");
    expect(url.searchParams.get("scope")).toBe("pages_show_list,pages_read_engagement,pages_read_user_content,instagram_basic,instagram_content_publish");
    expect(url.searchParams.get("redirect_uri")).toBe("https://api.example.test/api/v1/social/meta/oauth/callback");
    expect(started.authorizationUrl).not.toMatch(/app-secret|tenant-a|browser-a/); expect(started.authorizationUrl).not.toContain(started.browserNonce);
    expect(mocks.set.mock.calls[0][0]).not.toContain(started.state); expect(mocks.set.mock.calls[0][2]).toEqual({ EX: 600 });
    await expect(completeMetaConnect({ state: started.state, browserNonce: "x".repeat(43), code: "provider-code" })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("requests and verifies ordinary Facebook publishing without a livestreaming permission", async () => {
    provider.scopes = provider.granted = ["pages_show_list", "pages_read_engagement", "pages_manage_posts"];
    const ready = await authorized();
    expect(new URL(ready.authorizationUrl).searchParams.get("scope")).toBe("pages_show_list,pages_read_engagement,pages_manage_posts");
    expect((await getMetaConnectAttempt(actor, ready.attemptId)).status).toBe("SELECT_ASSET");
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).resolves.toEqual({ accountId: "saved-account", platform: "FACEBOOK", externalId: "101" });
    expect(mocks.create.mock.calls[0][0].data.oauthGrantedScopes).toEqual(provider.scopes);
  });

  it("exposes only discovered metadata and requires explicit selection before saving", async () => {
    const ready = await authorized(); expect(ready.redirect).toBe(`https://portal.example.test/channels?metaConnect=${ready.attemptId}`);
    const attempt = await getMetaConnectAttempt(actor, ready.attemptId);
    expect(attempt).toMatchObject({ status: "SELECT_ASSET", platform: "FACEBOOK", assets: [{ id: "101", name: "Business Page", pageId: "101" }] });
    expect(JSON.stringify(attempt)).not.toMatch(/user-secret|page-secret|encrypted|app-secret/); expect(mocks.create).not.toHaveBeenCalled();
    const pending = [...values.values()].join(); expect(pending).not.toMatch(/user-secret|page-secret/);
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "999")).rejects.toMatchObject({ statusCode: 400 });
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).resolves.toEqual({ accountId: "saved-account", platform: "FACEBOOK", externalId: "101" });
    const saved = mocks.create.mock.calls[0][0].data;
    expect(saved).toMatchObject({ tenantId: "tenant-a", platform: "FACEBOOK", externalId: "101", oauthAuthorizedUserId: "owner" });
    expect(decryptToken(saved.accessToken)).toBe("page-secret"); expect(saved).not.toHaveProperty("instagramAccount");
    expect(await getMetaConnectAttempt(actor, ready.attemptId)).toMatchObject({ status: "CONNECTED", accountId: "saved-account", assets: [] });
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("connects only the selected professional Instagram publishing asset", async () => {
    const ready = await authorized("INSTAGRAM"); expect(await getMetaConnectAttempt(actor, ready.attemptId)).toMatchObject({ assets: [{ id: "202", pageId: "101", name: "professional" }] });
    await selectMetaConnectAsset(actor, ready.attemptId, "202");
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({ platform: "INSTAGRAM", externalId: "202" });
  });

  it("enforces the current product entitlement at start, callback, read and transaction", async () => {
    mocks.product.mockRejectedValue(new Error("product disabled"));
    await expect(startMetaConnect(actor, "FACEBOOK")).rejects.toThrow("product disabled"); expect(mocks.set).not.toHaveBeenCalled();
    mocks.product.mockResolvedValue(undefined); const deniedCallback = await startMetaConnect(actor, "FACEBOOK");
    mocks.product.mockRejectedValue(new Error("product disabled"));
    await completeMetaConnect({ state: deniedCallback.state, browserNonce: deniedCallback.browserNonce, code: "provider-code" });
    expect(mocks.fetch).not.toHaveBeenCalled();
    await expect(getMetaConnectAttempt(actor, deniedCallback.attemptId)).rejects.toThrow("product disabled");
    mocks.product.mockResolvedValue(undefined); const ready = await authorized();
    mocks.product.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("product disabled in transaction"));
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.create).not.toHaveBeenCalled(); expect(mocks.product).toHaveBeenCalledWith("tenant-a", "social_scheduling");
  });

  it("rechecks fresh platform operator policy before a deferred connection save", async () => {
    const ready = await authorized(); mocks.actor.mockResolvedValue({ ...allowed, role: "SUPER_ADMIN", platformRole: "FINANCE" });
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 }); expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each(["redis-failure", "commit-after-deadline"])("reports durable connection success after %s", async kind => {
    const ready = await authorized();
    const transaction = mocks.transaction.getMockImplementation()!;
    mocks.transaction.mockImplementation(async fn => {
      const result = await transaction(fn);
      if (kind === "redis-failure") mocks.set.mockRejectedValue(new Error("redis unavailable"));
      else { vi.useFakeTimers(); vi.setSystemTime(Date.now() + 601000); }
      return result;
    });
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101", { ipAddress: "127.0.0.1", userAgent: "fixture" })).resolves.toEqual({ accountId: "saved-account", platform: "FACEBOOK", externalId: "101" });
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ tenantId: "tenant-a", userId: "owner", resourceId: "saved-account", newValues: { platform: "FACEBOOK", externalId: "101", authMethod: "OAUTH" }, ipAddress: "127.0.0.1" }), expect.objectContaining({ socialAccount: expect.any(Object) }));
    expect(JSON.stringify(mocks.audit.mock.calls)).not.toMatch(/page-secret|user-secret|app-secret/);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("rejects before writing when the original deadline passes during provider validation", async () => {
    const ready = await authorized();
    mocks.capacity.mockImplementation(async () => { vi.useFakeTimers(); vi.setSystemTime(Date.now() + 601000); });
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.create).not.toHaveBeenCalled(); expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("fails the transaction if its durable audit cannot be written", async () => {
    const ready = await authorized(); mocks.audit.mockRejectedValue(new Error("audit unavailable"));
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.audit).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ socialAccount: expect.any(Object) }));
    expect((await getMetaConnectAttempt(actor, ready.attemptId)).status).toBe("ERROR");
  });

  it.each([
    { ...actor, tenantId: "other-tenant" }, { ...actor, userId: "other-user" }, { ...actor, authSessionVersion: 4 }, { ...actor, platformSessionId: "another-session" },
  ])("blocks another account/session from inspecting or consuming an attempt", async stranger => {
    const ready = await authorized();
    await expect(getMetaConnectAttempt(stranger, ready.attemptId)).rejects.toMatchObject({ statusCode: 400 });
    await expect(selectMetaConnectAsset(stranger, ready.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.create).not.toHaveBeenCalled(); expect((await getMetaConnectAttempt(actor, ready.attemptId)).status).toBe("SELECT_ASSET");
  });

  it("makes callbacks and simultaneous asset selections one-use", async () => {
    const ready = await authorized();
    await expect(completeMetaConnect({ state: ready.state, browserNonce: ready.browserNonce, code: "provider-code" })).rejects.toMatchObject({ statusCode: 400 });
    const results = await Promise.allSettled([selectMetaConnectAsset(actor, ready.attemptId, "101"), selectMetaConnectAsset(actor, ready.attemptId, "101")]);
    expect(results.filter(value => value.status === "fulfilled")).toHaveLength(1); expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("expires both state and pending selection at the original deadline", async () => {
    const started = await startMetaConnect(actor, "FACEBOOK"); vi.useFakeTimers(); vi.setSystemTime(Date.now() + 601000);
    await expect(completeMetaConnect({ state: started.state, browserNonce: started.browserNonce, code: "provider-code" })).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.fetch).not.toHaveBeenCalled(); expect(mocks.create).not.toHaveBeenCalled();
  });

  it("expires discovered assets without extending the original selection window", async () => {
    const ready = await authorized(); vi.useFakeTimers(); vi.setSystemTime(Date.now() + 601000);
    await expect(getMetaConnectAttempt(actor, ready.attemptId)).rejects.toMatchObject({ statusCode: 400 });
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each(["revoked-session", "paused-parent", "custom-role"])("rechecks current actor authorization: %s", async kind => {
    const ready = await authorized();
    if (kind === "revoked-session") mocks.session.mockResolvedValue(false);
    if (kind === "paused-parent") mocks.actor.mockResolvedValue({ ...allowed, tenant: { parentTenant: { status: "SUSPENDED" } } });
    if (kind === "custom-role") mocks.actor.mockResolvedValue({ ...allowed, role: "TEAM_LEAD", customRole: { tenantId: "tenant-a", permissions: [] } });
    await expect(getMetaConnectAttempt(actor, ready.attemptId)).rejects.toMatchObject({ statusCode: 403 });
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each(["wrong-app", "scope", "denied", "tasks", "generic-page-access", "granular", "invalid-token", "personal-ig"])("rejects provider mismatch: %s", async kind => {
    if (kind === "wrong-app") provider.appId = "999";
    if (kind === "scope") provider.scopes = ["public_profile"];
    if (kind === "denied") provider.granted = ["pages_show_list"];
    if (kind === "tasks") provider.pages = [{ ...page, tasks: ["ADVERTISE"] }];
    if (kind === "generic-page-access") provider.pages = [{ ...page, tasks: ["PROFILE_PLUS_FACEBOOK_ACCESS"] }];
    if (kind === "granular") provider.granular = [{ scope: "pages_show_list", target_ids: ["909"] }];
    if (kind === "invalid-token") provider.valid = false;
    if (kind === "personal-ig") provider.pages = [{ ...page, instagram_business_account: { ...page.instagram_business_account, account_type: "PERSONAL" } }];
    const ready = await authorized(kind === "personal-ig" ? "INSTAGRAM" : "FACEBOOK");
    const attempt = await getMetaConnectAttempt(actor, ready.attemptId); expect(attempt.status).toBe("ERROR");
    expect(JSON.stringify(attempt)).not.toMatch(/user-secret|page-secret|app-secret/); expect(mocks.create).not.toHaveBeenCalled();
  });

  it("consumes rejected consent without provider calls or saved credentials", async () => {
    const ready = await startMetaConnect(actor, "FACEBOOK");
    await completeMetaConnect({ state: ready.state, browserNonce: ready.browserNonce, denied: true });
    expect(await getMetaConnectAttempt(actor, ready.attemptId)).toMatchObject({ status: "ERROR", assets: [] }); expect(mocks.fetch).not.toHaveBeenCalled();
    await expect(completeMetaConnect({ state: ready.state, browserNonce: ready.browserNonce, code: "new" })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("revalidates grants, ownership, configuration, role and capacity on selection", async () => {
    const ready = await authorized(); provider.pages = [];
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 }); expect(mocks.create).not.toHaveBeenCalled();
    provider.pages = [page]; const revoked = await authorized(); mocks.actor.mockResolvedValue({ ...allowed, role: "AGENT" });
    await expect(selectMetaConnectAsset(actor, revoked.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 }); expect(mocks.create).not.toHaveBeenCalled();
    mocks.actor.mockResolvedValue(allowed); const rotated = await authorized(); mocks.credentials.mockResolvedValue({ appId: "123456", appSecret: "new-secret" });
    await expect(selectMetaConnectAsset(actor, rotated.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 }); expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rechecks actor inside the transaction and honors plan/channel denial", async () => {
    const ready = await authorized(); mocks.actor.mockResolvedValueOnce(allowed).mockResolvedValueOnce(null);
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 }); expect(mocks.create).not.toHaveBeenCalled();
    mocks.actor.mockResolvedValue(allowed); const limit = await authorized(); mocks.capacity.mockRejectedValue(new Error("capacity"));
    await expect(selectMetaConnectAsset(actor, limit.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 }); expect(mocks.create).not.toHaveBeenCalled();
    mocks.channel.mockRejectedValue(new Error("disabled")); await expect(startMetaConnect(actor, "FACEBOOK")).rejects.toThrow("disabled");
  });

  it("refreshes only an exact existing tenant asset and rejects concurrent or ambiguous edits", async () => {
    const ready = await authorized(); const revision = new Date(); mocks.find.mockResolvedValue([{ id: "existing", updatedAt: revision }]);
    await selectMetaConnectAsset(actor, ready.attemptId, "101");
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", id: "existing", platform: "FACEBOOK", externalId: "101", updatedAt: revision } })); expect(mocks.create).not.toHaveBeenCalled();
    const ambiguous = await authorized(); mocks.find.mockResolvedValue([{ id: "one" }, { id: "two" }]);
    await expect(selectMetaConnectAsset(actor, ambiguous.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 });
  });

  it("rejects an exact-asset refresh when the connection changed concurrently", async () => {
    const ready = await authorized(); mocks.find.mockResolvedValue([{ id: "existing", updatedAt: new Date() }]); mocks.update.mockResolvedValue({ count: 0 });
    await expect(selectMetaConnectAsset(actor, ready.attemptId, "101")).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.create).not.toHaveBeenCalled(); expect((await getMetaConnectAttempt(actor, ready.attemptId)).status).toBe("ERROR");
  });

  it.each(["oversized-token", "oversized-graph", "provider-error", "invalid-json"])("bounds and sanitizes provider failures: %s", async kind => {
    const started = await startMetaConnect(actor, "FACEBOOK");
    const existingFetch = mocks.fetch.getMockImplementation()!;
    mocks.fetch.mockImplementation(async (input: URL | string, init: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith(kind === "oversized-token" ? "/oauth/access_token" : "/debug_token")) {
        if (kind.startsWith("oversized")) return new Response("x".repeat(1_048_577));
        if (kind === "invalid-json") return new Response("not json app-secret user-secret page-secret");
        return Response.json({ error: { message: "app-secret user-secret page-secret" } }, { status: 400 });
      }
      return existingFetch(input, init);
    });
    await completeMetaConnect({ state: started.state, browserNonce: started.browserNonce, code: "provider-code" });
    const attempt = await getMetaConnectAttempt(actor, started.attemptId);
    expect(attempt).toMatchObject({ status: "ERROR", assets: [] }); expect(JSON.stringify(attempt)).not.toMatch(/app-secret|user-secret|page-secret/);
    expect([...values.values()].join()).not.toMatch(/app-secret|user-secret|page-secret/); expect(mocks.create).not.toHaveBeenCalled();
  });

  it("never follows a provider pagination destination and stops invalid cursors", async () => {
    const started = await startMetaConnect(actor, "FACEBOOK");
    mocks.fetch.mockImplementation(async (input: URL | string) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("oauth/access_token")) return Response.json({ access_token: "user-secret" });
      if (url.pathname.endsWith("debug_token")) return Response.json({ data: { app_id: "123456", user_id: "444", is_valid: true, scopes: allScopes } });
      if (url.pathname.endsWith("me/permissions")) return Response.json({ data: allScopes.map(permission => ({ permission, status: "granted" })) });
      return Response.json({ data: [page], paging: { next: "https://evil.example.test/collect" } });
    });
    await completeMetaConnect({ state: started.state, browserNonce: started.browserNonce, code: "provider-code" });
    expect((await getMetaConnectAttempt(actor, started.attemptId)).status).toBe("ERROR");
    expect(mocks.fetch.mock.calls.every(([url]) => new URL(String(url)).hostname === "graph.facebook.com")).toBe(true);
  });
});
