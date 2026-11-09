import { expect, test, type Page } from "@playwright/test";

const signupPath = "/api/v1/whatsapp/embedded-signup";
const primary = { wabaId: "10001", phoneNumberId: "20001" };
const replacement = { wabaId: "10002", phoneNumberId: "20002" };

interface MockMetaWindow extends Window {
  finishMockMetaSignup?: (response: { authResponse: { code: string } }) => void;
}

async function mockSettings(page: Page, baseURL: string, options: {
  saved?: boolean;
  hasToken?: boolean;
  directBilling?: boolean;
  reconnectConflict?: boolean;
} = {}) {
  const config = {
    wabaId: options.saved === false ? null : primary.wabaId,
    phoneNumberId: options.saved === false ? null : primary.phoneNumberId,
    displayPhoneNumber: options.saved === false ? null : "+1 202 555 0101",
    hasAccessToken: options.hasToken ?? true,
    metaBillingDirect: options.directBilling ?? false,
    tokenExpiryWarning: "expired",
    tokenExpiresAt: "2020-01-01T00:00:00Z",
  };
  const signupWrites: Array<{ path: string; body: unknown }> = [];
  const pageOrigin = new URL(baseURL).origin;

  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "mock-workspace-access");
    Object.defineProperty(window, "FB", {
      value: {
        init() {},
        login(callback: MockMetaWindow["finishMockMetaSignup"]) {
          (window as MockMetaWindow).finishMockMetaSignup = callback;
        },
      },
    });
  });

  await page.route("**/*", async (route) => {
    const request = route.request();
    const { pathname, origin } = new URL(request.url());
    if (!pathname.startsWith("/api/v1/")) {
      if (origin === pageOrigin) await route.continue();
      else await route.abort();
      return;
    }

    const headers = {
      "Access-Control-Allow-Origin": pageOrigin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers });
      return;
    }
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });

    switch (pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "operator", tenantId: "fixture", email: "operator@example.test", name: "Operator", role: "BUSINESS_ADMIN" } });
      case "/api/v1/whatsapp/config":
        return success(config);
      case "/api/v1/whatsapp/config/meta-billing/recheck":
        return success({ status: "available" });
      case "/api/v1/whatsapp/numbers":
        return success([]);
      case "/api/v1/whatsapp/numbers/capacity":
        return success({ limit: null, used: config.phoneNumberId ? 1 : 0 });
      case `${signupPath}/config`:
        return success({ appId: "mock-app", configId: "mock-config" });
      case `${signupPath}/reconnect`:
      case signupPath: {
        const body = request.postDataJSON();
        signupWrites.push({ path: pathname, body });
        if (pathname.endsWith("/reconnect") && options.reconnectConflict) {
          return route.fulfill({ headers, status: 409, json: { success: false, error: { code: "CONFLICT", message: "The saved primary number changed. Reload settings and try again." } } });
        }
        Object.assign(config, {
          hasAccessToken: true, wabaId: body.wabaId, phoneNumberId: body.phoneNumberId,
          metaBillingDirect: pathname === signupPath || config.metaBillingDirect,
          tokenExpiryWarning: "ok", tokenExpiresAt: "2099-01-01T00:00:00Z",
        });
        return success({ webhookSubscribed: true });
      }
      default:
        return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside this fixture." } } });
    }
  });

  await page.goto("/whatsapp-settings");
  return signupWrites;
}

async function completeMetaPopup(page: Page, selection: typeof primary | null) {
  await page.evaluate((assets) => {
    const finish = (window as MockMetaWindow).finishMockMetaSignup;
    if (!finish) throw new Error("Meta popup was not launched");
    window.dispatchEvent(new MessageEvent("message", {
      origin: "https://www.facebook.com",
      data: assets
        ? { type: "WA_EMBEDDED_SIGNUP", event: "FINISH", data: { waba_id: assets.wabaId, phone_number_id: assets.phoneNumberId } }
        : { type: "WA_EMBEDDED_SIGNUP", event: "CANCEL" },
    }));
    if (assets) finish({ authResponse: { code: "mock-meta-code" } });
  }, selection);
}

