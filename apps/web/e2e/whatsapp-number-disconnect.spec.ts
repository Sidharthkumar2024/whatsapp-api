import { expect, test } from "@playwright/test";

test("extra-number actions show its Meta health and require typed disconnect confirmation", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const primary = { id: "primary-number", phoneNumberId: "123456", displayPhoneNumber: "+1 202 555 0101", wabaId: "234567", label: "Primary line", isPrimary: true, status: "ACTIVE" };
  const extra = { ...primary, id: "extra-number", phoneNumberId: "123457", displayPhoneNumber: "+1 202 555 0102", label: "Extra line", isPrimary: false };
  const writes: Array<{ path: string; body: unknown }> = [];
  const base = "/api/v1/whatsapp/numbers";

  await page.setViewportSize({ width: 390, height: 840 });
  await page.addInitScript(() => localStorage.setItem("nx_access", "number-fixture"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, PATCH, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "owner", tenantId: "fixture", email: "owner@example.test", name: "Owner", role: "BUSINESS_ADMIN" } });
    if (url.pathname === base) return success([primary, extra]);
    if (url.pathname === `${base}/capacity`) return success({ limit: 5, used: 2 });
    if (url.pathname === `${base}/${extra.id}/overview` || url.pathname === `${base}/${primary.id}/overview`) {
      const number = url.pathname.includes(extra.id) ? extra : primary;
      return success({
        number, businessVerification: "VERIFIED",
        health: {
          status: "available", phoneStatus: "CONNECTED", checkedAt: "2026-11-13T12:00:00Z", qualityRating: "YELLOW",
          verificationStatus: "VERIFIED", messagingStatus: "LIMITED", entities: [{ type: "APP", messagingStatus: "BLOCKED" }],
        },
        events: [], last30Days: { sent: 0, failed: 0, openChats: 0 },
      });
    }
    if (request.method() === "PATCH") {
      writes.push({ path: url.pathname, body: request.postDataJSON() });
      if (writes.length === 1) return route.fulfill({ status: 409, headers, json: { success: false, error: { code: "CONFLICT", message: "Retry disconnecting this number." } } });
      extra.status = "DISABLED";
      return success(extra);
    }
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });

  await page.goto("/whatsapp-numbers");
  await page.getByRole("searchbox", { name: "Search numbers" }).fill("+12025550102");
  const extraCard = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Extra line" }) });
  await expect(extraCard).toBeVisible();
  await expect(page.getByRole("link", { name: "Primary line" })).toHaveCount(0);
  await extraCard.getByRole("group", { name: "Number shortcuts" }).getByRole("button", { name: "Health check" }).click();
  const health = page.getByRole("dialog", { name: "Health check" });
  await expect(health).toContainText("Extra line");
  await expect(health.locator("dl > div").filter({ hasText: "Business verification" })).toContainText("verified");
  await expect(health.getByText("Medium quality")).toBeVisible();
  await expect(health.locator("dl > div").filter({ hasText: "Meta app" })).toContainText("blocked");
  await health.getByRole("button", { name: "Close" }).click();
  await expect(extraCard).toContainText("Medium quality");
  await extraCard.locator("summary").click();
  await extraCard.getByRole("link", { name: "Disconnect this number" }).click();

  const exportDialog = page.getByRole("dialog", { name: "Export your data before disconnecting" });
  await expect(exportDialog.getByRole("link", { name: "Contacts export" })).toHaveAttribute("target", "_blank");
  await exportDialog.getByRole("button", { name: "Continue" }).click();
  const confirm = page.getByRole("dialog", { name: "Disconnect this number?" });
  const typed = confirm.getByLabel("Type the phone number");
  const disconnect = confirm.getByRole("button", { name: "Disconnect", exact: true });
  await expect(typed).toBeFocused();
  const confirmBounds = await confirm.boundingBox();
  expect(confirmBounds!.x).toBeGreaterThanOrEqual(0);
  expect(confirmBounds!.x + confirmBounds!.width).toBeLessThanOrEqual(390);
  await typed.fill(primary.displayPhoneNumber);
  await expect(disconnect).toBeDisabled();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  expect(writes).toEqual([]);

  await page.getByRole("button", { name: "Disconnect", exact: true }).click();
  await expect(typed).toHaveValue("");
  await typed.fill("1 (202) 555-0102");
  await disconnect.click();
  await expect(confirm.getByRole("alert")).toHaveText("Retry disconnecting this number.");
  await disconnect.click();
  await expect(confirm).toBeHidden();
  await expect(page.getByRole("status")).toHaveText("Number disconnected from Nexa Flow.");
  expect(writes).toEqual(Array.from({ length: 2 }, () => ({ path: `${base}/${extra.id}`, body: { status: "DISABLED" } })));

  await page.goto(`/whatsapp-numbers/${primary.id}?tab=move&section=disconnect`);
  await expect(page.getByText("This is your primary number.", { exact: false })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
