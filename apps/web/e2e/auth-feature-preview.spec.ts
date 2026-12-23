import { expect, test, type Page } from "@playwright/test";

async function fixture(page: Page, baseURL: string, partner = false, accent = "#8ea9ff") {
  const origin = new URL(baseURL).origin;
  const writes: string[] = [];
  await page.route("**/api/v1/**", route => {
    const request = route.request(), url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") writes.push(url.pathname);
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/public/portal-status") return ok(partner ? { found: true, asleep: false, signupsOpen: true, brand: {
      name: "Bloom Studio", primaryColor: accent, logoUrl: `${origin}/brand/bloom-test.svg`, logoDarkUrl: `${origin}/brand/bloom-test.svg`,
      privacyUrl: null, termsUrl: null, supportEmail: null, supportPhone: null, supportWhatsapp: null, loginTitle: "Bloom members", loginSubtitle: null,
    } } : { found: false });
    if (url.pathname.startsWith("/api/v1/public/cms/PAGE/")) return partner ? ok({ title: "Your published headline", excerpt: "Your company introduction remains here.", body: "Your published footer remains here.", publishedAt: "2026-12-01T00:00:00.000Z" })
      : route.fulfill({ status: 404, headers, json: { success: false } });
    if (url.pathname === "/api/v1/auth/google/enabled") return ok({ enabled: false });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  await page.route("**/brand/bloom-test.svg", route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="40"><text x="5" y="26" fill="white">Bloom Studio</text></svg>' }));
  return writes;
}

for (const accent of ["#8ea9ff", "#000000"]) test(`published partner branding and CMS copy appear on login with accent ${accent}`, async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!, true, accent);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/login");
  for (const copy of ["Your published headline", "Your company introduction remains here.", "Your published footer remains here."]) {
    await expect(page.getByText(copy, { exact: true })).toBeVisible();
  }
  await expect(page.getByRole("img", { name: "Bloom Studio", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Nexadly home", exact: true })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(writes).toEqual([]);
});

test("typed login details survive a reduced-motion change", async ({ page, baseURL }) => {
  await fixture(page, baseURL!);
  await page.goto("/login");
  await page.getByLabel("Password", { exact: true }).fill("Typed password stays here");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("Typed password stays here");
});
