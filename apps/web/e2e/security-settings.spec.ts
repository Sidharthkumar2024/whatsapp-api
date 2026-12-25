import { expect, test, type Page } from "@playwright/test";
import QRCode from "qrcode";

const email = "security@example.test";
const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const otpauthUrl = `otpauth://totp/NexaFlow:${encodeURIComponent(email)}?secret=${secret}&issuer=NexaFlow`;

async function mockSecurity(page: Page, baseURL: string, withQr = true) {
  const origin = new URL(baseURL).origin;
  const qrCodeDataUrl = withQr ? await QRCode.toDataURL(otpauthUrl) : null;
  const writes = { confirm: [] as unknown[], disable: [] as unknown[], google: [] as unknown[] };
  let enabled = false;
  const status = () => ({ enabled, pending: false, method: "TOTP", recoveryCodesRemaining: enabled ? 1 : 0 });
  await page.addInitScript(() => localStorage.setItem("nx_access", "security-fixture-token"));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const failure = (code: number, message: string) => route.fulfill({
      status: code, headers, json: { success: false, error: { code: "BAD_REQUEST", message } },
    });
    switch (path) {
      case "/api/v1/auth/me":
        return success({ user: { id: "operator", tenantId: "test", name: "Test operator", email, role: "BUSINESS_ADMIN" } });
      case "/api/v1/auth/google/enabled":
        return success({ enabled: true, startUrl: `${origin}/api/v1/auth/google`, webOrigin: origin, linkOrigin: origin });
      case "/api/v1/auth/connected-accounts":
      case "/api/v1/auth/login-activity":
        return success([]);
      case "/api/v1/2fa/status":
        return success(status());
      case "/api/v1/2fa/enroll":
        return success({ secret, otpauthUrl, qrCodeDataUrl });
      case "/api/v1/2fa/enroll/confirm": {
        const input = request.postDataJSON();
        writes.confirm.push(input);
        if (input.token !== "012345") return failure(400, "Invalid verification code.");
        enabled = true;
        return success({ ...status(), recoveryCodes: ["ABCD-1234"] });
      }
      case "/api/v1/2fa/disable": {
        const input = request.postDataJSON();
        writes.disable.push(input);
        if (input.token !== "ABCD-1234") return failure(400, "Invalid verification code.");
        enabled = false;
        return success(status());
      }
      case "/api/v1/auth/google/link":
        writes.google.push(request.postDataJSON());
        return success({ ticket: "fixture-link-ticket", startUrl: `${origin}/api/v1/auth/google/link/start` });
      case "/api/v1/auth/google/link/start":
        if (request.method() !== "POST" || request.postData() !== "ticket=fixture-link-ticket") return failure(400, "Wrong handoff.");
        return route.fulfill({ contentType: "text/html", body: "<h1>Google test handoff</h1>" });
      case "/api/v1/whatsapp-notifications":
        return success({
          preference: { phoneNumber: "", loginAlerts: false, inboundReplies: false, reportReady: false },
          costCredits: 1, ownNumber: { connected: false, templates: [] }, platformAvailable: false, templateAvailability: {}, deliveries: [],
        });
      default:
        return failure(404, "Outside this fixture.");
    }
  });
  return writes;
}

test("Security owns Google sign-in and requires the current password", async ({ page, baseURL }) => {
  const writes = await mockSecurity(page, baseURL!);
  await page.goto("/dashboard/settings");
  await expect(page.getByRole("heading", { name: "Account & profile", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /Google sign-in/ })).toHaveCount(0);
  await page.goto("/security#connected-accounts");
  await expect(page).toHaveURL(/\/security#connected-accounts$/);
  const accounts = page.getByRole("region", { name: "Google sign-in", exact: true });
  await expect(accounts).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Security shortcuts" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Google sign-in", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Two-factor authentication", exact: true })).toHaveCount(0);
  await expect(page.locator("main section[aria-labelledby]").first()).toHaveAttribute("id", "connected-accounts");
  const connect = accounts.getByRole("button", { name: "Connect Google" });
  await expect(connect.locator("svg path[fill]")).toHaveCount(4);
  await connect.click();
  const continueToGoogle = accounts.getByRole("button", { name: "Continue to Google" });
  await continueToGoogle.click();
  expect(writes.google).toHaveLength(0);
  await accounts.getByLabel("Current password").fill("disposable-password");
  await continueToGoogle.click();
  await expect(page.getByRole("heading", { name: "Google test handoff" })).toBeVisible();
  expect(writes.google).toEqual([{ password: "disposable-password", challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) }]);
});

