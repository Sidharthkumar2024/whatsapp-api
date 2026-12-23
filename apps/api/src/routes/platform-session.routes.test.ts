import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import jwt from "jsonwebtoken";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RequestWithAuth } from "../middleware/auth";

process.env.JWT_SECRET ??= "local-platform-test-secret-for-signing-jwt";

type DeviceBinding = { id: string; userId: string; platform: string; platformSessionId: string | null };

const fixture = vi.hoisted(() => ({
  values: new Map<string, string>(),
  expires: new Map<string, number>(),
  refreshIds: new Set<string>(),
  disconnected: vi.fn(),
  revokedAt: null as number | null,
  revokeGate: null as { id: string; entered: () => void; wait: Promise<void> } | null,
  devices: [] as DeviceBinding[],
  deleteDevices: vi.fn(),
  user: {
    id: "user-1", tenantId: "tenant-1", role: "BUSINESS_ADMIN",
    status: "ACTIVE", tenant: { status: "ACTIVE" },
    customRole: null as null | { tenantId: string; sessionHours: number },
  },
}));

vi.mock("@nexaflow/db", () => ({
  DevicePlatform: { WEB: "WEB" },
  prisma: {
    user: { findUnique: async ({ where }: { where: { id: string } }) => where.id === fixture.user.id ? fixture.user : where.id === "user-b" ? { ...fixture.user, id: "user-b", tenantId: "tenant-b" } : null },
    userDevice: { deleteMany: fixture.deleteDevices },
  },
}));
vi.mock("../lib/redis", () => ({
  getRedis: async () => ({
    get: async (key: string) => {
      if ((fixture.expires.get(key) ?? Infinity) <= Date.now()) { fixture.values.delete(key); fixture.expires.delete(key); }
      return fixture.values.get(key) ?? null;
    },
    set: async (key: string, value: string, options?: { NX?: boolean; XX?: boolean; EX?: number }) => {
      if ((fixture.expires.get(key) ?? Infinity) <= Date.now()) { fixture.values.delete(key); fixture.expires.delete(key); }
      if ((options?.NX && fixture.values.has(key)) || (options?.XX && !fixture.values.has(key))) return null;
      fixture.values.set(key, value); if (options?.EX) fixture.expires.set(key, Date.now() + options.EX * 1000); return "OK";
    },
    del: async (key: string) => Number(fixture.values.delete(key)),
    getDel: async (key: string) => {
      const value = fixture.values.get(key) ?? null;
      fixture.values.delete(key);
      return value;
    },
  }),
  getAuthContext: async (userId: string) => userId === fixture.user.id && fixture.revokedAt !== null
    ? { userStatus: fixture.user.status, role: fixture.user.role, tenantId: fixture.user.tenantId, tenantStatus: fixture.user.tenant.status, revokedAt: fixture.revokedAt }
    : null,
  setAuthContext: async () => {},
  isRefreshTokenActive: async (id: string) => fixture.refreshIds.has(id),
  revokeRefreshToken: async (id: string) => {
    fixture.refreshIds.delete(id);
    if (fixture.revokeGate?.id === id) { fixture.revokeGate.entered(); await fixture.revokeGate.wait; }
  },
}));
vi.mock("../lib/realtime", () => ({ disconnectPlatformSession: fixture.disconnected }));

const { default: router } = await import("./platform-session.routes");
const { authMiddleware, requireAuth } = await import("../middleware/auth");
const { authService } = await import("../services/auth.service");
const { ApiError, NEXADLY_ORIGINS, NEXTEDLY_ORIGINS, UserRole } = await import("@nexaflow/shared");
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  app.get("/private-direct", requireAuth, (_req, res) => res.sendStatus(204));
  app.use(authMiddleware);
  app.use("/session", router);
  app.get("/private", requireAuth, (_req, res) => res.sendStatus(204));
  app.get("/optional", (req: RequestWithAuth, res) => res.json({ userId: req.userId ?? null }));
  app.get("/injected", (req: RequestWithAuth, _res, next) => { req.userId = fixture.user.id; next(); }, requireAuth,
    (_req, res) => res.sendStatus(204));
  app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : 500).json({ message: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fixture not listening");
  base = "http://127.0.0.1:" + address.port;
});

