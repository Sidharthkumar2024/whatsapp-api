import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.JWT_SECRET ??= "test_jwt_secret_32_chars_minimum_value";

const fixture = vi.hoisted(() => {
  const user = (id: string, tenantId: string) => ({
    id, tenantId, name: "Demo Owner", email: "same@example.test", password: "test-password-hash",
    role: "BUSINESS_ADMIN", status: "ACTIVE", tenant: { status: "ACTIVE" },
    twoFactorEnabled: false, twoFactorMethod: "TOTP", authSessionVersion: id === "user-b" ? 2 : 0,
  });
  return {
    userA: user("user-a", "tenant-a"),
    userB: user("user-b", "tenant-b"),
    redis: new Map<string, string>(),
    accounts: new Map<string, { id: string; userId: string }>(),
    exchange: vi.fn(),
    issue: vi.fn(),
    verify: vi.fn(),
    sendOtp: vi.fn(),
    audit: vi.fn(),
    provision: vi.fn(),
    sendEmail: vi.fn(),
    notifyLogin: vi.fn(),
  };
});

vi.mock("../lib/redis", () => ({
  clearLoginFails: async () => {},
  getLoginFailCount: async () => 0,
  getLoginThrottleConfig: () => ({ max: 8 }),
  recordLoginFail: async () => {},
  getRedis: async () => ({
    set: async (key: string, value: string) => fixture.redis.set(key, value),
    get: async (key: string) => fixture.redis.get(key) ?? null,
    getDel: async (key: string) => {
      const value = fixture.redis.get(key) ?? null;
      fixture.redis.delete(key);
      return value;
    },
    del: async () => {},
    multi: () => ({ incr: () => {}, expire: () => {}, exec: async () => [1, 1] }),
  }),
}));
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request & { userId?: string; tenantId?: string }, res: Response, next: NextFunction) => {
    const user = req.get("authorization") === "Bearer local-a" ? fixture.userA :
      req.get("authorization") === "Bearer local-b" ? fixture.userB : null;
    if (!user) return res.sendStatus(401);
    req.userId = user.id;
    req.tenantId = user.tenantId;
    next();
  },
}));
vi.mock("../services/audit.service", () => ({ logAudit: fixture.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/auth.service", () => ({
  authService: {
    comparePassword: async (password: string) => password === "current-password",
    hashPassword: async (password: string) => `hash:${password}`,
  },
}));
vi.mock("../services/directSignup.service", () => ({ provisionDirectWorkspace: fixture.provision }));
vi.mock("../services/email.service", async (original) => ({
  ...await original<typeof import("../services/email.service")>(),
  sendEmail: fixture.sendEmail,
}));
vi.mock("../services/twoFactor.service", () => ({ maybeSendLoginOtp: fixture.sendOtp, verifyUserToken: fixture.verify }));
vi.mock("../services/whatsappNotification.service", () => ({ notifyLogin: fixture.notifyLogin }));
vi.mock("../services/googleLogin.service", async (original) => ({
  ...await original<typeof import("../services/googleLogin.service")>(),
  getActiveGoogleLoginCreds: async () => ({ clientId: "login-client", clientSecret: "fake", allowedDomains: "" }),
  isGoogleLoginEnabled: async () => true,
  exchangeCodeForGoogleUser: fixture.exchange,
  issueTokensForUser: fixture.issue,
}));
vi.mock("@nexaflow/db", () => {
  const userFor = (id: string) => [fixture.userA, fixture.userB].find((user) => user.id === id);
  const oAuthAccount = {
    createMany: async ({ data }: { data: { provider: string; providerAccountId: string; userId: string } }) => {
      const key = data.provider + ":" + data.providerAccountId;
      if (fixture.accounts.has(key)) return { count: 0 };
      fixture.accounts.set(key, { id: key, userId: data.userId });
      return { count: 1 };
    },
    findUnique: async ({ where }: { where: { provider_providerAccountId: { provider: string; providerAccountId: string } } }) => {
      const { provider, providerAccountId } = where.provider_providerAccountId;
      const account = fixture.accounts.get(provider + ":" + providerAccountId);
      return account ? { ...account, user: userFor(account.userId) } : null;
    },
  };
  return { prisma: {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => userFor(where.id),
      update: async () => {},
    },
    oAuthAccount,
    $transaction: async (run: (tx: { oAuthAccount: typeof oAuthAccount }) => unknown) => run({ oAuthAccount }),
  } };
});

