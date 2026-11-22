import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import { sendEmail } from "../services/email.service";

// T-070: E2E test for the auth flow — signup → verify-email → login →
// refresh → logout — driven through a real Express app + real HTTP
// requests (not hand-mocked req/res), so route wiring, Zod validation,
// and the real error-handling middleware are all exercised. JWT signing
// (auth.service.ts) and bcrypt hashing run for real — only the DB
// (in-memory fake store, mirroring engine.test.ts's established pattern
// for multi-model flows), Redis, and outbound email are mocked.
//
// process.env.JWT_SECRET must be set BEFORE auth.service.ts's module-level
// `export const authService = new AuthService()` runs, so every import of
// modules-under-test is deferred (dynamic `await import`) until after the
// env is prepared in beforeAll.

process.env.JWT_SECRET = "test-jwt-secret-at-least-32-characters-long";

// This file is legitimately slow: every signup/login runs REAL bcrypt at the
// app's production cost factor (12) over a real HTTP round-trip — that
// realism is the point of the test. A full pass sits around 3.5s locally,
// which leaves no headroom under vitest's 5s default: any competing CPU load
// (a parallel build, a busy CI runner) tips it into a spurious timeout.
// Raise the budget for this file only, so slowness never masquerades as a
// regression. A real hang still fails, just later.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

// ---------------------------------------------------------------------------
// In-memory fake Prisma store
// ---------------------------------------------------------------------------

interface FakeUser {
  id: string;
  email: string;
  password: string;
  authSessionVersion: number;
  name: string;
  role: string;
  partnerRole?: string;
  status: string;
  tenantId: string | null;
  emailVerified: Date | null;
  twoFactorEnabled: boolean;
  lastLoginAt: Date | null;
}
interface FakeTenant {
  id: string;
  name: string;
  type: string;
  status: string;
}
interface FakeEmailVerificationToken {
  id: string;
  userId: string;
  tenantId: string | null;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
}

let userSeq = 0;
let tenantSeq = 0;
let tokenSeq = 0;

const users = new Map<string, FakeUser>();
const tenants = new Map<string, FakeTenant>();
const verificationTokens = new Map<string, FakeEmailVerificationToken>();
const resetTokens = new Map<string, FakeEmailVerificationToken>();
interface FakeAuditRow {
  tenantId: string | null;
  userId: string;
  action: string;
  resource: string;
  resourceId: string | null;
  newValues: string | null;
}

const auditLogRows: FakeAuditRow[] = [];

function resetFakeStore() {
  users.clear();
  tenants.clear();
  verificationTokens.clear();
  resetTokens.clear();
  auditLogRows.length = 0;
  trustedDevices.length = 0;
  loginEvents.length = 0;
  userSeq = 0;
  tenantSeq = 0;
  tokenSeq = 0;
}

const userModel = {
  findFirst: vi.fn(async ({ where }: { where: { email: string; tenant?: { id?: string } } }) => {
    return [...users.values()].find((u) => u.email === where.email && (!where.tenant || where.tenant.id === u.tenantId)) ?? null;
  }),
  findUnique: vi.fn(async ({ where }: { where: { id: string; tenantId?: string | null } }) => {
    const row = users.get(where.id);
    return row && (where.tenantId === undefined || row.tenantId === where.tenantId)
      ? { ...row, tenant: row.tenantId ? tenants.get(row.tenantId) : null } : null;
  }),
  create: vi.fn(async ({ data }: { data: Partial<FakeUser> }) => {
    const id = `user_${++userSeq}`;
    const row: FakeUser = {
      id,
      email: data.email!,
      password: data.password!,
      authSessionVersion: 0,
      name: data.name!,
      role: data.role!,
      partnerRole: data.partnerRole,
      status: data.status!,
      tenantId: data.tenantId ?? null,
      emailVerified: data.emailVerified ?? null,
      twoFactorEnabled: false,
      lastLoginAt: null,
    };
    users.set(id, row);
    return row;
  }),
  update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<FakeUser> }) => {
    const row = users.get(where.id);
    if (!row) throw new Error("user not found");
    Object.assign(row, data);
    return row;
  }),
  updateMany: vi.fn(async ({ where, data }: {
    where: { id: string; tenantId: string | null; status: string; authSessionVersion?: number };
    data: Partial<Omit<FakeUser, "authSessionVersion">> & { authSessionVersion?: { increment: number } };
  }) => {
    const row = users.get(where.id);
    if (!row || row.tenantId !== where.tenantId || row.status !== where.status ||
      (where.authSessionVersion !== undefined && row.authSessionVersion !== where.authSessionVersion)) return { count: 0 };
    const { authSessionVersion, ...updates } = data;
    Object.assign(row, Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined)));
    row.authSessionVersion += authSessionVersion?.increment ?? 0;
    return { count: 1 };
  }),
};

const tenantModel = {
  create: vi.fn(async ({ data }: { data: Partial<FakeTenant> }) => {
    const id = `tenant_${++tenantSeq}`;
    const row: FakeTenant = {
      id,
      name: data.name!,
      type: data.type!,
      status: data.status!,
    };
    tenants.set(id, row);
    return row;
  }),
};

const freePlan = {
  id: "free-plan",
  name: "STARTER",
  displayName: "Free Forever",
  priceInPaisa: 0,
  billingCycle: "monthly",
  messageQuota: 100,
  contactLimit: 100,
  agentLimit: 1,
  aiCreditsPerMonth: 0,
  campaignLimit: 1,
};

const planModel = {
  findFirst: vi.fn(async (): Promise<typeof freePlan | null> => freePlan),
};

