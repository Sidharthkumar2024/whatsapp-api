import { expect, test, type Page } from "@playwright/test";

const connection = { id: "c1", appName: "Claude", scopes: ["read", "send"], createdAt: "2026-12-20T10:00:00Z", lastUsedAt: null };

async function mock(page: Page, baseURL: string, signedIn = true) {
  const writes: Array<{ call: string; body: unknown }> = []; let connections = [connection];
  if (signedIn) await page.addInitScript(() => localStorage.setItem("nx_access", "ai-apps-fixture"));
  await page.route("**/api/v1/**", (route) => {
    const request = route.request(); const path = new URL(request.url()).pathname; const method = request.method();
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS" };
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (method !== "GET") writes.push({ call: `${method} ${path}`, body: request.postDataJSON() });
    if (path.endsWith("/auth/me")) return ok({ user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } });
    if (path === "/api/v1/ai-apps") return ok({ address: "https://api.example.test/mcp", connections, sentToday: 3, dailyLimit: 25 });
    if (path === "/api/v1/ai-apps/request") return ok({ appName: "Claude", returnsTo: "claude.ai" });
    if (path === "/api/v1/ai-apps/approve") return ok({ redirectTo: "https://claude.ai/callback?code=abc&state=s1" });
    if (method === "DELETE") { connections = []; return ok({ id: "c1" }); }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  await page.route("https://claude.ai/**", (route) => route.fulfill({ body: "back in the app" }));
  return writes;
}
const link = `/ai-apps/connect?${new URLSearchParams({ response_type: "code", client_id: "app_1", redirect_uri: "https://claude.ai/callback", code_challenge: "c".repeat(43), code_challenge_method: "S256", state: "s1", scope: "read send" })}`;

test("shows the connector address and disconnects an app after a second yes", async ({ page, baseURL }) => {
  const writes = await mock(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ai-apps");
  await expect(page.getByLabel("Your connector address")).toHaveValue("https://api.example.test/mcp");
  await expect(page.getByText("3 of 25")).toBeVisible();
  await page.getByRole("button", { name: "Disconnect Claude" }).click();
  expect(writes).toEqual([]);
  await page.getByRole("button", { name: "Yes, disconnect" }).click();
  await expect(page.getByText("No AI app is connected yet.")).toBeVisible();
  expect(writes.map((w) => w.call)).toEqual(["DELETE /api/v1/ai-apps/c1"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("approval names where the app returns and keeps sending off unless chosen", async ({ page, baseURL }) => {
  const writes = await mock(page, baseURL!);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Connect Claude?" })).toBeVisible();
  await expect(page.getByText("claude.ai", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Also let it send messages/ })).not.toBeChecked();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page.waitForURL("https://claude.ai/callback?code=abc&state=s1");
  expect(writes[0].body).toMatchObject({ clientId: "app_1", scopes: ["read"], state: "s1" });
});

test("asks for sign-in first and refuses an incomplete link", async ({ page, baseURL }) => {
  await mock(page, baseURL!, false);
  await page.goto(link);
  await expect(page.getByRole("link", { name: "Open sign-in" })).toHaveAttribute("href", "/login");
  await page.goto("/ai-apps/connect?response_type=code");
  await expect(page.getByRole("alert").filter({ hasText: "isn't complete" })).toBeVisible();
});
