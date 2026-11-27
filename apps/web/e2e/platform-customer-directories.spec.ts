import { expect, test } from "@playwright/test";

for (const scope of ["direct", "white-label"] as const) {
  test(`${scope} customer directory keeps filters and workspace links scoped`, async ({ page, baseURL }) => {
    const whiteLabel = scope === "white-label";
    const path = whiteLabel ? "/white-label-customers" : "/tenants";
    const title = whiteLabel ? "White-label customers" : "Customers";
    const requests: URLSearchParams[] = [];
    await page.addInitScript(() => localStorage.setItem("nx_access", "platform-directory-fixture"));
    if (whiteLabel) await page.setViewportSize({ width: 390, height: 844 });
    await page.route("**/api/v1/**", async route => {
      const url = new URL(route.request().url());
      const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      let data: unknown = null;
      if (url.pathname === "/api/v1/auth/me") data = { user: { id: "platform-fixture", tenantId: "platform", name: "Platform Owner", role: "SUPER_ADMIN", platformRole: "OWNER", email: "owner@example.test" } };
      if (url.pathname === "/api/v1/tenants") {
        requests.push(url.searchParams);
        expect(url.searchParams.get("customerScope")).toBe(scope);
        data = [{ id: "customer-fixture", name: "Fixture Customer", type: "BUSINESS", status: "ACTIVE", domain: "customer.example.test", createdAt: "2026-11-27T09:00:00Z", _count: { users: 2, contacts: 7 } }];
      }
      return route.fulfill({ headers, json: { success: true, data } });
    });
    await page.goto(path);
    const directory = page.getByRole("region", { name: title, exact: true });
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(directory.getByRole("link", { name: "Open workspace: Fixture Customer" }).filter({ visible: true })).toHaveAttribute("href", `${path}/customer-fixture`);
    await expect(page.getByRole("link", { name: "New workspace", exact: true })).toHaveCount(whiteLabel ? 0 : 1);
    await page.getByLabel("Search workspaces").fill("Fixture");
    await directory.getByRole("button", { name: "Search", exact: true }).click();
    await expect.poll(() => requests.at(-1)?.get("search")).toBe("Fixture");
    await page.getByLabel("Status", { exact: true }).selectOption("SUSPENDED");
    await expect.poll(() => requests.at(-1)?.get("status")).toBe("SUSPENDED");
    if (!whiteLabel) {
      await page.getByLabel("Workspace type").selectOption("DIRECT");
      await expect.poll(() => requests.at(-1)?.get("type")).toBe("DIRECT");
    }
    await directory.getByRole("button", { name: "Clear filters" }).click();
    await expect.poll(() => requests.at(-1)?.has("search")).toBe(false);
    await expect.poll(() => requests.at(-1)?.has("status")).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}
