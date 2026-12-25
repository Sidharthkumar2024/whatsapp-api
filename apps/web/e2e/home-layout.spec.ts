import { expect, test, type Page } from "@playwright/test";

async function home(page: Page, baseURL: string, role = "BUSINESS_ADMIN") {
  const prompts: unknown[] = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "home-layout"));
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/auth/me") return ok({ user: { id: "owner", tenantId: "home", role, name: "Asha", email: "asha@example.test" }, features: {}, products: {} });
    if (path === "/whatsapp/numbers") return ok([{ id: "n1", label: "Main shop", displayPhoneNumber: "+91 98100 00001", status: "ACTIVE", isPrimary: true, hasOwnToken: true }]);
    if (path === "/billing") return ok({ currentSubscription: { plan: { name: "PRO", displayName: "Pro" } } });
    if (path === "/customer/wallets") return ok({ primaryWallet: { balanceCredits: 25000 } });
    if (path === "/ai/command") { prompts.push(request.postDataJSON()); return ok({ kind: "quick_reply", draft: { shortcut: "/parking", title: "Parking", body: "Parking is free." } }); }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Not in this fixture" } } });
  });
  await page.goto("/dashboard");
  return prompts;
}

test("Home puts the writing box beside setup, number, wallet and plan", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const prompts = await home(page, baseURL!);
  const main = page.getByRole("main");
  const assistant = main.getByRole("region", { name: "What should we write today?" });
  const wallet = main.getByRole("region", { name: "Wallet and plan" });
  await expect(wallet).toContainText("Pro");
  await expect(wallet).toContainText("25,000");
  await expect(main.getByRole("region", { name: "Your WhatsApp link" })).toContainText("wa.me/919810000001");
  const [left, right] = [await assistant.boundingBox(), await wallet.boundingBox()];
  expect(right!.x).toBeGreaterThan(left!.x + left!.width);
  await assistant.getByRole("textbox").fill("A reply about parking");
  await assistant.getByRole("button", { name: "Write draft" }).click();
  await expect(page.getByRole("dialog", { name: "Draft with AI" })).toContainText("Parking is free.");
  expect(prompts).toEqual([{ prompt: "A reply about parking", kind: "auto" }]);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("a team lead sees only menu pages and tools their role can use", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await home(page, baseURL!, "TEAM_LEAD");
  await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Wallet and plan" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Draft with AI" })).toHaveCount(0);
  for (const href of ["/settings/macros", "/settings/custom-attributes", "/settings/business-hours", "/qr-codes", "/chat-widgets", "/ai-usage", "/managed-services"])
    await expect(page.locator(`[data-portal-sidebar] a[href="${href}"]`)).toHaveCount(0);
  await page.goto("/calling");
  await expect(page).not.toHaveURL(/\/calling$/);
});

for (const theme of ["light", "dark"]) test(`the WhatsApp link and its buttons are readable in ${theme} mode`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((value) => localStorage.setItem("nx-theme", value), theme);
  await home(page, baseURL!);
  const link = page.getByRole("region", { name: "Your WhatsApp link" });
  await expect(link).toBeVisible();
  if (theme === "dark") await expect(page.locator("html")).toHaveAttribute("data-portal-canvas", "dark");
  const ratios = await link.evaluate((region) => {
    const channels = (value: string) => value.match(/[\d.]+/g)!.slice(0, 3).map(Number);
    const light = (value: string) => channels(value).map((v) => v / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    const box = region.lastElementChild!;
    const back = light(getComputedStyle(box).backgroundColor);
    return [...box.querySelectorAll("span, svg")].map((item) => {
      const front = light(getComputedStyle(item).color);
      return (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
    });
  });
  expect(ratios).toHaveLength(3);
  for (const ratio of ratios) expect(ratio).toBeGreaterThan(4.5);
});
