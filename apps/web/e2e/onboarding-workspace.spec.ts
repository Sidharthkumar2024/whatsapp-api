import { expect, test, type Page } from "@playwright/test";

async function mockOnboarding(page: Page, baseURL: string, role: "BUSINESS_ADMIN" | "AGENT") {
  const origin = new URL(baseURL).origin;
  let failStatus = role === "BUSINESS_ADMIN";
  let reads = 0;
  const saves: unknown[] = [];
  const profile = { complete: false, name: "Example Business", website: null, country: "India", referralSource: null, industry: null };
  const status = (savedProfile: typeof profile | Record<string, unknown>) => ({
    profile: savedProfile,
    completed: false,
    completedSteps: Number(savedProfile.complete),
    totalSteps: 2,
    steps: [
      { key: "complete_profile", title: "Complete your business profile", description: "Review the account profile.", ctaHref: "/onboarding", ctaLabel: "Review profile", done: savedProfile.complete },
      { key: "connect_whatsapp", title: "Connect WhatsApp Business", description: "Connect a number.", ctaHref: "/whatsapp-settings", ctaLabel: "Connect now", done: false },
    ],
  });
  await page.addInitScript(() => localStorage.setItem("nx_access", "mock-onboarding-access"));
  await page.routeWebSocket((url) => url.pathname.startsWith("/realtime"), (socket) => socket.close());
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (new URL(request.url()).pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "member", tenantId: "workspace", role, name: "Member", email: "member@example.test" } });
      case "/api/v1/onboarding/status":
        reads++;
        if (failStatus) return route.fulfill({ status: 503, headers, json: { success: false, error: { code: "UNAVAILABLE", message: "Setup status is temporarily unavailable." } } });
        return success(status(profile));
      case "/api/v1/onboarding/profile": {
        const fields = request.postDataJSON();
        saves.push(fields);
        failStatus = true;
        return success(status({ ...profile, ...fields, name: fields.businessName, complete: true }));
      }
      default:
        return route.fulfill({ status: 404, headers, json: { success: false } });
    }
  });
  return { saves, reads: () => reads, recover: () => { failStatus = false; } };
}

test("recovers a failed setup load and uses the saved profile response", async ({ page, baseURL }) => {
  const fixture = await mockOnboarding(page, baseURL!, "BUSINESS_ADMIN");
  await page.goto("/onboarding");
  const error = page.getByRole("alert").filter({ hasText: "Setup status is temporarily unavailable." });
  await expect(error).toBeVisible();
  fixture.recover();
  await page.getByRole("button", { name: "Refresh status" }).click();
  await expect(page.getByRole("heading", { name: "Tell us about your business" })).toBeVisible();
  await expect(error).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Set up later" })).toHaveAttribute("href", "/dashboard");
  await page.getByRole("combobox", { name: "Industry (optional)" }).selectOption("Education");
  const priorReads = fixture.reads();
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByRole("link", { name: "Connect now" })).toBeVisible();
  expect(fixture.reads()).toBe(priorReads);
  expect(fixture.saves).toEqual([expect.objectContaining({ businessName: "Example Business", website: "", referralSource: "", industry: "Education" })]);
  await page.getByRole("button", { name: "Review profile" }).click();
  await expect(page.getByLabel(/Business name/)).toHaveValue("Example Business");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("button", { name: "Review profile" })).toBeVisible();
});

test("an agent can view progress without opening the workspace profile editor", async ({ page, baseURL }) => {
  const fixture = await mockOnboarding(page, baseURL!, "AGENT");
  await page.goto("/onboarding");
  await expect(page.getByRole("heading", { name: "Complete your business profile" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Review profile" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Review profile" })).toHaveCount(0);
  await expect(page.getByLabel(/Business name/)).toHaveCount(0);
  expect(fixture.saves).toEqual([]);
});
