import { expect, test, type Page } from "@playwright/test";

const endpoint = "/api/v1/email-marketing/templates";
type Content = { name: string; subject: string; body: string };

async function mockEmailTemplates(page: Page, baseURL: string, restricted = false) {
  const origin = new URL(baseURL).origin;
  const templates = new Map<string, Content>();
  const writes: Array<{ method: string; content?: Content }> = [];
  let broadcasts = 0;
  let reads = 0;
  let failListing = !restricted;
  await page.addInitScript(() => localStorage.setItem("nx_access", "email-template-fixture"));
  await page.route("**/*", async route => {
    const request = route.request();
    const { origin: requestOrigin, pathname } = new URL(request.url());
    if (!pathname.startsWith("/api/v1/")) return requestOrigin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (pathname === "/api/v1/auth/me") return ok({
      user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" },
      access: restricted ? { permissions: [] } : null,
    });
    if (pathname === "/api/v1/segments") return ok([{ id: "segment", name: "Returning customers", matchCount: 12 }]);
    if (pathname === "/api/v1/email-marketing/broadcast") {
      broadcasts += 1;
      return route.fulfill({ status: 400, headers, json: { success: false } });
    }
    if (pathname === endpoint || pathname.startsWith(`${endpoint}/`)) {
      const method = request.method();
      const id = pathname === endpoint ? "saved" : pathname.slice(endpoint.length + 1);
      if (method === "GET") {
        reads += 1;
        if (pathname === endpoint && failListing) {
          failListing = false;
          return route.fulfill({ status: 503, headers, json: { success: false, message: "Email templates temporarily unavailable." } });
        }
        if (pathname === endpoint) return ok(Array.from(templates, ([id, { name, subject }]) => ({ id, name, subject })));
        const content = templates.get(id);
        return ok(content && { id, ...content, updatedAt: "2026-11-28T00:00:00.000Z" });
      }
      if (method === "DELETE") {
        writes.push({ method });
        templates.delete(id);
        return ok(null);
      }
      const content = request.postDataJSON() as Content;
      writes.push({ method, content });
      templates.set(id, content);
      return ok({ id, ...content, updatedAt: "2026-11-28T00:00:00.000Z" });
    }
    if (pathname === "/api/v1/templates") return ok([]);
    if (pathname === "/api/v1/templates/ai/capabilities") return ok({ available: false });
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  return { writes, reads: () => reads, broadcasts: () => broadcasts };
}

test("Email templates are saved, reopened, edited, copied without sending and deleted on mobile", async ({ page, baseURL }) => {
  const fixture = await mockEmailTemplates(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard/templates");
  await page.getByRole("link", { name: "Email templates", exact: true }).click();
  await expect(page).toHaveURL(/\/email-marketing#email-templates$/);
  const library = page.getByRole("region", { name: "Email templates" });
  await library.getByRole("button", { name: "Retry templates" }).click();
  await expect(library.getByText("No email templates yet.")).toBeVisible();
  const create = library.getByRole("button", { name: "New email template" });
  await create.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Template name" }).fill("Renewal notice");
  await dialog.getByRole("textbox", { name: "Template subject" }).fill("Time to renew");
  await dialog.getByRole("textbox", { name: "Template message" }).fill("Use <renew> today.\nThank you!");
  await dialog.getByRole("button", { name: "Save template" }).click();
  await expect(library.getByRole("heading", { name: "Renewal notice" })).toBeVisible();

  await page.reload();
  await library.getByRole("button", { name: "Edit Renewal notice", exact: true }).click();
  await expect(dialog.getByRole("textbox", { name: "Template message" })).toHaveValue("Use <renew> today.\nThank you!");
  await dialog.getByRole("textbox", { name: "Template subject" }).fill("Your renewal is due");
  await dialog.getByRole("button", { name: "Save template" }).click();
  await expect(library.getByText("Your renewal is due", { exact: true })).toBeVisible();

  const campaign = page.getByRole("region", { name: "Compose campaign" });
  const subject = campaign.getByRole("textbox", { name: "Subject", exact: true });
  const use = library.getByRole("button", { name: "Use Renewal notice in campaign" });
  await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Compose", exact: true }).click();
  await subject.fill("Unsent draft");
  await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Templates", exact: true }).click();
  page.once("dialog", dialog => dialog.dismiss());
  await use.click();
  await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Compose", exact: true }).click();
  await expect(subject).toHaveValue("Unsent draft");
  await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Templates", exact: true }).click();
  page.once("dialog", dialog => dialog.accept());
  await use.click();
  await expect(subject).toHaveValue("Your renewal is due");
  await expect(subject).toBeFocused();
  await expect(campaign.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("Use <renew> today.\nThank you!");
  await expect(campaign.getByRole("combobox", { name: "Segment" })).toHaveValue("");
  expect(fixture.broadcasts()).toBe(0);

  await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Templates", exact: true }).click();
  page.once("dialog", dialog => dialog.accept());
  await library.getByRole("button", { name: "Delete Renewal notice" }).click();
  await expect(library.getByText("No email templates yet.")).toBeVisible();
  await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Compose", exact: true }).click();
  await expect(subject).toHaveValue("Your renewal is due");
  expect(fixture.writes).toEqual([
    { method: "POST", content: { name: "Renewal notice", subject: "Time to renew", body: "Use <renew> today.\nThank you!" } },
    { method: "PATCH", content: { name: "Renewal notice", subject: "Your renewal is due", body: "Use <renew> today.\nThank you!" } },
    { method: "DELETE" },
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("a custom role without campaign management cannot open email templates", async ({ page, baseURL }) => {
  const fixture = await mockEmailTemplates(page, baseURL!, true);
  await page.goto("/email-marketing#email-templates");
  await expect(page.getByText("Your role does not have access to manage email marketing.")).toBeVisible();
  await expect(page.getByRole("button", { name: "New email template" })).toHaveCount(0);
  expect(fixture.reads()).toBe(0);
});
