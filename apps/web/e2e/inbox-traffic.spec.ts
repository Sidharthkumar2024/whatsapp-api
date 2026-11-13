import { expect, test, type Page } from "@playwright/test";

async function openInboxTraffic(page: Page, baseURL: string, counts = [{ weekday: 1, hour: 9, received: 12 }, { weekday: 2, hour: 9, received: 1 }]) {
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => localStorage.setItem("nx_access", "inbox-traffic-fixture"));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = new URL(request.url()).pathname;
    const data = path === "/api/v1/auth/me"
      ? { user: { id: "owner", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" } }
      : path === "/api/v1/reports/inbox"
        ? { days: 7, rows: [], hourlyActivity: { timeZone: "Asia/Kolkata", counts } }
        : undefined;
    if (!data) return route.fulfill({ status: 404, headers, json: { success: false } });
    return route.fulfill({ headers, json: { success: true, data } });
  });
  await page.goto("/reports/inbox");
  return page.getByRole("region", { name: "Hourly inbox traffic" });
}

test("hourly traffic reveals the exact cell on hover and supports arrow-key navigation", async ({ page, baseURL }) => {
  const traffic = await openInboxTraffic(page, baseURL!);
  const details = traffic.getByRole("region", { name: "Hourly traffic details" });
  const monday = traffic.getByRole("button", { name: "Monday, 09:00 Asia/Kolkata, 12 messages" });
  await monday.hover();
  await expect(details).toContainText("Monday · 09:00 Asia/Kolkata");
  await expect(details).toContainText("12 messages");

  const first = traffic.getByRole("button", { name: "Monday, 00:00 Asia/Kolkata, 0 messages" });
  await first.focus();
  await first.press("ArrowRight");
  const second = traffic.getByRole("button", { name: "Monday, 01:00 Asia/Kolkata, 0 messages" });
  await expect(second).toBeFocused();
  await expect(details).toContainText("Monday · 01:00 Asia/Kolkata");
  await second.press("ArrowDown");
  await expect(traffic.getByRole("button", { name: "Tuesday, 01:00 Asia/Kolkata, 0 messages" })).toBeFocused();
  await expect(details).toContainText("Tuesday · 01:00 Asia/Kolkata");
});

test.describe("hourly traffic on touch devices", () => {
  test.use({ hasTouch: true, colorScheme: "dark", viewport: { width: 390, height: 844 } });

  test("tapping a cell keeps its count visible in the dark report", async ({ page, baseURL }) => {
    const traffic = await openInboxTraffic(page, baseURL!);
    const details = traffic.getByRole("region", { name: "Hourly traffic details" });
    const tuesday = traffic.getByRole("button", { name: "Tuesday, 09:00 Asia/Kolkata, 1 message" });
    await tuesday.tap();
    await expect(details).toContainText("Tuesday · 09:00 Asia/Kolkata");
    await expect(details).toContainText("1 message");
    await expect(details).toHaveCSS("background-color", "rgb(36, 53, 45)");
  });
});
