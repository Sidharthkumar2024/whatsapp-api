import { expect, test, type Locator, type Page } from "@playwright/test";

type Theme = "light" | "dark";
async function fixture(page: Page, baseURL: string, theme: Theme, connected: boolean) {
  const origin = new URL(baseURL).origin;
  const state = { failed: false, billing: "action_required", writes: [] as string[] };
  await page.addInitScript(theme => {
    localStorage.setItem("nx_access", "setup-warning-fixture");
    localStorage.setItem("nx-theme", theme);
  }, theme);
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") state.writes.push(path);
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const unavailable = () => route.fulfill({ headers, status: 503, json: { success: false, error: { message: "Fixture status temporarily unavailable" } } });
    if (path === "/api/v1/auth/me") return ok({
      user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Fixture owner", email: "owner@example.test" },
      features: { campaigns: true, channelWhatsApp: true }, products: { campaigns: true },
    });
    if (path === "/api/v1/channel-availability") return ok({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null });
    if (path === "/api/v1/whatsapp/config") return state.failed ? unavailable() : ok({
      wabaId: connected ? "business-account" : null, phoneNumberId: connected ? "primary-number" : null,
      hasAccessToken: connected, metaBillingDirect: connected, metaBusinessId: "123456",
      displayPhoneNumber: connected ? "+91 90000 00001" : null,
      tokenExpiryWarning: "ok", tokenExpiresAt: null, lastSyncError: null,
    });
    if (path === "/api/v1/whatsapp/config/meta-billing/recheck") return ok({ status: state.billing, errorCode: state.billing === "action_required" ? "131042" : undefined });
    if (path === "/api/v1/whatsapp/numbers") return ok([]);
    if (path === "/api/v1/whatsapp/numbers/capacity") return ok({ limit: 1, used: connected ? 1 : 0 });
    if (path === "/api/v1/review-requests/config") return state.failed ? unavailable() : ok({
      sender: { billing: "META_DIRECT", configured: false, phoneNumberId: "", error: "Connect and verify your own WhatsApp number." }, templates: [],
    });
    if (path === "/api/v1/review-requests") return state.failed ? unavailable() : ok({
      campaigns: [], totals: { recipients: 0, sent: 0, delivered: 0, read: 0, failed: 0 },
    });
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  return state;
}

