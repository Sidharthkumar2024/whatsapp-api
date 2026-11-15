import { expect, test } from "@playwright/test";

test("Learn search finds a tutorial and opens its workspace controls", async ({ page }) => {
  await page.goto("/learn");
  await expect(page.getByRole("heading", { name: "Nexa Flow Learn" })).toBeVisible();
  await page.getByRole("navigation", { name: "Learn resources" }).getByRole("link", { name: "Advanced search" }).click();
  await expect(page.getByRole("heading", { name: "Search Learn and the API docs" })).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Search guides and API docs" });
  await page.keyboard.press("Control+k");
  await expect(search).toBeFocused();
  await search.fill("away");
  await page.getByRole("combobox", { name: "Category" }).selectOption("automation");
  await page.getByRole("combobox", { name: "Level" }).selectOption("beginner");
  await page.getByRole("checkbox", { name: "Tutorials only" }).check();
  await page.getByRole("region", { name: "Search results" }).getByText("Greetings and away messages", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Open Welcome & away" })).toHaveAttribute("href", "/settings/auto-replies");
  const guideLink = page.getByRole("link", { name: "Open step-by-step guide" });
  const guidePath = await guideLink.getAttribute("href");
  expect(guidePath).toBe("/learn/guide/greetings-and-away");
  const article = await page.context().newPage();
  await article.setViewportSize({ width: 390, height: 830 });
  await article.goto(guidePath!);
  await expect(article.getByRole("heading", { name: "Step 1", exact: true })).toBeVisible();
  await article.getByRole("navigation", { name: "On this page" }).getByRole("link", { name: "Step 2" }).click();
  await expect(article).toHaveURL(/#step-2$/);
  await expect(article.getByRole("link", { name: "Open Welcome & away" })).toHaveAttribute("href", "/settings/auto-replies");
  await article.close();

  await page.getByRole("checkbox", { name: "Tutorials only" }).uncheck();
  await page.getByRole("combobox", { name: "Source" }).selectOption("docs");
  await page.getByRole("combobox", { name: "Category" }).selectOption("developer-api");
  await page.getByRole("combobox", { name: "Level" }).selectOption("all");
  await search.fill("api");
  await expect(page.getByRole("link", { name: /^API reference/ })).toHaveAttribute("href", "/api-docs");
});