const subscriptionModel = {
  create: vi.fn(async () => ({ id: "initial-subscription" })),
};

const emailVerificationTokenModel = {
  create: vi.fn(
    async ({ data }: { data: Partial<FakeEmailVerificationToken> }) => {
      const id = `evt_${++tokenSeq}`;
      const row: FakeEmailVerificationToken = {
        id,
        userId: data.userId!,
        tenantId: data.tenantId ?? null,
        tokenHash: data.tokenHash!,
        expiresAt: data.expiresAt!,
        usedAt: null,
      };
      verificationTokens.set(id, row);
      return row;
    },
  ),
  findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => {
    return [...verificationTokens.values()].find((t) => t.tokenHash === where.tokenHash) ?? null;
  }),
  updateMany: vi.fn(async ({ where, data }: { where: { id: string; expiresAt: { gt: Date } }; data: Partial<FakeEmailVerificationToken> }) => {
    const row = verificationTokens.get(where.id);
    if (!row || row.usedAt || row.expiresAt <= where.expiresAt.gt) return { count: 0 };
    Object.assign(row, data);
    return { count: 1 };
  }),
};

const auditLogModel = {
  create: vi.fn(async ({ data }: { data: FakeAuditRow }) => {
    auditLogRows.push(data);
    return data;
  }),
  findFirst: vi.fn(async ({ where }: { where: Omit<FakeAuditRow, "newValues"> }) => {
    return auditLogRows.findLast((row) =>
      row.tenantId === where.tenantId && row.userId === where.userId && row.action === where.action &&
      row.resource === where.resource && row.resourceId === where.resourceId,
    ) ?? null;
  }),
};

const passwordResetTokenModel = {
  create: vi.fn(async ({ data }: { data: Omit<FakeEmailVerificationToken, "id" | "usedAt"> & { usedAt?: Date } }) => {
    const row = { ...data, id: `reset_${++tokenSeq}`, usedAt: data.usedAt ?? null };
    resetTokens.set(row.id, row);
    return row;
  }),
  findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => {
    const row = [...resetTokens.values()].find((token) => token.tokenHash === where.tokenHash);
    return row ? { ...row } : null;
  }),
  updateMany: vi.fn(async ({ where, data }: {
    where: { id: string; userId: string; tenantId: string | null; expiresAt: { gt: Date } };
    data: { usedAt: Date };
  }) => {
    const row = resetTokens.get(where.id);
    if (!row || row.userId !== where.userId || row.tenantId !== where.tenantId ||
      row.usedAt || row.expiresAt <= where.expiresAt.gt) return { count: 0 };
    Object.assign(row, data);
    return { count: 1 };
  }),
};

// Trusted devices + sign-in events (ADR-079), in memory.
interface FakeDevice { id: string; userId: string; tokenHash: string; label: string; createdAt: Date; expiresAt: Date; lastUsedAt: Date | null }
const trustedDevices: FakeDevice[] = [];
const loginEvents: Array<{ userId: string; ok: boolean; method: string; reason: string | null }> = [];
const matchDevice = (d: FakeDevice, where: Record<string, any>) =>
  (where.userId === undefined || d.userId === where.userId) &&
  (where.tokenHash === undefined || d.tokenHash === where.tokenHash) &&
  (where.id === undefined || (typeof where.id === "string" ? d.id === where.id : where.id.in.includes(d.id))) &&
  (where.expiresAt?.gt === undefined || d.expiresAt > where.expiresAt.gt) &&
  (where.expiresAt?.lte === undefined || d.expiresAt <= where.expiresAt.lte);
const trustedDeviceModel = {
  create: vi.fn(async ({ data }: { data: Omit<FakeDevice, "id" | "createdAt" | "lastUsedAt"> }) => {
    const row = { id: `dev_${trustedDevices.length + 1}`, createdAt: new Date(), lastUsedAt: null, ...data };
    trustedDevices.push(row);
    return row;
  }),
  findMany: vi.fn(async ({ where }: { where: Record<string, any> }) => trustedDevices.filter((d) => matchDevice(d, where))),
  updateMany: vi.fn(async ({ where, data }: { where: Record<string, any>; data: Partial<FakeDevice> }) => {
    const rows = trustedDevices.filter((d) => matchDevice(d, where));
    rows.forEach((d) => Object.assign(d, data));
    return { count: rows.length };
  }),
  deleteMany: vi.fn(async ({ where }: { where: Record<string, any> }) => {
    const before = trustedDevices.length;
    for (let i = trustedDevices.length - 1; i >= 0; i -= 1) if (matchDevice(trustedDevices[i], where)) trustedDevices.splice(i, 1);
    return { count: before - trustedDevices.length };
  }),
};
const loginEventModel = {
  create: vi.fn(async ({ data }: { data: { userId: string; ok: boolean; method: string; reason: string | null } }) => {
    loginEvents.push({ userId: data.userId, ok: data.ok, method: data.method, reason: data.reason });
    return data;
  }),
  deleteMany: vi.fn(async () => ({ count: 0 })),
};

