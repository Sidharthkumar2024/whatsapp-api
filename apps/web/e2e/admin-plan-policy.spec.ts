import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const screenshots = process.env.NEXAFLOW_ACCEPTANCE_SCREENSHOTS;
type Policy = { version: 1; channels?: Record<string, { enabled?: boolean; connectionLimit?: number | null }>; integrations?: { allowedTypes?: string[] | null; connectionLimit?: number | null } };
async function fixture(page: Page, baseURL: string | undefined, role = "OWNER") {
  const origin = new URL(baseURL!).origin;
  const state = { policy: null as Policy | null, revision: "a".repeat(64), writes: [] as Array<Record<string, unknown>>, conflict: false };
  await page.addInitScript(() => localStorage.setItem("nx_access", "plan-policy-fixture"));
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET,PUT,OPTIONS" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "platform", role: "SUPER_ADMIN", platformRole: role, name: "Owner", email: "owner@example.test" }, features: {} });
    if (path.endsWith("unread-count")) return ok({ count: 0 });
    if (path === "/api/v1/admin/billing") return ok({ plans: [{ id: "growth", name: "GROWTH", displayName: "Growth", description: "Workspace plan", priceInPaisa: 123456, billingCycle: "monthly", messageQuota: 1000, contactLimit: 100, agentLimit: 2, aiCreditsPerMonth: 0, campaignLimit: 5, connectedNumberLimit: 2, chatbotEnabled: true, adsIntegrationEnabled: false, creativeStudioEnabled: false, apiAccessEnabled: false }], subscriptions: [], metrics: { activeSubscriptions: 0, activeMrrInPaisa: 0, directMrrInPaisa: 0, partnerMrrInPaisa: 0, partnerAgencyProfitInPaisa: 0, planCount: 1 }, partnerSummaries: [], planRequests: [] });
    if (path === "/api/v1/tenants") return ok([]);
    if (path === "/api/v1/admin/plans/growth/entitlements") {
      if (req.method() === "PUT") {
        const body = req.postDataJSON(); state.writes.push(body);
        if (state.conflict) {
          state.conflict = false; state.policy = { version: 1, channels: { WEBCHAT: { enabled: false } } }; state.revision = "b".repeat(64);
          return route.fulfill({ status: 409, headers, json: { success: false, error: { message: "The plan policy changed. Refresh before saving; your selection is kept." } } });
        }
        state.policy = body.entitlements; state.revision = "c".repeat(64);
      }
      return ok({ planId: "growth", entitlements: state.policy, invalid: false, revision: state.revision, channels: ["WHATSAPP", "INSTAGRAM", "FACEBOOK", "WEBCHAT", "TELEGRAM"], connectors: [{ provider: "SHOPIFY", name: "Shopify" }, { provider: "GOOGLE_SHEETS", name: "Google Sheets" }] });
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside fixture" } } });
  });
  return state;
}
const panel = (page: Page) => page.getByRole("region", { name: "Plan channel and connector policy" });

test("owner saves supported channel and connector settings independently of plan prices", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL); await page.goto("/billing"); const p = panel(page);
  await p.getByRole("combobox", { name: "Instagram plan access" }).selectOption("off");
  await p.getByRole("spinbutton", { name: "Messenger connected account cap" }).fill("0");
  await p.getByRole("checkbox", { name: "Choose included integrations" }).check();
  await p.getByRole("checkbox", { name: "Shopify", exact: true }).check();
  expect(state.writes).toEqual([]);
  await p.getByRole("button", { name: "Save channel policy" }).click();
  await expect(p.getByText("Channel and connector policy saved.")).toBeVisible();
  expect(state.writes).toEqual([{ expectedRevision: "a".repeat(64), entitlements: { version: 1, channels: { INSTAGRAM: { enabled: false }, FACEBOOK: { connectionLimit: 0 } }, integrations: { allowedTypes: ["SHOPIFY"] } } }]);
  await page.reload(); await expect(panel(page).getByRole("combobox", { name: "Instagram plan access" })).toHaveValue("off");
  await expect(panel(page).getByRole("spinbutton", { name: "Website chat connected account cap" })).toHaveCount(0);
});

test("a policy conflict keeps the proposal and requires confirmation before replacing it with the latest policy", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL); state.conflict = true; await page.goto("/billing"); const p = panel(page);
  await p.getByRole("combobox", { name: "Instagram plan access" }).selectOption("off");
  await p.getByRole("button", { name: "Save channel policy" }).click();
  await expect(p.getByRole("alert")).toContainText("policy changed");
  await expect(p.getByRole("combobox", { name: "Instagram plan access" })).toHaveValue("off");
  page.once("dialog", dialog => dialog.dismiss()); await p.getByRole("button", { name: "Reload latest policy" }).click();
  await expect(p.getByRole("combobox", { name: "Instagram plan access" })).toHaveValue("off");
  page.once("dialog", dialog => dialog.accept()); await p.getByRole("button", { name: "Reload latest policy" }).click();
  await expect(p.getByRole("combobox", { name: "Website chat plan access" })).toHaveValue("off");
  await expect(p.getByRole("combobox", { name: "Instagram plan access" })).toHaveValue("default");
  await p.getByRole("combobox", { name: "Instagram plan access" }).selectOption("off"); await p.getByRole("button", { name: "Save channel policy" }).click();
  await expect.poll(() => state.writes.length).toBe(2); expect(state.writes[1].expectedRevision).toBe("b".repeat(64));
});

