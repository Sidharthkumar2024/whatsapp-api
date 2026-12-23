import { expect, test, type Page } from "@playwright/test";

async function open(page: Page, path: string, partner?: { primaryColor: string | null }) {
  await page.route("**/api/v1/public/cms/PAGE/*", (route) => route.fulfill({ status: 404, json: { success: false } }));
  await page.route("**/api/v1/auth/google/enabled", (route) => route.fulfill({ json: { success: true, data: { enabled: false } } }));
  await page.route("**/api/v1/public/portal-status?*", (route) => route.fulfill({ json: { success: true, data: partner
    ? { found: true, asleep: false, signupsOpen: true, brand: { name: "Bloom Studio", logoUrl: null, logoDarkUrl: null, ...partner } }
    : { found: false } } }));
  await page.goto(path);
}

for (const path of ["/login", "/signup"]) for (const [width, height] of [[1024, 700], [1280, 720], [1440, 900], [1920, 1080]]) {
  test(`${path} picture keeps its pieces apart at ${width}x${height}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width, height });
    await open(page, path);
    await expect(page.locator('aside [aria-hidden="true"] img')).toBeVisible();
    const problems = await page.locator('aside [aria-hidden="true"]').first().evaluate((stage) => {
      const panel = stage.closest("aside")!.getBoundingClientRect();
      const pieces = [...stage.firstElementChild!.children].filter((el) => el.tagName !== "svg");
      const found: string[] = [];
      pieces.forEach((a, i) => {
        const r = a.getBoundingClientRect(), name = a.textContent || `piece ${i}`;
        if (r.left < panel.left || r.right > panel.right || r.top < panel.top || r.bottom > panel.bottom) found.push(`${name} leaves the panel`);
        for (const el of a.querySelectorAll("p, li, small")) if (el.scrollWidth > el.clientWidth + 1) found.push(`${el.textContent} is cut`);
        const inner = [...a.children].filter((el) => getComputedStyle(el).position !== "absolute");
        for (const el of inner) { const q = el.getBoundingClientRect(); if (q.bottom > r.bottom + 1 || q.right > r.right + 1 || q.left < r.left - 1) found.push(`${el.textContent} spills out`); }
        for (const b of pieces.slice(i + 1)) {
          const o = b.getBoundingClientRect();
          if (r.left < o.right && o.left < r.right && r.top < o.bottom && o.top < r.bottom) found.push(`${name} covers ${b.textContent}`);
        }
      });
      return found;
    });
    expect(problems).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("sign-up slides change by themselves, by hand, and stop when paused", async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/signup");
  await expect(page.getByText("Every customer chat, in one place", { exact: true })).toBeVisible();
  await page.clock.runFor(6500);
  await expect(page.getByText("Replies that start themselves", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Show 3 of 3/ }).click();
  await expect(page.getByText("Follow-ups nobody forgets", { exact: true })).toBeVisible();
  await page.clock.runFor(13000);
  await expect(page.getByText("Follow-ups nobody forgets", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Play the picture" }).click();
  await expect(page.getByRole("button", { name: "Pause the picture" })).toBeVisible();
});

test("a long form does not stretch the picture", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await open(page, "/signup");
  const height = await page.locator("aside").evaluate((el) => el.getBoundingClientRect().height);
  expect(height).toBeLessThanOrEqual(768);
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await expect(page.getByText("Every customer chat, in one place", { exact: true })).toBeInViewport();
});

test("a slide change keeps what was typed in the form", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/signup");
  await page.getByLabel("Company / business").fill("Asha Boutique");
  await page.getByRole("button", { name: /^Show 2 of 3/ }).click();
  await expect(page.getByLabel("Company / business")).toHaveValue("Asha Boutique");
});

test("a partner domain never shows our mark or our plan", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/signup", { primaryColor: null });
  await expect(page.locator("aside").getByText("B", { exact: true })).toBeVisible();
  await expect(page.locator('aside img[src*="nexadly"]')).toHaveCount(0);
  await expect(page.getByText("Start on the free plan", { exact: false })).toHaveCount(0);
});

test("the picture stays out of the way on phones and with less motion", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/login");
  await expect(page.locator("aside")).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("aside")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pause the picture" })).toHaveCount(0);
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
});
