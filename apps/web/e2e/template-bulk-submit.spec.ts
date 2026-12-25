import { expect, test, type Page } from "@playwright/test";

const row = (id: string, status = "DRAFT", extra = {}) => ({
  id, name: id, category: "UTILITY", templateType: "CUSTOM", language: "en", headerType: "NONE", headerText: null,
  bodyText: "Your order is ready.", footerText: null, samples: null, approvalReason: null, status, metaTemplateId: null, ...extra,
});

async function mock(page: Page, baseURL: string, answer: (id: string) => string | null) {
  const origin = new URL(baseURL).origin;
  const submitted: string[] = [];
  let rows = [
    ...Array.from({ length: 12 }, (_, i) => row(`draft_${i + 1}`)),
    row("live_one", "APPROVED", { metaTemplateId: "m1" }),
    row("waiting_one", "SUBMITTED", { metaTemplateId: "m2" }),
  ];
  await page.addInitScript(() => localStorage.setItem("nx_access", "bulk-submit-fixture"));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "u1", tenantId: "t1", name: "Asha", email: "a@example.test", role: "BUSINESS_ADMIN" } });
    if (path === "/api/v1/templates") return ok(rows);
    if (path === "/api/v1/templates/performance") return ok([]);
    const id = path.match(/^\/api\/v1\/templates\/([^/]+)\/submit$/)?.[1];
    if (id && request.method() === "POST") {
      submitted.push(id);
      const message = answer(id);
      if (message) return route.fulfill({ status: 400, headers, json: { success: false, error: { code: "BAD_REQUEST", message } } });
      rows = rows.map((item) => item.id === id ? { ...item, status: "SUBMITTED", metaTemplateId: `meta-${id}` } : item);
      return ok(rows.find((item) => item.id === id));
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { code: "NOT_FOUND", message: "Outside this fixture." } } });
  });
  return submitted;
}

test("select all sends every draft on every page, and lists the ones Meta refused", async ({ page, baseURL }) => {
  const submitted = await mock(page, baseURL!, (id) => id === "draft_3" ? "Provide an example for each body variable." : null);
  await page.goto("/templates");
  const bar = page.getByRole("group", { name: "Send drafts to Meta" });
  await bar.getByRole("checkbox", { name: "Select all 12 drafts" }).check();

  page.once("dialog", (dialog) => void dialog.dismiss());
  await bar.getByRole("button", { name: "Send 12 to Meta" }).click();
  expect(submitted).toEqual([]);

  page.once("dialog", (dialog) => void dialog.accept());
  await bar.getByRole("button", { name: "Send 12 to Meta" }).click();
  await expect(page.getByText("Sent 11 templates to Meta for review.")).toBeVisible();
  expect(submitted).toEqual(Array.from({ length: 12 }, (_, i) => `draft_${i + 1}`));
  await expect(page.getByText("1 not sent. Fix and send again:")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "draft_3" })).toContainText("Provide an example");
  await expect(bar.getByRole("button", { name: "Send 1 to Meta" })).toBeVisible();
});

test("a filter limits what is sent, and an account problem stops the rest", async ({ page, baseURL }) => {
  const submitted = await mock(page, baseURL!, () => "Connect your WhatsApp Business account before submitting templates.");
  await page.goto("/templates");
  const bar = page.getByRole("group", { name: "Send drafts to Meta" });
  await bar.getByRole("checkbox", { name: "Select all 12 drafts" }).check();
  await page.getByRole("searchbox", { name: "Search templates" }).fill("draft_1");
  await expect(bar.getByRole("button", { name: "Send 4 to Meta" })).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await bar.getByRole("button", { name: "Send 4 to Meta" }).click();
  await expect(page.getByText(/Stopped after 0 of 4/)).toBeVisible();
  expect(submitted).toEqual(["draft_1"]);
  await expect(bar.getByRole("button", { name: "Send 4 to Meta" })).toBeVisible();

  await page.getByRole("searchbox", { name: "Search templates" }).fill("live_one");
  await expect(bar).toHaveCount(0);
});
