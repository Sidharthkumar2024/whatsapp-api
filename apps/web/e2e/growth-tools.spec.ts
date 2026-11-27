import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("Growth tools share navigation and export a click-to-chat QR at the selected size", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const writes: unknown[] = [];
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M10 10h80v80H10z"/></svg>';
  let saved = [{ id: "qr-1", name: "Shop poster", phoneNumber: "+12025550101", prefilledMessage: "#optin-shop", scanCount: 0, waUrl: "https://wa.me/12025550101?text=%23optin-shop", svg }];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await page.addInitScript(() => localStorage.setItem("nx_access", "growth-fixture-token"));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PATCH, OPTIONS" };
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/chat-widgets") return success([]);
    if (url.pathname === "/api/v1/whatsapp/numbers") return success([{ id: "shop", label: "Shop line", displayPhoneNumber: "+12025550101", status: "ACTIVE" }]);
    if (url.pathname === "/api/v1/qr-codes") return success(saved);
    if (url.pathname === "/api/v1/qr-codes/qr-1" && request.method() === "PATCH") {
      writes.push(request.postDataJSON());
      saved = [{ ...saved[0], waUrl: "https://wa.me/12025550101", prefilledMessage: "" }];
      return success(saved[0]);
    }
    return route.fulfill({ headers, status: 404, json: { success: false } });
  });

  await page.goto("/chat-widgets");
  const nav = page.getByRole("navigation", { name: "Growth tools", exact: true });
  await expect(nav.getByRole("link", { name: "Website chat widget" })).toHaveAttribute("aria-current", "page");
  await nav.getByRole("link", { name: "Click-to-chat link & QR" }).click();
  await expect(page.getByText("Shop poster")).toBeVisible();
  await page.getByRole("button", { name: "Copy link", exact: true }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(saved[0].waUrl);
  await page.getByLabel("PNG size").selectOption("1024");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PNG" }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe("shop-poster.png");
  const png = await readFile((await download.path())!);
  expect(png.readUInt32BE(16)).toBe(1024);
  expect(png.readUInt32BE(20)).toBe(1024);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Use a connected number" })).toHaveValue("shop");
  await page.getByLabel("Record opt-in from this code").uncheck();
  await expect(page.getByLabel("WhatsApp link", { exact: true })).toHaveValue("https://wa.me/12025550101");
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await expect.poll(() => writes).toEqual([expect.objectContaining({ prefilledMessage: null })]);
});