const { default: router } = await import("./google-auth.routes");
const { googleLoginProof } = await import("../services/googleLogin.service");
const { ApiError, NEXADLY_ORIGINS, NEXTEDLY_ORIGINS } = await import("@nexaflow/shared");
let server: Server;
let base: string;

beforeAll(async () => {
  vi.stubEnv("WEB_URL", "http://localhost:3202");
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json(), express.urlencoded({ extended: false }));
  app.use("/api/v1/auth/google", router);
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) =>
    res.status(err instanceof ApiError ? err.statusCode : 500).json({ message: err.message }));
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fixture did not start.");
  base = `http://127.0.0.1:${address.port}/api/v1/auth/google`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
});

beforeEach(() => {
  vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "false");
  vi.stubEnv("API_URL", "http://localhost:3201");
  vi.stubEnv("GOOGLE_SIGNUP_ENABLED", "false");
  fixture.accounts.clear();
  fixture.redis.clear();
  fixture.exchange.mockReset().mockResolvedValue({
    sub: "google-sub", email: fixture.userA.email, emailVerified: true, name: null, picture: null,
  });
  fixture.issue.mockReset().mockResolvedValue({ accessToken: "local-access", refreshToken: "local-refresh", expiresIn: 900 });
  fixture.verify.mockReset().mockImplementation(async (_id: string, code: string) => code === "123456");
  fixture.sendOtp.mockReset().mockResolvedValue(true);
  fixture.audit.mockReset();
  fixture.provision.mockReset().mockResolvedValue({
    kind: "created",
    user: { id: "new-owner", tenantId: "new-tenant", email: "new-owner@gmail.com", name: "New owner", authSessionVersion: 0 },
  });
  fixture.sendEmail.mockReset().mockResolvedValue(undefined);
  fixture.notifyLogin.mockReset().mockResolvedValue({ outcome: "disabled" });
  fixture.userA.twoFactorEnabled = false;
  fixture.userB.twoFactorEnabled = false;
  fixture.userB.twoFactorMethod = "TOTP";
  fixture.userB.tenant.status = "ACTIVE";
});

const verifier = "A".repeat(43);
const challenge = googleLoginProof(verifier);
const apiHostHeader = () => ({ "X-Forwarded-Host": new URL(process.env.API_URL!).hostname });
const post = (path: string, data: object, bearer?: string, headers: Record<string, string> = {}) =>
  fetch(base + path, {
    method: "POST", redirect: "manual",
    headers: { ...apiHostHeader(), "Content-Type": "application/json", ...(bearer && { Authorization: `Bearer ${bearer}` }), ...headers },
    body: JSON.stringify(data),
  });

async function startLogin() {
  const response = await fetch(base + "/start?" + new URLSearchParams({ challenge }), { redirect: "manual", headers: apiHostHeader() });
  if (response.status !== 303) throw new Error(await response.text());
  return response;
}

const startSignup = () =>
  fetch(base + "/signup/start?" + new URLSearchParams({ challenge }), { redirect: "manual", headers: apiHostHeader() });

function callback(start: Response, withCookie = true) {
  const auth = new URL(start.headers.get("location")!);
  const cookie = start.headers.get("set-cookie")!.split(";")[0];
  expect(auth.searchParams.get("nonce")).toHaveLength(43);
  expect(auth.searchParams.get("code_challenge_method")).toBe("S256");
  return fetch(base + "/callback?" + new URLSearchParams({
    state: auth.searchParams.get("state")!, code: "provider-code",
  }), { redirect: "manual", headers: { ...apiHostHeader(), ...(withCookie && { Cookie: cookie }) } });
}

function handoff(response: Response) {
  const location = new URL(response.headers.get("location")!);
  expect(location.pathname).toBe("/auth/google/callback");
  expect(location.href).not.toContain("local-access");
  return { ticket: new URLSearchParams(location.hash.slice(1)).get("ticket"), verifier };
}

async function link(bearer: string) {
  const response = await post("/link", { password: "current-password", challenge }, bearer);
  const { data } = await response.json();
  const start = await post("/link/start", { ticket: data.ticket });
  return handoff(await callback(start));
}

