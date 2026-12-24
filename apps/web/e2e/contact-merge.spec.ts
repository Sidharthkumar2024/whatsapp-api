import { expect, test, type Page } from "@playwright/test";

test.use({ navigationTimeout: 60_000 });
test.setTimeout(90_000);

const source = { id: "source", name: "Source contact", phoneNumber: "+12025550101", email: "source@example.test", tags: [], optedOut: false, lifecycleStage: "LEAD" };
const target = { ...source, id: "target", name: "Matching profile", phoneNumber: "+12025550102", email: "match@example.test" };
const contacts = [source, target, ...Array.from({ length: 114 }, (_, i) => ({
  ...source, id: `contact-${i + 1}`, name: `Fixture contact ${i + 1}`, phoneNumber: `+1202555${String(i + 120).padStart(4, "0")}`,
}))];

async function fixture(page: Page, baseURL: string, permission = true) {
  const origin = new URL(baseURL).origin;
  const writes: unknown[] = [];
  const lists: Array<{ page: number; limit: number; search: string }> = [];
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "contacts-merge-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return ok({
      user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" },
      ...(permission ? {} : { access: { permissions: ["contact:read"] } }),
    });
    if (url.pathname === "/api/v1/contacts/source") return ok(source);
    if (url.pathname === "/api/v1/contacts") {
      const page = Number(url.searchParams.get("page") ?? 1);
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const search = url.searchParams.get("search") ?? "";
      const tag = url.searchParams.get("tag");
      if (!tag) lists.push({ page, limit, search });
      const filtered = tag ? [] : contacts.filter(({ name, email, phoneNumber }) =>
        [name, email, phoneNumber].some((value) => value.toLowerCase().includes(search.toLowerCase())));
      return route.fulfill({ headers, json: {
        success: true, data: filtered.slice((page - 1) * limit, page * limit),
        pagination: { page, limit, total: filtered.length, totalPages: Math.max(1, Math.ceil(filtered.length / limit)) },
      } });
    }
    if (url.pathname === "/api/v1/contacts/target/merge" && request.method() === "POST") {
      writes.push(request.postDataJSON());
      return ok({ primaryId: target.id, movedAliases: 1 });
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  return { writes, lists };
}

test("Contacts uses full-height server paging with size, numbered and jump controls", async ({ page, baseURL }) => {
  const { lists } = await fixture(page, baseURL!);
  await page.goto("/contacts", { waitUntil: "domcontentloaded" });
  const grid = page.getByRole("region", { name: "Contact list", exact: true });
  const rows = grid.locator("tbody tr");
  const pagination = grid.getByRole("navigation", { name: "Contacts pagination" });
  await expect(rows).toHaveCount(10);
  await expect(grid.getByRole("region", { name: "Scrollable contacts" })).toHaveCSS("max-height", "none");
  await expect(pagination.getByLabel("Rows per page")).toHaveValue("10");
  await pagination.getByRole("button", { name: "Next page" }).click();
  await expect(pagination.getByRole("button", { name: "Page 2", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(rows.first()).toContainText("Fixture contact 9");
  await pagination.getByRole("button", { name: "Page 12", exact: true }).click();
  await expect(rows).toHaveCount(6);
  await pagination.getByLabel("Go to page").fill("10");
  await pagination.getByRole("button", { name: "Go", exact: true }).click();
  await expect(pagination.getByRole("button", { name: "Page 10", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(rows.first()).toContainText("Fixture contact 89");
  await pagination.getByLabel("Rows per page").selectOption("15");
  await expect(rows).toHaveCount(15);
  await pagination.getByLabel("Rows per page").selectOption("50");
  await expect(rows).toHaveCount(50);
  expect(lists).toEqual(expect.arrayContaining([{ page: 1, limit: 10, search: "" }, { page: 10, limit: 10, search: "" }, { page: 1, limit: 15, search: "" }, { page: 1, limit: 50, search: "" }]));
});

test("Contact merge uses a full page with search and a separate confirmation", async ({ page, baseURL }) => {
  const { writes, lists } = await fixture(page, baseURL!);
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/contacts", { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: "Merge Source contact" }).click();
  await expect(page).toHaveURL(/\/contacts\/source\/merge$/, { timeout: 30_000 });
  await expect(page.getByRole("heading", { name: "Merge contact", exact: true })).toBeVisible();
  const candidates = page.getByRole("region", { name: "Choose a primary contact" });
  const review = page.getByRole("region", { name: "Review merge" });
  await expect(review.getByText(source.name, { exact: true })).toBeVisible();
  await expect(candidates.getByRole("button", { name: /Source contact/ })).toHaveCount(0);
  await candidates.getByRole("button", { name: "Next", exact: true }).click();
  await expect(candidates.getByText("Page 2 of 5")).toBeVisible();
  await candidates.getByRole("searchbox", { name: "Search contacts" }).fill("match@example.test");
  await candidates.getByRole("button", { name: /Matching profile/ }).click();
  await expect(review.getByText(target.name, { exact: true })).toBeVisible();
  const confirm = review.getByRole("button", { name: "Merge contacts" });
  await expect(confirm).toBeDisabled();
  expect(writes).toEqual([]);
  await review.getByRole("link", { name: "Cancel" }).click();
  await expect(page).toHaveURL(/\/contacts$/);
  expect(writes).toEqual([]);

  await page.getByRole("link", { name: "Merge Source contact" }).click();
  await candidates.getByRole("button", { name: /Matching profile/ }).click();
  await review.getByRole("checkbox", { name: /confirm these profiles/ }).check();
  await confirm.click();
  await expect(page).toHaveURL(/\/contacts$/);
  expect(writes).toEqual([{ aliasId: source.id }]);
  expect(lists).toEqual(expect.arrayContaining([{ page: 2, limit: 25, search: "" }, { page: 1, limit: 25, search: "match@example.test" }]));
});

test("A custom role without create access cannot open the merge workflow", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!, false);
  await page.goto("/contacts/source/merge", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("alert").filter({ hasText: "Your role cannot merge contacts." })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search contacts" })).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("a linked profile can be made a separate contact again", async ({ page, baseURL }) => {
  await fixture(page, baseURL!);
  const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
  const separated: string[] = [];
  await page.route(/\/api\/v1\/contacts\/[^/]+\/(identities|unmerge)$/, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (path.endsWith("/unmerge")) separated.push(path.split("/").at(-2)!);
    return route.fulfill({ headers, json: { success: true, data: path.endsWith("/identities") ? [{ ...source, isPrimary: true }, { ...source, id: "alias", name: "Old number", isPrimary: false }] : { id: "alias", mergedIntoId: null } } });
  });
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/contacts/source/merge", { waitUntil: "domcontentloaded" });
  const linked = page.getByRole("region", { name: "Profiles linked to Source contact", exact: true });
  await expect(linked.getByText("Old number")).toBeVisible();
  await linked.getByRole("button", { name: "Separate Old number", exact: true }).click();
  await expect(linked.getByRole("status")).toHaveText("Old number is a separate contact again.");
  await expect(linked.getByRole("button")).toHaveCount(0);
  expect(separated).toEqual(["alias"]);
});