const fakePrisma = {
  trustedDevice: trustedDeviceModel,
  loginEvent: loginEventModel,
  user: userModel,
  tenant: tenantModel,
  partnerTier: {
    findFirst: vi.fn(async ({ where }: { where: { whiteLabel: boolean } }) => ({
      id: where.whiteLabel ? "white-label-tier" : "reseller-tier",
    })),
  },
  partnerApplication: { findFirst: vi.fn(async () => null), create: vi.fn(async () => ({ id: "application" })) },
  plan: planModel,
  subscription: subscriptionModel,
  emailVerificationToken: emailVerificationTokenModel,
  passwordResetToken: passwordResetTokenModel,
  auditLog: auditLogModel,
  // Signup wraps its writes in a callback-style transaction; the fake
  // store doesn't need real atomicity for these tests, so `tx` is just
  // the same model object references operating on the same maps.
  $transaction: vi.fn(async (arg: unknown) => {
    if (typeof arg === "function") {
      return (arg as (tx: typeof fakePrisma) => unknown)(fakePrisma);
    }
    return Promise.all(arg as Promise<unknown>[]);
  }),
};

vi.mock("@nexaflow/db", async (original) => ({ ...await original<typeof import("@nexaflow/db")>(), prisma: fakePrisma }));
const reserveResellerDomain = vi.fn();
vi.mock("../services/managedResellerSubdomain.service", () => ({
  reserveManagedResellerSubdomainInTransaction: (...args: unknown[]) => reserveResellerDomain(...args),
}));

// ---------------------------------------------------------------------------
// Redis — in-memory fakes for the refresh-token store + login throttle +
// auth-context cache the routes call through `../lib/redis`.
// ---------------------------------------------------------------------------

const activeRefreshTokens = new Map<string, string>(); // jti -> userId
const blacklistedJtis = new Set<string>();
const loginFailCounts = new Map<string, number>();
const sessionValues = new Map<string, string>();

const redisMocks = {
  storeRefreshToken: vi.fn(async (jti: string, userId: string) => {
    activeRefreshTokens.set(jti, userId);
  }),
  isRefreshTokenActive: vi.fn(async (jti: string) => activeRefreshTokens.has(jti)),
  isRefreshTokenBlacklisted: vi.fn(async (jti: string) => blacklistedJtis.has(jti)),
  revokeRefreshToken: vi.fn(async (jti: string) => {
    activeRefreshTokens.delete(jti);
    blacklistedJtis.add(jti);
  }),
  invalidateAuthContext: vi.fn(async () => {}),
  getAuthContext: async () => null,
  setAuthContext: async () => {},
  getRedis: async () => ({
    get: async (key: string) => sessionValues.get(key) ?? null,
    set: async (key: string, value: string, options?: { NX?: boolean }) => {
      if (options?.NX && sessionValues.has(key)) return null;
      sessionValues.set(key, value);
      return "OK";
    },
    del: async (key: string) => sessionValues.delete(key),
    incr: async (key: string) => {
      const next = Number(sessionValues.get(key) ?? "0") + 1;
      sessionValues.set(key, String(next));
      return next;
    },
    expire: async () => true,
  }),
  clearLoginFails: vi.fn(async (email: string) => {
    loginFailCounts.delete(email.toLowerCase());
  }),
  getLoginFailCount: vi.fn(async (email: string) => loginFailCounts.get(email.toLowerCase()) ?? 0),
  getLoginThrottleConfig: vi.fn(() => ({ max: 5, windowSeconds: 900 })),
  recordLoginFail: vi.fn(async (email: string) => {
    const key = email.toLowerCase();
    const next = (loginFailCounts.get(key) ?? 0) + 1;
    loginFailCounts.set(key, next);
    return { count: next, thresholdHit: next === 5 };
  }),
};

vi.mock("../lib/redis", () => redisMocks);

// ---------------------------------------------------------------------------
// Email + misc side-effect services — mocked so no real SMTP call happens
// and so the verification-email raw token is capturable for the test.
// ---------------------------------------------------------------------------

let lastVerifyUrl: string | null = null;
let lastResetUrl: string | null = null;

vi.mock("../services/email.service", () => ({
  sendEmail: vi.fn(async () => {}),
  buildVerifyEmailEmail: vi.fn((_to: string, verifyUrl: string) => {
    lastVerifyUrl = verifyUrl;
    return { to: _to, subject: "verify", html: "" };
  }),
  buildPasswordResetEmail: vi.fn((to: string, resetUrl: string) => {
    lastResetUrl = resetUrl;
    return { to, subject: "reset", html: "" };
  }),
  buildWelcomeEmail: vi.fn(() => ({ to: "", subject: "", html: "" })),
}));

vi.mock("../services/platformSettings.service", () => ({
  getWebUrl: vi.fn(async () => "http://localhost:3000"),
}));

vi.mock("../services/twoFactor.service", () => ({
  gateTwoFactor: vi.fn(() => "ok"),
  verifyUserToken: vi.fn(async () => true),
  maybeSendLoginOtp: vi.fn(async () => {}),
}));

vi.mock("../services/whatsappNotification.service", () => ({
  notifyLogin: vi.fn(async () => ({ outcome: "disabled" })),
}));

vi.mock("../lib/observability", () => ({
  captureException: vi.fn(),
}));

vi.mock("../lib/realtime", () => ({
  disconnectAccountSessionVersion: vi.fn(),
  disconnectPlatformSession: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Server bootstrap — a real Express app mounting the real router + the
// real error handler, so the whole HTTP/validation/error-shape contract
// is exercised, not just the inline route logic.
// ---------------------------------------------------------------------------

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const express = (await import("express")).default;
  const { default: authRoutes } = await import("./auth.routes");
  const { publicPartnerApplicationRouter } = await import("./partner-applications.routes");
  const { default: browserSessions } = await import("./platform-session.routes");
  const { authMiddleware, requireAuth } = await import("../middleware/auth");
  const { errorHandler } = await import("../middleware/errorHandler");
  const { setCustomerWebOrigin } = await import("../lib/customerWebOrigin");

  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());
  app.use(authMiddleware);
  app.get("/api/v1/auth/private-test-resource", requireAuth, (_req, res) => res.sendStatus(204));
  app.use((req, _res, next) => {
    const fixtureTenant = req.get("x-test-customer-portal");
    if (fixtureTenant) setCustomerWebOrigin(req, { tenantId: fixtureTenant, partnerPortal: false, asleep: false });
    next();
  });
  app.use("/api/v1/auth/platform-session", browserSessions);
  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1/public/partner-applications", publicPartnerApplicationRouter);
  app.use(errorHandler);

  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  baseUrl = `http://127.0.0.1:${port}/api/v1/auth`;
});