beforeEach(() => {
  vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
  vi.stubEnv("API_URL", NEXTEDLY_ORIGINS.api);
  fixture.values.clear();
  fixture.expires.clear();
  vi.stubEnv("WEB_SESSION_IDLE_MINUTES", "10");
  fixture.refreshIds.clear();
  fixture.revokedAt = null;
  fixture.revokeGate = null;
  fixture.disconnected.mockReset();
  fixture.devices = [];
  fixture.deleteDevices.mockReset().mockImplementation(async ({ where }: { where: Omit<DeviceBinding, "id"> }) => {
    const count = fixture.devices.length;
    fixture.devices = fixture.devices.filter((device) => (
      device.userId !== where.userId || device.platform !== where.platform || device.platformSessionId !== where.platformSessionId
    ));
    return { count: count - fixture.devices.length };
  });
  fixture.user.tenant.status = "ACTIVE";
  fixture.user.role = "BUSINESS_ADMIN";
  fixture.user.customRole = null;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

function post(path: string, origin: string, headers: Record<string, string> = {}, body: object = {}) {
  return fetch(base + "/session/" + path, {
    method: "POST",
    headers: { "X-Forwarded-Host": new URL(process.env.API_URL!).hostname, Origin: origin, "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function activeTokens(refreshUserId = fixture.user.id) {
  const { jti, token: refreshToken } = authService.generateRefreshToken(refreshUserId);
  fixture.refreshIds.add(jti);
  const access = authService.generateAccessToken(fixture.user.id, UserRole.BUSINESS_ADMIN, fixture.user.tenantId);
  return { jti, refreshToken, Authorization: "Bearer " + access };
}

function getPrivate(path: string, token?: string) {
  return fetch(base + path, { headers: token ? { Authorization: `Bearer ${token}` } : undefined });
}

describe("bearer token purpose and revocation", () => {
  const role = "BUSINESS_ADMIN";
  const old = (claims: object) => jwt.sign(claims, process.env.JWT_SECRET!, { expiresIn: 900, algorithm: "HS256" });

  it("accepts valid existing tokens and refuses to substitute access and refresh tokens", async () => {
    const legacyAccess = old({ userId: fixture.user.id, role, tenantId: fixture.user.tenantId });
    const legacyRefresh = old({ userId: fixture.user.id, jti: "legacy-refresh-id" });
    const tokens = activeTokens();
    expect(authService.verifyAccessToken(tokens.Authorization.slice(7)).tokenUse).toBe("access");
    expect(authService.verifyRefreshToken(tokens.refreshToken).tokenUse).toBe("refresh");
    expect(authService.verifyRefreshToken(legacyRefresh).jti).toBe("legacy-refresh-id");
    expect(await getPrivate("/private", legacyAccess).then((response) => response.status)).toBe(204);
    for (const refresh of [legacyRefresh, tokens.refreshToken]) {
      expect(await getPrivate("/private", refresh).then((response) => response.status)).toBe(401);
      expect(await getPrivate("/private-direct", refresh).then((response) => response.status)).toBe(401);
      expect(await getPrivate("/optional", refresh).then((response) => response.json())).toEqual({ userId: null });
    }
    for (const access of [legacyAccess, tokens.Authorization.slice(7)]) {
      expect(() => authService.verifyRefreshToken(access)).toThrow(/Invalid refresh token/);
    }
  });

  it("rejects ambiguous signed claims, missing timestamps, and a different HMAC algorithm", () => {
    const ambiguous = old({ userId: fixture.user.id, role, jti: "refresh-id" });
    const wrongPurpose = old({ userId: fixture.user.id, role, tokenUse: "refresh" });
    const noTimestamp = jwt.sign({ userId: fixture.user.id, role }, process.env.JWT_SECRET!, { expiresIn: 900, noTimestamp: true });
    const wrongAlgorithm = jwt.sign({ userId: fixture.user.id, role }, process.env.JWT_SECRET!, { expiresIn: 900, algorithm: "HS384" });
    for (const access of [ambiguous, wrongPurpose, noTimestamp, wrongAlgorithm]) {
      expect(() => authService.verifyAccessToken(access)).toThrow(/Invalid access token/);
    }
    expect(() => authService.verifyRefreshToken(ambiguous)).toThrow(/Invalid refresh token/);
  });

  it("enforces the cached cutoff after optional auth and rejects an unverified request identity", async () => {
    const now = Math.floor(Date.now() / 1000);
    const previous = old({ userId: fixture.user.id, role, iat: now - 60 });
    const current = old({ userId: fixture.user.id, role, iat: now });
    fixture.revokedAt = (now - 30) * 1000;
    for (const path of ["/private", "/private-direct"]) {
      const rejected = await getPrivate(path, previous);
      expect(rejected.status).toBe(401);
      expect(await rejected.json()).toEqual({ message: "Session has been revoked." });
      expect(await getPrivate(path, current).then((response) => response.status)).toBe(204);
    }
    expect(await getPrivate("/injected").then((response) => response.status)).toBe(401);
  });
});

describe("split platform session", () => {
  it("establishes a host-only browser cookie and revokes cross-origin access on logout", async () => {
    const tokens = activeTokens();
    const signIn = await post("establish", NEXTEDLY_ORIGINS.login, { Authorization: tokens.Authorization }, { refreshToken: tokens.refreshToken });
    expect(signIn.status).toBe(200);
    const setCookie = signIn.headers.get("set-cookie")!;
    expect(setCookie).toContain("__Host-nextedly-session=");
    expect(setCookie).toContain("HttpOnly; Secure; SameSite=Strict");
    expect(setCookie).not.toContain("Domain=");
    expect(signIn.headers.get("cache-control")).toBe("no-store");
    const Cookie = setCookie.split(";")[0];
    const inbox = await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie });
    expect(inbox.status).toBe(200);
    const { data } = await inbox.json();
    expect(Object.keys(data)).toEqual(["accessToken"]);
    const access = authService.verifyAccessToken(data.accessToken);
    expect(access).toMatchObject({
      userId: fixture.user.id, role: UserRole.BUSINESS_ADMIN, tenantId: fixture.user.tenantId,
      platformSessionId: expect.any(String),
    });
    fixture.devices = [
      { id: "whatsapp-origin", userId: fixture.user.id, platform: "WEB", platformSessionId: access.platformSessionId! },
      { id: "same-token-new-session", userId: fixture.user.id, platform: "WEB", platformSessionId: "different-session" },
      { id: "native-device", userId: fixture.user.id, platform: "ANDROID", platformSessionId: null },
      { id: "other-user", userId: "other-user", platform: "WEB", platformSessionId: access.platformSessionId! },
    ];
    const privateResource = () => fetch(base + "/private", { headers: { Authorization: "Bearer " + data.accessToken } });
    expect((await privateResource()).status).toBe(204);
    expect((await post("logout", NEXTEDLY_ORIGINS.inbox, { Cookie })).status).toBe(200);
    expect(fixture.deleteDevices).toHaveBeenCalledWith({
      where: { userId: fixture.user.id, platform: "WEB", platformSessionId: access.platformSessionId },
    });
    expect(fixture.devices.map(({ id }) => id)).toEqual(["same-token-new-session", "native-device", "other-user"]);
    expect(fixture.refreshIds.has(tokens.jti)).toBe(false);
    expect(fixture.disconnected).toHaveBeenCalledTimes(1);
    expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie })).status).toBe(401);
    expect((await privateResource()).status).toBe(401);
  });

  it("a late A logout cannot delete B's replacement cookie, and A remains revoked", async () => {
    const first = activeTokens();
    const a = await post("establish", NEXTEDLY_ORIGINS.login, { Authorization: first.Authorization }, { refreshToken: first.refreshToken });
    const cookieA = a.headers.get("set-cookie")!.split(";")[0];
    const { data: accessA } = await a.json();
    let release!: () => void, entered!: () => void;
    const waiting = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { entered = resolve; });
    fixture.revokeGate = { id: first.jti, entered, wait: waiting };
    const pendingLogout = post("logout", NEXTEDLY_ORIGINS.inbox, { Cookie: cookieA });
    await started;
    const b = authService.generateRefreshToken("user-b"); fixture.refreshIds.add(b.jti);
    const bearerB = authService.generateAccessToken("user-b", UserRole.BUSINESS_ADMIN, "tenant-b");
    const signInB = await post("establish", NEXTEDLY_ORIGINS.login, { Authorization: "Bearer " + bearerB, Cookie: cookieA }, { refreshToken: b.token });
    const cookieB = signInB.headers.get("set-cookie")!.split(";")[0];
    release(); const endedA = await pendingLogout;
    expect(signInB.status).toBe(200); expect(endedA.status).toBe(200);
    expect(endedA.headers.get("set-cookie")).toBeNull();
    expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie: cookieB })).status).toBe(200);
    expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie: cookieA })).status).toBe(401);
    expect((await getPrivate("/private", accessA.accessToken)).status).toBe(401);
    expect(fixture.refreshIds.has(first.jti)).toBe(false); expect(fixture.refreshIds.has(b.jti)).toBe(true);
  });

  it("clears the replaced browser session's device binding at the next login", async () => {
    const first = activeTokens();
    const oldSession = await post("establish", NEXTEDLY_ORIGINS.login, { Authorization: first.Authorization }, { refreshToken: first.refreshToken });
    const Cookie = oldSession.headers.get("set-cookie")!.split(";")[0];
    const { data: oldAccess } = await oldSession.json();
    const { platformSessionId } = authService.verifyAccessToken(oldAccess.accessToken);
    fixture.devices = [{ id: "old-browser", userId: fixture.user.id, platform: "WEB", platformSessionId: platformSessionId! }];

    const next = activeTokens();
    const newSession = await post("establish", NEXTEDLY_ORIGINS.login, { Authorization: next.Authorization, Cookie }, { refreshToken: next.refreshToken });
    expect(newSession.status).toBe(200);
    expect(fixture.devices).toEqual([]);
    expect(fixture.refreshIds.has(first.jti)).toBe(false);
    expect(fixture.refreshIds.has(next.jti)).toBe(true);
  });

  it("refuses unrelated or public-only origins and an incorrect API host", async () => {
    expect((await post("access", "https://inbox.nextedly.com.attacker.example")).status).toBe(403);
    expect((await post("access", "https://custom.nextedly.com")).status).toBe(403);
    expect((await post("access", NEXTEDLY_ORIGINS.signup)).status).toBe(403);
    expect((await post("access", NEXTEDLY_ORIGINS.inbox, { "X-Forwarded-Host": "localhost" })).status).toBe(403);
    const tokens = activeTokens();
    expect((await post("establish", NEXTEDLY_ORIGINS.inbox, { Authorization: tokens.Authorization }, { refreshToken: tokens.refreshToken })).status).toBe(403);
  });

  it("refuses a refresh credential from another user and blocks suspended tenants", async () => {
    const wrong = activeTokens("other-user");
    expect((await post("establish", NEXTEDLY_ORIGINS.login, { Authorization: wrong.Authorization }, { refreshToken: wrong.refreshToken })).status).toBe(401);
    const tokens = activeTokens();
    const signIn = await post("establish", NEXTEDLY_ORIGINS.login, { Authorization: tokens.Authorization }, { refreshToken: tokens.refreshToken });
    const Cookie = signIn.headers.get("set-cookie")!.split(";")[0];
    fixture.user.tenant.status = "SUSPENDED";
    expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie })).status).toBe(401);
  });

  it("keeps standard bearer auth available when split hosting is disabled", async () => {
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "false");
    const { Authorization } = activeTokens();
    expect((await post("access", NEXTEDLY_ORIGINS.inbox)).status).toBe(403);
    expect((await fetch(base + "/private", { headers: { Authorization } })).status).toBe(204);
  });

  it("uses isolated Nexadly cookies and storage even when both families share Redis", async () => {
    const tokens = activeTokens();
    const establish = (origin: string) => post("establish", origin, { Authorization: tokens.Authorization }, { refreshToken: tokens.refreshToken });
    const legacy = await establish(NEXTEDLY_ORIGINS.login);
    const legacyCookie = legacy.headers.get("set-cookie")!.split(";")[0];
    const { data: legacyAccess } = await legacy.json();
    vi.stubEnv("API_URL", NEXADLY_ORIGINS.api);

    expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie: legacyCookie })).status).toBe(403);
    expect((await post("access", NEXADLY_ORIGINS.inbox, { "X-Forwarded-Host": new URL(NEXTEDLY_ORIGINS.api).hostname })).status).toBe(403);
    expect((await post("access", NEXADLY_ORIGINS.inbox, { Cookie: legacyCookie.replace("nextedly-session", "nexadly-session") })).status).toBe(401);
    expect((await fetch(base + "/private", { headers: { Authorization: "Bearer " + legacyAccess.accessToken } })).status).toBe(401);

    const nexadlyTokens = activeTokens();
    const signIn = await post("establish", NEXADLY_ORIGINS.login, { Authorization: nexadlyTokens.Authorization }, { refreshToken: nexadlyTokens.refreshToken });
    expect(signIn.status).toBe(200);
    const cookie = signIn.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^__Host-nexadly-session=/);
    expect(cookie).toContain("HttpOnly; Secure; SameSite=Strict");
    expect(cookie).not.toContain("Domain=");
    const Cookie = cookie.split(";")[0];
    expect((await post("access", NEXADLY_ORIGINS.inbox, { Cookie })).status).toBe(200);
    expect((await post("access", NEXADLY_ORIGINS.partner, { Cookie })).status).toBe(200);
    expect((await post("access", NEXADLY_ORIGINS.partner + ".attacker.example", { Cookie })).status).toBe(403);
    expect((await post("establish", NEXADLY_ORIGINS.partner, { Authorization: nexadlyTokens.Authorization }, { refreshToken: nexadlyTokens.refreshToken })).status).toBe(403);
    expect((await post("logout", NEXADLY_ORIGINS.whatsapp, { Cookie })).status).toBe(200);
    expect((await post("access", NEXADLY_ORIGINS.inbox, { Cookie })).status).toBe(401);

    vi.stubEnv("API_URL", NEXTEDLY_ORIGINS.api);
    expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie: legacyCookie })).status).toBe(200);
    expect((await post("access", NEXADLY_ORIGINS.partner, { Cookie: legacyCookie })).status).toBe(403);
  });
});


