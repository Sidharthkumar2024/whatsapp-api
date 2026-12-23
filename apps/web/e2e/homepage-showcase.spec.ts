import { expect, test, type Page } from "@playwright/test";

const sections = async (page: Page, testimonials: unknown[] = []) => {
  await page.route("**/api/v1/public/cms?*", (route) => route.fulfill({ json: { success: true, data: testimonials } }));
  await page.goto("/");
};

test("tool cards never cross each other while they spread out", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await sections(page);
  const collisions = await page.evaluate(async () => {
    const section = document.getElementById("fan-title")!.closest("section")!;
    const start = section.getBoundingClientRect().top + scrollY - innerHeight;
    let count = 0;
    for (let y = start; y < start + innerHeight + 300; y += 60) {
      scrollTo({ top: y, behavior: "instant" });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const boxes = [...section.querySelectorAll("ul a")].map((card) => card.getBoundingClientRect());
      boxes.forEach((a, i) => boxes.slice(0, i).forEach((b) => {
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) count++;
      }));
    }
    return count;
  });
  expect(collisions).toBe(0);
});

test("a visitor can pick a channel and stop the examples", async ({ page }) => {
  await sections(page);
  const channels = page.getByRole("region", { name: /They choose the channel/ });
  await channels.scrollIntoViewIfNeeded();
  await channels.getByRole("button", { name: "Email" }).click();
  await expect(channels.getByText("Sample chat · Email")).toBeVisible();
  await expect(channels.getByRole("button", { name: "Email" })).toHaveAttribute("aria-pressed", "true");
  await expect(channels.getByRole("button", { name: "Play channel examples" })).toBeVisible();
});

test("message types work with a click and with the keyboard", async ({ page }) => {
  await sections(page);
  const tabs = page.getByRole("tablist", { name: "Message types" });
  await tabs.getByRole("tab", { name: "Payments" }).click();
  await expect(page.getByRole("heading", { name: "Send the link while they are ready." })).toBeVisible();
  await page.getByRole("button", { name: "Payments, step 2" }).click();
  await expect(page.getByText("Payment received · ₹1,499")).toBeVisible();
  await tabs.getByRole("tab", { name: "Payments" }).press("ArrowRight");
  await expect(tabs.getByRole("tab", { name: "AI reply" })).toBeFocused();
  await expect(page.getByRole("heading", { name: "Answer from your own facts." })).toBeVisible();
});

test("every integration badge opens its own page", async ({ page }) => {
  await sections(page);
  const ring = page.getByRole("region", { name: /Keep your tools/ });
  await expect(ring.locator('a[href^="/integration-library/"]')).toHaveCount(18);
  await ring.getByRole("link", { name: "Shopify" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/integration-library\/shopify$/);
});

test("reviews, news and logos appear only when they are published", async ({ page }) => {
  await sections(page);
  await expect(page.getByRole("heading", { name: /Don’t take our word/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "In the news" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Teams that work with us" })).toHaveCount(0);
  await page.unrouteAll();
  await sections(page, [
    { slug: "r", title: "Test Person", body: "A sample review for this test.", data: { kind: "review", rating: 4, link: "javascript:alert(1)" } },
    { slug: "p", title: "A sample headline", data: { kind: "press", source: "Test Daily", link: "https://example.com/story" } },
    { slug: "c", title: "Sample Company", data: { kind: "customer" } },
  ]);
  const proof = page.getByRole("region", { name: /What customers say/ });
  await expect(proof.getByText("A sample review for this test.")).toBeVisible();
  await expect(proof.getByRole("img", { name: "4 out of 5 stars" })).toBeVisible();
  await expect(proof.getByRole("link", { name: "See the original" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Read on Test Daily" })).toHaveAttribute("href", "https://example.com/story");
  await expect(page.getByText("Sample Company")).toBeVisible();
});

test("the homepage stays still for people who prefer less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await sections(page);
  await expect(page.getByRole("button", { name: /(Pause|Play) (channel|message) examples/ })).toHaveCount(0);
  const running = await page.evaluate(() => document.getAnimations().filter((item) => {
    const target = (item.effect as KeyframeEffect | null)?.target;
    return item.playState === "running" && Boolean(target?.closest('[aria-labelledby="channels-title"],[aria-labelledby="film-title"],[aria-labelledby="tools-title"],[aria-labelledby="connect-title"],[aria-labelledby="industries-title"],[aria-labelledby="proof-title"]'));
  }).length);
  expect(running).toBe(0);
});
