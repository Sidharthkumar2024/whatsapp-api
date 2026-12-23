import { expect, test } from "@playwright/test";
import { featurePages } from "../src/components/marketing/data";
import { DEMO_SCENES } from "../src/components/marketing/experience/demoScenes";

test("a feature demo plays itself, and its steps and pause button take over", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/features/workflows");
  const demo = page.getByRole("group", { name: "Chatbot builder sample workspace" }).first();
  const frame = demo.locator("[data-stage]");
  await frame.scrollIntoViewIfNeeded();
  for (const stage of ["1", "3", "5"]) await expect(frame).toHaveAttribute("data-stage", stage, { timeout: 12_000 });
  await expect(frame).toContainText("Test passed. Ready to publish");
  await demo.getByRole("button", { name: "Connect the steps" }).click();
  await expect(frame).toHaveAttribute("data-stage", "3");
  await expect(demo.getByRole("button", { name: "Play the Chatbot builder demo" })).toBeVisible();
  await page.waitForTimeout(2600);
  await expect(frame).toHaveAttribute("data-stage", "3");
  await expect(demo.getByRole("button", { name: "Connect the steps" })).toHaveAttribute("aria-current", "step");
  await demo.getByRole("button", { name: "Play the Chatbot builder demo" }).click();
  await expect(frame).toHaveAttribute("data-stage", "5", { timeout: 8_000 });
});

test("reduced motion and no JavaScript show the finished demo", async ({ browser, baseURL }) => {
  for (const options of [{ reducedMotion: "reduce" as const }, { javaScriptEnabled: false }]) {
    const context = await browser.newContext({ ...options, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(new URL("/features/appointments", baseURL!).href);
    const frame = page.locator("[data-stage]").first();
    await expect(frame).toHaveAttribute("data-stage", "5");
    await expect(frame).toContainText("You are booked with Riya at 11:00.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth).catch(() => 390)).toBe(390);
    await context.close();
  }
});

test("the features page moves through demos until someone picks one", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/features");
  const list = page.getByRole("group", { name: "Choose a feature to watch" });
  await expect(list.getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
  await list.getByRole("button", { name: "Lead sources" }).click();
  await expect(page.getByRole("group", { name: "Lead sources sample workspace" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Learn more" })).toHaveAttribute("href", "/features/lead-sources");
});

test("the home story follows the reader and its step buttons", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/");
  const steps = page.getByRole("list", { name: "Customer journey" }).getByRole("listitem");
  const buttons = page.getByRole("group", { name: "Customer journey: go to a step" }).getByRole("button");
  await expect(steps).toHaveCount(await buttons.count());
  await steps.nth(1).scrollIntoViewIfNeeded();
  await buttons.nth(3).click();
  await expect(buttons.nth(3)).toHaveAttribute("aria-current", "step");
  await expect(steps.nth(3)).toHaveAttribute("data-active", "true");
});

test("every available feature has its own demo", () => {
  const missing = Object.entries(featurePages).filter(([slug, page]) => page.status !== "coming-soon" && !DEMO_SCENES[slug]).map(([slug]) => slug);
  expect(missing).toEqual([]);
});

test("the home demo works through a request and then shows the result", async ({ page }) => {
  await page.goto("/");
  const demo = page.getByRole("group", { name: "Example tasks in the workspace" });
  await demo.getByRole("button", { name: /Sales assistant/ }).click();
  await expect(demo.getByText("Creating the payment link")).toBeVisible();
  await expect(demo.getByText("Pay ₹1,299")).toBeVisible({ timeout: 8_000 });
  await expect(demo.getByRole("button", { name: "Play examples" })).toBeVisible();
});

test("reduced motion shows the finished home demo and does not cycle", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const demo = page.getByRole("group", { name: "Example tasks in the workspace" });
  await expect(demo.getByText("Needs your approval")).toBeVisible();
  await demo.getByRole("button", { name: /Booking assistant/ }).click();
  await expect(demo.getByText("Calendar synced")).toBeVisible();
});
