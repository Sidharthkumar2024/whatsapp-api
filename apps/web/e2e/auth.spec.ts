import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";

// Smoke tests for the auth surface. These are intentionally tight — they
// don't try to verify every error message; they verify the user-visible
// surfaces render without crashing and the happy-path login → dashboard
// redirect works.
//
// Tests that require real credentials (full login flow) read
// PLAYWRIGHT_TEST_EMAIL + PLAYWRIGHT_TEST_PASSWORD from the env. When
// missing, those tests skip rather than fail — keeps CI green on PRs
// that don't have access to the staging secrets.

const testEmail = process.env.PLAYWRIGHT_TEST_EMAIL;
const testPassword = process.env.PLAYWRIGHT_TEST_PASSWORD;
const loginButton = /^(log in|sign in)$/i;

async function mockAuth(
  page: Page,
  baseURL: string,
  role: "BUSINESS_ADMIN" | "AGENT",
  loginError?: "INVALID_CREDENTIALS" | "EMAIL_NOT_VERIFIED",
) {
  const origin = new URL(baseURL).origin;
  const user = { id: "auth-fixture", tenantId: "demo-workspace", name: "Demo User", email: "person@example.test", role };
  const logins: unknown[] = [];
  const signups: unknown[] = [];
  const verificationResends: unknown[] = [];
  await page.routeWebSocket((url) => url.pathname.startsWith("/realtime"), (socket) => socket.close());
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (new URL(request.url()).pathname) {
      case "/api/v1/auth/login":
        logins.push(request.postDataJSON());
        if (loginError) {
          return route.fulfill({
            headers,
            status: loginError === "INVALID_CREDENTIALS" ? 401 : 403,
            json: { success: false, error: { code: loginError, message: "Sign-in failed" } },
          });
        }
        return success({ user, accessToken: "demo-access", refreshToken: "demo-refresh" });
      case "/api/v1/auth/resend-verification":
        verificationResends.push(request.postDataJSON());
        if (verificationResends.length === 1) {
          return route.fulfill({
            headers,
            status: 503,
            json: { success: false, error: { code: "SERVICE_UNAVAILABLE", message: "Email delivery is temporarily unavailable." } },
          });
        }
        return success({ message: "If the account is waiting for verification, a fresh email has been sent." });
      case "/api/v1/auth/signup":
        signups.push(request.postDataJSON());
        return success({ user, message: "Check your email for your verification link." });
      case "/api/v1/auth/verify-email":
        return success({ message: "Email verified." });
      case "/api/v1/auth/me":
        return success({ user });
      case "/api/v1/conversations":
        return success([]);
      default:
        return route.fulfill({ headers, status: 404, json: { success: false, error: { code: "NOT_FOUND", message: "Outside the auth fixture." } } });
    }
  });
  return { logins, signups, verificationResends };
}

