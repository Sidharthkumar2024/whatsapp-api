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
      if (url.pathname === "/api/v1/conversations") data = [{ id: "queue-chat", channel: "WHATSAPP", isActive: true,
        lastMessageAt: "2026-12-03T18:00:00Z", lastInboundAt: null, lastOutboundAt: null, slaBreachedAt: null,
        contact: { id: "queue-contact", name: "Queue Customer", phoneNumber: "+15555550100" },
        messages: [{ id: "queue-message", content: "Can we change my appointment?", direction: "INBOUND" }] }];
      if (url.pathname === "/api/v1/notifications/unread-count") data = { count: 0 };
      if (url.pathname === "/api/v1/workforce/me/heartbeat") { heartbeats += 1; data = { config: { availability: "AVAILABLE", livePresenceEnabled: true }, liveOnline: true }; }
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
    const queueRow = page.getByRole("link").filter({ has: page.getByText("Queue Customer", { exact: true }) });
    for (const state of ["hover", "focus"] as const) {
      if (state === "hover") await queueRow.hover();
      else { await page.mouse.move(0, 0); await queueRow.focus(); }
      for (const text of ["Queue Customer", "Can we change my appointment?"]) {
        const colors = await queueRow.getByText(text, { exact: true }).evaluate((element) => {
          // A hover transition can still be transparent. Measure the rendered
          // background through its ancestors, not transparent black as opaque.
          let result = [0, 0, 0, 0];
          const behind = (layer: number[]) => {
            const alpha = result[3] + layer[3] * (1 - result[3]);
            if (alpha > 0) result = [
              ...result.slice(0, 3).map((channel, index) =>
                (channel * result[3] + layer[index] * layer[3] * (1 - result[3])) / alpha),
              alpha,
            ];
          };
          for (let current: Element | null = element; current && result[3] < 1; current = current.parentElement) {
            const channels = (getComputedStyle(current).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
            if (channels.length >= 3) behind([channels[0], channels[1], channels[2], channels[3] ?? 1]);
          }
          if (result[3] < 1) behind([255, 255, 255, 1]);
          return { foreground: getComputedStyle(element).color, background: `rgb(${result.slice(0, 3).join(", ")})` };
        });
        expect(contrast(colors.foreground, colors.background), `Queue ${state} ${text} contrast`).toBeGreaterThanOrEqual(4.5);
      }
      if (state === "hover" && process.env.NEXAFLOW_ACCEPTANCE_SCREENSHOTS === "1") await page.screenshot({ path: test.info().outputPath(`nexa-agent-queue-hover-${theme}.png`), fullPage: true });
    }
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

test("Agent uses verified partner branding and retries unavailable presence", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  let failed = true;
  let heartbeats = 0;
  await page.addInitScript(() => localStorage.setItem("nx_access", "agent-portal-fixture"));
  await page.route("**/api/v1/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (pathname === "/api/v1/auth/me") return route.fulfill({ headers, json: { success: true, data: { user: { id: "agent", tenantId: "business", role: "AGENT", name: "Support Agent", email: "agent@example.test" } } } });
    if (pathname === "/api/v1/public/portal-status") return route.fulfill({ headers, json: { success: true, data: { found: true, asleep: false, signupsOpen: false, brand: { name: "Bloom Support", logoUrl: null } } } });
    if (pathname === "/api/v1/workforce/me/heartbeat") {
      heartbeats += 1;
      return route.fulfill({ status: failed ? 503 : 200, headers, json: failed
        ? { success: false, error: { message: "Presence temporarily unavailable" } }
        : { success: true, data: { config: { availability: "BUSY", livePresenceEnabled: true }, liveOnline: true } } });
    }
    return route.fulfill({ headers, json: { success: true, data: pathname === "/api/v1/notifications/unread-count" ? { count: 0 } : [] } });
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/agent/home");
  await expect(page.locator("aside").getByText("Bloom Support", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Agent account" }).getByRole("status")).toHaveText("Presence could not be refreshed");
  await expect(page.getByText("Available", { exact: true })).toHaveCount(0);
  failed = false;
  await page.getByRole("button", { name: "Retry availability" }).click();
  await expect(page.locator("header").getByText("Busy", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Agent account" }).getByRole("status")).toHaveText("Live presence active");
  expect(heartbeats).toBeGreaterThan(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("header").getByText("Bloom Support", { exact: true })).toBeVisible();
});
