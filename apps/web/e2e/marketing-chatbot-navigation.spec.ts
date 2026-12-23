import { expect, test, type Page } from "@playwright/test";
import { expandSidebar } from "./helpers";

async function fixture(page: Page, baseURL: string, role = "BUSINESS_ADMIN", features: Record<string, boolean> = {}) {
  const origin = new URL(baseURL).origin;
  const writes: string[] = [];
  const reads: string[] = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "fresh-navigation-fixture"));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET,OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (request.method() !== "GET") { writes.push(url.pathname); return route.fulfill({ status: 405, headers, json: { success: false } }); }
    reads.push(url.pathname);
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: "operator", tenantId: "workspace", name: "Operator", email: "operator@example.test", role }, features });
    if (url.pathname === "/api/v1/chatbot") return ok([{ id: "visual-draft", name: "Existing visual draft", isSimple: false, isActive: false, isPublished: false, trigger: "keyword", triggerKeywords: ["info"], nodeCount: 3, updatedAt: "2026-12-05T00:00:00Z" }]);
    if (url.pathname.endsWith("/notifications") || url.pathname.endsWith("/unread-count")) return ok([]);
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Not in this fixture" } } });
  });
  return { writes, reads };
}

test("required marketing destinations and distinct Instagram chatbot entry are visible without duplicate sidebar entries", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!);
  await page.goto("/chatbot");
  const nav = page.getByRole("navigation", { name: "Portal navigation", exact: true });
  await expandSidebar(page);
  for (const [name, href] of [["SMS marketing", "/sms"], ["Email marketing", "/email-marketing"], ["YouTube", "/youtube"], ["Instagram chatbot", "/instagram/chatbots"], ["Comment to DM", "/instagram"]]) {
    const link = nav.getByRole("link", { name, exact: true });
    await expect(link).toHaveCount(1); await expect(link).toHaveAttribute("href", href);
  }
  const workspaces = page.getByRole("navigation", { name: "Chatbot workspaces", exact: true });
  await expect(workspaces.getByRole("link", { name: "Visual chatbots", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(workspaces.getByRole("link", { name: "Instagram chatbot", exact: true })).toHaveAttribute("href", "/instagram/chatbots");
  expect(writes).toEqual([]);
});

test("Instagram availability hides DM chatbot independently of Facebook comment rules", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, "BUSINESS_ADMIN", { channelInstagram: false, channelMessenger: true });
  await page.goto("/chatbot");
  const nav = page.getByRole("navigation", { name: "Portal navigation", exact: true });
  await expandSidebar(page);
  await expect(nav.getByRole("link", { name: "Instagram chatbot", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Comment to DM", exact: true })).toHaveAttribute("href", "/instagram");
  await expect(page.getByRole("navigation", { name: "Chatbot workspaces", exact: true }).getByRole("link", { name: "Instagram chatbot", exact: true })).toHaveCount(0);
});

test("Team Leads keep AI access without links or reads for restricted visual and marketing managers", async ({ page, baseURL }) => {
  const { writes, reads } = await fixture(page, baseURL!, "TEAM_LEAD");
  await page.goto("/chatbot");
  const list = page.getByRole("region", { name: "Saved chatbots", exact: true });
  await expect(list).toHaveCount(0);
  const sidebar = page.getByRole("navigation", { name: "Portal navigation", exact: true });
  await expandSidebar(page);
  await expect(sidebar.getByRole("link", { name: /^AI agents$/i })).toBeVisible();
  await expect(sidebar.getByRole("link", { name: "Instagram chatbot", exact: true })).toBeVisible();
  for (const name of ["Chatbots & flows", "SMS marketing", "Email marketing", "Social publishing", "YouTube", "Comment to DM"]) await expect(sidebar.getByRole("link", { name, exact: true })).toHaveCount(0);
  const tools = page.getByRole("navigation", { name: "Related automation tools", exact: true });
  await expect(tools.getByRole("link", { name: "Auto reminders", exact: true })).toHaveCount(0);
  await expect(tools.getByRole("link", { name: "Welcome & away", exact: true })).toHaveCount(0);
  expect(reads).not.toContain("/api/v1/chatbot"); expect(writes).toEqual([]);
});