afterAll(() => {
  server?.close();
});

beforeEach(() => {
  resetFakeStore();
  activeRefreshTokens.clear();
  blacklistedJtis.clear();
  loginFailCounts.clear();
  sessionValues.clear();
  lastVerifyUrl = null;
  lastResetUrl = null;
  vi.clearAllMocks();
  planModel.findFirst.mockReset().mockResolvedValue(freePlan);
});
afterEach(() => vi.unstubAllEnvs());

async function post(path: string, body: unknown, customerPortal?: string) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(customerPortal ? { "x-test-customer-portal": customerPortal } : {}) },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

const SIGNUP_BODY = {
  email: "founder@example.com",
  password: "correct-horse-battery",
  name: "Ada Founder",
  companyName: "Ada Co",
};

it("activates a reseller after an emailed setup link and signs in to the partner role", async () => {
  const url = new URL("/api/v1/public/partner-applications/register-reseller", baseUrl);
  const registration = { name: "Reseller Owner", company: "Example Agency", email: "owner@example.test" };
  const request = (body: unknown) => fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  expect((await request({ ...registration, feePaise: 1 })).status).toBe(400);
  const registered = await request(registration);
  expect(registered.status).toBe(202);
  expect(await registered.json()).toEqual({ success: true, data: { received: true } });
  expect(users.size).toBe(0);
  expect(tenants.size).toBe(0);
  expect(reserveResellerDomain).not.toHaveBeenCalled();

  const mail = vi.mocked(sendEmail).mock.lastCall?.[0];
  expect(mail?.to).toBe(registration.email);
  const link = new URL(mail!.text!.split("\n").find((line) => line.startsWith("http"))!);
  const credentials = { token: link.searchParams.get("token"), newPassword: "long-secret-password" };
  expect((await post("/reset-password", credentials, "unrelated-tenant")).status).toBe(401);
  expect((await post("/reset-password", credentials)).status).toBe(200);
  expect((await post("/reset-password", credentials)).status).toBe(401);
  expect(reserveResellerDomain).toHaveBeenCalledTimes(1);
  expect(vi.mocked(sendEmail)).toHaveBeenCalledTimes(1);

  const login = await post("/login", { email: registration.email, password: credentials.newPassword });
  expect(login.status).toBe(200);
  expect(login.json.data.user).toMatchObject({ role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", status: "ACTIVE" });
  expect((await request(registration)).status).toBe(202);
  expect(vi.mocked(sendEmail)).toHaveBeenCalledTimes(1);
});

it("opens a White-label workspace after its email setup link without paying the tier or reserving a reseller hostname", async () => {
  const url = new URL("/api/v1/public/partner-applications/register-white-label", baseUrl);
  const registration = {
    name: "White Label Owner", company: "Example Branded Agency", email: "branded-owner@example.test",
    tierCode: "PAID_WHITE_LABEL",
  };
  const response = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(registration),
  });
  expect(response.status).toBe(202);
  expect(tenants.size).toBe(0);

  const mail = vi.mocked(sendEmail).mock.lastCall?.[0];
  expect(mail?.to).toBe(registration.email);
  const link = new URL(mail!.text!.split("\n").find(line => line.startsWith("http"))!);
  expect(link.searchParams.get("portal")).toBe("partner");
  const credentials = { token: link.searchParams.get("token"), newPassword: "long-secret-password" };
  expect((await post("/reset-password", credentials, "unrelated-tenant")).status).toBe(401);
  expect((await post("/reset-password", credentials)).status).toBe(200);
  expect((await post("/reset-password", credentials)).status).toBe(401);
  const tenant = tenantModel.create.mock.lastCall?.[0].data;
  expect(tenant).toMatchObject({ type: "WHITE_LABEL", partnerTierId: "white-label-tier" });
  expect(tenant).not.toHaveProperty("partnerTierPaidUntil");
  expect(reserveResellerDomain).not.toHaveBeenCalled();

  const login = await post("/login", { email: registration.email, password: credentials.newPassword });
  expect(login.status).toBe(200);
  expect(login.json.data.user).toMatchObject({ role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", status: "ACTIVE" });
});

describe("auth E2E: signup → verify → login → refresh → logout", () => {
  it("binds login, refresh and recovery to the customer portal workspace", async () => {
    const signup = await post("/signup", SIGNUP_BODY);
    expect(signup.status).toBe(201);
    const tenantId = signup.json.data.user.tenantId;
    const token = new URL(lastVerifyUrl!).searchParams.get("token");
    expect((await post("/verify-email", { token })).status).toBe(200);
    expect((await post("/signup", { ...SIGNUP_BODY, email: "foreign@example.com" }, tenantId)).status).toBe(403);
    const payload = { email: SIGNUP_BODY.email, password: SIGNUP_BODY.password };
    expect((await post("/login", payload, "other-tenant")).status).toBe(401);
    expect((await post("/request-password-reset", { email: SIGNUP_BODY.email }, "other-tenant")).status).toBe(200);
    expect(lastResetUrl).toBeNull();

    const login = await post("/login", payload, tenantId);
    expect(login.status).toBe(200);
    const refresh = { refreshToken: login.json.data.refreshToken };
    expect((await post("/refresh", refresh, "other-tenant")).status).toBe(403);
    expect((await post("/refresh", refresh, tenantId)).status).toBe(200);
  });

  it("sends signup verification and password reset links to the configured Nexadly hosts", async () => {
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
    vi.stubEnv("API_URL", "https://api.nexadly.com");
    expect((await post("/signup", SIGNUP_BODY)).status).toBe(201);
    expect(lastVerifyUrl).toMatch(/^https:\/\/signup\.nexadly\.com\/verify-email\?token=/);
    expect((await post("/request-password-reset", { email: SIGNUP_BODY.email })).status).toBe(200);
    expect(lastResetUrl).toMatch(/^https:\/\/login\.nexadly\.com\/reset-password\?token=/);
  });

  it("accepts a password reset token only once under concurrent requests", async () => {
    expect((await post("/signup", SIGNUP_BODY)).status).toBe(201);
    expect((await post("/request-password-reset", { email: SIGNUP_BODY.email })).status).toBe(200);
    const token = new URL(lastResetUrl!).searchParams.get("token");
    const passwords = ["first-new-password", "second-new-password"];

    const results = await Promise.all(passwords.map((newPassword) => post("/reset-password", { token, newPassword })));
    expect(results.map(({ status }) => status).sort()).toEqual([200, 401]);
    const winner = results.findIndex(({ status }) => status === 200);
    const login = await post("/login", { email: SIGNUP_BODY.email, password: passwords[winner] });
    expect(login.status).toBe(200);
    expect(login.json.data.user.emailVerified).toBe(true);
    expect((await post("/login", { email: SIGNUP_BODY.email, password: passwords[1 - winner] })).status).toBe(401);
    expect(auditLogRows.filter(({ action }) => action === "PASSWORD_RESET_COMPLETE")).toHaveLength(1);
  });

  it("revokes older access, refresh, and browser sessions when the password is reset", async () => {
    const { authService } = await import("../services/auth.service");
    const { isPlatformSessionActive } = await import("../services/platformSession.service");
    const { disconnectAccountSessionVersion } = await import("../lib/realtime");
    const { NEXTEDLY_ORIGINS } = await import("@nexaflow/shared");
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
    vi.stubEnv("API_URL", NEXTEDLY_ORIGINS.api);
    const signup = await post("/signup", SIGNUP_BODY);
    expect(signup.status).toBe(201);
    const userId = signup.json.data.user.id;
    expect((await post("/verify-email", { token: new URL(lastVerifyUrl!).searchParams.get("token") })).status).toBe(200);
    const oldLogin = await post("/login", { email: SIGNUP_BODY.email, password: SIGNUP_BODY.password });
    expect(oldLogin.status).toBe(200);
    const oldTokens = oldLogin.json.data;
    const privateAccess = (token: string) => fetch(`${baseUrl}/private-test-resource`, { headers: { Authorization: "Bearer " + token } });
    const browser = (action: "access" | "establish", extraHeaders: Record<string, string>, body = {}) =>
      fetch(`${baseUrl}/platform-session/${action}`, { method: "POST", headers: {
        "X-Forwarded-Host": new URL(NEXTEDLY_ORIGINS.api).hostname,
        Origin: action === "establish" ? NEXTEDLY_ORIGINS.login : NEXTEDLY_ORIGINS.inbox,
        "Content-Type": "application/json",
        ...extraHeaders,
      }, body: JSON.stringify(body) });
    const establish = (accessToken: string, refreshToken: string) =>
      browser("establish", { Authorization: "Bearer " + accessToken }, { refreshToken });
    const originalBrowser = await establish(oldTokens.accessToken, oldTokens.refreshToken);
    expect(originalBrowser.status).toBe(200);
    const oldCookie = originalBrowser.headers.get("set-cookie")!.split(";")[0];
    const oldBrowserToken = (await originalBrowser.json()).data.accessToken;
    const oldSessionId = authService.verifyAccessToken(oldBrowserToken).platformSessionId!;
    expect((await privateAccess(oldTokens.accessToken)).status).toBe(204);
    expect((await privateAccess(oldBrowserToken)).status).toBe(204);
    expect((await browser("access", { Cookie: oldCookie })).status).toBe(200);
    expect(await isPlatformSessionActive(oldSessionId, userId)).toBe(true);

    expect((await post("/request-password-reset", { email: SIGNUP_BODY.email })).status).toBe(200);
    const newPassword = "new-password-after-reset";
    expect((await post("/reset-password", { token: new URL(lastResetUrl!).searchParams.get("token"), newPassword })).status).toBe(200);
    expect(disconnectAccountSessionVersion).toHaveBeenCalledWith(userId, 0);
    expect((await privateAccess(oldTokens.accessToken)).status).toBe(401);
    expect((await privateAccess(oldBrowserToken)).status).toBe(401);
    expect((await browser("access", { Cookie: oldCookie })).status).toBe(401);
    expect(await isPlatformSessionActive(oldSessionId, userId)).toBe(false);
    expect((await post("/refresh", { refreshToken: oldTokens.refreshToken })).status).toBe(401);

    const newLogin = await post("/login", { email: SIGNUP_BODY.email, password: newPassword });
    expect(newLogin.status).toBe(200);
    const newTokens = newLogin.json.data;
    expect(authService.verifyAccessToken(newTokens.accessToken).authSessionVersion).toBe(1);
    expect((await privateAccess(newTokens.accessToken)).status).toBe(204);
    expect((await establish(newTokens.accessToken, oldTokens.refreshToken)).status).toBe(401);
    const freshBrowser = await establish(newTokens.accessToken, newTokens.refreshToken);
    expect(freshBrowser.status).toBe(200);
    const newCookie = freshBrowser.headers.get("set-cookie")!.split(";")[0];
    const newBrowserToken = (await freshBrowser.json()).data.accessToken;
    const newSessionId = authService.verifyAccessToken(newBrowserToken).platformSessionId!;
    expect((await browser("access", { Cookie: newCookie })).status).toBe(200);
    expect(await isPlatformSessionActive(newSessionId, userId)).toBe(true);
    expect((await post("/refresh", { refreshToken: newTokens.refreshToken })).status).toBe(200);
  });

  it("rejects a password reset token whose user belongs to a different tenant", async () => {
    expect((await post("/signup", SIGNUP_BODY)).status).toBe(201);
    expect((await post("/signup", { ...SIGNUP_BODY, email: "other@example.com" })).status).toBe(201);
    expect((await post("/request-password-reset", { email: SIGNUP_BODY.email })).status).toBe(200);
    const token = new URL(lastResetUrl!).searchParams.get("token");
    const [original, other] = [...users.values()];
    const originalPassword = original.password;
    const resetRecord = [...resetTokens.values()][0];
    resetRecord.tenantId = other.tenantId;

    expect((await post("/reset-password", { token, newPassword: "unexpected-password" })).status).toBe(401);
    expect(original.password).toBe(originalPassword);
    expect(resetRecord.usedAt).toBeNull();
  });

  it("walks the full happy path with real JWTs and real bcrypt hashes", async () => {
    // 1. Signup — creates a PENDING_EMAIL_VERIFICATION user + tenant,
    //    sends (mocked) a verification email.
    const signup = await post("/signup", SIGNUP_BODY);
    expect(signup.status).toBe(201);
    expect(signup.json.success).toBe(true);
    expect(signup.json.data.user.email).toBe(SIGNUP_BODY.email);
    expect(signup.json.data.user.emailVerified).toBe(false);
    expect(signup.json.data.selectedPlan).toMatchObject({ id: freePlan.id, name: "STARTER" });
    expect(subscriptionModel.create).toHaveBeenCalledWith({ data: expect.objectContaining({ planId: freePlan.id, status: "ACTIVE" }) });
    expect(lastVerifyUrl).toMatch(/\/verify-email\?token=/);

    const createdUser = [...users.values()][0];
    expect(createdUser.status).toBe("PENDING_EMAIL_VERIFICATION");
    // The stored hash is a real bcrypt hash, not the plaintext password.
    expect(createdUser.password).not.toBe(SIGNUP_BODY.password);
    expect(createdUser.password).toMatch(/^\$2[aby]\$/);

    // Login before verifying must be refused.
    const loginBeforeVerify = await post("/login", {
      email: SIGNUP_BODY.email,
      password: SIGNUP_BODY.password,
    });
    expect(loginBeforeVerify.status).toBe(403);
    expect(loginBeforeVerify.json.error.code).toBe("EMAIL_NOT_VERIFIED");

    // 2. Verify email — extract the raw token from the captured verify URL.
    const rawToken = new URL(lastVerifyUrl!).searchParams.get("token")!;
    expect(rawToken).toBeTruthy();
    const verify = await post("/verify-email", { token: rawToken });
    expect(verify.status).toBe(200);
    expect(createdUser.status).toBe("ACTIVE");
    expect(createdUser.emailVerified).not.toBeNull();

    // Re-using the same (now-used) token must fail.
    const verifyAgain = await post("/verify-email", { token: rawToken });
    expect(verifyAgain.status).toBe(401);

    // 3. Login — now succeeds, returns a real access + refresh token pair.
    const login = await post("/login", {
      email: SIGNUP_BODY.email,
      password: SIGNUP_BODY.password,
    });
    expect(login.status).toBe(200);
    expect(login.json.data.accessToken).toEqual(expect.any(String));
    expect(login.json.data.refreshToken).toEqual(expect.any(String));
    expect(login.json.data.user.email).toBe(SIGNUP_BODY.email);
    // Real JWT — three dot-separated base64url segments.
    expect(login.json.data.accessToken.split(".")).toHaveLength(3);
    expect(createdUser.lastLoginAt).not.toBeNull();

    const firstRefreshToken = login.json.data.refreshToken as string;

    // Wrong password must still be rejected post-verification.
    const badLogin = await post("/login", {
      email: SIGNUP_BODY.email,
      password: "totally-wrong",
    });
    expect(badLogin.status).toBe(401);
    expect(badLogin.json.error.code).toBe("INVALID_CREDENTIALS");

    // 4. Refresh — rotates the token; the old refresh token stops working.
    const refresh = await post("/refresh", { refreshToken: firstRefreshToken });
    expect(refresh.status).toBe(200);
    const rotatedRefreshToken = refresh.json.data.refreshToken as string;
    expect(rotatedRefreshToken).not.toBe(firstRefreshToken);

    const reuseOldRefresh = await post("/refresh", { refreshToken: firstRefreshToken });
    expect(reuseOldRefresh.status).toBe(401);
    expect(reuseOldRefresh.json.error.code).toBe("TOKEN_REVOKED");

    // 5. Logout — revokes the current (rotated) refresh token.
    const logout = await post("/logout", { refreshToken: rotatedRefreshToken });
    expect(logout.status).toBe(200);
    expect(logout.json.success).toBe(true);

    const refreshAfterLogout = await post("/refresh", { refreshToken: rotatedRefreshToken });
    expect(refreshAfterLogout.status).toBe(401);
  });

  it("locks out login after the configured number of failed attempts (T-091)", async () => {
    await post("/signup", SIGNUP_BODY);
    const rawToken = new URL(lastVerifyUrl!).searchParams.get("token")!;
    await post("/verify-email", { token: rawToken });

    for (let i = 0; i < 5; i++) {
      await post("/login", { email: SIGNUP_BODY.email, password: "wrong-password" });
    }

    const locked = await post("/login", {
      email: SIGNUP_BODY.email,
      password: SIGNUP_BODY.password, // even the CORRECT password is refused once locked
    });
    expect(locked.status).toBe(429);
  });

  it("keeps a paid signup selection as intent and activates only Free", async () => {
    const paidPlan = { ...freePlan, id: "paid-plan", name: "PRO", displayName: "Advanced", priceInPaisa: 199900 };
    planModel.findFirst.mockResolvedValueOnce(freePlan).mockResolvedValueOnce(paidPlan);

    const signup = await post("/signup", { ...SIGNUP_BODY, selectedPlanName: "PRO" });

    expect(signup.status).toBe(201);
    expect(signup.json.data.selectedPlan).toMatchObject({ id: freePlan.id, name: "STARTER" });
    expect(signup.json.data.message).toContain("request Advanced from Billing");
    expect(new URL(lastVerifyUrl!).searchParams.get("plan")).toBe("PRO");
    expect(subscriptionModel.create).toHaveBeenCalledTimes(1);
    expect(subscriptionModel.create).toHaveBeenCalledWith({ data: expect.objectContaining({ planId: freePlan.id }) });
  });

  it("retains the verified paid selection when a pending account requests a new link", async () => {
    const paidPlan = { ...freePlan, id: "paid-plan", name: "PRO", displayName: "Pro", priceInPaisa: 499900 };
    planModel.findFirst.mockResolvedValueOnce(freePlan).mockResolvedValueOnce(paidPlan).mockResolvedValueOnce(paidPlan);
    expect((await post("/signup", { ...SIGNUP_BODY, selectedPlanName: paidPlan.id })).status).toBe(201);
    const initialToken = new URL(lastVerifyUrl!).searchParams.get("token");

    expect((await post("/resend-verification", { email: SIGNUP_BODY.email })).status).toBe(200);
    const replacement = new URL(lastVerifyUrl!);
    expect(replacement.searchParams.get("plan")).toBe("PRO");
    expect(replacement.searchParams.get("billing")).toBe("1");
    expect(replacement.searchParams.get("token")).not.toBe(initialToken);
    expect(subscriptionModel.create).toHaveBeenCalledTimes(1);
  });

  it("reports verification email outages and lets a pending signup recover", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const paidPlan = { ...freePlan, id: "paid-plan", name: "PRO", displayName: "Pro", priceInPaisa: 499900 };
    planModel.findFirst.mockResolvedValueOnce(freePlan).mockResolvedValue(paidPlan);
    const email = vi.mocked(sendEmail);
    const deliveryError = new Error("Authentication email delivery failed.");
    email.mockRejectedValueOnce(deliveryError).mockRejectedValueOnce(deliveryError).mockRejectedValueOnce(deliveryError);
    const signupBody = { ...SIGNUP_BODY, selectedPlanName: paidPlan.id };

    for (const [path, body] of [
      ["/signup", signupBody],
      ["/signup", signupBody],
      ["/resend-verification", { email: SIGNUP_BODY.email }],
    ] as const) {
      const failure = await post(path, body);
      expect(failure.status).toBe(503);
      expect(failure.json.error).toEqual({
        code: "EMAIL_DELIVERY_UNAVAILABLE",
        message: "We couldn't send the verification email. Please try again in a few minutes.",
      });
    }

    expect(tenantModel.create).toHaveBeenCalledTimes(1);
    expect(userModel.create).toHaveBeenCalledTimes(1);
    expect(subscriptionModel.create).toHaveBeenCalledTimes(1);
    expect([...users.values()][0].status).toBe("PENDING_EMAIL_VERIFICATION");
    expect((await post("/login", { email: SIGNUP_BODY.email, password: SIGNUP_BODY.password })).status).toBe(403);

    expect((await post("/signup", signupBody)).status).toBe(200);
    const verificationLink = new URL(lastVerifyUrl!);
    expect(verificationLink.searchParams.get("plan")).toBe("PRO");
    expect((await post("/verify-email", { token: verificationLink.searchParams.get("token") })).status).toBe(200);
    expect((await post("/login", { email: SIGNUP_BODY.email, password: SIGNUP_BODY.password })).status).toBe(200);
  });

  it("resends a normal verification link when a pending account has no signup event", async () => {
    expect((await post("/signup", SIGNUP_BODY)).status).toBe(201);
    auditLogRows.length = 0;

    expect((await post("/resend-verification", { email: SIGNUP_BODY.email })).status).toBe(200);
    const replacement = new URL(lastVerifyUrl!);
    expect(replacement.searchParams.has("plan")).toBe(false);
    expect(replacement.searchParams.has("token")).toBe(true);
  });

  it("leaves accounts and subscriptions untouched when the Free catalog is unavailable", async () => {
    planModel.findFirst.mockResolvedValueOnce(null);
    const signup = await post("/signup", SIGNUP_BODY);
    expect(signup.status).toBe(503);
    expect(tenantModel.create).not.toHaveBeenCalled();
    expect(userModel.create).not.toHaveBeenCalled();
    expect(subscriptionModel.create).not.toHaveBeenCalled();
  });

  it("rejects email verification if an operator suspended the pending account", async () => {
    const signup = await post("/signup", SIGNUP_BODY);
    expect(signup.status).toBe(201);
    const user = [...users.values()][0];
    user.status = "SUSPENDED";
    const token = new URL(lastVerifyUrl!).searchParams.get("token");

    const verify = await post("/verify-email", { token });

    expect(verify.status).toBe(409);
    expect(user.status).toBe("SUSPENDED");
    expect(user.emailVerified).toBeNull();
  });

  it("rejects signup with a validation error for a short password", async () => {
    const res = await post("/signup", { ...SIGNUP_BODY, password: "short" });
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe("BAD_REQUEST");
  });

  it("rejects a duplicate signup for an already-active account", async () => {
    await post("/signup", SIGNUP_BODY);
    const rawToken = new URL(lastVerifyUrl!).searchParams.get("token")!;
    await post("/verify-email", { token: rawToken });

    const dup = await post("/signup", SIGNUP_BODY);
    expect(dup.status).toBe(409);
  });

  it("logout silently succeeds even with an invalid refresh token (never leaks state)", async () => {
    const res = await post("/logout", { refreshToken: "not-a-real-token" });
    expect(res.status).toBe(200);
    expect(res.json.success).toBe(true);
  });
});

describe("trusted devices for two-step sign-in (ADR-079)", () => {
  async function activeTwoStepUser(email = SIGNUP_BODY.email, password = "first-new-password") {
    expect((await post("/signup", { ...SIGNUP_BODY, email })).status).toBe(201);
    expect((await post("/request-password-reset", { email })).status).toBe(200);
    const token = new URL(lastResetUrl!).searchParams.get("token");
    expect((await post("/reset-password", { token, newPassword: password })).status).toBe(200);
    const user = [...users.values()].find((u) => u.email === email)!;
    user.twoFactorEnabled = true;
    return { user, password };
  }

  beforeEach(async () => {
    const tf = await import("../services/twoFactor.service");
    vi.mocked(tf.gateTwoFactor).mockImplementation((enabled, code, valid) => (!enabled ? "not_required" : !code ? "code_required" : valid ? "ok" : "invalid_code"));
    vi.mocked(tf.verifyUserToken).mockImplementation(async (_id: string, code: string) => code === "123456");
  });

  it("trusts a browser after a correct code, then skips only the code", async () => {
    const { user, password } = await activeTwoStepUser();
    const noCode = await post("/login", { email: user.email, password });
    expect(noCode.json.error.code).toBe("TWO_FACTOR_REQUIRED");

    const remembered = await post("/login", { email: user.email, password, twoFactorCode: "123456", rememberDevice: true });
    expect(remembered.status).toBe(200);
    const token = remembered.json.data.trustedDevice.token as string;
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(trustedDevices).toHaveLength(1);
    expect(trustedDevices[0].tokenHash).not.toBe(token);
    expect(trustedDevices[0].expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);

    const trusted = await post("/login", { email: user.email, password, trustedDeviceToken: token });
    expect(trusted.status).toBe(200);
    expect(trusted.json.data.trustedDevice).toBeUndefined();
    expect(loginEvents.at(-1)).toMatchObject({ ok: true, method: "trusted_device" });

    // The password is still required on a trusted device.
    const wrongPassword = await post("/login", { email: user.email, password: "not-the-password", trustedDeviceToken: token });
    expect(wrongPassword.status).toBe(401);
    expect(loginEvents.at(-1)).toMatchObject({ ok: false, reason: "password" });
  });

  it("asks for the code when the token is expired, unknown or another user's", async () => {
    const a = await activeTwoStepUser("a@example.com");
    const b = await activeTwoStepUser("b@example.com");
    const tokenA = (await post("/login", { email: a.user.email, password: a.password, twoFactorCode: "123456", rememberDevice: true })).json.data.trustedDevice.token;
    expect((await post("/login", { email: b.user.email, password: b.password, trustedDeviceToken: tokenA })).json.error.code).toBe("TWO_FACTOR_REQUIRED");
    expect((await post("/login", { email: a.user.email, password: a.password, trustedDeviceToken: "x".repeat(43) })).json.error.code).toBe("TWO_FACTOR_REQUIRED");
    trustedDevices[0].expiresAt = new Date(Date.now() - 1000);
    expect((await post("/login", { email: a.user.email, password: a.password, trustedDeviceToken: tokenA })).json.error.code).toBe("TWO_FACTOR_REQUIRED");
  });

  it("records a wrong code and does not trust the browser", async () => {
    const { user, password } = await activeTwoStepUser();
    const bad = await post("/login", { email: user.email, password, twoFactorCode: "000000", rememberDevice: true });
    expect(bad.status).toBe(401);
    expect(trustedDevices).toHaveLength(0);
    expect(loginEvents.at(-1)).toMatchObject({ ok: false, method: "password_2fa", reason: "two_factor" });
  });

  it("forgets every trusted browser when the password is reset", async () => {
    const { user, password } = await activeTwoStepUser();
    await post("/login", { email: user.email, password, twoFactorCode: "123456", rememberDevice: true });
    expect(trustedDevices).toHaveLength(1);
    expect((await post("/request-password-reset", { email: user.email })).status).toBe(200);
    const token = new URL(lastResetUrl!).searchParams.get("token");
    expect((await post("/reset-password", { token, newPassword: "brand-new-password" })).status).toBe(200);
    expect(trustedDevices).toHaveLength(0);
  });
});
