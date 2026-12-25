import { expect, test } from "@playwright/test";

const PAGES = ["/solutions", "/solutions/marketing", "/integration-library", "/integration-library/shopify", "/industries/jewellery", "/partners", "/partners/white-label", "/partners/reseller"];

for (const path of PAGES) {
  test(`${path} fits a phone and has one main heading`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await page.goto(path))?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
}

test("header links and account buttons never overlap", async ({ page }) => {
  for (const width of [1280, 1366, 1440, 1536, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/solutions");
    const partners = await page.getByRole("navigation", { name: "Main" }).locator("summary", { hasText: "Partners" }).boundingBox();
    const signIn = await page.getByRole("banner").getByRole("link", { name: "Customer sign in" }).boundingBox();
    expect(partners!.x + partners!.width, `at ${width}px`).toBeLessThanOrEqual(signIn!.x);
  }
});

test("the brand preview and margin planner answer what is typed", async ({ page }) => {
  await page.goto("/partners/white-label");
  await page.getByLabel("Brand name").fill("Asha Connect");
  await expect(page.getByText("Reply as Asha Connect")).toBeVisible();
  await page.goto("/partners/reseller");
  await page.getByLabel("Client accounts").fill("20");
  await expect(page.getByText("₹15,313").first()).toBeVisible();
});

test("headings stay visible when motion is reduced", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/solutions/sales");
  const hidden = await page.locator("main h2").evaluateAll((items) => items.filter((item) => Number(getComputedStyle(item).opacity) < 1).length);
  expect(hidden).toBe(0);
});

test("the pages read without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  for (const path of ["/solutions/bookings", "/integration-library", "/partners/white-label"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("main h2").first()).toBeVisible();
  }
  await context.close();
});
