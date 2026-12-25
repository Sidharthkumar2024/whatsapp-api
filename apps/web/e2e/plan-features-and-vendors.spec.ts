import { expect, test } from "@playwright/test";

for (const path of ["/pricing", "/features"]) {
  test(`${path} lists every included tool with what it needs`, async ({ page }) => {
    await page.goto(path);
    const main = page.locator("main");
    for (const name of ["Drip sequences", "AI receptionist", "Sales pipeline, follow-ups and tasks", "Customer feedback scores (NPS)", "Vani, your voice and text assistant"])
      await expect(main.getByRole("listitem").filter({ hasText: name }).first()).toBeVisible();
    await expect(main.getByText("Needs: AI key").first()).toBeVisible();
  });
}

test("the landing page names every tool and links to the details", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#main-content").getByText("AI receptionist", { exact: true })).toBeAttached();
  await expect(page.getByRole("link", { name: "See what each one needs" })).toHaveAttribute("href", "/pricing#every-feature");
});

test("named comparison cites each pricing page and marks what is not stated", async ({ page }) => {
  await page.goto("/compare");
  const table = page.getByRole("table", { name: /compared with Interakt, Wati, AiSensy/ });
  await expect(table.getByRole("columnheader")).toHaveText(["Feature", "Nexadly", "Interakt", "Wati", "AiSensy"]);
  await expect(table.getByText("Not stated").first()).toBeVisible();
  for (const url of ["https://www.interakt.shop/pricing/", "https://www.wati.io/pricing/", "https://aisensy.com/pricing"])
    await expect(page.locator(`main a[href="${url}"]`).first()).toBeVisible();
});

test("one-platform page compares only that platform", async ({ page }) => {
  await page.goto("/compare/wati");
  await expect(page.getByRole("table").first().getByRole("columnheader")).toHaveText(["Feature", "Nexadly", "Wati"]);
});

test("comparison fits a phone without sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ["/pricing", "/compare", "/compare/interakt", "/"]) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});
