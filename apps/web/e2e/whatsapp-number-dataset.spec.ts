import { expect, test } from "@playwright/test";

test("WhatsApp Numbers checks and creates the account dataset through the selected number", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const number = { id: "extra-number", wabaId: "10001", phoneNumberId: "20001", label: "Extra line", status: "ACTIVE", isPrimary: false };
  const datasetPath = `/api/v1/whatsapp/numbers/${number.id}/conversions-dataset`;
  const writes: unknown[] = [];
  let existingId: string | null = null;

  await page.addInitScript(() => localStorage.setItem("nx_access", "number-fixture"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      return url.origin === origin ? route.continue() : route.abort();
    }
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return success({ user: { id: "operator", tenantId: "fixture", email: "admin@example.test", name: "Operator", role: "BUSINESS_ADMIN" } });
      case `/api/v1/whatsapp/numbers/${number.id}/overview`:
        return success({ number, health: { status: "unavailable" }, events: [], last30Days: { sent: 0, failed: 0, openChats: 0 } });
      case `/api/v1/whatsapp/numbers/${number.id}/read-receipts`:
        return success({ readReceiptsOnOpen: false, readReceiptsOnArrival: false, typingIndicatorEnabled: false });
      case datasetPath:
        if (request.method() === "POST") {
          writes.push(request.postDataJSON());
          existingId = "8675309";
          return success({ status: "available", datasetIds: [existingId], created: true });
        }
        return success({ status: "available", datasetIds: existingId ? [existingId] : [] });
      default:
        return route.fulfill({ status: 404, headers, json: { success: false } });
    }
  });

  await page.goto(`/whatsapp-numbers/${number.id}?tab=settings`);
  const dataset = page.locator("#conversions-dataset");
  await dataset.getByRole("button", { name: "Check the dataset" }).click();
  await expect(dataset.getByRole("status")).toHaveText("Meta returned no dataset for this account.");
  const openCreate = dataset.getByRole("button", { name: "Create dataset", exact: true });
  await openCreate.click();
  const dialog = page.getByRole("dialog", { name: "Create Conversions API dataset" });
  await expect(dialog.getByRole("button", { name: "Create dataset" })).toBeDisabled();
  await dialog.getByLabel("Dataset name").fill("  Shop bookings  ");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  expect(writes).toEqual([]);

  await openCreate.click();
  await dialog.getByLabel("Dataset name").fill("  Shop bookings  ");
  await dialog.getByRole("button", { name: "Create dataset" }).click();
  await expect(dialog).toBeHidden();
  await expect(dataset.getByRole("status")).toHaveText("Dataset created. Dataset ID: 8675309");
  await expect(openCreate).toBeDisabled();
  expect(writes).toEqual([{ name: "Shop bookings" }]);

  await page.reload();
  await dataset.getByRole("button", { name: "Check the dataset" }).click();
  await expect(dataset.getByRole("status")).toHaveText("Dataset ID: 8675309");
  await expect(openCreate).toBeDisabled();
});