async function expectReadableRed(notice: Locator) {
  await expect(notice).toBeVisible();
  const appearance = await notice.getByRole("paragraph").first().evaluate(element => {
    const style = getComputedStyle(element);
    const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luminance = (color: string) => {
      const [r, g, b] = rgb(color).map(value => { const c = value / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
      return .2126 * r + .7152 * g + .0722 * b;
    };
    let surface = element.parentElement;
    while (surface && ["transparent", "rgba(0, 0, 0, 0)"].includes(getComputedStyle(surface).backgroundColor)) surface = surface.parentElement;
    const background = surface ? getComputedStyle(surface).backgroundColor : "rgb(255, 255, 255)";
    const [low, high] = [luminance(style.color), luminance(background)].sort((a, b) => a - b);
    return { channels: rgb(style.color), contrast: (high + .05) / (low + .05), weight: Number(style.fontWeight) };
  });
  const [red, green, blue] = appearance.channels;
  expect(red).toBeGreaterThan(green * 1.3);
  expect(red).toBeGreaterThan(blue * 1.15);
  expect(appearance.contrast).toBeGreaterThanOrEqual(4.5);
  expect(appearance.weight).toBeGreaterThanOrEqual(700);
}

for (const theme of ["light", "dark"] as const) {
  test(`new WhatsApp setup stays neutral, cards align and a failed status load stays unknown in ${theme}`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!, theme, false);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/whatsapp-settings");
    const notice = page.getByRole("status").filter({ hasText: "Choose how to connect and start messaging." });
    await expect(notice).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "WhatsApp account is not connected" })).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 1000 });
    const choices = page.getByRole("region", { name: "Choose how to connect", exact: true });
    const cards = await choices.getByRole("article").all();
    expect(cards).toHaveLength(3);
    const bounds = await Promise.all(cards.map(card => card.boundingBox()));
    expect(bounds.every(Boolean)).toBe(true);
    expect(Math.max(...bounds.map(box => box!.height)) - Math.min(...bounds.map(box => box!.height))).toBeLessThanOrEqual(1);
    expect(Math.max(...bounds.map(box => box!.y)) - Math.min(...bounds.map(box => box!.y))).toBeLessThanOrEqual(1);
    const actions = [choices.getByRole("button", { name: "Connect now", exact: true }), choices.getByRole("button", { name: "Connect Business app number", exact: true }), choices.getByRole("link", { name: "Ask about a provider move", exact: true })];
    const actionBounds = await Promise.all(actions.map(action => action.boundingBox()));
    expect(actionBounds.every(Boolean)).toBe(true);
    expect(Math.max(...actionBounds.map(box => box!.y + box!.height)) - Math.min(...actionBounds.map(box => box!.y + box!.height))).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(notice.getByRole("link", { name: "Choose how to connect" })).toHaveAttribute("href", "#number-setup-options");
    await notice.getByRole("link", { name: "Choose how to connect" }).click();
    await expect(page).toHaveURL(/#number-setup-options$/);
    expect(state.writes).toEqual([]);
    state.failed = true;
    await page.reload();
    await expect(page.getByText("Status unavailable", { exact: true })).toBeVisible();
    await expect(notice).toHaveCount(0);
    await expect(page.getByText(/no (payment )?card|missing (payment )?card/i)).toHaveCount(0);
  });

  test(`only a Meta-confirmed billing problem becomes a red payment warning in ${theme}`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!, theme, true);
    await page.goto("/whatsapp-settings");
    const payment = page.locator("#meta-payment");
    const warning = payment.getByRole("alert");
    await expectReadableRed(warning);
    await expect(warning).toContainText("Meta reports a billing issue (131042)");
    const manager = payment.getByRole("link", { name: "Add payment method in WhatsApp Manager" });
    await expect(manager).toHaveAttribute("href", "https://business.facebook.com/wa/manage/?business_id=123456");
    await expect(manager).toHaveAttribute("rel", "noopener noreferrer");
    state.billing = "unknown";
    await payment.getByRole("button", { name: "Recheck now", exact: true }).click();
    await expect(payment.getByText("Payment status has not been confirmed by Meta.")).toBeVisible();
    await expect(warning).toHaveCount(0);
    await expect(page.getByText(/no (payment )?card|missing (payment )?card/i)).toHaveCount(0);
    state.billing = "available";
    await payment.getByRole("button", { name: "Recheck now", exact: true }).click();
    await expect(payment.getByText("Meta reports messaging is available for this account.")).toBeVisible();
    await expect(warning).toHaveCount(0);
    expect(state.writes).toEqual(Array(3).fill("/api/v1/whatsapp/config/meta-billing/recheck"));
  });

  test(`Ask for Reviews highlights an unconfigured sender without inventing payment status in ${theme}`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!, theme, false);
    await page.goto("/review-requests");
    const sender = page.getByRole("region", { name: "Your WhatsApp sender" });
    const warning = sender.getByRole("alert");
    await expectReadableRed(warning);
    await expect(warning).toContainText("Connect and verify your own WhatsApp number.");
    await expect(sender.getByRole("link", { name: "Open WhatsApp settings" })).toHaveAttribute("href", "/whatsapp-settings");
    await expect(page.getByRole("button", { name: "Send review requests", exact: true })).toBeDisabled();
    state.failed = true;
    await page.reload();
    await expect(sender).toContainText("WhatsApp sender status could not be checked.");
    await expect(warning).toHaveCount(0);
    await expect(page.getByText(/no (payment )?card|missing (payment )?card/i)).toHaveCount(0);
    expect(state.writes).toEqual([]);
  });
}
