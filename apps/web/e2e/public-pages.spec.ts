import { expect, test } from "@playwright/test";

// Smoke tests for routes that should render without auth. If any of these
// 500 or redirect-loop, this catches it before deploy.

const publicRoutes = [
  "/",
  "/login",
  "/signup",
  "/reset-password",
  "/verify-email",
];

test.describe("public pages render without auth", () => {
  for (const path of publicRoutes) {
    test(`GET ${path} returns a 200 page`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status() ?? 0).toBeLessThan(400);
      // Defensive: confirm we didn't get redirected to /login when we
      // explicitly asked for an auth route (avoid silent loops).
      const url = page.url();
      if (path !== "/") {
        expect(url).toContain(path);
      }
    });
  }

  test("landing page presents the shared inbox and free signup", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Sell and support on WhatsApp from one inbox" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Nexa Flow by Nexadly home" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create free workspace" }).first()).toHaveAttribute("href", /\/signup$/);
  });
});
