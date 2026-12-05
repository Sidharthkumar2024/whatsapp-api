import { expect, test, type Page } from "@playwright/test";

async function fixture(page: Page, baseURL: string, theme: "light" | "dark", history = true) {
  const origin = new URL(baseURL).origin;
  const writes: string[] = [];
  const chat = { id: "saved-chat", channel: "INSTAGRAM", contact: { id: "contact", name: "Saved Instagram customer", phoneNumber: "instagram:account:sender", optedOut: false }, messages: [{ id: "inbound", content: "Saved customer question", direction: "INBOUND", status: "DELIVERED", createdAt: new Date().toISOString() }], labels: [], unreadCount: 0, lastInboundAt: new Date().toISOString(), isActive: true, agent: null };
  const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS" };
  await page.context().addCookies([{ name: "nx-theme", value: theme, url: origin }]);
  await page.addInitScript(value => { localStorage.setItem("nx_access", "fixture-plan-history"); localStorage.setItem("nx-theme", value); }, theme);
  await page.route("**/*", async route => {
    const url = new URL(route.request().url()); const method = route.request().method();
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin && !url.pathname.startsWith("/realtime") ? route.continue() : route.abort();
    if (method === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "history-workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" }, features: { channelWhatsApp: false, channelInstagram: false, channelMessenger: false, channelWebchat: false } });
    if (url.pathname === "/api/v1/conversations/channels") return ok({ history: { INSTAGRAM: history }, sending: { INSTAGRAM: false } });
    if (url.pathname === "/api/v1/conversations") return ok(history ? [chat] : []);
    if (url.pathname === "/api/v1/conversations/saved-chat" && method === "GET") return ok(chat);
    if (url.pathname === "/api/v1/conversations/saved-chat/read") return ok({});
    if (url.pathname === "/api/v1/teams/members") return ok({ members: [] });
    if (method !== "GET") writes.push(url.pathname);
    return route.fulfill({ headers, status: 403, json: { success: false, error: { message: "Channel excluded from plan." } } });
  });
  return writes;
}

for (const theme of ["light", "dark"] as const) {
  test(`plan-excluded Instagram history stays readable without a composer in ${theme} mobile`, async ({ page, baseURL }) => {
    const writes = await fixture(page, baseURL!, theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/inbox?channel=INSTAGRAM");
    await page.getByRole("button", { name: /Saved Instagram customer/ }).click();
    await expect(page.getByText("Saved customer question", { exact: true }).last()).toBeVisible();
    const warning = page.getByRole("status").filter({ hasText: "This channel is excluded from your current plan." });
    await expect(warning).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Attach", exact: true })).toHaveCount(0);
    const ratio = await warning.evaluate(element => {
      const luminance = (rgb: string) => { const [r, g, b] = (rgb.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map(n => { const c = n / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
      const color = luminance(getComputedStyle(element).color);
      // Alpha warning backgrounds are composited over their thread surface.
      const style = getComputedStyle(element); const match = style.backgroundColor.match(/[\d.]+/g)!.map(Number);
      const parent = getComputedStyle(element.parentElement!).backgroundColor.match(/[\d.]+/g)!.slice(0, 3).map(Number);
      const alpha = match[3] ?? 1; const background = luminance(`rgb(${match.slice(0, 3).map((n, i) => n * alpha + parent[i] * (1 - alpha)).join(",")})`);
      return (Math.max(color, background) + .05) / (Math.min(color, background) + .05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(writes).toEqual([]);
  });
}

test("global or workspace channel disable cannot be reopened as plan history", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, "light", false);
  await page.goto("/inbox?channel=INSTAGRAM");
  await expect(page.getByRole("heading", { name: "Channel unavailable", exact: true })).toBeVisible();
  await expect(page.getByText("Saved customer question", { exact: true })).toHaveCount(0);
});
