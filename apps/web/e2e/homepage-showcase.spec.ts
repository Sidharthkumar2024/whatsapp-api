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

for (const width of [320, 390, 768, 1024, 1440, 1920]) {
  test(`the phone, tool rings and tool cards fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await sections(page);
    for (const id of ["channels-title", "connect-title", "fan-title"]) {
      const section = page.locator(`section[aria-labelledby="${id}"]`);
      await section.evaluate((element) => element.scrollIntoView({ block: "end", behavior: "instant" }));
      await expect.poll(() => section.evaluate((element) => {
        const boxes = [...element.querySelectorAll("li a, li button")].map((card) => card.getBoundingClientRect()).filter((box) => box.width);
        const outside = boxes.filter((box) => box.left < 0 || box.right > innerWidth).length;
        const crossing = boxes.flatMap((a, i) => boxes.slice(0, i).filter((b) => {
          // Round badges only meet when their centres are closer than their width.
          if (Math.abs(a.width - a.height) < 1) return Math.hypot(a.x - b.x, a.y - b.y) < a.width - 1;
          return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        })).length;
        return { some: boxes.length > 3, outside, crossing };
      }), id).toEqual({ some: true, outside: 0, crossing: 0 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

test("a visitor can pick a channel and stop the examples", async ({ page }) => {
  await sections(page);
  const channels = page.getByRole("region", { name: /They choose the channel/ });
  await channels.scrollIntoViewIfNeeded();
  await channels.getByRole("button", { name: "Website chat" }).click();
  await expect(channels.getByText("Sample chat · Website chat")).toBeVisible();
  await expect(channels.getByRole("button", { name: "Website chat" })).toHaveAttribute("aria-pressed", "true");
  await expect(channels.getByRole("list", { name: "What happens next on Website chat" }).getByRole("listitem")).toHaveCount(3);
  await expect(channels.getByRole("button", { name: /^(Email|SMS)$/ })).toHaveCount(0);
  await expect(channels.getByRole("button", { name: /^(Pause|Play) / })).toHaveCount(0);
  await page.waitForTimeout(7400);
  await expect(channels.getByText("Sample chat · Website chat")).toBeVisible();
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
  await expect(ring.locator('a[href^="/integration-library/"]')).toHaveCount(30);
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
    return item.playState === "running" && Boolean(target?.closest('[aria-labelledby="channels-title"],[aria-labelledby="crm-title"],[aria-labelledby="film-title"],[aria-labelledby="tools-title"],[aria-labelledby="connect-title"],[aria-labelledby="industries-title"],[aria-labelledby="proof-title"]'));
  }).length);
  expect(running).toBe(0);
});

test("reach figures roll into place on scroll, and stay readable without motion", async ({ page }) => {
  await sections(page);
  const facts = page.locator("dl").filter({ hasText: "countries use WhatsApp" });
  const figures = facts.locator("[data-phase]");
  await expect(figures.first()).toHaveAttribute("data-phase", "ready");
  await facts.scrollIntoViewIfNeeded();
  await expect(figures.first()).toHaveAttribute("data-phase", "rolling");
  await expect(facts.locator("dd .sr-only")).toHaveText(["3,000+", "180+", "1"]);
  // Every digit strip comes to rest on its own number, not on zero.
  const resting = () => figures.evaluateAll((all) => all.map((figure) => [...figure.children].map((part) => {
    const strip = part.firstElementChild;
    if (!strip) return part.textContent;
    const top = part.getBoundingClientRect().top;
    return [...strip.children].find((digit) => Math.abs(digit.getBoundingClientRect().top - top) < 1)?.textContent;
  }).join("")));
  await expect.poll(resting).toEqual(["3,000+", "180+", "1"]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await expect(figures.first()).toHaveAttribute("data-phase", "ready");
  expect(await resting()).toEqual(["3,000+", "180+", "1"]);
});
