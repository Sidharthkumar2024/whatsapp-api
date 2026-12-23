import { expect, test } from "@playwright/test";

// The interactive workspace demo remains on the retained classic landing page.
// The current home has its own v3 navigation and content coverage.
test("classic product preview switches every view with pointer and keyboard", async ({ page }) => {
  await page.goto("/landing-classic");
  const preview = page.getByRole("figure", { name: /Team Inbox and workspace preview/ });
  const tabs = preview.getByRole("tablist", { name: "Explore the product" }).getByRole("tab");
  const panel = preview.getByRole("tabpanel");
  await expect(preview.getByText("Example data", { exact: true })).toBeVisible();
  const examples = ["11:30 is perfect", "Ask for a preferred time", "Everyday tote", "recorded WhatsApp consent", "See the conversation take shape"];
  for (const [index, example] of examples.entries()) {
    await tabs.nth(index).click();
    await expect(tabs.nth(index)).toHaveAttribute("aria-selected", "true");
    await expect(panel).toContainText(example);
  }
  await page.keyboard.press("Home");
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.nth(1)).toBeFocused();
  await expect(panel).toContainText("Ask for a preferred time");
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(tabs.last()).toBeFocused();
  await expect(preview.getByRole("link", { name: "Explore analytics" })).toHaveAttribute("href", "/features/analytics");
  const integrations = page.getByRole("list", { name: "Available integrations" });
  await expect(integrations.getByRole("link")).toHaveCount(6);
  await expect(integrations.getByRole("link", { name: "Learn about Shopify integrations" })).toHaveAttribute("href", "/features/integrations");
  await integrations.getByRole("link", { name: "Learn about Google Sheets integrations" }).click();
  await expect(page).toHaveURL(/\/features\/integrations$/);
});

test("classic mobile preview stays within 390px and respects reduced motion", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto(new URL("/landing-classic", baseURL!).href);
  const preview = page.getByRole("figure", { name: /Team Inbox and workspace preview/ });
  await preview.getByRole("tab", { name: "Automation", exact: true }).tap();
  await expect(preview.getByRole("tabpanel")).toContainText("Ask for a preferred time");
  await expect(preview.getByRole("tabpanel").locator(":scope > div")).toHaveCSS("animation-name", "none");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole("heading", { name: "From a first “hi” to a repeat order" }).scrollIntoViewIfNeeded();
  await expect(page.getByRole("heading", { name: "From a first “hi” to a repeat order" })).toBeVisible();
  await context.close();
});

test("current and classic landing content remain visible without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto(baseURL!);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("#features").getByRole("heading", { level: 2 })).toBeVisible();
  await expect(page.locator("#faq").getByRole("heading", { level: 2 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.goto(new URL("/landing-classic", baseURL!).href);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("figure", { name: /Team Inbox and workspace preview/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Questions, answered" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await context.close();
});
