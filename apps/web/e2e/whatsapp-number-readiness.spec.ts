import { expect, test, type Page } from "@playwright/test";

async function fixture(page: Page, baseURL: string, secondary = false) {
  const origin = new URL(baseURL).origin;
  const number = { id: "primary-number", phoneNumberId: "123456789", displayPhoneNumber: "+1 202 555 0101", wabaId: "234567890", label: "Primary line", isPrimary: !secondary, status: "ACTIVE", createdAt: "2026-12-01T00:00:00Z" };
  const state = {
    phoneStatus: "CONNECTED" as string | null,
    healthAvailable: true,
    messagingStatus: "AVAILABLE",
    failHealth: false,
    failOverview: false,
    failRefreshAfterDeregister: false,
    failDeregister: false,
    holdDeregister: false,
    releaseDeregister: null as (() => void) | null,
    writes: [] as Array<{ path: string; body: unknown }>,
  };
  const health = () => ({
    status: state.healthAvailable ? "available" : "unavailable", checkedAt: new Date().toISOString(),
    qualityRating: "GREEN", messagingLimit: "TIER_2K", phoneStatus: state.phoneStatus,
    nameStatus: "APPROVED", verificationStatus: "VERIFIED", messagingStatus: state.messagingStatus,
    reason: state.healthAvailable ? null : "meta_unavailable",
  });
  await page.addInitScript(() => localStorage.setItem("nx_access", "number-feedback-fixture"));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const unavailable = (message: string) => route.fulfill({ status: 503, headers, json: { success: false, error: { code: "UNAVAILABLE", message } } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" } });
    if (path === "/api/v1/channel-availability") return ok({ channels: { WHATSAPP: true }, updatedAt: null });
    if (path === "/api/v1/whatsapp/config") return ok({ wabaId: number.wabaId, phoneNumberId: number.phoneNumberId, hasAccessToken: true, metaBillingDirect: true, metaBusinessId: "345678901", displayPhoneNumber: number.displayPhoneNumber, tokenExpiryWarning: "ok" });
    if (path === "/api/v1/whatsapp/config/meta-billing/recheck") return ok({ status: "unknown" });
    if (path === "/api/v1/whatsapp/numbers") return ok([number]);
    if (path === "/api/v1/whatsapp/numbers/capacity") return ok({ limit: 1, used: 1 });
    if (path === `/api/v1/whatsapp/numbers/${number.id}/overview`) return state.failOverview ? unavailable("Number status could not be refreshed.") : ok({ number, health: health(), events: [], last30Days: { sent: 0, failed: 0, openChats: 0 } });
    if (path === `/api/v1/whatsapp/numbers/${number.id}/health`) return state.failHealth ? unavailable("Meta health could not be checked.") : ok(health());
    if (path === `/api/v1/whatsapp/numbers/${number.id}` && request.method() === "PATCH") {
      const body = request.postDataJSON();
      state.writes.push({ path, body });
      if (body.status === "ACTIVE") number.status = "ACTIVE";
      return ok(number);
    }
    if (path === `/api/v1/whatsapp/numbers/${number.id}/register`) {
      state.writes.push({ path, body: request.postDataJSON() });
      return route.fulfill({ status: 400, headers, json: { success: false, error: { code: "BAD_REQUEST", message: "Meta did not register this number. Check its two-step PIN." } } });
    }
    if (path === `/api/v1/whatsapp/numbers/${number.id}/deregister`) {
      state.writes.push({ path, body: request.postDataJSON() });
      if (state.holdDeregister) await new Promise<void>(resolve => { state.releaseDeregister = resolve; });
      if (state.failDeregister) return unavailable("Meta did not confirm deregistration. Check the number status before retrying.");
      state.phoneStatus = "DISCONNECTED";
      state.failOverview = state.failRefreshAfterDeregister;
      return ok(null);
    }
    if (path === `/api/v1/whatsapp/numbers/${number.id}/profile/photo` && request.method() === "PUT") { state.writes.push({ path, body: "binary" }); return ok({ about: "Sample", description: "Fictional profile", address: "", email: "", websites: [], vertical: "OTHER" }); }
    if (path === `/api/v1/whatsapp/numbers/${number.id}/profile`) return ok({ about: "Sample", description: "Fictional profile", address: "", email: "", websites: [], vertical: "OTHER", profilePictureUrl: "/brand/nexadly-app-192.png" });
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  return { state, number };
}

for (const theme of ["light", "dark"] as const) {
  test(`saved number readiness and visible health feedback in ${theme}`, async ({ page, baseURL }) => {
    const { number, state } = await fixture(page, baseURL!);
    state.phoneStatus = "PENDING";
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(theme => { localStorage.setItem("nx-theme", theme); }, theme);
    await page.goto("/whatsapp-numbers");
    await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", theme);
    const card = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: number.label, exact: true }) });
    await expect(card.getByText("Not checked", { exact: true }).first()).toBeVisible();
    await expect(card.getByText("Connected", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Refresh from Meta", exact: true }).click();
    await expect(card.getByText("Pending at Meta", { exact: true })).toBeVisible();
    await expect(card.locator("span.bg-amber-500")).toBeVisible();
    state.phoneStatus = "CONNECTED"; state.messagingStatus = "BLOCKED";
    await page.getByRole("button", { name: "Refresh from Meta", exact: true }).click();
    await expect(card.getByText("Messaging blocked", { exact: true })).toBeVisible();
    await expect(card.locator("span.bg-emerald-500")).toHaveCount(0);
    state.messagingStatus = "AVAILABLE";
    await page.getByRole("button", { name: "Refresh from Meta", exact: true }).click();
    await expect(card.getByText("Connected", { exact: true })).toBeVisible();
    await expect(card.locator("span.bg-emerald-500")).toBeVisible();
    state.phoneStatus = "PENDING";
    await page.getByRole("button", { name: "Refresh from Meta", exact: true }).click();
    await expect(card.getByText("Pending at Meta", { exact: true })).toBeVisible();
    await card.getByRole("button", { name: "View health details", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Health check", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Phone verification");
    await expect(dialog).toContainText(/verified/i);
    await page.keyboard.press("Escape");
    state.failOverview = true;
    await card.getByRole("button", { name: "View health details", exact: true }).click();
    await expect(dialog).toContainText("Number status could not be refreshed.");
    await page.keyboard.press("Escape");
    expect(state.writes).toEqual([]);
    expect(await page.locator("body").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: `../../outputs/whatsapp-number-status-ui-2026-12-14/numbers-${theme}-390.png`, fullPage: true });
  });
}