test("auditors can inspect plan policy without mutation controls", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL, "AUDITOR"); await page.goto("/billing"); const p = panel(page);
  await expect(p.getByRole("combobox", { name: "WhatsApp plan access" })).toBeDisabled();
  await expect(p.getByRole("button", { name: "Save channel policy" })).toBeDisabled();
  await expect(p.getByRole("combobox", { name: "Telegram plan access", exact: true })).toBeDisabled();
  await expect(p.getByRole("spinbutton", { name: "Telegram connected bot cap", exact: true })).toBeDisabled();
  expect(state.writes).toEqual([]);
});

test("five-channel legacy policy keeps Telegram off until explicitly included with a saved bot cap", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL); await page.goto("/billing"); const p = panel(page);
  await expect(p.getByRole("combobox")).toHaveCount(5);
  const telegram = p.getByRole("combobox", { name: "Telegram plan access", exact: true });
  await expect(telegram).toHaveValue("default"); await expect(telegram.locator('option:checked')).toHaveText("Not included (default)");
  await expect(p.getByText(/Telegram is not included by legacy or current defaults/)).toBeVisible();
  if (screenshots) { await mkdir(screenshots, { recursive: true }); await page.setViewportSize({ width: 1440, height: 1100 }); await p.screenshot({ path: `${screenshots}/telegram-plan-default-off.png`, animations: "disabled", style: "header { visibility: hidden !important; }" }); }
  expect(state.writes).toEqual([]);
  await p.getByRole("spinbutton", { name: "Telegram connected bot cap", exact: true }).fill("3");
  await telegram.selectOption("on"); await p.getByRole("button", { name: "Save channel policy", exact: true }).click();
  await expect(p.getByText("Channel and connector policy saved.", { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{ expectedRevision: "a".repeat(64), entitlements: { version: 1, channels: { TELEGRAM: { connectionLimit: 3, enabled: true } } } }]);
  await page.reload(); const reloaded = panel(page);
  await expect(reloaded.getByRole("combobox", { name: "Telegram plan access", exact: true })).toHaveValue("on");
  await expect(reloaded.getByRole("spinbutton", { name: "Telegram connected bot cap", exact: true })).toHaveValue("3");
  await reloaded.getByRole("button", { name: "Use legacy defaults", exact: true }).click();
  await expect(reloaded.getByRole("combobox", { name: "Telegram plan access", exact: true })).toHaveValue("default");
  await reloaded.getByRole("button", { name: "Save channel policy", exact: true }).click();
  await expect.poll(() => state.writes.length).toBe(2); expect(state.writes[1]).toEqual({ entitlements: null, expectedRevision: "c".repeat(64) });
});

test("Telegram stale save keeps its proposal and only submits again with the reloaded revision", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL); state.conflict = true; await page.goto("/billing"); const p = panel(page);
  await p.getByRole("combobox", { name: "Telegram plan access", exact: true }).selectOption("on");
  await p.getByRole("spinbutton", { name: "Telegram connected bot cap", exact: true }).fill("2");
  await p.getByRole("button", { name: "Save channel policy", exact: true }).click();
  await expect(p.getByRole("alert")).toContainText("policy changed");
  await expect(p.getByRole("combobox", { name: "Telegram plan access", exact: true })).toHaveValue("on");
  await expect(p.getByRole("spinbutton", { name: "Telegram connected bot cap", exact: true })).toHaveValue("2");
  page.once("dialog", dialog => dialog.accept()); await p.getByRole("button", { name: "Reload latest policy", exact: true }).click();
  await expect(p.getByRole("combobox", { name: "Telegram plan access", exact: true })).toHaveValue("default");
  await expect(p.getByRole("combobox", { name: "Website chat plan access", exact: true })).toHaveValue("off");
  await p.getByRole("combobox", { name: "Telegram plan access", exact: true }).selectOption("on");
  await p.getByRole("spinbutton", { name: "Telegram connected bot cap", exact: true }).fill("0");
  await p.getByRole("button", { name: "Save channel policy", exact: true }).click();
  await expect.poll(() => state.writes.length).toBe(2);
  expect(state.writes[1]).toEqual({ expectedRevision: "b".repeat(64), entitlements: { version: 1, channels: { WEBCHAT: { enabled: false }, TELEGRAM: { enabled: true, connectionLimit: 0 } } } });
});

for (const theme of ["light", "dark"]) test(`plan policy remains usable in ${theme} mobile theme and validates caps`, async ({ page, baseURL }) => {
  await fixture(page, baseURL); await page.addInitScript(value => localStorage.setItem("nx-theme", value), theme);
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/billing"); const p = panel(page);
  await p.getByRole("spinbutton", { name: "Instagram connected account cap" }).fill("-1");
  await expect(p.getByRole("alert")).toContainText("whole numbers"); await expect(p.getByRole("button", { name: "Save channel policy" })).toBeDisabled();
  await p.getByRole("spinbutton", { name: "Instagram connected account cap" }).fill("1");
  await expect(p.getByRole("button", { name: "Save channel policy" })).toBeEnabled();
  expect(await p.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});
