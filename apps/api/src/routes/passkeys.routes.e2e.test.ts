import { createHash, randomBytes } from "node:crypto";
import type { Server } from "node:http";
import express, { type NextFunction, type Request, type Response } from "express";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => {
  const makeUser = (id: string, tenantId: string) => ({
    id, tenantId, name: "Test account", email: "owner@example.test", password: "hash",
    role: "BUSINESS_ADMIN", status: "ACTIVE", twoFactorEnabled: false, twoFactorMethod: "TOTP", twoFactorSecret: null,
    tenant: { status: "ACTIVE", type: "DIRECT", domain: null, parentTenantId: null },
  });
  type Key = {
    id: string; userId: string; tenantId: string; rpId: string; credentialId: string; name: string;
    publicKey: Buffer; counter: bigint; transports: string[]; createdAt: Date; lastUsedAt: Date | null;
  };
  return {
    a: makeUser("fixture-user-a", "tenant-a"), b: makeUser("fixture-user-b", "tenant-b"),
    keys: new Map<string, Key>(), redis: new Map<string, string>(),
    audit: vi.fn(), issue: vi.fn(async () => ({ accessToken: "access", refreshToken: "refresh", expiresIn: 900 })),
    loginEvent: vi.fn(async () => {}), securityAlert: vi.fn(async () => {}), sendOtp: vi.fn(async () => true),
    verifyFactor: vi.fn(async (_id, code) => code === "123456"),
  };
});

vi.mock("../lib/redis", () => ({
  getRedis: async () => ({
    set: async (key: string, data: string) => state.redis.set(key, data),
    get: async (key: string) => state.redis.get(key) ?? null,
    getDel: async (key: string) => {
      const value = state.redis.get(key) ?? null;
      state.redis.delete(key);
      return value;
    },
    multi: () => ({ incr: () => {}, expire: () => {}, exec: async () => [1, 1] }),
  }),
}));
vi.mock("../middleware/redisRateLimit", () => ({
  redisRateLimit: () => (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request & { userId?: string; tenantId?: string; userRole?: string; impersonating?: boolean }, res: Response, next: NextFunction) => {
    const token = req.get("Authorization");
    const user = token === "Bearer owner-b" ? state.b :
      ["Bearer owner-a", "Bearer other-a", "Bearer impersonating-a"].includes(token ?? "") ? state.a : null;
    if (!user) return res.sendStatus(401);
    req.userId = user.id;
    req.tenantId = user.tenantId;
    req.userRole = user.role;
    req.impersonating = token === "Bearer impersonating-a";
    next();
  },
}));
vi.mock("../services/auth.service", () => ({
  authService: { comparePassword: async (password: string) => password === "current-password" },
}));
vi.mock("../services/audit.service", () => ({ extractRequestMeta: () => ({}), logAudit: state.audit }));
vi.mock("../services/googleLogin.service", () => ({ issueTokensForUser: state.issue }));
vi.mock("../services/twoFactor.service", () => ({ verifyUserToken: state.verifyFactor, maybeSendLoginOtp: state.sendOtp }));
vi.mock("../services/whatsappNotification.service", () => ({ notifyLogin: vi.fn(async () => {}) }));
vi.mock("../services/signInSecurity.service", () => ({ recordLoginEvent: state.loginEvent }));
vi.mock("../services/securityNotifications.service", () => ({ sendSecurityAlert: state.securityAlert }));

vi.mock("@nexaflow/db", () => {
  type Key = typeof state.keys extends Map<string, infer T> ? T : never;
  const owner = (id: string) => [state.a, state.b].find((candidate) => candidate.id === id);
  const rows = (where: Partial<Key>) => [...state.keys.values()].filter((key) =>
    Object.entries(where).every(([field, value]) => key[field as keyof Key] === value));
  const safe = ({ id, name, createdAt, lastUsedAt }: Key) => ({ id, name, createdAt, lastUsedAt });
  const prisma = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => owner(where.id),
      update: async () => {},
    },
    userPasskey: {
      findMany: async ({ where, select }: { where: Partial<Key>; select: { id?: true } }) =>
        rows(where).map((key) => select.id ? safe(key) : { credentialId: key.credentialId, transports: key.transports }),
      findUnique: async ({ where }: { where: { rpId_credentialId: Partial<Key> } }) => {
        const key = rows(where.rpId_credentialId)[0];
        return key && { ...key, user: owner(key.userId) };
      },
      findFirst: async ({ where }: { where: Partial<Key> }) => {
        const key = rows(where)[0];
        return key && { user: owner(key.userId) };
      },
      count: async ({ where }: { where: Partial<Key> }) => rows(where).length,
      create: async ({ data }: { data: Omit<Key, "id" | "createdAt" | "lastUsedAt"> }) => {
        const key = { id: "c123456789012345678901234", createdAt: new Date(), lastUsedAt: null, ...data };
        state.keys.set(key.id, key);
        return safe(key);
      },
      updateMany: async ({ where, data }: { where: Partial<Key>; data: Partial<Key> }) => {
        const matches = rows(where);
        for (const key of matches) Object.assign(key, data);
        return { count: matches.length };
      },
      deleteMany: async ({ where }: { where: Partial<Key> }) => {
        const matches = rows(where);
        for (const key of matches) state.keys.delete(key.id);
        return { count: matches.length };
      },
    },
    auditLog: { create: state.audit },
    $transaction: async (run: (db: unknown) => unknown) => run(prisma),
  };
  return { prisma };
});

