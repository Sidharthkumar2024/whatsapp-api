import { expect, test } from "@playwright/test";

test("saved templates table supports scoped draft edits, analytics, language copies, and deletion", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const base = {
    name: "order_update", category: "UTILITY", templateType: "CUSTOM", language: "en_US",
    headerType: "TEXT", headerText: "Order {{1}}", bodyText: "Hi {{1}}, your order is ready.",
    footerText: "Thank you", samples: { header: "108", body: ["Asha"] }, approvalReason: null,
  };
  let rows = [
    { ...base, id: "draft", status: "DRAFT", metaTemplateId: null },
    { ...base, id: "approved", language: "hi", status: "APPROVED", metaTemplateId: "meta-id" },
    ...Array.from({ length: 99 }, (_, index) => ({
      ...base, id: `sample-${index + 1}`, name: `sample_${index + 1}`, status: "DRAFT", metaTemplateId: null,
    })),
  ];
  const writes: Array<{ method: string; path: string; body?: unknown }> = [];
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "template-list-actions-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (!path.startsWith("/api/v1/")) return new URL(request.url()).origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, PATCH, POST, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return success({ user: {
      id: "owner", tenantId: "tenant", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN",
    } });
    if (path === "/api/v1/templates") return success(rows);
    if (path === "/api/v1/templates/performance") return success([{ templateId: "approved", attempts: 12, sent: 11, delivered: 10, read: 7, failed: 1 }]);
    if (path === "/api/v1/templates/draft" && request.method() === "PATCH") {
      const body = request.postDataJSON();
      writes.push({ method: "PATCH", path, body });
      rows = rows.map((row) => row.id === "draft" ? { ...row, ...body } : row);
      return success(rows.find((row) => row.id === "draft"));
    }
    if (path === "/api/v1/templates/approved/clone" && request.method() === "POST") {
      const body = request.postDataJSON();
      writes.push({ method: "POST", path, body });
      const copied = { ...base, bodyText: "Hola {{1}}, tu pedido está listo.", id: "copy", language: body.language, status: "DRAFT", metaTemplateId: null };
      rows = [copied, ...rows];
      return success(copied);
    }
    if (path === "/api/v1/templates/copy" && request.method() === "DELETE") {
      writes.push({ method: "DELETE", path });
      rows = rows.filter((row) => row.id !== "copy");
      return success(null);
    }
    if (path === "/api/v1/templates/sample-99" && request.method() === "DELETE") {
      writes.push({ method: "DELETE", path });
      rows = rows.filter((row) => row.id !== "sample-99");
      return success(null);
    }
    return route.fulfill({ headers, status: 404, json: { success: false } });
  });

  await page.setViewportSize({ width: 1280, height: 850 });
  await page.goto("/templates", { waitUntil: "domcontentloaded" });
  const table = page.getByRole("table", { name: "Templates" });
  await expect(table.getByRole("columnheader")).toHaveText(["Name", "Category", "Type", "Language", "Status", "Actions"]);
  const pagination = page.getByRole("navigation", { name: "Template pages" });
  const nextPage = pagination.getByRole("button", { name: "Next page", exact: true });
  const previousPage = pagination.getByRole("button", { name: "Previous page", exact: true });
  await expect(table.locator("tbody tr")).toHaveCount(10);
  await expect(previousPage).toBeDisabled();
  await nextPage.click();
  await expect(table.getByRole("button", { name: /^sample_9(?:\s|$)/ })).toBeVisible();
  await previousPage.click();
  await expect(table.getByRole("button", { name: /^order_update/ })).toHaveCount(2);
  await pagination.getByRole("combobox", { name: /per page/i }).selectOption("15");
  await expect(table.locator("tbody tr")).toHaveCount(15);
  await pagination.getByRole("combobox", { name: /per page/i }).selectOption("50");
  await expect(table.locator("tbody tr")).toHaveCount(50);
  await pagination.getByRole("combobox", { name: /per page/i }).selectOption("10");
  const last = pagination.getByRole("button", { name: /^(?:Go to )?(?:Page )?11$/i });
  await last.click();
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(nextPage).toBeDisabled();
  await table.getByRole("button", { name: /Actions for sample_99/ }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("menuitem", { name: "Delete template" }).click();
  await expect(table.locator("tbody tr")).toHaveCount(10);
  await expect(nextPage).toBeDisabled();
  const jump = pagination.getByRole("textbox", { name: "Go to page", exact: true });
  await jump.fill("5");
  await jump.press("Enter");
  await expect(table.getByRole("button", { name: /^sample_39(?:\s|$)/ })).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Search templates" });
  await search.fill("order_update");
  await expect(table.getByRole("button", { name: /^order_update/ })).toHaveCount(2);
  await search.clear();
  const detail = page.getByRole("dialog", { name: "Template details" });
  await expect(detail).toHaveCount(0);
  const approved = table.getByRole("row").filter({ hasText: "Hindi" });
  const approvedActions = approved.getByRole("button", { name: /Actions for order_update/ });
  await approvedActions.click();
  await expect(page.getByRole("menuitem", { name: "Edit draft" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Analytics" }).click();
  await expect(detail.getByRole("region", { name: "Recorded template sends" })).toContainText("Sent11");
  await detail.getByRole("button", { name: "Close template details" }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const draft = table.getByRole("row").filter({ hasText: "English (US)" });
  await draft.getByRole("button", { name: /Actions for order_update/ }).press("Enter");
  await page.getByRole("menuitem", { name: "Edit draft" }).click();
  await expect(page).toHaveURL(/\/templates\/create\?edit=draft$/);
  const editor = page.getByRole("region", { name: "Message editor" });
  await expect(editor.getByRole("textbox", { name: "Header text" })).toHaveValue("Order {{1}}");
  await editor.getByRole("textbox", { name: "Template body" }).fill("Hi {{1}}, collect order {{2}} today.");
  await editor.getByRole("textbox", { name: "Body {{2}}" }).fill("108");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(detail).toContainText("Hi {{1}}, collect order {{2}} today.");
  await expect(detail.getByRole("textbox")).toHaveCount(0);
  await detail.getByRole("button", { name: "Close template details" }).click();

  await approvedActions.click();
  await page.getByRole("menuitem", { name: "Copy to another language" }).click();
  const copy = page.getByRole("dialog", { name: "Copy to another language" });
  await expect(copy).toContainText("Translate the message");
  await copy.getByRole("combobox", { name: "New language" }).selectOption("es");
  await copy.getByRole("button", { name: "Translate and create draft" }).click();
  await expect(detail).toContainText("Spanish");
  await expect(detail).toContainText("Hola {{1}}, tu pedido está listo.");
  await detail.getByRole("button", { name: "Close template details" }).click();
  const copied = table.getByRole("row").filter({ hasText: "Spanish" });
  await copied.getByRole("button", { name: /Actions for order_update/ }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("menuitem", { name: "Delete template" }).click();
  await expect(copied).toHaveCount(0);
  expect(writes).toEqual([
    { method: "DELETE", path: "/api/v1/templates/sample-99" },
    { method: "PATCH", path: "/api/v1/templates/draft", body: { headerType: "TEXT", headerText: "Order {{1}}", buttons: [], bodyText: "Hi {{1}}, collect order {{2}} today.", footerText: "Thank you", samples: { body: ["Asha", "108"], header: "108" } } },
    { method: "POST", path: "/api/v1/templates/approved/clone", body: { language: "es", translate: true } },
    { method: "DELETE", path: "/api/v1/templates/copy" },
  ]);
});