async function mockGoogleSignup(page: Page, baseURL: string, mode: "complete" | "cancel" | "disabled") {
  const origins = {
    signup: "https://signup.nexadly.com",
    login: "https://login.nexadly.com",
    whatsapp: "https://whatsapp.nexadly.com",
    api: "https://api.nexadly.com",
  };
  const starts: string[] = [];
  const completes: Array<{ payload: { verifier: string; companyName: string; selectedPlanName?: string }; cookie?: string }> = [];
  const sessions: unknown[] = [];
  const browserAccess = `header.${Buffer.from(JSON.stringify({ platformSessionId: "fixture", exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url")}.signature`;
  await page.routeWebSocket((url) => url.pathname.startsWith("/realtime"), (socket) => socket.close());
  // Next dev streams React hydration metadata over HMR. Keep that socket
  // local when this fixture gives the page a virtual production hostname.
  await page.routeWebSocket((url) => url.hostname.endsWith(".nexadly.com") && url.pathname === "/_next/hmr", (socket) => {
    const { pathname, search } = new URL(socket.url());
    const upstreamUrl = new URL(pathname + search, baseURL);
    upstreamUrl.protocol = upstreamUrl.protocol === "https:" ? "wss:" : "ws:";
    const upstream = new WebSocket(upstreamUrl);
    upstream.binaryType = "arraybuffer";
    upstream.addEventListener("message", ({ data }) => socket.send(typeof data === "string" ? data : Buffer.from(data as ArrayBuffer)));
    upstream.addEventListener("close", () => socket.close());
    upstream.addEventListener("error", () => socket.close());
    socket.onMessage((message) => { if (upstream.readyState === WebSocket.OPEN) upstream.send(message); });
    socket.onClose(() => upstream.close());
  });
  await page.route(/^https:\/\/(signup|login|whatsapp)\.nexadly\.com\//, async (route) => {
    const { hostname, pathname, search } = new URL(route.request().url());
    if (hostname === "whatsapp.nexadly.com" && pathname === "/dashboard/billing") {
      return route.fulfill({ contentType: "text/html", body: "<h1>Subscription fixture</h1>" });
    }
    // A prefetch can still be in flight when the test ends and closes the page.
    try {
      const response = await route.fetch({ url: new URL(pathname + search, baseURL).href, headers: { ...route.request().headers(), host: hostname }, maxRedirects: 0 });
      await route.fulfill({ response });
    } catch (error) {
      if (!page.isClosed() && !/has been closed/.test(String(error))) throw error;
    }
  });
  await page.route(`${origins.api}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = {
      "Access-Control-Allow-Origin": request.headers().origin ?? origins.login,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/google/enabled":
        return success({ enabled: true, signupEnabled: mode !== "disabled", signupOrigin: origins.signup, webOrigin: origins.login, startUrl: `${origins.api}/api/v1/auth/google` });
      case "/api/v1/auth/google/signup/start": {
        starts.push(url.href);
        const destination = mode === "cancel" ? `${origins.signup}/signup?error=google_denied` : `${origins.login}/auth/google/callback?signup=1`;
        // A fresh document navigation stays inside Playwright routing. A
        // mocked HTTP redirect could bypass the virtual host interception.
        return route.fulfill({ contentType: "text/html", body: `<script>location.replace(${JSON.stringify(destination)})</script>` });
      }
      case "/api/v1/auth/google/signup/complete":
        completes.push({ payload: request.postDataJSON(), cookie: (await request.allHeaders()).cookie });
        return success({ accessToken: "signup-access", refreshToken: "signup-refresh" });
      case "/api/v1/auth/platform-session/establish":
        sessions.push(request.postDataJSON());
        return success({ accessToken: browserAccess });
      case "/api/v1/auth/platform-session/access":
        return success({ accessToken: browserAccess });
      case "/api/v1/auth/me":
        return success({ user: { id: "google-fixture", tenantId: "business-fixture", name: "Google Owner", email: "google@example.test", role: "BUSINESS_ADMIN" } });
      default:
        return route.fulfill({ status: 404, headers, json: { success: false, error: { code: "NOT_FOUND", message: "Outside the Google signup fixture." } } });
    }
  });
  return { origins, starts, completes, sessions };
}

test.describe("/login", () => {
  test("renders the sign-in form", async ({ page }) => {
    await page.goto("/login");
    await expect(
      page.getByRole("heading", { level: 1 }).first(),
    ).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: loginButton }),
    ).toBeVisible();
  });

  test("blocks submission with empty fields", async ({ page }) => {
    await page.goto("/login");
    const submit = page.getByRole("button", { name: loginButton });
    // Browser-side validation: required attribute prevents submit and
    // keeps us on /login. We assert by URL rather than checking a
    // specific error string (those vary by browser locale).
    await submit.click();
    await expect(page).toHaveURL(/\/login/);
  });

  test("shows an inline error for bad credentials", async ({ page, baseURL }) => {
    await mockAuth(page, baseURL!, "BUSINESS_ADMIN", "INVALID_CREDENTIALS");
    await page.goto("/login");
    await page.getByLabel(/email/i).fill("nobody@nexaflow.test");
    await page.getByLabel("Password", { exact: true }).fill("definitely-wrong-password");
    await page.getByRole("button", { name: loginButton }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Email or password is incorrect." })).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test("lets an unverified user retry after a verification email fails", async ({ page, baseURL }) => {
    const { verificationResends } = await mockAuth(page, baseURL!, "BUSINESS_ADMIN", "EMAIL_NOT_VERIFIED");
    await page.goto("/login");
    const email = page.getByLabel("Email", { exact: true });
    await email.fill("person@example.test");
    await page.getByLabel("Password", { exact: true }).fill("demo-password");
    await page.getByRole("button", { name: loginButton }).click();

    const resend = page.getByRole("button", { name: "Resend verification email" });
    await resend.click();
    await expect(page.getByRole("alert").filter({ hasText: "Email delivery is temporarily unavailable." })).toBeVisible();
    await expect(resend).toBeEnabled();
    await resend.click();
    await expect(page.getByRole("status").filter({ hasText: "a fresh email has been sent" })).toBeVisible();
    expect(verificationResends).toEqual([{ email: "person@example.test" }, { email: "person@example.test" }]);

    await email.fill("another@example.test");
    await expect(page.getByText(/a fresh email has been sent/)).toHaveCount(0);
  });
});

test.describe("/signup", () => {
  test("renders the sign-up form", async ({ page }) => {
    await page.goto("/signup");
    // The page uses input labels for name, email, password, and company —
    // we just verify the first two render so the route is reachable.
    await expect(page.getByLabel(/work email|email/i)).toBeVisible();
    await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  });
});

test.describe("happy-path login (requires test creds)", () => {
  test.skip(
    !testEmail || !testPassword,
    "Set PLAYWRIGHT_TEST_EMAIL + PLAYWRIGHT_TEST_PASSWORD to run this test.",
  );

  test("signs in and lands on the dashboard", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel(/email/i).fill(testEmail!);
    await page.getByLabel("Password", { exact: true }).fill(testPassword!);
    await page.getByRole("button", { name: loginButton }).click();
    // The auth client redirects to a dashboard route — exact path depends
    // on the user's role, so we match the broad set rather than pinning
    // to /dashboard.
    await expect(page).toHaveURL(/\/(dashboard|partner|tenants|leads)/, {
      timeout: 15_000,
    });
  });
});

test("Create account is visible on mobile and carries the selected plan through verification", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const { signups } = await mockAuth(page, baseURL!, "BUSINESS_ADMIN");
  await page.goto("/login?billing=1&plan=GROWTH");
  const create = page.getByRole("link", { name: "Create account", exact: true });
  await expect(create).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(create).toHaveAttribute("href", "/signup?billing=1&plan=GROWTH");
  await create.click();
  await expect(page.getByRole("heading", { name: "Create an account", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await expect(page.getByText("Start on Free")).toBeVisible();
  await expect(page.getByText(/Selected plan: GROWTH/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Compare plans" })).toHaveAttribute("href", "/pricing");
  await expect(page.getByRole("link", { name: "Log in", exact: true })).toHaveAttribute("href", "/login?billing=1&plan=GROWTH");

  await page.locator("#signup-name").fill("Demo User");
  await page.locator("#signup-company").fill("Demo Company");
  await page.locator("#signup-email").fill("person@example.test");
  const password = page.getByLabel("Password", { exact: true });
  await password.fill("demo-password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(password).toHaveAttribute("type", "password");
  expect(signups).toEqual([]);

  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("Check your email for your verification link.")).toBeVisible();
  await expect(page.getByRole("link", { name: /back to login|back to log in/i })).toHaveAttribute("href", "/login?billing=1&plan=GROWTH");
  expect(signups).toEqual([{ name: "Demo User", companyName: "Demo Company", email: "person@example.test", password: "demo-password", selectedPlanName: "GROWTH" }]);
});

test("signup preserves form fields and permits retry after a mail outage", async ({ page, baseURL }) => {
  const { signups } = await mockAuth(page, baseURL!, "BUSINESS_ADMIN");
  const message = "We couldn't send the verification email. Please try again in a few minutes.";
  let failed = false;
  await page.route("**/api/v1/auth/signup", async (route) => {
    if (failed || route.request().method() !== "POST") return route.fallback();
    failed = true;
    return route.fulfill({
      status: 503,
      headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin },
      json: { success: false, error: { code: "EMAIL_DELIVERY_UNAVAILABLE", message } },
    });
  });

  await page.goto("/signup?billing=1&plan=GROWTH");
  await page.locator("#signup-name").fill("Demo User");
  await page.locator("#signup-company").fill("Demo Company");
  await page.locator("#signup-email").fill("person@example.test");
  await page.getByLabel("Password", { exact: true }).fill("demo-password");
  const submit = page.getByRole("button", { name: "Create account", exact: true });
  await submit.click();
  await expect(page.getByRole("alert").filter({ hasText: message })).toBeVisible();
  await expect(page.locator("#signup-email")).toHaveValue("person@example.test");
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByText("Check your email for your verification link.")).toBeVisible();
  expect(signups).toEqual([expect.objectContaining({ email: "person@example.test", selectedPlanName: "GROWTH" })]);
});

test("verification success shows a readable login action and keeps the selected plan", async ({ page, baseURL }) => {
  await mockAuth(page, baseURL!, "BUSINESS_ADMIN");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/verify-email?token=fixture&billing=1&plan=GROWTH");

  const continueLink = page.getByRole("link", { name: "Continue to login" });
  await expect(continueLink).toBeInViewport();
  await expect(continueLink).toHaveCSS("background-color", "rgb(21, 128, 61)");
  await expect(continueLink).toHaveCSS("color", "rgb(255, 255, 255)");
  await continueLink.hover();
  await expect(continueLink).toHaveCSS("background-color", "rgb(22, 101, 52)");
  await continueLink.click();
  await expect(page).toHaveURL(new URL("/login?billing=1&plan=GROWTH", baseURL).toString());
});

test("Google signup keeps the chosen plan across hosted origins and establishes the browser session", async ({ page, baseURL }) => {
  const { origins, starts, completes, sessions } = await mockGoogleSignup(page, baseURL!, "complete");
  await page.context().addCookies([{
    name: "__Host-nexadly-google-signup", value: "fixture-handoff", url: origins.api, secure: true, httpOnly: true, sameSite: "Strict",
  }]);
  await page.goto(`${origins.signup}/signup?billing=1&plan=GROWTH&token=discarded`);
  const google = page.getByRole("link", { name: "Create account with Google" });
  await expect(google).toHaveAttribute("href", `${origins.login}/login/google-signup?billing=1&plan=GROWTH`);
  expect(await page.evaluate(() => sessionStorage.getItem("nx_google_login_flow"))).toBeNull();
  await google.click();
  await expect(page).toHaveURL(`${origins.login}/auth/google/callback?signup=1`);
  await expect(page.getByRole("heading", { name: "Finish creating your account" })).toBeVisible();
  await expect(page.getByText("Selected plan: GROWTH")).toBeVisible();
  const create = page.getByRole("button", { name: "Create account" });
  await expect(create).toBeDisabled();
  await page.getByLabel("Company name").fill("  Demo Business  ");
  await create.click();
  await expect(page).toHaveURL(`${origins.whatsapp}/dashboard/billing?billing=1&plan=GROWTH&welcome=1`);
  await expect(page.getByRole("heading", { name: "Subscription fixture" })).toBeVisible();
  expect(completes).toHaveLength(1);
  expect(completes[0].payload).toEqual({ companyName: "Demo Business", selectedPlanName: "GROWTH", verifier: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
  expect(completes[0].cookie).toContain("__Host-nexadly-google-signup=fixture-handoff");
  expect(sessions).toEqual([{ refreshToken: "signup-refresh" }]);
  const start = new URL(starts[0]);
  expect([...start.searchParams]).toEqual([["challenge", createHash("sha256").update(completes[0].payload.verifier).digest("base64url")]]);
});

test("cancelled Google signup recovers the plan and keeps email signup available", async ({ page, baseURL }) => {
  const { origins, completes } = await mockGoogleSignup(page, baseURL!, "cancel");
  await page.goto(`${origins.signup}/signup?billing=1&plan=PRO`);
  await page.getByRole("link", { name: "Create account with Google" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Google signup was cancelled." })).toBeVisible();
  await expect(page.getByText(/Selected plan: PRO/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Log in", exact: true })).toHaveAttribute("href", `${origins.login}/login?billing=1&plan=PRO`);
  await expect(page.getByRole("button", { name: "Create account", exact: true })).toBeEnabled();
  expect(completes).toEqual([]);
  await page.unrouteAll({ behavior: "wait" });
});

test("Google account creation stays hidden when signup is disabled", async ({ page, baseURL }) => {
  const { origins } = await mockGoogleSignup(page, baseURL!, "disabled");
  const availability = page.waitForResponse((response) => response.url().endsWith("/api/v1/auth/google/enabled"));
  await page.goto(`${origins.signup}/signup`);
  await availability;
  await expect(page.getByRole("link", { name: "Create account with Google" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create account", exact: true })).toBeVisible();
});

test("legacy Google signup removes the fragment and offers sign-in for an existing account", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.addInitScript(() => sessionStorage.setItem("nx_google_login_flow", JSON.stringify({
    verifier: "fixture-verifier", mode: "signup", billingIntent: { billing: true, plan: "PRO" },
  })));
  const completions: unknown[] = [];
  await page.route("**/api/v1/auth/google/signup/complete", async (route) => {
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    completions.push(route.request().postDataJSON());
    await route.fulfill({ status: 409, headers, json: { success: false, error: { code: "CONFLICT", message: "This Google account is already registered. Sign in to continue." } } });
  });

  await page.goto("/auth/google/callback#signup=1&ticket=fixture-ticket");
  await expect(page).toHaveURL(`${origin}/auth/google/callback?signup=1`);
  await page.getByLabel("Company name").fill("Demo Business");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This Google account is already registered." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute("href", "/login?billing=1&plan=PRO");
  await expect(page.getByRole("link", { name: "Back to create account" })).toHaveAttribute("href", "/signup?billing=1&plan=PRO");
  expect(completions).toEqual([{ verifier: "fixture-verifier", ticket: "fixture-ticket", companyName: "Demo Business", selectedPlanName: "PRO" }]);
});

test("Agent mode opens the authenticated Agent inbox", async ({ page, baseURL }) => {
  const { logins } = await mockAuth(page, baseURL!, "AGENT");
  await page.goto("/login");
  const mode = page.getByRole("group", { name: "Sign-in mode" });
  await expect(mode.getByRole("button", { name: "Account owner" })).toHaveAttribute("aria-pressed", "true");
  const agent = mode.getByRole("button", { name: "Agent" });
  await agent.press("Enter");
  await expect(agent).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/account your administrator gave you/)).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill("person@example.test");
  await page.getByLabel("Password", { exact: true }).fill("demo-password");
  await page.getByRole("button", { name: loginButton }).click();
  await expect(page).toHaveURL(new URL("/agent/inbox", baseURL).toString());
  const notice = page.getByRole("status").filter({ hasText: "Welcome back" });
  await expect(notice).toBeVisible();
  await page.getByRole("button", { name: "Dismiss sign-in confirmation" }).click();
  await expect(notice).toHaveCount(0);
  expect(logins).toEqual([{ email: "person@example.test", password: "demo-password" }]);
});

test("Account owner sign-in keeps the chosen plan when opening Subscription", async ({ page, baseURL }) => {
  const { logins } = await mockAuth(page, baseURL!, "BUSINESS_ADMIN");
  await page.goto("/login?billing=1&plan=PRO");
  await page.getByLabel("Email", { exact: true }).fill("person@example.test");
  await page.getByLabel("Password", { exact: true }).fill("demo-password");
  await page.getByRole("button", { name: loginButton }).click();
  await expect(page).toHaveURL(new URL("/dashboard/billing?billing=1&plan=PRO", baseURL).toString());
  const notice = page.getByRole("status").filter({ hasText: "Welcome back" });
  await expect(notice).toBeVisible({ timeout: 2000 });
  await expect(notice).toHaveCount(0, { timeout: 5000 });
  await page.reload();
  await expect(page.getByRole("button", { name: "Dismiss sign-in confirmation" })).toHaveCount(0);
  expect(logins).toEqual([{ email: "person@example.test", password: "demo-password" }]);
});
