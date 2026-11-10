import { expect, test, type Page } from "@playwright/test";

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
const loginButton = /log in|sign in/i;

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
  await page.setViewportSize({ width: 390, height: 844 });
  const { signups } = await mockAuth(page, baseURL!, "BUSINESS_ADMIN");
  await page.goto("/login?billing=1&plan=GROWTH");
  const create = page.getByRole("link", { name: "Create account", exact: true });
  await expect(create).toBeInViewport();
  await expect(create).toHaveAttribute("href", "/signup?billing=1&plan=GROWTH");
  await create.click();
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
  expect(logins).toEqual([{ email: "person@example.test", password: "demo-password" }]);
});

test("Account owner sign-in keeps the chosen plan when opening Subscription", async ({ page, baseURL }) => {
  const { logins } = await mockAuth(page, baseURL!, "BUSINESS_ADMIN");
  await page.goto("/login?billing=1&plan=PRO");
  await page.getByLabel("Email", { exact: true }).fill("person@example.test");
  await page.getByLabel("Password", { exact: true }).fill("demo-password");
  await page.getByRole("button", { name: loginButton }).click();
  await expect(page).toHaveURL(new URL("/dashboard/billing?billing=1&plan=PRO", baseURL).toString());
  expect(logins).toEqual([{ email: "person@example.test", password: "demo-password" }]);
});
