import { expect, test } from "@playwright/test";

function contrast(foreground: string, background: string): number {
  const luminance = (color: string) => {
    const channels = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map((value) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  };
  const values = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
  return (values[1] + 0.05) / (values[0] + 0.05);
}

for (const theme of ["light", "dark"] as const) {
  test(`Agent account remains readable with presence and navigation in ${theme} mode`, async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    let heartbeats = 0;
    await page.addInitScript((preference) => {
      localStorage.setItem("nx_access", "agent-appearance-fixture");
      localStorage.setItem("nx-theme", preference);
    }, theme);
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
      const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      let data: unknown = null;
      if (url.pathname === "/api/v1/auth/me") data = { user: { id: "agent", tenantId: "business", role: "AGENT", name: "Support Agent", email: "agent@example.test" } };
      if (url.pathname === "/api/v1/conversations") data = [];
      if (url.pathname === "/api/v1/public/portal-status") data = { found: false };
      if (url.pathname === "/api/v1/notifications/unread-count") data = { count: 0 };
      if (url.pathname === "/api/v1/workforce/me/heartbeat") { heartbeats += 1; data = { success: true }; }
      return route.fulfill({ headers, json: { success: true, data } });
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/agent/home");
    await expect(page.getByRole("main").getByRole("heading", { name: "My Queue", exact: true })).toBeVisible();
    const card = page.getByRole("region", { name: "Agent account", exact: true });
    await expect(card).toBeVisible();
    await expect(page.locator("[data-portal-appearance]")).toHaveAttribute("data-portal-appearance", theme);
    const background = await card.evaluate((element) => getComputedStyle(element).backgroundColor);
    for (const name of ["Support Agent", "agent@example.test"]) {
      const foreground = await card.getByText(name, { exact: true }).evaluate((element) => getComputedStyle(element).color);
      expect(contrast(foreground, background), `${name} text contrast`).toBeGreaterThanOrEqual(4.5);
    }
    const presence = card.getByText("Live presence active", { exact: true });
    const presenceColors = await presence.evaluate((element) => ({ foreground: getComputedStyle(element).color, background: getComputedStyle(element).backgroundColor }));
    expect(contrast(presenceColors.foreground, presenceColors.background), "Presence text contrast").toBeGreaterThanOrEqual(4.5);
    await expect(page.locator("aside").getByRole("link", { name: "My Queue", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("aside").getByRole("link", { name: "Inbox", exact: true })).toHaveAttribute("href", "/agent/inbox");
    await expect(card.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
    await expect.poll(() => heartbeats).toBeGreaterThan(0);
    await page.screenshot({ path: test.info().outputPath(`nexa-agent-sidebar-${theme}.png`) });

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(card).not.toBeVisible();
    const navigation = page.getByRole("navigation", { name: "Agent navigation", exact: true });
    await expect(navigation).toBeVisible();
    await expect(navigation.getByRole("link")).toHaveCount(5);
    await expect(navigation.getByRole("link", { name: "My Queue", exact: true })).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("branded agents can retry their queue and open the assigned conversation", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const partnerName = "Maple Partner";
  const logoUrl = `${origin}/brand/nexadly-mark.png?partner=maple`;
  const thread = {
    id: "assigned-chat",
    channel: "WHATSAPP",
    isActive: true,
    lastInboundAt: "2026-11-21T05:00:00.000Z",
    lastMessageAt: "2026-11-21T05:00:00.000Z",
    labels: [],
    contact: { id: "customer", name: "Assigned customer", phoneNumber: "+919000000001" },
    agent: { id: "agent", name: "Support Agent" },
    messages: [],
  };
  let rejectQueue = true;
  await page.addInitScript(() => localStorage.setItem("nx_access", "branded-agent-fixture"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "agent", tenantId: "business", role: "AGENT", name: "Support Agent", email: "agent@example.test" } });
      case "/api/v1/public/portal-status":
        return success({ found: true, asleep: false, signupsOpen: false, brand: { name: partnerName, logoUrl } });
      case "/api/v1/conversations":
        if (rejectQueue && url.searchParams.get("assignedToMe") === "true") {
          return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Try again shortly." } } });
        }
        return success([thread]);
      case `/api/v1/conversations/${thread.id}`:
        return success({ ...thread, messages: [
          { id: "assigned-message", content: "Message from the assigned thread", direction: "INBOUND", createdAt: thread.lastInboundAt },
        ] });
      case "/api/v1/notifications/unread-count":
        return success({ count: 0 });
      default:
        return success([]);
    }
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/agent/home");
  await expect(page.locator("aside").getByText(partnerName, { exact: true })).toBeVisible();
  await expect(page.locator("aside img").first()).toHaveAttribute("src", logoUrl);
  await expect(page.getByRole("alert").filter({ hasText: "assigned conversations" })).toBeVisible();
  await expect(page.getByText("You're all caught up.", { exact: false })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("header").getByText(partnerName, { exact: true })).toBeVisible();
  await expect(page.locator("header img").first()).toHaveAttribute("src", logoUrl);
  rejectQueue = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  const assignedChat = page.getByRole("link", { name: /Assigned customer/ });
  await expect(assignedChat).toHaveAttribute("href", "/agent/inbox?conversation=assigned-chat");
  await assignedChat.click();
  await expect(page).toHaveURL(/\/agent\/inbox\?conversation=assigned-chat$/);
  await expect(page.getByText("Message from the assigned thread", { exact: true })).toBeVisible();
});
