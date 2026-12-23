import { expect, test, type Page } from "@playwright/test";
import { expandSidebar } from "./helpers";

type Role = "BUSINESS_ADMIN" | "TEAM_LEAD" | "SUPER_ADMIN";
type PlatformRole = "OWNER" | "AUDITOR" | "OPERATIONS" | "FINANCE" | "SUPPORT";
const phone = "+12025550131";
const contact = { id: "contact-enrolled", name: "Mira Enrolled", phoneNumber: phone, email: null, tags: [], optedOut: false,
  optedOutAt: null, lifecycleStage: "LEAD", source: "MANUAL", createdAt: "2026-12-01T00:00:00.000Z" };
const other = { ...contact, id: "contact-other", name: "Other customer", phoneNumber: "+12025550132" };

async function fixture(page: Page, baseURL: string, role: Role, platformRole?: PlatformRole, features?: Record<string, boolean>) {
  const origin = new URL(baseURL).origin;
  const searches: Array<string | null> = [];
  const writes: string[] = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "navigation-repair-fixture"));
  await page.routeWebSocket(url => url.pathname.startsWith("/realtime"), socket => socket.close());
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown, extra = {}) => route.fulfill({ headers, json: { success: true, data, ...extra } });
    if (request.method() !== "GET" && url.pathname !== "/api/v1/workforce/me/heartbeat") writes.push(url.pathname);
    switch (url.pathname) {
      case "/api/v1/auth/me": return ok({ user: { id: "navigation-user", tenantId: "navigation-workspace", role, platformRole, name: "Navigation operator", email: "operator@example.test" }, features });
      case "/api/v1/drip-sequences": return ok([{ id: "sequence-owned", name: "Customer welcome", description: null, status: "PAUSED", trigger: "MANUAL", triggerTag: null,
        steps: [{ delayHours: 1, templateId: "template-owned", languageCode: "en" }], createdAt: contact.createdAt, updatedAt: contact.createdAt, _count: { enrollments: 1 } }]);
      case "/api/v1/templates": return ok([{ id: "template-owned", name: "Welcome", language: "en", status: "APPROVED" }]);
      case "/api/v1/drip-sequences/sequence-owned/enrollments": return ok([{ id: "enrollment-owned", sequenceId: "sequence-owned", currentStep: 0, status: "RUNNING", nextStepAt: null,
        lastStepAt: null, sentCount: 0, failedCount: 0, lastError: null, contact: { id: contact.id, name: contact.name, phoneNumber: phone } }]);
      case "/api/v1/contacts": {
        const search = url.searchParams.get("search"); searches.push(search);
        const rows = search === phone ? [contact] : search ? [] : [contact, other];
        return ok(rows, { pagination: { page: 1, limit: Number(url.searchParams.get("limit")), total: rows.length, totalPages: 1 } });
      }
      case "/api/v1/admin/audit-logs": return ok({ items: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 1 } });
      case "/api/v1/notifications/unread-count": return ok({ count: 0 });
      case "/api/v1/conversations/unread-count": return ok({ count: 0 });
      case "/api/v1/workforce/me/heartbeat": return ok({});
      default: return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
    }
  });
  return { searches, writes };
}

test("Drip enrollment contact link opens the existing Contacts screen filtered to that customer's phone", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "BUSINESS_ADMIN");
  await page.goto("/drip-sequences");
  await page.getByRole("button", { name: "Customer welcome", exact: true }).click();
  const link = page.getByRole("link", { name: contact.name, exact: true });
  await expect(link).toHaveAttribute("href", `/dashboard/contacts?search=${encodeURIComponent(phone)}`);
  await link.click();
  await expect(page).toHaveURL(url => url.pathname === "/dashboard/contacts" && url.searchParams.get("search") === phone);
  await expect(page.getByRole("heading", { name: "Contacts", exact: true })).toBeVisible();
  const search = page.getByRole("searchbox", { name: "Search contacts", exact: true });
  await expect(search).toHaveValue(phone);
  await expect(page.getByRole("row").filter({ hasText: contact.name })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: other.name })).toHaveCount(0);
  expect(state.searches.length).toBeGreaterThan(0);
  expect(state.searches.every(value => value === phone)).toBe(true);
  expect(state.writes).toEqual([]);
  await page.reload();
  await expect(search).toHaveValue(phone);
  await expect(page.getByRole("row").filter({ hasText: contact.name })).toBeVisible();
  expect(state.writes).toEqual([]);
});

