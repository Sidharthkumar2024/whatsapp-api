import { expect, test } from "@playwright/test";

const plan = { id: "monthly", name: "GROWTH", displayName: "Growth", priceInPaisa: 99900, currency: "INR", billingCycle: "MONTHLY", features: [], connectedNumberLimit: 1 };

test("billing opens on a period that has plans and shows how much of each limit is used", async ({ page, baseURL }) => {
  const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
  await page.addInitScript(() => localStorage.setItem("nx_access", "billing-usage-fixture"));
  await page.route("**/api/v1/**", route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "u1", tenantId: "t1", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } });
    if (path === "/api/v1/billing") return ok({
      tenant: { id: "t1", name: "Shop", messageQuotaPerMonth: 0, contactLimit: 100, agentLimit: 2, aiCreditsPerMonth: 0, campaignLimit: 0, status: "ACTIVE" },
      catalogSource: "DIRECT", usage: { contacts: 85, agents: 2, campaigns: 7 }, connectedNumbersUsed: 0, templatesDeliveredThisMonth: 0,
      currentSubscription: null, previousSubscription: null, plans: [plan], planCheckoutGateways: [], planCheckoutOffers: [], pendingPlanCheckout: null,
    });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Not in this fixture." } } });
  });
  await page.goto("/dashboard/billing");
  await expect(page.getByRole("progressbar", { name: "Contacts used" })).toHaveAttribute("aria-valuenow", "85");
  await expect(page.getByText("Almost at your limit.")).toBeVisible();
  await expect(page.getByText("Limit reached. Upgrade to add more.")).toBeVisible();
  await expect(page.getByText("7 used")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Monthly", exact: true })).toHaveAttribute("aria-pressed", "true");
});
