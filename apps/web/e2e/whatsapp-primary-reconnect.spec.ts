import { expect, test, type Page } from "@playwright/test";

const signupPath = "/api/v1/whatsapp/embedded-signup";
const primary = { wabaId: "10001", phoneNumberId: "20001" };
const replacement = { wabaId: "10002", phoneNumberId: "20002" };

interface MockMetaWindow extends Window {
  metaExtras?: unknown;
  finishMockMetaSignup?: (response: { authResponse: { code: string } }) => void;
}

async function mockSettings(page: Page, baseURL: string, options: {
  saved?: boolean;
  hasToken?: boolean;
  directBilling?: boolean;
  reconnectConflict?: boolean;
  secondary?: boolean;
  primaryHealth?: { calls: number; connected: boolean };
  invalidHealth?: boolean;
  metaUnavailable?: boolean;
  rejectFirstPin?: boolean; registration?: { registration: string; registrationMessage?: string };
  onBusinessApp?: boolean;
} = {}) {
  const config = {
    wabaId: options.saved === false ? null : primary.wabaId,
    phoneNumberId: options.saved === false ? null : primary.phoneNumberId,
    displayPhoneNumber: options.saved === false ? null : "+1 202 555 0101",
    hasAccessToken: options.hasToken ?? true,
    metaBillingDirect: options.directBilling ?? false,
    tokenExpiryWarning: options.primaryHealth ? "ok" : "expired",
    tokenExpiresAt: options.primaryHealth ? "2099-01-01T00:00:00Z" : "2020-01-01T00:00:00Z",
  };
  const signupWrites: Array<{ path: string; body: unknown }> = [];
  const numbersPath = "/api/v1/whatsapp/numbers";
  const primaryNumber = { ...primary, id: "primary-number", displayPhoneNumber: "+1 202 555 0101", label: "Primary line", isPrimary: true, status: "ACTIVE" };
  const extra = { ...replacement, id: "extra-number", displayPhoneNumber: "+1 202 555 0102", label: "Extra line", isPrimary: false, status: "ACTIVE", createdAt: "2026-11-12T12:00:00Z" };
  let extraAdded = false;
  const appLink = { connectedAt: new Date().toISOString(), disconnectedAt: null, contactsAdded: 42, contactsRequested: true, historyRequested: false, historyProgress: null as number | null, historyDeclined: false };
  let extraStatus = "PENDING";
  let rejectPin = Boolean(options.rejectFirstPin);
  const pageOrigin = new URL(baseURL).origin;

  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "mock-workspace-access");
    Object.defineProperty(window, "FB", {
      value: {
        init() {},
        login(callback: MockMetaWindow["finishMockMetaSignup"], login?: { extras?: unknown }) {
          (window as MockMetaWindow).finishMockMetaSignup = callback;
          (window as MockMetaWindow).metaExtras = login?.extras;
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
      case "/api/v1/whatsapp/config/register":
        signupWrites.push({ path: pathname, body: request.postDataJSON() });
        if (options.primaryHealth) options.primaryHealth.connected = true;
        return success({ registered: true });
      case "/api/v1/whatsapp/numbers":
        if (options.onBusinessApp) return success(config.phoneNumberId ? [{ ...primaryNumber, businessApp: appLink }] : []);
        return success(options.secondary || options.primaryHealth ? [primaryNumber, ...(extraAdded ? [extra] : [])] : []);
      case `${numbersPath}/${primaryNumber.id}/health`: {
        if (!options.primaryHealth) return success(null);
        options.primaryHealth.calls++;
        const { connected } = options.primaryHealth;
        return success({ status: connected ? "available" : "unavailable", checkedAt: "2026-11-13T12:00:00Z",
          phoneStatus: connected ? "CONNECTED" : null, reason: connected ? null : options.invalidHealth ? "invalid_credentials" : "meta_unavailable" });
      }
      case `${numbersPath}/${extra.id}/health`:
        return success({ status: "available", checkedAt: "2026-11-13T12:00:00Z", phoneStatus: extraStatus, messagingStatus: extraStatus === "CONNECTED" ? "AVAILABLE" : "BLOCKED" });
      case `${numbersPath}/embedded-signup`:
      case `${numbersPath}/${extra.id}/embedded-signup`:
        signupWrites.push({ path: pathname, body: request.postDataJSON() });
        extraAdded = true;
        if (options.registration?.registration === "registered") extraStatus = "CONNECTED";
        return success({ ...options.registration, id: extra.id, webhookSubscribed: pathname.includes(extra.id) || !!options.onBusinessApp, onBusinessApp: options.onBusinessApp });
      case `${numbersPath}/${extra.id}/overview`:
        return success({ number: extra, health: { status: "unavailable", reason: "meta_unavailable", checkedAt: "2026-11-13T12:00:00Z" }, events: [], last30Days: { sent: 0, failed: 0, openChats: 0 } });
      case `${numbersPath}/${primaryNumber.id}/business-app/import`:
        signupWrites.push({ path: pathname, body: request.postDataJSON() });
        Object.assign(appLink, { historyRequested: true, historyProgress: 30 });
        return success({ requested: true });
      case `${numbersPath}/${extra.id}/register`:
        signupWrites.push({ path: pathname, body: request.postDataJSON() });
        if (rejectPin) {
          rejectPin = false;
          return route.fulfill({ headers, status: 400, json: { success: false, error: { code: "BAD_REQUEST", message: "The two-step PIN does not match." } } });
        }
        extraStatus = "CONNECTED";
        return success({ registered: true });
      case "/api/v1/whatsapp/numbers/capacity":
        return success({ limit: null, used: config.phoneNumberId ? 1 : 0 });
      case `${signupPath}/config`:
        return success(options.metaUnavailable ? null : { appId: "mock-app", configId: "mock-config" });
      case `${signupPath}/reconnect`:
      case signupPath: {
        const body = request.postDataJSON();
        signupWrites.push({ path: pathname, body });
        if (pathname.endsWith("/reconnect") && options.reconnectConflict) {
          return route.fulfill({ headers, status: 409, json: { success: false, error: { code: "CONFLICT", message: "The saved primary number changed. Reload settings and try again." } } });
        }
        Object.assign(config, {
          hasAccessToken: true, wabaId: body.wabaId, phoneNumberId: body.phoneNumberId ?? primary.phoneNumberId,
          metaBillingDirect: pathname === signupPath || config.metaBillingDirect,
          tokenExpiryWarning: "ok", tokenExpiresAt: "2099-01-01T00:00:00Z",
        });
        return success({ ...options.registration, webhookSubscribed: true, phoneNumberId: config.phoneNumberId, onBusinessApp: options.onBusinessApp });
      }
      default:
        return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside this fixture." } } });
    }
  });

  await page.goto(options.secondary ? "/whatsapp-numbers" : "/whatsapp-settings");
  return signupWrites;
}

