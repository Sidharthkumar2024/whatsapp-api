import { expect, test } from "@playwright/test";

test("a dark device keeps partner pages light and their text readable", async ({ page, baseURL }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => localStorage.setItem("nx_access", "partner-appearance-fixture"));
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path.endsWith("/auth/me")) return route.fulfill({ headers, json: { success: true, data: { user: { id: "partner", tenantId: "partner-tenant", name: "Partner Owner", email: "partner@example.test", role: "WHITE_LABEL_ADMIN" } } } });
    return route.fulfill({ status: 403, headers, json: { success: false, error: { code: "FORBIDDEN", message: "Missing required permission(s): audit:view" } } });
  });
  await page.goto("/audit-logs");
  const heading = page.getByRole("heading", { name: "Audit Logs" });
  await expect(heading).toBeVisible();
  await expect(page.locator('[data-portal-role="WHITE_LABEL_ADMIN"]')).toHaveAttribute("data-portal-appearance", "light");
  const channels = (await heading.evaluate((node) => getComputedStyle(node).color)).match(/\d+/g)!.slice(0, 3).map(Number);
  expect(Math.max(...channels)).toBeLessThan(90);
  await expect(page.getByText("Your role does not include this. Ask your account admin for access.")).toBeVisible();
});
