import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET ??= "local-platform-test-secret-for-signing-jwt";

type DeviceBinding = { id: string; userId: string; platform: string; platformSessionId: string | null };

const fixture = vi.hoisted(() => ({
  values: new Map<string, string>(),
  refreshIds: new Set<string>(),
  disconnected: vi.fn(),
  devices: [] as DeviceBinding[],
  deleteDevices: vi.fn(),
  user: {
    id: "user-1", tenantId: "tenant-1", role: "BUSINESS_ADMIN",
    status: "ACTIVE", tenant: { status: "ACTIVE" },
  },
}));

vi.mock("@nexaflow/db", () => ({
  DevicePlatform: { WEB: "WEB" },
  prisma: {
    user: { findUnique: async ({ where }: { where: { id: string } }) => where.id === fixture.user.id ? fixture.user : null },
    userDevice: { deleteMany: fixture.deleteDevices },
  },
}));
vi.mock("../lib/redis", () => ({
  getRedis: async () => ({
    get: async (key: string) => fixture.values.get(key) ?? null,
    set: async (key: string, value: string) => fixture.values.set(key, value),
    getDel: async (key: string) => {
      const value = fixture.values.get(key) ?? null;
      fixture.values.delete(key);
      return value;
    },
  }),
  getAuthContext: async () => null,
  setAuthContext: async () => {},
  isRefreshTokenActive: async (id: string) => fixture.refreshIds.has(id),
  revokeRefreshToken: async (id: string) => fixture.refreshIds.delete(id),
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
  app.use(authMiddleware);
  app.use("/session", router);
  app.get("/private", requireAuth, (_req, res) => res.sendStatus(204));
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
  fixture.refreshIds.clear();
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
    expect((await post("logout", NEXADLY_ORIGINS.whatsapp, { Cookie })).status).toBe(200);
    expect((await post("access", NEXADLY_ORIGINS.inbox, { Cookie })).status).toBe(401);

    vi.stubEnv("API_URL", NEXTEDLY_ORIGINS.api);
    expect((await post("access", NEXTEDLY_ORIGINS.inbox, { Cookie: legacyCookie })).status).toBe(200);
  });
});
