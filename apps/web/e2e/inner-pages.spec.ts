import { expect, test } from "@playwright/test";
import { FEATURE_SCREENS, PRODUCT_SCREENS, RELATED_FEATURES, SCREENS, SOLUTION_SCREENS } from "../src/components/marketing/pages/screenCatalog";
import { INTEGRATION_PAGES } from "../src/content/integrationPages";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/public/cms?*", (route) => route.fulfill({ json: { success: true, data: [] } }));
});

test("every workspace picture and the page it links to exist", async ({ request }) => {
  const used = new Set([FEATURE_SCREENS, PRODUCT_SCREENS, SOLUTION_SCREENS].flatMap((map) => Object.values(map).flat()));
  for (const id of used) expect(SCREENS[id], id).toBeDefined();
  for (const [id, { href }] of Object.entries(SCREENS)) {
    expect((await request.get(`/product/${id}.jpg`)).status(), id).toBe(200);
    expect((await request.get(href)).status(), href).toBe(200);
  }
  for (const slug of Object.values(RELATED_FEATURES).flat()) expect((await request.get(`/features/${slug}`)).status(), slug).toBe(200);
});

test("a feature page shows real screens and tools, and does not link to itself", async ({ page }) => {
  await page.goto("/features/campaigns");
  const screens = page.getByRole("region", { name: "See it in the real workspace" });
  await expect(screens.getByRole("img")).toHaveCount(2);
  await expect(screens.getByRole("link")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Connect your tools" }).getByRole("link", { name: /Shopify/ })).toHaveAttribute("href", "/integration-library/shopify");
});

test("the feature directory groups jump to their section", async ({ page }) => {
  await page.goto("/features");
  await page.getByRole("navigation", { name: "Feature groups" }).getByRole("link", { name: "Automate" }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Automate" })).toBeInViewport();
});

test("integration pages answer questions and show sample messages", async ({ page }) => {
  for (const slug of [...new Map(INTEGRATION_PAGES.map((item) => [item.group, item.slug])).values(), "google-calendar"]) {
    await page.goto(`/integration-library/${slug}`);
    await expect(page.getByRole("region", { name: "Messages you could send" }).getByRole("listitem"), slug).toHaveCount(3);
    const second = page.getByRole("region", { name: "Common questions" }).locator("details").nth(1);
    await second.locator("summary").click();
    await expect(second.locator("p")).toBeVisible();
  }
});

test("breadcrumbs name the current page", async ({ page }) => {
  for (const [path, name] of [["/solutions/sales", "Sales"], ["/integration-library/shopify", "Shopify"], ["/industries/clinics", "Clinics & healthcare"], ["/platform-products", "Products"]]) {
    await page.goto(path);
    await expect(page.getByRole("navigation", { name: "Breadcrumb" }).locator('[aria-current="page"]')).toHaveText(name);
  }
});

test("journal topics and search narrow the guides", async ({ page }) => {
  await page.goto("/blog");
  const count = page.getByRole("status");
  await expect(count).toHaveText(/^\d\d original guides$/);
  await page.getByRole("group", { name: "Topic" }).getByRole("button", { name: "E-commerce" }).click();
  await expect(count).toHaveText("2 original guides");
  await page.getByRole("searchbox", { name: "Search the journal" }).fill("zzz");
  await expect(page.getByText("No guides match that search.")).toBeVisible();
});

test("the tour film has music that can be turned off", async ({ page }) => {
  await page.goto("/product-tour");
  const film = page.getByLabel("Full Nexadly product tour");
  const music = page.getByRole("button", { name: "Music is on" });
  await film.evaluate((video: HTMLVideoElement) => { video.muted = true; return video.play(); });
  await expect.poll(() => film.evaluate((video) => (video as HTMLVideoElement & { webkitAudioDecodedByteCount: number }).webkitAudioDecodedByteCount)).toBeGreaterThan(1000);
  await page.getByRole("button", { name: "Music is off" }).click();
  await expect(music).toBeVisible();
  expect(await film.evaluate((video: HTMLVideoElement) => video.muted)).toBe(false);
  await music.click();
  expect(await film.evaluate((video: HTMLVideoElement) => video.muted)).toBe(true);
});

test("inner pages fit a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of ["/platform-products", "/features/workflows", "/solutions/sales", "/industries/online-stores", "/integration-library/shopify", "/blog", "/template-library", "/pricing", "/partners/reseller"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});
