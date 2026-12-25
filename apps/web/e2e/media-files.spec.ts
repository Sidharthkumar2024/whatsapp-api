import { expect, test } from "@playwright/test";

const file = (id: string, over = {}) => ({ id, name: `${id}.png`, url: `/api/v1/media/file/workspace/${id}.png`, kind: "image", source: "Template", sizeBytes: 1536, createdAt: "2026-12-20T10:00:00.000Z", usedIn: [], ...over });
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO/a7S8AAAAASUVORK5CYII=", "base64");

for (const width of [390, 1280]) test(`see uploaded files and delete only an unused one at ${width}px`, async ({ page, baseURL }) => {
  let files = [file("diwali", { usedIn: ["Template: diwali_offer"] }), file("old-banner")];
  const deleted: string[] = [];
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(() => localStorage.setItem("nx_access", "media-fixture"));
  await page.route("**/api/v1/**", (route) => {
    const request = route.request(); const url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, DELETE, OPTIONS", "Access-Control-Allow-Credentials": "true" };
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname.endsWith("/auth/me")) return ok({ user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } });
    if (url.pathname.startsWith("/api/v1/media/file/")) return route.fulfill({ headers, contentType: "image/png", body: png });
    if (request.method() === "DELETE") {
      const id = url.pathname.split("/").at(-1)!;
      deleted.push(id); files = files.filter((item) => item.id !== id);
      return ok({ id });
    }
    if (url.pathname === "/api/v1/media/library") {
      const shown = files.filter((item) => !url.searchParams.get("kind") || item.kind === url.searchParams.get("kind"));
      return ok({ total: shown.length, files: shown, summary: { files: files.length, bytes: files.length * 1536, received: { files: 4, bytes: 2_097_152 } } });
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  await page.goto("/media");
  await expect(page.getByText("Used in Template: diwali_offer")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete diwali.png" })).toBeDisabled();
  await expect(page.getByText("4 · 2 MB")).toBeVisible();

  await page.getByRole("button", { name: "Delete old-banner.png" }).click();
  const dialog = page.getByRole("dialog", { name: "Delete this file?" });
  await dialog.getByRole("button", { name: "Keep file" }).click();
  expect(deleted).toEqual([]);
  await page.getByRole("button", { name: "Delete old-banner.png" }).click();
  await dialog.getByRole("button", { name: "Delete file" }).click();
  await expect(page.getByRole("status").filter({ hasText: "old-banner.png was deleted." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "old-banner.png" })).toHaveCount(0);
  expect(deleted).toEqual(["old-banner"]);

  await page.getByRole("button", { name: "Videos" }).click();
  await expect(page.getByText("No files match these filters.")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
});