describe("Google workspace signup", () => {
  const origin = "http://localhost:3202";
  const signupBody = { companyName: "New workspace", selectedPlanName: "Growth" };
  const googleIdentity = { sub: "new-google-sub", email: "new-owner@gmail.com", emailVerified: true, name: "New owner", picture: null };

  it("defaults off while linked login remains available", async () => {
    const enabled = await fetch(base + "/enabled", { headers: apiHostHeader() });
    expect((await enabled.json()).data).toMatchObject({ enabled: true, signupEnabled: false, signupOrigin: origin });
    expect((await startSignup()).headers.get("location")).toBe(`${origin}/signup?error=google_signup_unavailable`);
    expect((await post("/signup/complete", { ...signupBody, verifier }, undefined, { Origin: origin })).status).toBe(403);
    expect(fixture.provision).not.toHaveBeenCalled();
  });

  it("exchanges a separate signup proof once, only on the canonical host and only after company details", async () => {
    vi.stubEnv("GOOGLE_SIGNUP_ENABLED", "true");
    fixture.exchange.mockResolvedValue(googleIdentity);
    const start = await startSignup();
    expect(start.status).toBe(303);
    const result = await callback(start);
    const fragment = new URL(result.headers.get("location")!).hash;
    expect(new URLSearchParams(fragment.slice(1)).get("signup")).toBe("1");
    const proof = handoff(result);
    expect(fixture.provision).not.toHaveBeenCalled();
    expect((await post("/complete", proof)).status).toBe(401);
    expect((await post("/signup/complete", { ...proof, ...signupBody }, undefined, { Origin: "http://other.example" })).status).toBe(401);
    expect((await post("/signup/complete", { ...proof, ...signupBody, verifier: "B".repeat(43) }, undefined, { Origin: origin })).status).toBe(401);
    const completed = await post("/signup/complete", { ...proof, ...signupBody, email: "spoof@example.test" }, undefined, { Origin: origin });
    expect(completed.status).toBe(200);
    expect((await completed.json()).data).toMatchObject({ accessToken: "local-access", refreshToken: "local-refresh" });
    expect(fixture.provision).toHaveBeenCalledWith(expect.objectContaining({
      email: googleIdentity.email, name: googleIdentity.name, ...signupBody,
      google: { subject: googleIdentity.sub, picture: null }, passwordHash: expect.stringMatching(/^hash:.{43}$/),
    }));
    expect(fixture.issue).toHaveBeenCalledWith("new-owner", "BUSINESS_ADMIN", "new-tenant", 0);
    expect((await post("/signup/complete", { ...proof, ...signupBody }, undefined, { Origin: origin })).status).toBe(401);
    expect(fixture.provision).toHaveBeenCalledTimes(1);
    expect(fixture.sendEmail).toHaveBeenCalledTimes(1);
    expect(fixture.sendEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: googleIdentity.email,
      text: expect.stringContaining(signupBody.companyName),
    }));
  });

  it("requires Google to be authoritative for the verified email", async () => {
    vi.stubEnv("GOOGLE_SIGNUP_ENABLED", "true");
    fixture.exchange.mockResolvedValue({ ...googleIdentity, email: "new-owner@example.test" });
    const blocked = await callback(await startSignup());
    expect(blocked.headers.get("location")).toBe(`${origin}/signup?error=google_email_challenge`);
    expect(fixture.provision).not.toHaveBeenCalled();
    fixture.exchange.mockResolvedValue({ ...googleIdentity, email: "new-owner@example.test", hostedDomain: "example.test" });
    expect(new URL((await callback(await startSignup())).headers.get("location")!).pathname).toBe("/auth/google/callback");
  });

  it("puts the hosted signup proof in a dedicated secure cookie and completes only on Login", async () => {
    vi.stubEnv("GOOGLE_SIGNUP_ENABLED", "true");
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
    vi.stubEnv("API_URL", NEXADLY_ORIGINS.api);
    fixture.exchange.mockResolvedValue(googleIdentity);
    const enabled = await fetch(base + "/enabled", { headers: apiHostHeader() });
    expect((await enabled.json()).data).toMatchObject({ signupEnabled: true, signupOrigin: NEXADLY_ORIGINS.signup, webOrigin: NEXADLY_ORIGINS.login });
    const redirect = await callback(await startSignup());
    expect(redirect.headers.get("location")).toBe(`${NEXADLY_ORIGINS.login}/auth/google/callback?signup=1`);
    const signupCookie = redirect.headers.getSetCookie().find((value) => value.startsWith("__Host-nexadly-google-signup="))!;
    expect(signupCookie).toContain("Max-Age=600");
    expect(signupCookie).toContain("HttpOnly");
    expect(signupCookie).toContain("Secure");
    expect(signupCookie).toContain("SameSite=Strict");
    const Cookie = signupCookie.split(";")[0];
    const payload = { ...signupBody, verifier };
    expect((await post("/signup/complete", payload, undefined, { Cookie, Origin: NEXADLY_ORIGINS.signup })).status).toBe(401);
    expect((await post("/signup/complete", payload, undefined, { Cookie, Origin: NEXADLY_ORIGINS.login })).status).toBe(200);
  });
});