test("extra number onboarding and credential refresh use separate scoped endpoints", async ({ page, baseURL }) => {
  const writes = await mockSettings(page, baseURL!, { secondary: true });
  await page.getByRole("button", { name: "Add number", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Choose how to add another number" })).toBeVisible();
  expect(writes).toEqual([]);
  await page.getByRole("button", { name: "Connect now", exact: true }).click();
  await completeMetaPopup(page, replacement);
  await page.getByRole("dialog", { name: "Last step: register your number" }).getByRole("button", { name: "Do this later" }).click();
  await expect(page.getByText("Number access saved, but it stays pending at Meta until you finish registration. Open the number to retry the webhook subscription.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Primary line/ })).toBeVisible();
  const extraCard = page.locator("li").filter({ has: page.getByRole("link", { name: /Extra line/ }) });
  await extraCard.getByRole("link", { name: "Reconnect", exact: true }).filter({ visible: true }).click();
  await expect(page.getByRole("tab", { name: "Connection" })).toHaveAttribute("aria-selected", "true", { timeout: 15_000 });
  await page.getByRole("button", { name: "Refresh Meta connection" }).click();
  await completeMetaPopup(page, replacement);
  await expect(page.getByText("Meta access refreshed and webhook subscription confirmed. Check registration and messaging readiness below.")).toBeVisible();
  await page.getByText("Register this number at Meta", { exact: true }).click();
  await page.getByLabel("Meta two-step PIN").fill("012345");
  await page.getByRole("button", { name: "Register number" }).click();
  await expect(page.getByText("Meta confirmed registration for this number.")).toBeVisible();
  await expect(page.getByLabel("Meta two-step PIN")).toHaveValue("");
  expect(writes).toEqual([
    { path: "/api/v1/whatsapp/numbers/embedded-signup", body: { code: "mock-meta-code", ...replacement } },
    { path: "/api/v1/whatsapp/numbers/extra-number/embedded-signup", body: { code: "mock-meta-code", ...replacement } },
    { path: "/api/v1/whatsapp/numbers/extra-number/register", body: { pin: "012345" } },
  ]);
});

test("a new number asks for its PIN right after Facebook connect and leaves Pending once registered", async ({ page, baseURL }) => {
  const writes = await mockSettings(page, baseURL!, { secondary: true, rejectFirstPin: true });
  await page.getByRole("button", { name: "Add number", exact: true }).click();
  await page.getByRole("button", { name: "Connect now", exact: true }).click();
  await completeMetaPopup(page, replacement);
  const step = page.getByRole("dialog", { name: "Last step: register your number" });
  const pin = step.getByLabel("Meta two-step PIN");
  await expect(pin).toBeVisible();
  expect(writes).toHaveLength(1);
  await page.screenshot({ path: test.info().outputPath("register-step.png") });
  await pin.fill("111111");
  await step.getByRole("button", { name: "Register number" }).click();
  await expect(step.getByRole("alert")).toHaveText("The two-step PIN does not match.");
  await pin.fill("012345");
  await step.getByRole("button", { name: "Register number" }).click();
  await expect(step).toBeHidden();
  const card = page.locator("li").filter({ has: page.getByRole("link", { name: /Extra line/ }) });
  await expect(card.getByText("Connected", { exact: true })).toBeVisible();
  await expect(card.getByRole("link", { name: "Finish registration" })).toHaveCount(0);
});

test("postponed registration stays visible on the number card", async ({ page, baseURL }) => {
  const writes = await mockSettings(page, baseURL!, { secondary: true });
  await page.getByRole("button", { name: "Add number", exact: true }).click();
  await page.getByRole("button", { name: "Connect now", exact: true }).click();
  await completeMetaPopup(page, replacement);
  await page.getByRole("button", { name: "Do this later" }).click();
  const card = page.locator("li").filter({ has: page.getByRole("link", { name: /Extra line/ }) });
  await expect(card.getByText("Pending at Meta", { exact: true })).toBeVisible();
  await expect(card.getByRole("link", { name: "Finish registration" })).toHaveAttribute("href", "/whatsapp-numbers/extra-number?tab=connection#register-number");
  expect(writes).toHaveLength(1);
});

test("a registered number finishes right after Facebook connect without asking for a PIN", async ({ page, baseURL }) => {
  const writes = await mockSettings(page, baseURL!, { secondary: true, registration: { registration: "registered" } });
  await page.getByRole("button", { name: "Add number", exact: true }).click();
  await page.getByRole("button", { name: "Connect now", exact: true }).click();
  await completeMetaPopup(page, replacement);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const card = page.locator("li").filter({ has: page.getByRole("link", { name: /Extra line/ }) });
  await expect(card.getByText("Connected", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
});

test("a number with an existing PIN explains why and asks only for that PIN", async ({ page, baseURL }) => {
  await mockSettings(page, baseURL!, { secondary: true, registration: { registration: "needs_pin", registrationMessage: "This number already has a two-step PIN." } });
  await page.getByRole("button", { name: "Add number", exact: true }).click();
  await page.getByRole("button", { name: "Connect now", exact: true }).click();
  await completeMetaPopup(page, replacement);
  const step = page.getByRole("dialog", { name: "Last step: register your number" });
  await expect(step.getByRole("alert")).toHaveText("This number already has a two-step PIN.");
  await expect(step.getByRole("button", { name: "Register number" })).toBeDisabled();
  await step.getByLabel("Meta two-step PIN").fill("012345");
  await step.getByRole("button", { name: "Register number" }).click();
  await expect(step).toBeHidden();
});

test("the first number is registered with no PIN, and a pending one registers in one click", async ({ page, baseURL }) => {
  const writes = await mockSettings(page, baseURL!, { saved: false, registration: { registration: "registered" } });
  await page.getByRole("button", { name: "Connect now" }).click();
  await completeMetaPopup(page, replacement);
  await expect(page.getByText("WhatsApp account connected and the number is registered at Meta.")).toBeVisible();
  const registration = page.locator("#number-registration");
  await registration.getByText("Set up or retry registration", { exact: true }).click();
  await registration.getByRole("button", { name: "Register number" }).click();
  await expect(registration.getByRole("status")).toHaveText("Meta confirmed phone registration.");
  expect(writes[1]).toEqual({ path: "/api/v1/whatsapp/config/register", body: { phoneNumberId: replacement.phoneNumberId } });
});

for (const theme of ["light", "dark"] as const) test(`a number kept in the Business app connects without a PIN and shows its import in ${theme}`, async ({ page, baseURL }) => {
  await page.emulateMedia({ colorScheme: theme });
  await page.addInitScript(value => localStorage.setItem("nx_theme", value), theme);
  await page.setViewportSize({ width: 390, height: 844 });
  const writes = await mockSettings(page, baseURL!, { saved: false, onBusinessApp: true, primaryHealth: { calls: 0, connected: true } });
  await page.getByRole("button", { name: "Connect Business app number" }).click();
  await page.waitForFunction(() => Boolean((window as MockMetaWindow).finishMockMetaSignup));
  expect(await page.evaluate(() => (window as MockMetaWindow).metaExtras)).toEqual({ setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" });
  await page.evaluate(() => {
    window.dispatchEvent(new MessageEvent("message", { origin: "https://www.facebook.com", data: { type: "WA_EMBEDDED_SIGNUP", event: "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING", data: { waba_id: "10001" } } }));
    (window as MockMetaWindow).finishMockMetaSignup!({ authResponse: { code: "mock-meta-code" } });
  });
  await expect(page.getByText(/Your WhatsApp Business app number is connected/)).toBeVisible();
  await expect(page.getByLabel("Meta two-step PIN")).toHaveCount(0);
  const status = page.getByRole("region", { name: "WhatsApp Business app", exact: true });
  await expect(status.getByText("42 new contacts added")).toBeVisible();
  await status.getByRole("button", { name: "Import past chats" }).click();
  await expect(status.getByText("Importing, 30% done")).toBeVisible();
  await status.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath(`business-app-${theme}.png`) });
  expect(writes).toEqual([
    { path: signupPath, body: { code: "mock-meta-code", wabaId: "10001", businessApp: true } },
    { path: "/api/v1/whatsapp/numbers/primary-number/business-app/import", body: { type: "history" } },
  ]);
});

test("adding a Business app number skips registration", async ({ page, baseURL }) => {
  await mockSettings(page, baseURL!, { secondary: true, onBusinessApp: true });
  await page.getByRole("button", { name: "Add number", exact: true }).click();
  await page.getByRole("button", { name: "Connect Business app number" }).click();
  await completeMetaPopup(page, replacement);
  await expect(page.getByRole("dialog", { name: "Last step: register your number" })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Choose how to add another number" })).toBeHidden();
});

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

test("registration recovers after a reload using the same Meta status check as the primary number card", async ({ page, baseURL }) => {
  const primaryHealth = { calls: 0, connected: false };
  const writes = await mockSettings(page, baseURL!, { directBilling: true, primaryHealth });
  const registration = page.locator("#number-registration");
  await expect(page.getByText("Meta reports messaging is available for this account.")).toBeVisible();
  await expect(registration.getByText("Meta reports this number is connected to Cloud API.")).toHaveCount(0);
  await expect(page.getByText("Meta health is currently unavailable for this number.")).toBeVisible();
  await expect(registration.getByText(/Meta has not confirmed the phone status/)).toBeVisible();
  await registration.getByText("Set up or retry registration", { exact: true }).click();
  await registration.getByLabel("Six-digit PIN").fill("012345");
  await registration.getByRole("button", { name: "Register number" }).click();
  await expect(registration.getByRole("status")).toHaveText("Meta confirmed phone registration.");
  // The number card re-reads Meta without a reload.
  await expect(page.locator("#whatsapp-numbers dd").filter({ hasText: /^CONNECTED$/ })).toBeVisible();

  await page.reload();
  await expect(registration.getByRole("status")).toHaveText("Meta reports this number is connected to Cloud API.");
  await expect(registration.getByLabel("Six-digit PIN")).toHaveCount(0);
  await expect(page.locator("#whatsapp-numbers dd").filter({ hasText: /^CONNECTED$/ })).toBeVisible();
  expect(primaryHealth.calls).toBe(3);
  expect(writes).toEqual([{ path: "/api/v1/whatsapp/config/register", body: { phoneNumberId: primary.phoneNumberId, pin: "012345" } }]);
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

test("existing-app and provider-move choices are clear before Meta opens", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const writes = await mockSettings(page, baseURL!, { saved: false });
  const choices = page.getByRole("region", { name: "Choose how to connect" });
  await expect(choices.getByRole("heading", { name: "Connect a new number" })).toBeVisible();
  await expect(choices.getByRole("button", { name: "Connect now" })).toBeEnabled();

  await expect(choices.getByRole("button", { name: "Connect Business app number" })).toBeEnabled();
  await expect(choices.getByRole("heading", { name: "Keep using the WhatsApp Business app", exact: true })).toBeVisible();
  await choices.getByText("How this works", { exact: true }).click();
  await expect(choices.getByText(/confirm on your phone/)).toBeVisible();

  await choices.getByText("Before you move", { exact: true }).click();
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
    await page.getByRole("button", { name: saved ? "Open full Meta setup" : "Connect now" }).click();
    await completeMetaPopup(page, replacement);
    await expect(page.getByText("WhatsApp account connected. Last step: register the number below. It stays pending at Meta until then.")).toBeVisible();
    await expect(page.locator("#number-registration").getByLabel("Six-digit PIN")).toBeInViewport();
    expect(writes).toEqual([{ path: signupPath, body: { code: "mock-meta-code", ...replacement } }]);
  });
}


test("expired or revoked Meta credentials explain reconnection instead of a transient retry", async ({ page, baseURL }) => {
  const writes = await mockSettings(page, baseURL!, { directBilling: true, primaryHealth: { calls: 0, connected: false }, invalidHealth: true });
  await expect(page.getByText(/Meta has rejected this number’s access token/)).toBeVisible();
  await expect(page.getByText(/Reconnect with Meta or update the connection credentials before checking again/)).toBeVisible();
  expect(writes).toEqual([]);
});

for (const theme of ["light", "dark"] as const) test(`extra-number chooser stays available without platform OAuth in mobile ${theme}`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme);
  await page.emulateMedia({ colorScheme: theme });
  const writes = await mockSettings(page, baseURL!, { secondary: true, metaUnavailable: true });
  await page.getByRole("button", { name: "Add number", exact: true }).click();
  const choices = page.getByRole("dialog", { name: "Choose how to add another number" });
  await expect(choices).toBeVisible();
  await expect(choices.getByRole("button", { name: "Connect now", exact: true })).toBeDisabled();
  await expect(choices.getByRole("status")).toContainText("needs platform setup");
  await expect(choices.getByText(/manual/i)).toHaveCount(0);
  expect(await choices.evaluate(e => e.getBoundingClientRect().right <= innerWidth && e.getBoundingClientRect().left >= 0)).toBe(true);
  if (process.env.CONNECTION_SCREENSHOTS) await choices.screenshot({ path: `${process.env.CONNECTION_SCREENSHOTS}/extra-number-${theme}-390.png` });
  await choices.getByRole("button", { name: "Close number setup options" }).click();
  await expect(choices).toBeHidden();
  await page.getByRole("button", { name: "Add number", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(choices).toBeHidden();
  expect(writes).toEqual([]);
});


test("Settings numbers panel adds an extra number only through Meta sign-in", async ({ page, baseURL }) => {
  const writes = await mockSettings(page, baseURL!, { primaryHealth: { calls: 0, connected: false }, directBilling: true });
  const panel = page.getByRole("region", { name: "WhatsApp numbers", exact: true });
  await panel.getByRole("button", { name: "Add number", exact: true }).click();
  const choices = page.getByRole("dialog", { name: "Choose how to add another number" });
  await expect(choices.getByRole("button", { name: "Connect now", exact: true })).toBeEnabled();
  expect(writes).toEqual([]);
  await expect(choices.getByRole("textbox")).toHaveCount(0);
  await expect(panel.getByRole("button", { name: /manually/i })).toHaveCount(0);
  expect(writes).toEqual([]);
});
