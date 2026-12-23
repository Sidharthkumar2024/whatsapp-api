import { expect, test, type Page } from "@playwright/test";

async function fixture(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  const number = { id: "primary-number", phoneNumberId: "123456789", displayPhoneNumber: "+1 202 555 0101", wabaId: "234567890", label: "Primary line", isPrimary: true, status: "ACTIVE", createdAt: "2026-12-01T00:00:00Z" };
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
    nameStatus: "APPROVED", verificationStatus: "EXPIRED", messagingStatus: state.messagingStatus,
    reason: state.healthAvailable ? null : "meta_unavailable",
  });
  await page.addInitScript(() => localStorage.setItem("nx_access", "number-feedback-fixture"));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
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
    if (path === `/api/v1/whatsapp/numbers/${number.id}/deregister`) {
      state.writes.push({ path, body: request.postDataJSON() });
      if (state.holdDeregister) await new Promise<void>(resolve => { state.releaseDeregister = resolve; });
      if (state.failDeregister) return unavailable("Meta did not confirm deregistration. Check the number status before retrying.");
      state.phoneStatus = "DISCONNECTED";
      state.failOverview = state.failRefreshAfterDeregister;
      return ok(null);
    }
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  return { state, number };
}

for (const condition of ["disconnected", "unavailable", "missing"] as const) {
  test(`deregistration explains ${condition} Meta status without inviting a destructive confirmation`, async ({ page, baseURL }) => {
    const { state, number } = await fixture(page, baseURL!);
    state.phoneStatus = condition === "disconnected" ? "DISCONNECTED" : condition === "missing" ? null : "CONNECTED";
    state.healthAvailable = condition !== "unavailable";
    await page.goto(`/whatsapp-numbers/${number.id}?tab=move`);
    const danger = page.getByRole("region", { name: "Danger zone" });
    await expect(danger.getByRole("button", { name: "Deregister number…", exact: true })).toBeDisabled();
    await expect(danger).toContainText(condition === "disconnected" ? "Meta reports this number is already disconnected." : condition === "missing" ? "Meta did not confirm a phone status." : "Meta phone status is unavailable.");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(state.writes).toEqual([]);
    state.phoneStatus = "CONNECTED";
    state.healthAvailable = true;
    await danger.getByRole("button", { name: "Check status", exact: true }).click();
    await expect(danger.getByRole("button", { name: "Deregister number…", exact: true })).toBeEnabled();
    await danger.getByRole("button", { name: "Deregister number…", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Deregister number?", exact: true }).getByRole("button", { name: "Deregister", exact: true })).toBeDisabled();
    expect(state.writes).toEqual([]);
  });
}

test("deregistration keeps exact-ID confirmation and shows pending, failure and success at the action", async ({ page, baseURL }) => {
  const { state, number } = await fixture(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/whatsapp-numbers/${number.id}?tab=move`);
  const danger = page.getByRole("region", { name: "Danger zone" });
  await danger.getByRole("button", { name: "Deregister number…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Deregister number?", exact: true });
  const typed = dialog.getByLabel("Phone number ID", { exact: true });
  const submit = dialog.getByRole("button", { name: "Deregister", exact: true });
  await typed.fill("987654321");
  await expect(submit).toBeDisabled();
  await typed.fill(number.phoneNumberId);
  state.holdDeregister = true;
  state.failDeregister = true;
  await submit.click();
  await expect(dialog.getByRole("button", { name: "Deregistering…", exact: true })).toBeDisabled();
  await expect(dialog).toContainText("Waiting for Meta to confirm deregistration…");
  await expect.poll(() => Boolean(state.releaseDeregister)).toBe(true);
  state.releaseDeregister!();
  await expect(dialog.getByRole("alert")).toContainText("Meta did not confirm deregistration.");
  expect(state.writes).toHaveLength(1);
  state.holdDeregister = false;
  state.failDeregister = false;
  await submit.click();
  await expect(dialog).toBeHidden();
  await expect(danger.getByRole("status")).toHaveText("Meta confirmed deregistration. Current phone status: Disconnected.");
  await expect(danger.getByRole("status")).toBeInViewport();
  await expect(danger.getByRole("status")).toBeFocused();
  await expect(danger.getByRole("button", { name: "Deregister number…", exact: true })).toBeDisabled();
  expect(state.writes).toEqual(Array(2).fill({ path: `/api/v1/whatsapp/numbers/${number.id}/deregister`, body: { phoneNumberId: number.phoneNumberId } }));
});

test("a failed refresh after Meta success stays unknown and does not invite another deregistration", async ({ page, baseURL }) => {
  const { state, number } = await fixture(page, baseURL!);
  state.failRefreshAfterDeregister = true;
  await page.goto(`/whatsapp-numbers/${number.id}?tab=move`);
  const danger = page.getByRole("region", { name: "Danger zone" });
  await danger.getByRole("button", { name: "Deregister number…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Deregister number?", exact: true });
  await dialog.getByLabel("Phone number ID", { exact: true }).fill(number.phoneNumberId);
  await dialog.getByRole("button", { name: "Deregister", exact: true }).click();
  await expect(danger.getByRole("status")).toContainText("The current phone status could not be checked");
  await expect(danger).toContainText("Meta phone status is unavailable.");
  await expect(danger.getByRole("button", { name: "Deregister number…", exact: true })).toBeDisabled();
  expect(state.writes).toHaveLength(1);
});

test("saved primary credentials do not claim a healthy connection while Meta is disconnected or unknown", async ({ page, baseURL }) => {
  const { state } = await fixture(page, baseURL!);
  state.phoneStatus = "DISCONNECTED";
  await page.goto("/whatsapp-settings");
  const primary = page.locator("#primary-connection");
  await expect(primary.getByText("Disconnected at Meta", { exact: true })).toBeVisible();
  await expect(primary).toContainText("Your connection details are saved, but Meta reports this phone disconnected.");
  await expect(primary.getByText("Connected", { exact: true })).toHaveCount(0);
  state.failHealth = true;
  await page.reload();
  await expect(primary.getByText("Meta status unavailable", { exact: true })).toBeVisible();
  await expect(primary.getByText("Connected", { exact: true })).toHaveCount(0);
  state.failHealth = false;
  state.phoneStatus = null;
  await page.reload();
  await expect(primary.getByText("Meta phone status unknown", { exact: true })).toBeVisible();
  await expect(primary.getByText("Connected", { exact: true })).toHaveCount(0);
  state.phoneStatus = "CONNECTED";
  state.messagingStatus = "BLOCKED";
  await page.reload();
  await expect(primary.getByText("Messaging blocked", { exact: true })).toBeVisible();
  await expect(primary.getByText("Connected", { exact: true })).toHaveCount(0);
  state.messagingStatus = "AVAILABLE";
  await page.reload();
  await expect(primary.getByText("Connected", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([]);
});