test("detail readiness, browser-only default and safe profile-photo feedback", async ({ page, baseURL }) => {
  const { number, state } = await fixture(page, baseURL!);
  state.phoneStatus = "PENDING";
  await page.goto(`/whatsapp-numbers/${number.id}`);
  await expect(page.getByText("Pending at Meta", { exact: true })).toBeVisible();
  await expect(page.getByText("Verified", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Settings", exact: true }).click();
  await expect(page.getByText(/does not change your primary Meta number/)).toBeVisible();
  await page.getByRole("button", { name: "Make Inbox default", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Default Inbox number saved for this browser.");
  expect(state.writes).toEqual([]);
  await page.getByRole("tab", { name: "Profile", exact: true }).click();
  const photo = page.locator('input[type="file"][accept="image/jpeg,image/png"]');
  await photo.setInputFiles({ name: "invalid.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
  await expect(page.getByRole("alert").filter({ hasText: "JPEG or PNG photo" })).toContainText("JPEG or PNG photo up to 5 MB");
  expect(state.writes).toEqual([]);
  await photo.setInputFiles({ name: "sample.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlWQAAAAASUVORK5CYII=", "base64") });
  await expect(page.getByRole("status")).toContainText("Meta accepted the profile photo. It may take a moment to appear");
  await expect(page.getByAltText("WhatsApp business profile photo", { exact: true })).toHaveAttribute("src", "/brand/nexadly-app-192.png");
  expect(state.writes).toEqual([{ path: `/api/v1/whatsapp/numbers/${number.id}/profile/photo`, body: "binary" }]);
  await page.getByRole("tab", { name: "Connection", exact: true }).click();
  await expect(page.locator("#reconnect-number")).toContainText("Pending at Meta");
  await expect(page.locator("#reconnect-number").getByRole("button", { name: "View health details" })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(await page.locator("body").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: "../../outputs/whatsapp-number-status-ui-2026-12-14/connection-light-1440.png", fullPage: true });
});

test("Pending secondary number exposes registration without automatically registering", async ({ page, baseURL }) => {
  const { number, state } = await fixture(page, baseURL!, true);
  state.phoneStatus = "PENDING";
  state.messagingStatus = "BLOCKED";
  await page.goto(`/whatsapp-numbers/${number.id}`);
  await page.getByRole("tab", { name: "Connection", exact: true }).click();
  await expect(page.locator("#reconnect-number")).toContainText("do not complete Cloud API registration");
  await expect(page.locator("#register-number")).toHaveAttribute("open", "");
  const pin = page.getByLabel("Meta two-step PIN", { exact: true });
  await expect(pin).toBeVisible();
  // An empty PIN is allowed (the server sets one); a partial PIN is not.
  await expect(page.getByRole("button", { name: "Register number", exact: true })).toBeEnabled();
  await pin.fill("123");
  await expect(page.getByRole("button", { name: "Register number", exact: true })).toBeDisabled();
  expect(state.writes).toEqual([]);
  await pin.fill("123456"); // Fictional PIN; every API request is intercepted by this fixture.
  await page.getByRole("button", { name: "Register number", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Meta did not register this number." })).toContainText("Check its two-step PIN");
  await expect(pin).toHaveValue("");
  await expect(page.getByText("Pending at Meta", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ path: `/api/v1/whatsapp/numbers/${number.id}/register`, body: { pin: "123456" } }]);
});

test("enabling a saved connection does not claim Meta reconnection or register the number", async ({ page, baseURL }) => {
  const { number, state } = await fixture(page, baseURL!, true);
  number.status = "DISABLED";
  state.phoneStatus = "PENDING";
  state.messagingStatus = "BLOCKED";
  await page.goto(`/whatsapp-numbers/${number.id}`);
  await page.getByRole("tab", { name: "Move / Disconnect", exact: true }).click();
  await page.getByRole("button", { name: "Enable saved connection", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Saved connection enabled in Nexadly. Check Meta registration");
  await expect(page.getByRole("status")).not.toContainText("Number reconnected");
  await page.getByRole("tab", { name: "Connection", exact: true }).click();
  await expect(page.getByText("Pending at Meta", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ path: `/api/v1/whatsapp/numbers/${number.id}`, body: { status: "ACTIVE" } }]);
});