const { default: router } = await import("./passkeys.routes");
const { ApiError } = await import("@nexaflow/shared");
const chromiumPath = process.env.PASSKEY_CHROMIUM_EXECUTABLE;
let server: Server;
let origin: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.get("/", (_req, res) => res.type("html").send("<!doctype html><title>Passkey fixture</title>"));
  app.use(router);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(err instanceof ApiError ? err.statusCode : 400).json({
      code: err instanceof ApiError ? err.code : "BAD_REQUEST", message: err.message,
    });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fixture did not start.");
  origin = `http://localhost:${address.port}`;
});

beforeEach(() => {
  vi.stubEnv("PASSKEYS_ENABLED", "true");
  vi.stubEnv("WEB_URL", origin);
  vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "false");
  state.keys.clear();
  state.redis.clear();
  state.issue.mockClear();
  state.audit.mockClear();
  state.loginEvent.mockClear();
  state.securityAlert.mockClear();
  state.sendOtp.mockClear();
  state.a.twoFactorEnabled = false;
  state.a.twoFactorMethod = "TOTP";
  state.a.tenant.type = "DIRECT";
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
});

function post(path: string, body: object, session?: string, caller = origin, method = "POST") {
  return fetch(origin + path, {
    method,
    headers: { "Content-Type": "application/json", Origin: caller, ...(session ? { Authorization: `Bearer ${session}` } : {}) },
    body: JSON.stringify(body),
  });
}

const nameAndPassword = { name: "Office key", password: "current-password" };
const verifier = () => randomBytes(32).toString("base64url");
const browserProof = (value: string) => createHash("sha256").update(value).digest("base64url");

