import { expect, type FrameLocator, type Page } from "@playwright/test";

/** Sidebar groups start closed; open them all before looking for a link. */
export async function expandSidebar(page: Page) {
  const nav = page.getByRole("navigation", { name: "Portal navigation", exact: true }).first();
  await expect(nav).toBeVisible();
  const closed = nav.locator('button[aria-expanded="false"]');
  for (let left = await closed.count(); left > 0; left -= 1) await closed.first().click();
}

/** Number, channel, activity and bot filters live in the collapsed Filters panel. */
export async function openInboxFilters(page: Page) {
  const toggle = page.getByRole("button", { name: /^Filters\s*\d*$/ });
  await expect(toggle).toBeVisible();
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
}

/** Publish the platform policy that shows the optional customer tools. Call after the test's own routes. */
export async function showCustomerTools(page: Page, baseURL: string) {
  await page.route("**/api/v1/public/cms/PAGE/customer-tool-availability*", route => route.fulfill({
    headers: { "Access-Control-Allow-Origin": new URL(baseURL).origin },
    json: { success: true, data: { type: "PAGE", slug: "customer-tool-availability", locale: "en",
      data: { schemaVersion: 1, tools: { adsPlanner: true, googleAds: true, reviewRequests: true, socialPublishing: true } } } },
  }));
}

/** A new website visitor introduces themselves before the message box opens. */
export async function introduceVisitor(scope: Page | FrameLocator) {
  await scope.getByRole("textbox", { name: "Name" }).fill("Test Visitor");
  await scope.getByRole("textbox", { name: "Phone" }).fill("+919876543210");
  await scope.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(scope.getByRole("textbox", { name: "Message", exact: true })).toBeVisible();
}