describe("role session duration on split browsers", () => {
  it("expires an Agent cookie at the original sign-in deadline", async () => {
    fixture.user.role = "AGENT";
    fixture.user.customRole = { tenantId: fixture.user.tenantId, sessionHours: 1 };
    const started = Date.now() - 50 * 60_000;
    const refresh = authService.generateRefreshToken(fixture.user.id, started);
    fixture.refreshIds.add(refresh.jti);
    const Authorization = "Bearer " + authService.generateAccessToken(fixture.user.id, UserRole.AGENT, fixture.user.tenantId);
    const established = await post("establish", NEXTEDLY_ORIGINS.login, { Authorization }, { refreshToken: refresh.token });
    expect(established.status).toBe(200);
    expect(established.headers.get("set-cookie")).toMatch(/Max-Age=59[0-9]|Max-Age=600/);
    const Cookie = established.headers.get("set-cookie")!.split(";")[0];
    expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie })).status).toBe(200);
    const clock = vi.spyOn(Date, "now").mockReturnValue(started + 61 * 60_000);
    try { expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie })).status).toBe(401); }
    finally { clock.mockRestore(); }
  });
  it("fails closed for legacy capped sessions but preserves uncapped legacy sessions", async () => {
    const tokens = activeTokens();
    const signIn = await post("establish", NEXTEDLY_ORIGINS.login, { Authorization: tokens.Authorization }, { refreshToken: tokens.refreshToken });
    const Cookie = signIn.headers.get("set-cookie")!.split(";")[0];
    for (const [key, value] of fixture.values) {
      const session = JSON.parse(value); delete session.sessionStartedAt; fixture.values.set(key, JSON.stringify(session));
    }
    expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie })).status).toBe(200);
    fixture.user.role = "TEAM_LEAD";
    fixture.user.customRole = { tenantId: fixture.user.tenantId, sessionHours: 1 };
    expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie })).status).toBe(401);
  });
  it("refuses establishing from an already over-age refresh credential", async () => {
    fixture.user.role = "AGENT";
    fixture.user.customRole = { tenantId: fixture.user.tenantId, sessionHours: 1 };
    const refresh = authService.generateRefreshToken(fixture.user.id, Date.now() - 2 * 60 * 60_000);
    fixture.refreshIds.add(refresh.jti);
    const Authorization = "Bearer " + authService.generateAccessToken(fixture.user.id, UserRole.AGENT, fixture.user.tenantId);
    expect((await post("establish", NEXTEDLY_ORIGINS.login, { Authorization }, { refreshToken: refresh.token })).status).toBe(401);
    expect(fixture.values.size).toBe(0);
  });
});