test("reconnect refreshes only the exact primary number and keeps Meta billing available", async ({ page, baseURL }) => {
  const writes = await mockSettings(page, baseURL!, { directBilling: true });
  await expect(page.getByText("Meta reports messaging is available for this account.")).toBeVisible();

  await page.getByRole("button", { name: "Reconnect primary number" }).click();
  await expect(page.getByRole("button", { name: "Reconnecting…" })).toBeDisabled();
  await completeMetaPopup(page, primary);

  await expect(page.getByText("Primary WhatsApp number reconnected. Meta confirmed the webhook subscription.")).toBeVisible();
  await expect(page.getByText("Access token has expired.")).toBeHidden();
  await expect(page.getByRole("button", { name: "Recheck now" })).toBeEnabled();
  await expect(page.getByText("Meta reports messaging is available for this account.")).toBeVisible();
  expect(writes).toEqual([{ path: `${signupPath}/reconnect`, body: { code: "mock-meta-code", ...primary } }]);
});

test("reconnect is available without a token and rejects a different account, number, or cancelled popup before posting", async ({ page, baseURL }) => {
  const writes = await mockSettings(page, baseURL!, { hasToken: false, reconnectConflict: true });
  const reconnect = page.getByRole("button", { name: "Reconnect primary number" });
  for (const selection of [{ ...primary, wabaId: replacement.wabaId }, { ...primary, phoneNumberId: replacement.phoneNumberId }]) {
    await reconnect.click();
    await completeMetaPopup(page, selection);
    await expect(page.getByRole("alert").filter({ hasText: "Choose the saved primary WhatsApp account and phone number" })).toBeVisible();
  }
  await reconnect.click();
  await completeMetaPopup(page, null);
  await expect(page.getByRole("alert").filter({ hasText: "WhatsApp setup was cancelled" })).toBeVisible();
  await expect(reconnect).toBeEnabled();
  expect(writes).toEqual([]);

  await reconnect.click();
  await completeMetaPopup(page, primary);
  await expect(page.getByRole("alert").filter({ hasText: "The saved primary number changed" })).toBeVisible();
  await expect(reconnect).toBeEnabled();
  expect(writes).toEqual([{ path: `${signupPath}/reconnect`, body: { code: "mock-meta-code", ...primary } }]);
});

test("existing-app and provider-move choices offer guidance without opening standard Meta signup", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const writes = await mockSettings(page, baseURL!, { saved: false });
  const choices = page.getByRole("region", { name: "Choose how to connect" });
  await expect(choices.getByRole("heading", { name: "Connect a new number" })).toBeVisible();
  await expect(choices.getByRole("button", { name: "Connect with Meta" })).toBeEnabled();

  const coexistenceSupport = choices.getByRole("link", { name: "Ask about Coexistence" });
  await expect(coexistenceSupport).toBeHidden();
  await choices.getByText("Keep using the WhatsApp Business app", { exact: true }).click();
  await expect(choices.getByText(/Self-serve setup is pending/)).toBeVisible();
  await expect(coexistenceSupport).toHaveAttribute("href", "/dashboard/support");

  await choices.getByText("Move a number from another provider", { exact: true }).click();
  await expect(choices.getByText(/Keep your current connection active/)).toBeVisible();
  await expect(choices.getByRole("link", { name: "Ask about a provider move" })).toHaveAttribute("href", "/dashboard/support");

  expect(await page.evaluate(() => Boolean((window as MockMetaWindow).finishMockMetaSignup))).toBe(false);
  expect(writes).toEqual([]);
});

for (const saved of [false, true]) {
  test(`uses full signup for ${saved ? "deliberate primary replacement" : "the first connection"}`, async ({ page, baseURL }) => {
    const writes = await mockSettings(page, baseURL!, { saved });
    if (saved) {
      await expect(page.getByRole("button", { name: "Open full Meta setup" })).toBeHidden();
      await page.getByText("Full Meta setup and primary replacement", { exact: true }).click();
    } else {
      await expect(page.getByRole("button", { name: "Reconnect primary number" })).toHaveCount(0);
    }
    await page.getByRole("button", { name: saved ? "Open full Meta setup" : "Connect with Meta" }).click();
    await completeMetaPopup(page, replacement);
    await expect(page.getByText("WhatsApp account connected. Finish phone registration and Meta payment setup below.")).toBeVisible();
    expect(writes).toEqual([{ path: signupPath, body: { code: "mock-meta-code", ...replacement } }]);
  });
}