describe("Passkey controls", () => {
  it("defaults off, checks exact deployment origins, and refuses requests from other sites", async () => {
    vi.stubEnv("PASSKEYS_ENABLED", "false");
    const disabled = await fetch(origin + "/availability");
    expect(await disabled.json()).toMatchObject({ data: { enabled: false } });
    expect((await post("/login/options", {})).status).toBe(403);
    vi.stubEnv("PASSKEYS_ENABLED", "true");
    vi.stubEnv("WEB_URL", "https://127.0.0.1");
    expect(await (await fetch(origin + "/availability")).json()).toMatchObject({ data: { enabled: false } });
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
    vi.stubEnv("API_URL", "https://api.nexadly.com");
    const login = await post("/login/options", { browserChallenge: browserProof(verifier()) }, undefined, "https://login.nexadly.com");
    expect(login.status).toBe(200);
    expect((await login.json()).data.options.rpId).toBe("nexadly.com");
    expect((await post("/login/options", {}, undefined, "https://whatsapp.nexadly.com")).status).toBe(403);
    expect((await post("/manage", {}, "owner-a", "https://login.nexadly.com")).status).toBe(403);
    expect((await post("/manage", {}, "owner-a", "https://whatsapp.nexadly.com")).status).toBe(200);
    const registration = await post("/register/options", nameAndPassword, "owner-a", "https://whatsapp.nexadly.com");
    expect(registration.status).toBe(200);
    expect((await registration.json()).data.options.rp.id).toBe("nexadly.com");
  });

  it("rejects impersonation, partner tenants, incorrect passwords, and missing enabled 2FA", async () => {
    expect((await post("/register/options", nameAndPassword, "impersonating-a")).status).toBe(403);
    state.a.tenant.type = "BUSINESS";
    expect((await post("/manage", {}, "owner-a")).status).toBe(403);
    state.a.tenant.type = "DIRECT";
    expect((await post("/register/options", { ...nameAndPassword, password: "wrong" }, "owner-a")).status).toBe(401);
    state.a.twoFactorEnabled = true;
    const missing = await post("/register/options", nameAndPassword, "owner-a");
    expect(await missing.json()).toMatchObject({ code: "TWO_FACTOR_REQUIRED" });
    expect((await post("/register/options", { ...nameAndPassword, code: "123456" }, "owner-a")).status).toBe(200);
  });

  it.skipIf(!chromiumPath)("verifies actual Chromium WebAuthn, challenge binding, 2FA, and revocation", async () => {
    const { chromium } = await import("playwright");
    const browser = await chromium.launch({ executablePath: chromiumPath, headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(origin);
      const devtools = await page.context().newCDPSession(page);
      await devtools.send("WebAuthn.enable");
      await devtools.send("WebAuthn.addVirtualAuthenticator", { options: {
        protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true,
        isUserVerified: true, automaticPresenceSimulation: true,
      } });

      const registrationOptions = await post("/register/options", nameAndPassword, "owner-a");
      expect(registrationOptions.status).toBe(200);
      const registration = (await registrationOptions.json()).data;
      const attestation = await page.evaluate(async (options) => {
        const key = await navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options) });
        return (key as PublicKeyCredential).toJSON();
      }, registration.options);
      const enrollment = { ceremonyId: registration.ceremonyId, credential: attestation };
      expect((await post("/register/verify", enrollment, "other-a")).status).toBe(400);
      expect((await post("/register/verify", enrollment, "owner-b")).status).toBe(400);
      const created = await post("/register/verify", enrollment, "owner-a");
      expect(created.status).toBe(201);
      const saved = (await created.json()).data;
      expect(Object.keys(saved).sort()).toEqual(["createdAt", "id", "lastUsedAt", "name"]);
      expect((await post("/register/verify", enrollment, "owner-a")).status).toBe(400);
      expect((await (await post("/manage", {}, "owner-b")).json()).data.keys).toEqual([]);
      expect(state.securityAlert).toHaveBeenCalledWith(state.a.id, "passkey_added");
      const rename = { name: "My office key" };
      expect((await post(`/${saved.id}`, rename, "owner-b", origin, "PATCH")).status).toBe(404);
      expect((await post(`/${saved.id}`, rename, "owner-a", origin, "PATCH")).status).toBe(200);
      expect((await (await post("/manage", {}, "owner-a")).json()).data.keys[0].name).toBe(rename.name);

      const assertion = async () => {
        const secret = verifier();
        const requested = await post("/login/options", { browserChallenge: browserProof(secret) });
        expect(requested.status).toBe(200);
        const options = (await requested.json()).data;
        const credential = await page.evaluate(async (request) => {
          const key = await navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(request) });
          return (key as PublicKeyCredential).toJSON();
        }, options.options);
        return { ceremonyId: options.ceremonyId, credential, verifier: secret };
      };

      const first = await assertion();
      expect((await post("/login/verify", { ...first, verifier: verifier() })).status).toBe(401);
      const signedIn = await post("/login/verify", first);
      expect(signedIn.status).toBe(200);
      expect((await signedIn.json()).data.tokens.accessToken).toBe("access");
      expect((await post("/login/verify", first)).status).toBe(401);

      state.a.tenantId = state.b.tenantId;
      expect((await post("/login/verify", await assertion())).status).toBe(401);
      state.a.tenantId = "tenant-a";
      state.a.twoFactorEnabled = true;
      const second = await assertion();
      const factor = (await (await post("/login/verify", second)).json()).data;
      expect(factor).toMatchObject({ method: "TOTP", pendingToken: expect.any(String) });
      expect(state.issue).toHaveBeenCalledTimes(1);
      expect(state.loginEvent).toHaveBeenCalledTimes(1);
      const factorRequest = { verifier: second.verifier, pendingToken: factor.pendingToken };
      expect((await post("/login/2fa", { ...factorRequest, code: "wrong" })).status).toBe(401);
      expect((await post("/login/2fa", { ...factorRequest, code: "123456" })).status).toBe(200);
      expect((await post("/login/2fa", { ...factorRequest, code: "123456" })).status).toBe(401);
      expect(state.issue).toHaveBeenCalledTimes(2);
      expect(state.loginEvent).toHaveBeenCalledTimes(2);

      state.a.twoFactorMethod = "EMAIL";
      const emailAssertion = await assertion();
      const emailSignIn = await post("/login/verify", emailAssertion);
      expect(emailSignIn.status).toBe(200);
      const { data: emailFactor } = await emailSignIn.json();
      expect(emailFactor).toMatchObject({ method: "EMAIL", pendingToken: expect.any(String) });
      expect(state.sendOtp).toHaveBeenCalledWith(state.a.id);
      expect(state.issue).toHaveBeenCalledTimes(2);
      const emailFactorRequest = { verifier: emailAssertion.verifier, pendingToken: emailFactor.pendingToken };
      expect((await post("/login/2fa-resend", emailFactorRequest)).status).toBe(200);
      expect(state.sendOtp).toHaveBeenCalledTimes(2);
      expect((await post("/login/2fa", { ...emailFactorRequest, code: "123456" })).status).toBe(200);
      expect(state.issue).toHaveBeenCalledTimes(3);

      const removal = { id: saved.id, password: nameAndPassword.password, code: "123456" };
      expect((await post("/revoke", removal, "owner-b")).status).toBe(404);
      expect((await post("/revoke", removal, "owner-a")).status).toBe(200);
      expect(state.securityAlert).toHaveBeenCalledWith(state.a.id, "passkey_removed");
      expect((await post("/login/verify", await assertion())).status).toBe(401);
      expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ userId: state.a.id, tenantId: state.a.tenantId, action: "DELETE" }),
      }));
    } finally {
      await browser.close();
    }
  }, 30_000);
});
