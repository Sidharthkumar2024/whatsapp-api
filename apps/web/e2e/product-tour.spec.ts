import { expect, test } from "@playwright/test";
import { CHATBOT_AT, TOUR_CHAPTERS, TOUR_SECONDS } from "../src/components/marketing/motion/tourChapters";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/public/cms?*", (route) => route.fulfill({ json: { success: true, data: [] } }));
});

test("the lessons stay in one row and the buttons move them", async ({ page }) => {
  for (const width of [390, 1024, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    await page.goto("/");
    const reels = page.getByRole("region", { name: "Learn it in a minute" });
    await reels.scrollIntoViewIfNeeded();
    const tops = await reels.getByRole("listitem").evaluateAll((cards) => cards.map((card) => Math.round(card.getBoundingClientRect().top)));
    expect(tops).toHaveLength(8);
    expect(new Set(tops).size).toBe(1);
    const row = reels.getByRole("list");
    await reels.getByRole("button", { name: "Go to lesson 1" }).click();
    await expect.poll(() => row.evaluate((list) => list.scrollLeft)).toBeLessThan(5);
    await reels.getByRole("button", { name: "Next lesson" }).click();
    await expect.poll(() => row.evaluate((list) => list.scrollLeft)).toBeGreaterThan(100);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("a lesson opens in a player and closes again", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Play lesson: Reply from the team inbox" }).click();
  const player = page.getByRole("dialog", { name: "Reply from the team inbox" });
  await expect(player.locator("source")).toHaveAttribute("src", "/demos/learn/team-inbox.mp4");
  await expect(player.locator("track")).toHaveAttribute("src", "/demos/learn/team-inbox.vtt");
  await player.getByRole("button", { name: "Close lesson" }).click();
  await expect(player).toHaveCount(0);
});

test("the chatbot sample runs and can be stopped", async ({ page }) => {
  await page.goto("/");
  const bot = page.getByRole("region", { name: /Build a chatbot/ });
  await bot.getByRole("group", { name: "Sample chatbots" }).scrollIntoViewIfNeeded();
  await expect(bot.getByText("Offer order help")).toBeVisible();
  await expect(bot.getByRole("button", { name: "Talk to the team" })).toHaveCount(0);
  await expect(bot.getByText("Talk to the team")).toBeVisible({ timeout: 9000 });
  await bot.getByRole("button", { name: "Sell in chat" }).click();
  await expect(bot.getByText("What is the price of the hoodie?")).toBeVisible();
  await expect(bot.getByRole("button", { name: /^(Pause|Play) / })).toHaveCount(0);
});

test("a comment brings a private reply and a saved contact", async ({ page }) => {
  await page.goto("/");
  const demo = page.getByRole("group", { name: "Comment to message demo" });
  await expect(demo.getByText("saved to contacts")).toBeAttached();
  await demo.getByRole("button", { name: "BOOK" }).click();
  await expect(demo.getByText("Pick a time")).toBeVisible();
  await expect(demo.getByText("4 pm works")).toBeVisible();
  await expect(demo.getByText("Wants a visit")).toBeVisible();
});

test("the full film plays and its chapters jump to the right place", async ({ page, request }) => {
  const captions = await (await request.get("/demos/nexadly-full-tour.vtt")).text();
  expect(captions.startsWith("WEBVTT")).toBe(true);
  await page.goto("/product-tour");
  await expect(page.getByRole("heading", { level: 1, name: "See inside the real Nexadly" })).toBeVisible();
  const film = page.getByLabel("Full Nexadly product tour");
  await expect.poll(() => film.evaluate((video: HTMLVideoElement) => Math.round(video.duration) || video.error?.code)).toBe(TOUR_SECONDS);
  const chapters = page.getByRole("list", { name: "Film chapters" });
  await expect(chapters.getByRole("button")).toHaveCount(TOUR_CHAPTERS.length);
  await chapters.getByRole("button", { name: "Chatbot" }).click();
  await expect.poll(() => film.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThanOrEqual(CHATBOT_AT);
  await expect(chapters.getByRole("button", { name: "Chatbot" })).toHaveAttribute("aria-current", "true");
});

test("every film chapter leads to a page that exists", async ({ request }) => {
  for (const { href } of TOUR_CHAPTERS) expect((await request.get(href)).status(), href).toBe(200);
});

test("the homepage offers the film from the start and from the chatbot part", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Watch the full tour/ }).click();
  await expect(page.getByRole("dialog").locator("source")).toHaveAttribute("src", "/demos/nexadly-full-tour.mp4");
  await page.getByRole("button", { name: "Close product film" }).click();
  await page.getByRole("button", { name: "Watch it in the tour" }).click();
  await expect(page.getByRole("dialog").locator("source")).toHaveAttribute("src", `/demos/nexadly-full-tour.mp4#t=${CHATBOT_AT}`);
});

test("nothing moves by itself for people who prefer less motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("region", { name: /Build a chatbot/ }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("button", { name: /Pause the (slider|chatbot example|comment example)/ })).toHaveCount(0);
});