test("Contacts URL search is bounded and remains editable instead of being reapplied after every keystroke", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "BUSINESS_ADMIN");
  const query = "  " + "x".repeat(100) + "  ";
  await page.goto(`/dashboard/contacts?search=${encodeURIComponent(query)}`);
  const search = page.getByRole("searchbox", { name: "Search contacts", exact: true });
  await expect(search).toHaveValue("x".repeat(80));
  await expect.poll(() => state.searches.at(-1)).toBe("x".repeat(80));
  await search.fill(phone);
  await expect(page.getByRole("row").filter({ hasText: contact.name })).toBeVisible();
  await expect.poll(() => state.searches.at(-1)).toBe(phone);
  expect(state.writes).toEqual([]);
});

for (const role of ["BUSINESS_ADMIN", "TEAM_LEAD"] as const) test(`${role} keeps the intended WhatsApp setup menu access`, async ({ page, baseURL }) => {
  await fixture(page, baseURL!, role);
  await page.goto("/dashboard/contacts");
  const nav = page.getByRole("navigation", { name: "Portal navigation", exact: true });
  await expandSidebar(page);
  await expect(nav.getByRole("link", { name: "Contacts", exact: true })).toBeVisible();
  const setup = nav.getByRole("link", { name: "WhatsApp setup", exact: true });
  if (role === "BUSINESS_ADMIN") await expect(setup).toHaveAttribute("href", "/whatsapp-settings");
  else await expect(setup).toHaveCount(0);
  await expect(nav.locator('a[href="/segments"]')).toHaveCount(0);
});

test("globally disabled WhatsApp keeps its newly restored setup shortcut hidden", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, "BUSINESS_ADMIN", undefined, { channelWhatsApp: false });
  await page.goto("/dashboard/contacts");
  await expect(page.getByRole("navigation", { name: "Portal navigation", exact: true }).locator('a[href="/whatsapp-settings"]')).toHaveCount(0);
});

const destinations = [
  { label: "White-label customers", href: "/white-label-customers" },
  { label: "Trials", href: "/trials" },
  { label: "Partner applications", href: "/partner-applications" },
  { label: "Refer & earn payouts", href: "/customer-referrals" },
];

test("personal pinned pages persist in this browser and work in the mobile drawer", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "BUSINESS_ADMIN");
  await page.setViewportSize({ width: 1280, height: 900 }); await page.goto("/dashboard/contacts");
  const nav = page.getByRole("navigation", { name: "Portal navigation", exact: true });
  await expandSidebar(page);
  await nav.getByRole("button", { name: "Pin Contacts page", exact: true }).click();
  const pinned = nav.locator('[aria-label="Pinned pages"]');
  await expect(pinned.getByRole("link", { name: "Contacts", exact: true })).toHaveAttribute("href", "/dashboard/contacts");
  await page.reload(); await expect(pinned.getByRole("link", { name: "Contacts", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open menu", exact: true }).click();
  await expect(pinned.getByRole("link", { name: "Contacts", exact: true })).toBeVisible();
  await pinned.getByRole("button", { name: "Unpin Contacts page", exact: true }).click();
  await expect(pinned).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

test("stored shortcuts cannot restore hidden routes or another account's pins", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, "BUSINESS_ADMIN", undefined, { channelWhatsApp: false });
  await page.addInitScript(() => {
    localStorage.setItem("nx-pinned-pages:navigation-workspace:navigation-user:BUSINESS_ADMIN", JSON.stringify(["/dashboard/contacts", "/whatsapp-settings", "/tenants", "https://example.test", "javascript:alert(1)"]));
    localStorage.setItem("nx-pinned-pages:other-workspace:other-user:BUSINESS_ADMIN", JSON.stringify(["/social"]));
  });
  await page.setViewportSize({ width: 1280, height: 900 }); await page.goto("/dashboard/contacts");
  const pinned = page.getByRole("navigation", { name: "Portal navigation", exact: true }).locator('[aria-label="Pinned pages"]');
  await expect(pinned.getByRole("link")).toHaveCount(1);
  await expect(pinned.getByRole("link", { name: "Contacts", exact: true })).toBeVisible();
});
for (const platformRole of ["OWNER", "AUDITOR", "OPERATIONS", "FINANCE", "SUPPORT"] as const) test(`${platformRole} sees only its existing platform shortcut scope after restoring curated entries`, async ({ page, baseURL }) => {
  await fixture(page, baseURL!, "SUPER_ADMIN", platformRole);
  await page.goto("/audit-logs");
  const nav = page.getByRole("navigation", { name: "Super Admin navigation", exact: true });
  await expect(nav).toBeVisible();
  for (const item of destinations) {
    const allowed = platformRole === "OWNER" || platformRole === "AUDITOR" || (item.href === "/white-label-customers" && ["OPERATIONS", "SUPPORT"].includes(platformRole))
      || item.href === "/customer-referrals" && platformRole === "FINANCE";
    const link = nav.getByRole("link", { name: item.label, exact: true });
    if (allowed) await expect(link).toHaveAttribute("href", item.href);
    else await expect(link).toHaveCount(0);
  }
});
