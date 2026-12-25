import { expect, test, type Page } from "@playwright/test";

const base = {
  description: null, messageQuota: 1_000_000, contactLimit: 25_000, agentLimit: 5, aiCreditsPerMonth: 0, campaignLimit: 200, features: [],
  chatbotEnabled: true, creativeStudioEnabled: true, adsIntegrationEnabled: true, apiAccessEnabled: true, connectedNumberLimit: 3, name: "GROWTH",
};
const monthly = { ...base, id: "growth-month", displayName: "Growth", priceInPaisa: 99_900, billingCycle: "monthly" };
const lifetime = { ...base, id: "growth-lifetime", displayName: "Growth Lifetime", priceInPaisa: 2_500_000, billingCycle: "lifetime" };

const catalog = (page: Page, endsAt: string) =>
  page.route("**/api/v1/pricing/plans", (route) => route.fulfill({ json: { success: true, data: [monthly, { ...lifetime, offerEndsAt: endsAt }] } }));
const soon = () => new Date(Date.now() + 86_400_000).toISOString();

for (const width of [375, 1366]) {
  test(`the Christmas offer opens once and leads to that plan at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await catalog(page, soon());
    await page.goto("/");
    const offer = page.getByRole("dialog", { name: "Pay once. Use Nexadly for life." });
    await expect(offer).toBeVisible({ timeout: 20_000 });
    await expect(offer).toContainText("₹25,000");
    await expect(offer).toContainText("plus GST");
    expect(await offer.evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
    await expect(offer.getByRole("link", { name: "Get lifetime access" })).toHaveAttribute("href", /\/signup\?billing=1&plan=growth-lifetime$/);
    await offer.getByRole("button", { name: "Not now" }).click();
    await expect(offer).toBeHidden();
    await page.reload();
    await page.waitForTimeout(10_000);
    await expect(offer).toBeHidden();
  });
}

test("the price page shows the offer while it runs and drops it afterwards", async ({ page }) => {
  await catalog(page, soon());
  await page.goto("/pricing");
  await expect(page.getByRole("region", { name: "Christmas offer" })).toContainText("Growth Lifetime: ₹25,000 once");
  await page.unroute("**/api/v1/pricing/plans");
  await catalog(page, "2026-01-01T00:00:00Z");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Growth", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Christmas offer" })).toHaveCount(0);
  await page.waitForTimeout(10_000);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
