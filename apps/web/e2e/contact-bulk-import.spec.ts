import { expect, test } from "@playwright/test";

const sharedSheet = "https://docs.google.com/spreadsheets/d/fixtureSheet123/edit#gid=42";
const integrationId = "cliv1wr8t000008me8s28qm42";

test("Bulk import previews Google Sheets, requires consent, and preserves the selected source", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const previewRequests: unknown[] = [];
  const importRequests: unknown[] = [];
  await page.setViewportSize({ width: 320, height: 780 });
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "contacts-import-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } });
    if (path === "/api/v1/contacts") return ok([]);
    if (path === "/api/v1/sheet-row-send") return ok([
      { id: integrationId, label: "Private leads", authMethod: "OAUTH", status: "CONNECTED" },
      { id: "disabled", label: "Disabled sheet", authMethod: "OAUTH", status: "DISABLED" },
    ]);
    if (path === "/api/v1/contacts/google-sheets/preview" && request.method() === "POST") {
      const payload = request.postDataJSON();
      previewRequests.push(payload);
      return ok(payload.integrationId
        ? { rows: [["phone_number"], ["+12025550102"]] }
        : { rows: [["phone_number", "full_name", "email"], ["+12025550101", "Fixture Lead", "lead@example.test"]] });
    }
    if (path === "/api/v1/contacts/bulk-import" && request.method() === "POST") {
      importRequests.push(request.postDataJSON());
      return ok({ created: 1, skipped: 0 });
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });

  await page.goto("/contacts");
  await page.getByRole("button", { name: "Bulk import" }).click();
  const dialog = page.getByRole("dialog", { name: "Bulk import contacts" });
  const choose = dialog.getByRole("button", { name: "Choose file" });
  await expect(choose).toBeVisible();
  const normal = await choose.evaluate((button) => getComputedStyle(button).backgroundColor);
  await choose.hover();
  await expect.poll(() => choose.evaluate((button) => getComputedStyle(button).backgroundColor)).not.toBe(normal);
  await expect(choose).not.toHaveCSS("background-color", "rgb(255, 255, 255)");
  const chooser = page.waitForEvent("filechooser");
  await choose.click();
  await (await chooser).setFiles({ name: "leads.csv", mimeType: "text/csv", buffer: Buffer.from("phone,name\n+12025550103,CSV Fixture\n") });
  await expect(dialog.getByText("leads.csv")).toBeVisible();
  await dialog.getByRole("button", { name: "Map columns" }).click();
  await expect(dialog.getByRole("cell", { name: "CSV Fixture" })).toBeVisible();
  await dialog.getByRole("button", { name: "Back" }).click();
  await expect(dialog.getByRole("button", { name: "Change file" })).toBeVisible();

  await dialog.getByRole("button", { name: "Google Sheets" }).click();
  await expect(dialog.getByLabel("Google Sheets source")).toBeVisible();
  await dialog.getByRole("textbox", { name: "Google Sheets link" }).fill(sharedSheet);
  await dialog.getByRole("button", { name: "Load sheet" }).click();
  await expect(dialog.getByRole("combobox", { name: "Map column 1: phone_number" })).toHaveValue("phoneNumber");
  await expect(dialog.getByRole("combobox", { name: "Map column 2: full_name" })).toHaveValue("name");
  await dialog.getByRole("button", { name: "Preview contacts" }).click();
  await expect(dialog.getByRole("cell", { name: "Fixture Lead" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Import 1 contact" })).toBeDisabled();
  expect(importRequests).toEqual([]);

  await dialog.getByRole("button", { name: "Back" }).click();
  await dialog.getByRole("button", { name: "Back" }).click();
  await expect(dialog.getByRole("textbox", { name: "Google Sheets link" })).toHaveValue(sharedSheet);
  await dialog.getByLabel("Google Sheets source").selectOption(integrationId);
  await dialog.getByRole("textbox", { name: "Range" }).fill("Leads!A1:A100");
  await dialog.getByRole("button", { name: "Load sheet" }).click();
  await dialog.getByRole("button", { name: "Preview contacts" }).click();
  await expect(dialog.getByRole("row", { name: "+12025550102 +12025550102 — —" })).toBeVisible();
  await dialog.getByRole("checkbox", { name: /agreed to get WhatsApp messages/ }).check();
  await dialog.getByRole("button", { name: "Import 1 contact" }).click();
  await expect(dialog.getByRole("heading", { name: "Import complete" })).toBeVisible();
  expect(previewRequests).toEqual([{ spreadsheetUrl: sharedSheet }, { integrationId, range: "Leads!A1:A100" }]);
  expect(importRequests).toEqual([{
    contacts: [{ phoneNumber: "+12025550102", name: "+12025550102" }],
    optIn: { source: "imported", date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) },
    batch: { key: expect.stringMatching(/^[0-9a-f-]{36}$/), label: "Google Sheets", total: 1, invalid: 0 },
  }]);
  expect(await dialog.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(320);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
});

test("Import history shows what each file added and what stopped", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.addInitScript(() => localStorage.setItem("nx_access", "contacts-import-fixture"));
  const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path.endsWith("/auth/me")) return route.fulfill({ headers, json: { success: true, data: { user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } } } });
    if (path === "/api/v1/contacts/imports") return route.fulfill({ headers, json: { success: true, data: [
      { id: "1", label: "leads.csv", total: 700, created: 500, skipped: 0, invalid: 0, left: 200, error: "Contact limit reached.", status: "STOPPED", by: "Owner", createdAt: "2026-12-23T05:00:00Z" },
    ] } });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  await page.goto("/contacts/imports");
  await expect(page.getByRole("row", { name: /leads\.csv.*Stopped early.*Contact limit reached.*500 0 0 200/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
