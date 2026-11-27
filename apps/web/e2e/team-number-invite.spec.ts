import { expect, test } from "@playwright/test";

const timestamp = "2026-11-13T10:00:00Z";
const team = { id: "care", name: "Customer Care", description: null, agentCount: 16, allowAutoAssign: true };
const members = Array.from({ length: 16 }, (_, i) => ({
  id: `member-${i}`, name: `Agent Fixture ${i + 1}`, email: `agent-${i}@example.test`,
  role: "AGENT", status: "ACTIVE", emailVerifiedAt: timestamp, lastLoginAt: null, createdAt: timestamp,
  assignedTeamId: team.id, assignedTeam: team, customRole: null,
}));

test("Team switches views without losing scroll and previews connected number access before invite", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const writes: unknown[] = [];
  await page.setViewportSize({ width: 390, height: 800 });
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "team-invite-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "workspace", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" } });
    if (path === "/api/v1/teams") return ok([team]);
    if (path === "/api/v1/teams/members") return ok({ members, seats: { used: members.length, limit: 20, unlimited: false } });
    if (path === "/api/v1/workforce") return ok({ members: [] });
    if (path === "/api/v1/custom-roles") return ok({
      roles: [{ id: "sales", name: "Sales agent", baseRole: "AGENT", numberIds: ["sales-line", "retired-line"] }],
      numbers: [
        { id: "primary-line", label: "Support", displayPhoneNumber: "+12025550101", isPrimary: true, status: "ACTIVE" },
        { id: "sales-line", label: "Sales", displayPhoneNumber: "+12025550102", isPrimary: false, status: "ACTIVE" },
        { id: "retired-line", label: "Retired", displayPhoneNumber: "+12025550103", isPrimary: false, status: "DISABLED" },
      ],
    });
    if (path === "/api/v1/teams/members/invite" && request.method() === "POST") {
      writes.push(request.postDataJSON());
      return ok({ invitationSent: true });
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });

  await page.goto("/settings/teams");
  await expect(page.getByRole("heading", { name: "Agent Fixture 16" })).toBeVisible();
  const views = page.getByRole("tablist", { name: "Agents and roles views" });
  await views.evaluate((element) => window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - 56));
  const scrollPosition = await page.evaluate(() => window.scrollY);
  expect(scrollPosition).toBeGreaterThan(100);
  await views.getByRole("tab", { name: "Teams" }).click();
  await expect(page.getByRole("heading", { name: "Routing teams" })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(scrollPosition, -1);
  await page.keyboard.press("ArrowRight");
  await expect(views.getByRole("tab", { name: "Workforce" })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(scrollPosition, -1);
  await views.getByRole("tab", { name: "Agents" }).click();
  await page.getByRole("textbox", { name: "Search members" }).fill("no matching agent");
  await expect(page.getByText("No matching members")).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(scrollPosition, -1);

  await page.getByRole("button", { name: "Add agent" }).click();
  const scope = page.getByRole("region", { name: "WhatsApp Business number access" });
  await expect(scope.getByText("All connected numbers")).toBeVisible();
  await expect(scope.getByText("Support · +12025550101 (primary)")).toBeVisible();
  await expect(scope.getByRole("link", { name: "Manage custom roles" })).toHaveAttribute("href", "/settings/roles");
  await expect(page.getByRole("link", { name: "Manage custom roles" })).toHaveCount(1);
  const role = page.getByLabel("Access role");
  await expect(role).toHaveCSS("min-height", "48px");
  await expect(page.getByRole("combobox", { name: /^Primary team/ })).toHaveCSS("min-height", "48px");
  await expect(scope.getByRole("listitem").first()).toHaveCSS("min-height", "44px");
  await role.selectOption("custom:sales");
  await expect(scope.getByText("Selected connected numbers")).toBeVisible();
  await expect(scope.getByText("Sales · +12025550102")).toBeVisible();
  await expect(scope.getByText(/Support|Retired/)).toHaveCount(0);
  await page.getByLabel("Full name").fill("Sales Operator");
  await page.getByLabel("Work email").fill("sales@example.test");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Invitation sent" })).toBeVisible();
  expect(writes).toEqual([{ name: "Sales Operator", email: "sales@example.test", role: "AGENT", customRoleId: "sales", assignedTeamId: null }]);

  await page.getByRole("button", { name: "Add agent" }).click();
  await expect(role).toHaveValue("AGENT");
  await page.getByLabel("Full name").fill("General Operator");
  await page.getByLabel("Work email").fill("general@example.test");
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Invitation sent" })).toBeVisible();
  expect(writes[1]).toEqual({ name: "General Operator", email: "general@example.test", role: "AGENT", assignedTeamId: null });
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
});
