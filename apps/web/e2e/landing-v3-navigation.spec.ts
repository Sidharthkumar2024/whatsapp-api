import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { featurePages } from "../src/components/marketing/data";
import { INDUSTRIES } from "../src/components/marketing/industries";

const screenshots = "/tmp/nexadly-public-navigation";

async function publicFixture(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": origin }, json: { success: false, error: { message: "Catalog is unavailable in this navigation fixture." } } });
    return url.origin === origin ? route.continue() : route.abort();
  });
}

test("desktop menus expose every feature and industry with keyboard and pointer controls", async ({ page, baseURL }) => {
  await publicFixture(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main", exact: true });
  const features = nav.locator("summary").filter({ hasText: "Features" });
  await features.focus();
  await page.keyboard.press("Enter");
  const featurePanel = nav.getByRole("region", { name: "Features pages" });
  await expect(featurePanel).toBeVisible();
  for (const slug of Object.keys(featurePages)) await expect(featurePanel.locator(`a[href="/features/${slug}"]`)).toBeVisible();
  await expect(featurePanel.getByRole("link", { name: "Explore all platform features" })).toHaveAttribute("href", "/features");
  await expect(page.locator("header[data-solid=true]")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(featurePanel.locator("a").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(features).toBeFocused();
  await expect(featurePanel).toBeHidden();
  await page.keyboard.press("ArrowDown");
  await expect(featurePanel.locator("a").first()).toBeFocused();
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: `${screenshots}/desktop-features.png` });
  await nav.locator("summary").filter({ hasText: "Solutions" }).click();
  const solutions = nav.getByRole("region", { name: "Solutions pages" });
  for (const industry of INDUSTRIES) await expect(solutions.locator(`a[href="/industries/${industry.slug}"]`)).toBeVisible();
  await expect(solutions.locator('a[href="/solutions/marketing"]')).toBeVisible();
  await expect(featurePanel).toBeHidden();
  await nav.locator("summary").filter({ hasText: "Integrations" }).click();
  await expect(nav.getByRole("region", { name: "Integrations pages" }).locator('a[href="/integration-library/shopify"]')).toBeVisible();
  await nav.locator("summary").filter({ hasText: "Partners" }).click();
  const partners = nav.getByRole("region", { name: "Partners pages" });
  await expect(partners.locator('a[href="/partners/reseller"]')).toBeVisible();
  await expect(partners.locator('a[href="/partners/white-label"]')).toBeVisible();
  await nav.locator("summary").filter({ hasText: "Resources" }).click();
  const resources = nav.getByRole("region", { name: "Resources pages" });
  for (const path of ["/learn", "/learn/search", "/docs", "/whatsapp-cost-calculator", "/compare", "/mobile", "/contact-us", "/privacy-policy", "/#faq"]) await expect(resources.locator(`a[href="${path}"]`).first()).toBeVisible();
  await page.mouse.click(20, 700);
  await expect(resources).toBeHidden();
  const header = page.locator("header").first();
  for (const name of ["Customer sign in", "Partner portal"]) {
    const action = header.getByRole("link", { name, exact: true });
    await expect(action).toBeVisible();
    await expect(action).toHaveCSS("border-top-style", "solid");
    expect(await action.evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("mobile accordions expose full inventories, scroll within the viewport and restore focus", async ({ page, baseURL }) => {
  await publicFixture(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const open = page.getByRole("button", { name: "Open menu", exact: true });
  await open.click();
  const menu = page.getByRole("navigation", { name: "Menu", exact: true });
  await menu.locator("summary").filter({ hasText: "Features" }).click();
  const features = menu.getByRole("region", { name: "Features pages" });
  for (const slug of Object.keys(featurePages)) await expect(features.locator(`a[href="/features/${slug}"]`)).toBeAttached();
  expect(await menu.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: `${screenshots}/mobile-features.png` });
  await menu.locator("summary").filter({ hasText: "Resources" }).click();
  await expect(features).toBeHidden();
  await expect(menu.getByRole("region", { name: "Resources pages" })).toBeVisible();
  for (const name of ["Create customer account", "Customer sign in", "Partner portal"]) await expect(menu.getByRole("link", { name, exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(open).toBeFocused();
  await expect(page.locator("body")).not.toHaveCSS("overflow", "hidden");
  await open.click();
  const reopened = page.getByRole("navigation", { name: "Menu", exact: true });
  await reopened.locator("summary").filter({ hasText: "Resources" }).click();
  await reopened.locator('a[href="/#faq"]').click();
  await expect(page).toHaveURL(/\/#faq$/);
  await expect(reopened).toHaveCount(0);
});

test("public navigation fits phone, tablet and desktop widths with reduced motion", async ({ page, baseURL }) => {
  await publicFixture(page, baseURL!);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  for (const width of [320, 390, 768, 1024, 1280, 1440]) {
    await test.step(`${width}px`, async () => {
      await page.setViewportSize({ width, height: 800 });
      if (width < 1280) {
        await page.getByRole("button", { name: "Open menu", exact: true }).click();
        const menu = page.getByRole("navigation", { name: "Menu", exact: true });
        await menu.locator("summary").filter({ hasText: "Solutions" }).click();
        expect(await menu.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
        await page.keyboard.press("Escape");
      } else {
        const nav = page.getByRole("navigation", { name: "Main", exact: true });
        await nav.locator("summary").filter({ hasText: "Features" }).click();
        const panel = nav.getByRole("region", { name: "Features pages" });
        expect(await panel.evaluate(element => { const rect = element.getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth; })).toBe(true);
        await page.keyboard.press("Escape");
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });
  }
});

test("every inventoried feature and industry still renders its existing public page", async ({ request }) => {
  test.setTimeout(120000);
  for (const path of [...Object.keys(featurePages).map(slug => `/features/${slug}`), ...INDUSTRIES.map(industry => `/industries/${industry.slug}`)]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(await response.text(), path).toContain("<h1");
  }
});
