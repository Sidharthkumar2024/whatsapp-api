import { expect, test, type Page } from "@playwright/test";

const endpoint = "/api/v1/admin/chatbot-starters";
const firstRevision = "2026-11-21T03:00:00.000Z";
const currentRevision = "2026-11-21T03:01:00.000Z";
const starterId = "cm2starter0000000000000001";
const initial = { id: starterId, name: "Booking reply", industry: "salon", description: "Booking enquiries", message: "Our team can help with your booking.", trigger: "keyword", triggerKeywords: ["book", "appointment"], published: false, updatedAt: firstRevision };

async function fixture(page: Page, baseURL: string, role: "OPERATIONS" | "AUDITOR", theme = "light") {
  const origin = new URL(baseURL).origin;
  let rows: Array<typeof initial> = role === "AUDITOR" ? [initial] : [];
  const writes: Array<{ path: string; body: unknown }> = [];
  await page.addInitScript(({ theme }) => {
    localStorage.setItem("nx_access", "chatbot-starters-fixture");
    localStorage.setItem("nx-theme", theme);
  }, { theme });
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "operator", tenantId: "platform", name: "Operator", email: "operator@example.test", role: "SUPER_ADMIN", platformRole: role } });
    if (path === endpoint && request.method() === "GET") return ok(rows);
    if (path === endpoint && request.method() === "POST") {
      const body = request.postDataJSON();
      writes.push({ path, body });
      rows = [{ ...initial, ...body }];
      return ok(rows[0]);
    }
    if (path === `${endpoint}/${starterId}/publish` && request.method() === "POST") {
      const body = request.postDataJSON();
      writes.push({ path, body });
      if (body.expectedUpdatedAt !== currentRevision) {
        rows = [{ ...rows[0], updatedAt: currentRevision }];
        return route.fulfill({ headers, status: 409, json: { success: false, error: { code: "CONFLICT", message: "This starter has changed. Reload the catalog before trying again." } } });
      }
      rows = [{ ...rows[0], published: true }];
      return ok(rows[0]);
    }
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  return writes;
}

for (const theme of ["light", "dark"]) {
  test(`Operations saves a private chatbot starter and publishes only its refreshed revision in ${theme}`, async ({ page, baseURL }) => {
    const writes = await fixture(page, baseURL!, "OPERATIONS", theme);
    if (theme === "dark") await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/chatbot-starters");
    await expect(page.getByRole("heading", { name: "Shared chatbot starters" })).toBeVisible();
    await page.getByRole("button", { name: "New chatbot starter" }).click();
    await expect(page.getByRole("heading", { name: "New chatbot draft" })).toBeFocused();
    await page.getByLabel("Name", { exact: true }).fill(initial.name);
    await page.getByLabel("Industry", { exact: true }).fill(initial.industry);
    await page.getByLabel("Description", { exact: true }).fill(initial.description);
    await page.getByLabel("Trigger", { exact: true }).selectOption("keyword");
    await page.getByLabel("Keywords", { exact: true }).fill("book, appointment");
    await page.getByLabel("Message", { exact: true }).fill(initial.message);
    await page.getByRole("button", { name: "Save draft", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("saved as a private draft");
    expect(writes).toEqual([{ path: endpoint, body: { name: initial.name, industry: initial.industry, description: initial.description, message: initial.message, trigger: "keyword", triggerKeywords: ["book", "appointment"] } }]);
    const publish = page.getByRole("button", { name: "Publish Booking reply", exact: true });
    const cancel = page.waitForEvent("dialog").then(dialog => dialog.dismiss());
    await publish.click();
    await cancel;
    expect(writes).toHaveLength(1);
    page.once("dialog", dialog => dialog.accept());
    await publish.click();
    await expect(page.getByRole("alert").filter({ hasText: "This starter has changed" })).toBeVisible();
    expect(writes[1].body).toEqual({ expectedUpdatedAt: firstRevision });
    await page.getByRole("button", { name: "Reload catalog" }).click();
    page.once("dialog", dialog => dialog.accept());
    await publish.click();
    await expect(page.getByRole("status")).toContainText("available in customer chatbot libraries");
    expect(writes[2].body).toEqual({ expectedUpdatedAt: currentRevision });
    await expect(page.getByRole("button", { name: "Edit Booking reply" })).toHaveCount(0);
    await expect(publish).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test("Auditor can inspect shared chatbot starters without mutation controls", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!, "AUDITOR");
  await page.goto("/chatbot-starters");
  await expect(page.getByRole("heading", { name: initial.name, exact: true })).toBeVisible();
  await expect(page.getByText("An owner or operations admin can create and publish starters.")).toBeVisible();
  await expect(page.getByRole("button", { name: "New chatbot starter" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit Booking reply" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publish Booking reply" })).toHaveCount(0);
  expect(writes).toEqual([]);
});