describe("browser inactivity boundary", () => {
  async function browser() {
    const tokens = activeTokens();
    const response = await post("establish", NEXTEDLY_ORIGINS.login, { Authorization: tokens.Authorization }, { refreshToken: tokens.refreshToken });
    expect(response.status).toBe(200);
    const access = (await response.json()).data.accessToken as string;
    const id = authService.verifyAccessToken(access).platformSessionId!;
    return { ...tokens, access, id, Cookie: response.headers.get("set-cookie")!.split(";")[0], key: `auth:nextedly-session:${id}` };
  }
  function status(Cookie: string, origin = NEXTEDLY_ORIGINS.inbox) {
    return fetch(base + "/session/activity", { headers: { Cookie, Origin: origin, "X-Forwarded-Host": new URL(process.env.API_URL!).hostname } });
  }
  it("expires at ten idle minutes despite access renewal, polling and a still-fresh JWT; native bearer stays valid", async () => {
    let now = Date.now(); const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const session = await browser(); const start = fixture.values.get(session.key + ":activity");
      for (let i = 0; i < 9; i++) {
        now += 60_000;
        expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie: session.Cookie })).status).toBe(200);
        expect((await status(session.Cookie)).status).toBe(200);
        expect(fixture.values.get(session.key + ":activity")).toBe(start);
      }
      now += 60_000;
      expect((await status(session.Cookie)).status).toBe(401);
      expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie: session.Cookie })).status).toBe(401);
      expect((await getPrivate("/private", session.access)).status).toBe(401);
      expect((await getPrivate("/private", session.Authorization.slice(7))).status).toBe(204);
      expect((await post("activity", NEXTEDLY_ORIGINS.inbox, { Cookie: session.Cookie, Authorization: "Bearer " + session.access })).status).toBe(401);
    } finally { clock.mockRestore(); }
  });
  it("renews only explicit authenticated activity and cannot revive an expired lease", async () => {
    let now = Date.now(); const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const session = await browser(); now += 9 * 60_000;
      const touched = await post("activity", NEXTEDLY_ORIGINS.inbox, { Cookie: session.Cookie, Authorization: "Bearer " + session.access });
      expect(touched.status).toBe(200);
      expect((await touched.json()).data).toMatchObject({ sessionId: session.id, idleTimeoutMs: 600_000, lastActivityAt: now });
      now += 2 * 60_000;
      expect((await status(session.Cookie)).status).toBe(200);
      now += 8 * 60_000;
      const fresh = authService.generateAccessToken(fixture.user.id, UserRole.BUSINESS_ADMIN, fixture.user.tenantId, session.id);
      expect((await post("activity", NEXTEDLY_ORIGINS.inbox, { Cookie: session.Cookie, Authorization: "Bearer " + fresh })).status).toBe(401);
      expect((await status(session.Cookie)).status).toBe(401);
    } finally { clock.mockRestore(); }
  });
  it("rejects native, cross-account, suspended-tenant and untrusted-origin activity", async () => {
    const session = await browser(); const start = fixture.values.get(session.key + ":activity");
    expect((await post("activity", NEXTEDLY_ORIGINS.inbox, { Cookie: session.Cookie, Authorization: session.Authorization })).status).toBe(401);
    const other = authService.generateAccessToken("user-b", UserRole.BUSINESS_ADMIN, "tenant-b");
    expect((await post("activity", NEXTEDLY_ORIGINS.inbox, { Cookie: session.Cookie, Authorization: "Bearer " + other })).status).toBe(401);
    expect((await post("activity", "https://evil.example", { Cookie: session.Cookie, Authorization: "Bearer " + session.access })).status).toBe(403);
    fixture.user.tenant.status = "SUSPENDED";
    expect((await status(session.Cookie)).status).toBe(401);
    expect(fixture.values.get(session.key + ":activity")).toBe(start);
  });
  it("allows a validated support actor to renew only its owner cookie without extending the impersonation token", async () => {
    const session = await browser();
    const actor = authService.generateImpersonationToken({ actorUserId: fixture.user.id, actorRole: UserRole.SUPER_ADMIN,
      targetUserId: "user-b", targetRole: UserRole.BUSINESS_ADMIN, targetTenantId: "tenant-b", platformSessionId: session.id });
    const before = authService.verifyAccessToken(actor);
    expect((await post("activity", NEXTEDLY_ORIGINS.inbox, { Cookie: session.Cookie, Authorization: "Bearer " + actor })).status).toBe(200);
    expect(authService.verifyAccessToken(actor).exp).toBe(before.exp);
    const wrong = authService.generateImpersonationToken({ actorUserId: "user-b", actorRole: UserRole.SUPER_ADMIN,
      targetUserId: fixture.user.id, targetRole: UserRole.BUSINESS_ADMIN, targetTenantId: fixture.user.tenantId, platformSessionId: session.id });
    expect((await post("activity", NEXTEDLY_ORIGINS.inbox, { Cookie: session.Cookie, Authorization: "Bearer " + wrong })).status).toBe(401);
  });
  it("gives pre-release cookies one bounded migration grace, never a new grace after expiry", async () => {
    let now = Date.now(); const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      const session = await browser();
      const original = JSON.parse(fixture.values.get(session.key)!); delete original.idleTracked;
      fixture.values.set(session.key, JSON.stringify(original)); fixture.values.delete(session.key + ":activity");
      expect((await status(session.Cookie)).status).toBe(200);
      expect(fixture.values.get(session.key + ":idle-start")).toBe(String(now));
      now += 600_000;
      expect((await status(session.Cookie)).status).toBe(401);
      now += 60_000;
      expect((await status(session.Cookie)).status).toBe(401);
    } finally { clock.mockRestore(); }
  });
  it("late idle logout cannot revoke a replacement cookie and expired logout still revokes its captured refresh", async () => {
    const old = await browser(); const replacement = await browser();
    expect((await post("logout", NEXTEDLY_ORIGINS.inbox, { Cookie: replacement.Cookie }, { sessionId: old.id })).status).toBe(200);
    expect((await status(replacement.Cookie)).status).toBe(200);
    fixture.values.delete(old.key + ":activity");
    expect((await post("logout", NEXTEDLY_ORIGINS.inbox, { Cookie: old.Cookie }, { sessionId: old.id })).status).toBe(200);
    expect(fixture.refreshIds.has(old.jti)).toBe(false);
    expect(fixture.values.has(old.key)).toBe(false);
    expect(fixture.refreshIds.has(replacement.jti)).toBe(true);
  });
});
