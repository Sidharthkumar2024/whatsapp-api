import { expect, test } from "@playwright/test";

test("a White-label partner selects a configured tier and sets up their own login", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const registrations: unknown[] = [];
  const resets: unknown[] = [];

  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (pathname.endsWith("/partner-applications/white-label-tiers")) {
      return route.fulfill({ headers, json: { success: true, data: { tiers: [
        { code: "PAID_WHITE_LABEL", name: "White-label Growth", feePaise: 1_499_900, termMonths: 12 },
        { code: "WHITE_LABEL_2_YEAR", name: "White-label Scale", feePaise: 2_799_900, termMonths: 24 },
      ] } } });
    }
    if (pathname.endsWith("/partner-applications/register-white-label")) {
      registrations.push(request.postDataJSON());
      return route.fulfill({ status: 202, headers, json: { success: true, data: { received: true } } });
    }
    if (pathname.endsWith("/auth/reset-password")) {
      resets.push(request.postDataJSON());
      return route.fulfill({ headers, json: { success: true, data: { message: "Password set" } } });
    }
    return route.fulfill({ status: 401, headers, json: { success: false } });
  });

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/partners");
  await page.getByRole("link", { name: "Choose White-label Scale" }).click();
  await expect(page.getByRole("heading", { name: "Create a White-label account" })).toBeVisible();
  const form = page.getByRole("form", { name: "White-label registration" });
  await expect(form.getByRole("combobox", { name: "White-label plan" })).toHaveValue("WHITE_LABEL_2_YEAR");
  await expect(form.getByText(/₹\s*27,999.*per 24 months/)).toBeVisible();
  await form.getByLabel("Your name").fill("Riya Mehta");
  await form.getByLabel("Company").fill("Studio Bloom");
  await form.getByLabel("Work email").fill("riya@example.test");
  await form.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your work email" })).toBeVisible();
  expect(registrations).toEqual([{
    name: "Riya Mehta", company: "Studio Bloom", email: "riya@example.test", tierCode: "WHITE_LABEL_2_YEAR",
  }]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);

  await page.goto("/reset-password?token=white-label-fixture&invite=1&portal=partner");
  await expect(page.getByRole("heading", { name: "Set your White-label password" })).toBeVisible();
  await page.getByLabel("New password").fill("White-label-fixture-password");
  await page.locator("form").getByRole("button", { name: "Update password" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Your White-label account is active" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to the White-label portal" })).toHaveAttribute("href", "/login?portal=partner");
  expect(resets).toEqual([{ token: "white-label-fixture", newPassword: "White-label-fixture-password" }]);
});