describe("Google sign-in over HTTP", () => {
  it("requires the same browser and consumes Google state and local handoff once", async () => {
    fixture.accounts.set("google_oidc:google-sub", { id: "confirmed", userId: fixture.userB.id });
    const start = await startLogin();
    expect(start.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Lax/);
    expect((await callback(start, false)).headers.get("location")).toContain("error=google_state");
    expect(fixture.exchange).not.toHaveBeenCalled();
    const result = handoff(await callback(start));
    expect((await callback(start)).headers.get("location")).toContain("error=google_state");
    expect((await post("/complete", { ...result, verifier: "B".repeat(43) })).status).toBe(401);
    expect((await post("/complete", result)).status).toBe(200);
    expect((await post("/complete", result)).status).toBe(401);
    expect(fixture.issue).toHaveBeenCalledTimes(1);
    expect(fixture.issue).toHaveBeenCalledWith("user-b", "BUSINESS_ADMIN", "tenant-b", 2);
    expect(fixture.notifyLogin).toHaveBeenCalledTimes(1);
    expect(fixture.notifyLogin).toHaveBeenCalledWith(expect.objectContaining({
      userId: "user-b", tenantId: "tenant-b", name: "Demo Owner", at: expect.any(Date),
    }));
  });

  it("rejects legacy and unlinked Google accounts even with an existing matching email", async () => {
    fixture.accounts.set("google:google-sub", { id: "legacy", userId: fixture.userA.id });
    const response = await callback(await startLogin());
    expect(response.headers.get("location")).toContain("error=google_no_account");
    expect(fixture.issue).not.toHaveBeenCalled();
  });

  it("requires password confirmation and never reassigns an enrolled subject across tenants", async () => {
    expect((await post("/link", { password: "wrong", challenge }, "local-b")).status).toBe(401);
    const b = await link("local-b");
    expect((await post("/link/complete", b, "local-b")).status).toBe(200);
    const a = await link("local-a");
    expect((await post("/link/complete", a, "local-a")).status).toBe(403);
    expect(fixture.accounts.get("google_oidc:google-sub")?.userId).toBe(fixture.userB.id);
    expect(fixture.audit).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-b", userId: "user-b" }));
  });

  it("requires the same authenticated account when completing the connection", async () => {
    const b = await link("local-b");
    expect((await post("/link/complete", b, "local-a")).status).toBe(401);
    expect(fixture.accounts.size).toBe(0);
  });

  it("blocks a suspended tenant before handing off a Google sign-in", async () => {
    fixture.userB.tenant.status = "SUSPENDED";
    fixture.accounts.set("google_oidc:google-sub", { id: "confirmed", userId: fixture.userB.id });
    const response = await callback(await startLogin());
    expect(response.headers.get("location")).toContain("error=google_no_account");
    expect(fixture.issue).not.toHaveBeenCalled();
  });

  it("requires the enrolled second factor and makes the resulting challenge one-use", async () => {
    fixture.userB.twoFactorEnabled = true;
    fixture.accounts.set("google_oidc:google-sub", { id: "confirmed", userId: fixture.userB.id });
    const complete = await post("/complete", handoff(await callback(await startLogin())));
    const { data } = await complete.json();
    expect(data).toEqual({ pendingToken: expect.any(String), method: "TOTP" });
    expect(fixture.issue).not.toHaveBeenCalled();
    expect(fixture.notifyLogin).not.toHaveBeenCalled();
    expect((await post("/2fa-verify", { pendingToken: data.pendingToken, code: "000000" })).status).toBe(401);
    expect(fixture.notifyLogin).not.toHaveBeenCalled();
    expect((await post("/2fa-verify", { pendingToken: data.pendingToken, code: "123456" })).status).toBe(200);
    expect((await post("/2fa-verify", { pendingToken: data.pendingToken, code: "123456" })).status).toBe(401);
    expect(fixture.issue).toHaveBeenCalledTimes(1);
    expect(fixture.notifyLogin).toHaveBeenCalledTimes(1);
    expect(fixture.verify).toHaveBeenCalledWith("user-b", "123456", "TOTP");
  });

  it("reports email OTP cooldown and only acknowledges a newly dispatched code", async () => {
    fixture.userB.twoFactorEnabled = true;
    fixture.userB.twoFactorMethod = "EMAIL";
    fixture.accounts.set("google_oidc:google-sub", { id: "confirmed", userId: fixture.userB.id });
    const complete = await post("/complete", handoff(await callback(await startLogin())));
    const { data } = await complete.json();
    expect(data.method).toBe("EMAIL");
    fixture.sendOtp.mockResolvedValueOnce(false);
    expect((await post("/2fa-resend", { pendingToken: data.pendingToken })).status).toBe(429);
    expect((await post("/2fa-resend", { pendingToken: data.pendingToken })).status).toBe(200);
  });

  it.each([
    { family: "nexadly", origins: NEXADLY_ORIGINS, foreign: NEXTEDLY_ORIGINS },
    { family: "nextedly", origins: NEXTEDLY_ORIGINS, foreign: NEXADLY_ORIGINS },
  ])("binds the $family hosted handoff to its API host, login origin and cookie", async ({ family, origins, foreign }) => {
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
    vi.stubEnv("API_URL", origins.api);
    fixture.accounts.set("google_oidc:google-sub", { id: "confirmed", userId: fixture.userB.id });
    const start = await startLogin();
    expect(new URL(start.headers.get("location")!).searchParams.get("redirect_uri")).toBe(`${origins.api}/api/v1/auth/google/callback`);
    const response = await callback(start);
    expect(response.headers.get("location")).toBe(`${origins.login}/auth/google/callback`);
    const cookie = response.headers.getSetCookie().find((entry) => entry.startsWith(`__Host-${family}-google-handoff=`))!;
    expect(cookie).toContain("HttpOnly; Secure; SameSite=Strict");
    expect(cookie).not.toContain("Domain=");
    const Cookie = cookie.split(";")[0];
    expect((await post("/complete", { verifier }, undefined, { Origin: origins.login })).status).toBe(401);
    expect((await post("/complete", { verifier }, undefined, { Origin: foreign.login, Cookie })).status).toBe(401);
    expect((await post("/complete", { verifier }, undefined, { Origin: origins.login, Cookie, "X-Forwarded-Host": new URL(foreign.api).hostname })).status).toBe(403);
    expect((await post("/complete", { verifier }, undefined, { Origin: origins.login, Cookie })).status).toBe(200);
  });

  it("keeps OAuth state isolated when deployments share Redis", async () => {
    vi.stubEnv("NEXTEDLY_SPLIT_ORIGINS", "true");
    vi.stubEnv("API_URL", NEXTEDLY_ORIGINS.api);
    fixture.accounts.set("google_oidc:google-sub", { id: "confirmed", userId: fixture.userB.id });
    const legacy = await startLogin();
    vi.stubEnv("API_URL", NEXADLY_ORIGINS.api);
    expect((await callback(legacy)).headers.get("location")).toBe(`${NEXADLY_ORIGINS.login}/login?error=google_state`);
    expect(fixture.exchange).not.toHaveBeenCalled();
    vi.stubEnv("API_URL", NEXTEDLY_ORIGINS.api);
    expect((await callback(legacy)).headers.get("location")).toBe(`${NEXTEDLY_ORIGINS.login}/auth/google/callback`);
  });
});