test("Authenticator stays off until a six-digit code succeeds and requires a code to turn off", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const writes = await mockSecurity(page, baseURL!);
  await page.goto("/security");
  const twoFactor = page.getByRole("region", { name: "Two-factor authentication" });
  await expect(twoFactor.getByText("OFF", { exact: true })).toBeVisible();
  await twoFactor.getByRole("button", { name: "Use authenticator app" }).click();
  const qr = twoFactor.getByRole("img", { name: "Authenticator setup QR code" });
  await expect(qr).toHaveAttribute("src", /^data:image\/png;base64,/);
  await expect.poll(() => qr.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await twoFactor.getByText("Set up manually").click();
  await expect(twoFactor.getByRole("link", { name: "Open in authenticator app" })).toHaveAttribute("href", otpauthUrl);
  const confirm = twoFactor.getByRole("button", { name: "Confirm & enable" });
  const token = twoFactor.getByLabel("2. Enter the 6-digit code");
  await token.fill("12345");
  await expect(confirm).toBeDisabled();
  await token.fill("000000");
  await confirm.click();
  await expect(page.getByRole("alert").getByText("Invalid verification code.")).toBeVisible();
  await expect(twoFactor.getByText("OFF", { exact: true })).toBeVisible();
  await token.fill("012345");
  await confirm.click();
  await expect(twoFactor.getByText("ON", { exact: true })).toBeVisible();
  await expect(qr).toHaveCount(0);
  await expect(twoFactor.getByText("Save your recovery codes")).toBeVisible();
  expect(writes.confirm).toEqual([{ token: "000000" }, { token: "012345" }]);

  await twoFactor.getByRole("button", { name: "Disable two-factor" }).click();
  const disable = twoFactor.getByRole("button", { name: "Confirm & disable" });
  await expect(disable).toBeDisabled();
  await twoFactor.getByLabel("Current authenticator code or recovery code").fill("ABCD-1234");
  await disable.click();
  await expect(twoFactor.getByText("OFF", { exact: true })).toBeVisible();
  await expect(twoFactor.getByText("Save your recovery codes")).toHaveCount(0);
  expect(writes.disable).toEqual([{ token: "ABCD-1234" }]);
});

test("Manual setup works without a QR and Security links to the WhatsApp sign-in alert preference", async ({ page, baseURL }) => {
  await mockSecurity(page, baseURL!, false);
  await page.goto("/security");
  const twoFactor = page.getByRole("region", { name: "Two-factor authentication" });
  await twoFactor.getByRole("button", { name: "Use authenticator app" }).click();
  await expect(twoFactor.getByText(secret)).toBeVisible();
  await expect(twoFactor.getByRole("img", { name: "Authenticator setup QR code" })).toHaveCount(0);
  await twoFactor.getByRole("button", { name: "Cancel" }).click();
  await expect(twoFactor.getByText(secret)).toHaveCount(0);
  const alerts = page.getByRole("region", { name: "WhatsApp sign-in alerts", exact: true });
  await expect(alerts).toHaveCount(1);
  await expect(page.locator('a[href="/settings/whatsapp-notifications#sign-in-alerts"]')).toHaveCount(1);
  await alerts.getByRole("link", { name: "Manage alerts" }).click();
  await expect(page).toHaveURL(/\/settings\/whatsapp-notifications#sign-in-alerts$/);
  const alertPreference = page.locator("#sign-in-alerts");
  await expect(alertPreference.getByRole("switch", { name: "Successful login" })).not.toBeChecked();
  await expect(alertPreference.getByText("Connect your WhatsApp number")).toBeVisible();
});
