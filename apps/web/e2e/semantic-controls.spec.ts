import { expect, test, type Locator, type Page } from "@playwright/test";

test.setTimeout(60_000);
test.use({ navigationTimeout: 30_000 });

type Role = "BUSINESS_ADMIN" | "SUPER_ADMIN" | "WHITE_LABEL_ADMIN" | "AGENT";
type Theme = "light" | "dark";
const topics = ["orders/create", "orders/paid", "orders/fulfilled", "order_transactions/create", "checkouts/create", "checkouts/update"];

async function fixture(page: Page, baseURL: string, role: Role, theme: Theme, providerFailure = false) {
  page.on("pageerror", error => console.error("Semantic fixture page error:", error.message));
  const origin = new URL(baseURL).origin;
  let finishPreview: (() => void) | undefined;
  let providers = [{ id: "provider-one", provider: "OPENAI", kind: "TEXT", label: "Fixture provider", defaultModel: "gpt-4o-mini", baseUrl: null, priority: 100, isDefault: true, status: "ACTIVE", hasKey: true }];
  await page.addInitScript(theme => { localStorage.setItem("nx_access", "semantic-fixture"); localStorage.setItem("nx-theme", theme); }, theme);
  await page.route("**/*", async route => {
    const request = route.request(); const url = new URL(request.url()); const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "fixture-user", tenantId: "fixture-tenant", role, platformRole: "OWNER", partnerRole: "OWNER", name: "Fixture owner", email: "owner@example.test" }, features: { aiStudio: true, integrations: true, channelWhatsApp: true, channelInstagram: true, channelMessenger: true, channelWebchat: true } });
    if (path === "/api/v1/channel-availability") return ok({ channels: { WHATSAPP: true, INSTAGRAM: true, FACEBOOK: true, WEBCHAT: true, TELEGRAM: false }, updatedAt: null });
    if (path === "/api/v1/agents/me/heartbeat") return route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Presence temporarily unavailable" } } });
    if (path === "/api/v1/notifications/unread-count" || path === "/api/v1/conversations/unread-count") return ok({ count: 0 });
    if (path === "/api/v1/instagram/account") return ok({ connected: true, username: "fixture", igUserId: "123", pageId: "456", hasAccessToken: true });
    if (path === "/api/v1/instagram/rules/test") { await new Promise<void>(resolve => { finishPreview = resolve; }); return ok({ matched: null }); }
    if (path === "/api/v1/ai-providers") return ok(providers);
    if (path === "/api/v1/ai-providers/provider-one" && request.method() === "DELETE") { providers = []; return ok({ deleted: true }); }
    if (path === "/api/v1/ai-providers/usage") return providerFailure
      ? route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Fixture provider unavailable" } } })
      : ok({ totalEvents: 0, totalCostCents: 0, byModel: [] });
    if (path === "/api/v1/integrations") return ok([{ id: "one", provider: "SHOPIFY", label: "Fixture shop", externalAccountLabel: "fixture.myshopify.com", status: "CONNECTED", authMethod: "OAUTH" }]);
    const team = { id: "front-desk", name: "Front Desk Team", description: null, agentCount: 1, allowAutoAssign: true };
    if (path === "/api/v1/teams") return ok([team]);
    if (path === "/api/v1/teams/members") return ok({ members: [{ id: "fixture-agent", name: "Fixture agent", email: "agent@example.test", role: "AGENT", status: "ACTIVE", emailVerifiedAt: "2026-11-27T00:00:00Z", createdAt: "2026-11-27T00:00:00Z", assignedTeamId: team.id, assignedTeam: team, customRole: null }], seats: { used: 1, limit: 5, unlimited: false } });
    if (path === "/api/v1/custom-roles") return ok({ roles: [], numbers: [] });
    if (path === "/api/v1/workforce") return ok({ members: [] });
    if (path.endsWith("/shopify/webhooks")) return ok({ integrationId: "one", shopDomain: "fixture.myshopify.com", connected: true, callbackUrl: "https://api.example.test/hook", canSetup: true, checkedAt: new Date().toISOString(), state: "ACTION_REQUIRED", issues: [], grantedScopes: ["read_orders"], topics: topics.map(topic => ({ topic, status: "MISSING" })) });
    if (path.endsWith("/catalog-import")) return ok({ canImport: true, reconnectRequired: false, reasons: [], catalogs: [{ id: "catalog-one", name: "Fixture catalog" }], limits: { variantsPerPage: 50 } });
    if (path === "/api/v1/partner/program" || path === "/api/v1/partner/program/status") return ok({ tier: { id: "tier-one", name: "White-label", feePaise: 20000, termMonths: 12, whiteLabel: true, isActive: true, basicPricePaise: 1000, fullPricePaise: 2000, freeAccounts: 1, maxTrials: 2, trialDays: 7, volumeDiscounts: [], referralPercent: 0, referralMonths: 0 }, wallet: { balanceCredits: 50000, creditLimit: 0, billingMode: "PREPAID" }, tierFee: { feePaise: 20000, paidUntil: null, dueBy: null, overdue: true, canPay: true, nextPaidUntil: "2027-11-27T00:00:00Z", firstPaymentRequired: true }, paidCustomers: 0, activeTrials: 0, freeAccountsLeft: 1 });
    if (path === "/api/v1/instagram/rules" || path === "/api/v1/instagram/comment-replies" || path === "/api/v1/ai-providers/activity") return ok([]);
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  return { finishPreview: () => finishPreview?.() };
}

async function styles(locator: Locator) {
  return locator.evaluate(element => {
    const style = getComputedStyle(element);
    let surface: Element | null = element;
    let background = style.backgroundColor;
    while (surface && (background === "transparent" || background === "rgba(0, 0, 0, 0)")) { surface = surface.parentElement; if (surface) background = getComputedStyle(surface).backgroundColor; }
    const rgb = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const luminance = (value: string) => { const [r, g, b] = rgb(value).map(value => { const channel = value / 255; return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
    const ratio = (first: string, second: string) => { const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b); return (high + .05) / (low + .05); };
    return { color: style.color, background, channels: rgb(style.color), backgroundChannels: rgb(background), contrast: ratio(style.color, background), cursor: style.cursor, opacity: Number(style.opacity), outline: style.outlineStyle, outlineWidth: parseFloat(style.outlineWidth), outlineColor: style.outlineColor, arrow: style.backgroundImage, arrowRepeat: style.backgroundRepeat, arrowSize: style.backgroundSize, arrowPosition: style.backgroundPosition, paddingEnd: parseFloat(style.paddingInlineEnd) };
  });
}
async function readable(locator: Locator) { await expect(locator).toBeVisible({ timeout: 20_000 }); expect((await styles(locator)).contrast).toBeGreaterThanOrEqual(4.5); }
async function red(locator: Locator) { const [r, g, b] = (await styles(locator)).channels; expect(r).toBeGreaterThan(g * 1.3); expect(r).toBeGreaterThan(b * 1.15); await readable(locator); }
async function hoverAndFocus(locator: Locator, theme: Theme, primary = false) {
  await expect(locator).toBeEnabled(); await readable(locator); await locator.hover(); await readable(locator);
  const hovered = await styles(locator);
  if (theme === "dark" && !primary) expect(Math.max(...hovered.backgroundChannels)).toBeLessThan(120);
  if (primary) expect(hovered.color).not.toBe(hovered.background);
  await locator.page().mouse.move(0, 0); await locator.focus(); await locator.page().keyboard.press("Tab"); await locator.page().keyboard.press("Shift+Tab");
  await expect(locator).toBeFocused();
  await readable(locator); const focused = await styles(locator);
  expect(focused.outline).not.toBe("none"); expect(focused.outlineWidth).toBeGreaterThanOrEqual(2);
}

for (const theme of ["light", "dark"] as const) {
  test(`Agents and Roles native selects show one arrow and support keyboard selection in ${theme}`, async ({ page, baseURL }) => {
    await fixture(page, baseURL!, "BUSINESS_ADMIN", theme); await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/settings/teams", { waitUntil: "domcontentloaded" });
    const role = page.getByRole("combobox", { name: "Role for Fixture agent", exact: true });
    const team = page.getByRole("combobox", { name: "Primary team for Fixture agent", exact: true });
    await expect(role).toHaveValue("AGENT", { timeout: 20_000 }); await expect(team).toHaveValue("front-desk");
    for (const control of [role, team]) {
      await readable(control); const appearance = await styles(control);
      expect(appearance.arrow).not.toBe("none"); expect(appearance.arrowRepeat).toBe("no-repeat");
      expect(appearance.arrowSize).toBe("16px"); expect(appearance.paddingEnd).toBeGreaterThanOrEqual(32);
      expect(appearance.arrowPosition).toContain("100% - 12px");
      const box = await control.boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(390);
      await control.focus(); await control.press("Escape"); await expect(control).toBeFocused();
    }
    await page.screenshot({ path: `/private/tmp/nexadly-team-select-${theme}.png`, fullPage: false });
    await page.getByRole("button", { name: "Edit Fixture agent", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Edit agent" }); const draftRole = editor.getByRole("combobox", { name: "Role", exact: true });
    // macOS headless Chromium does not expose its native popup to arrow keys.
    // Exercise arrows without losing focus, then use native type-ahead selection.
    await draftRole.focus(); await page.keyboard.press("ArrowDown"); await expect(draftRole).toBeFocused(); await page.keyboard.press("t");
    await expect(draftRole).toHaveValue("TEAM_LEAD"); await readable(draftRole);
    await draftRole.press("Escape"); await expect(editor).not.toBeVisible();
  });

  test(`Instagram keyword preview remains readable while hovered, focused and disabled in ${theme}`, async ({ page, baseURL }) => {
    const control = await fixture(page, baseURL!, "BUSINESS_ADMIN", theme);
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/instagram", { waitUntil: "domcontentloaded" });
    const preview = page.getByRole("button", { name: "Test keyword rules", exact: true });
    await expect(preview).toBeDisabled(); await preview.hover();
    expect((await styles(preview)).cursor).toBe("default");
    if (theme === "dark") expect(Math.max(...(await styles(preview)).backgroundChannels)).toBeLessThan(120);
    await page.getByPlaceholder("Type a sample message…").fill("price please");
    await hoverAndFocus(preview, theme);
    const trigger = page.getByRole("combobox", { name: "Test trigger" });
    await readable(trigger); expect((await styles(trigger)).arrow).not.toBe("none"); expect((await styles(trigger)).paddingEnd).toBeGreaterThanOrEqual(32);
    await trigger.focus(); await page.keyboard.press("ArrowDown"); await expect(trigger).toBeFocused(); await trigger.pressSequentially("Incoming comment");
    await expect(trigger).toHaveValue("COMMENT");
    await page.keyboard.press("Escape");
    await hoverAndFocus(page.getByRole("button", { name: "Create rule", exact: true }), theme, true);
    await preview.click(); const busy = page.getByRole("button", { name: "Testing…", exact: true }); await expect(busy).toBeDisabled(); await busy.hover();
    expect((await styles(busy)).cursor).toBe("default"); control.finishPreview(); await expect(preview).toBeEnabled();
    await page.getByRole("button", { name: "Create rule", exact: true }).click();
    await hoverAndFocus(page.getByRole("button", { name: "Save rule", exact: true }), theme, true);
    await page.getByRole("button", { name: "Back to rules", exact: true }).click();
    await page.getByRole("button", { name: "Open profile menu" }).click();
    const menu = page.getByRole("dialog", { name: "Profile menu" }); await red(menu.getByRole("button", { name: "Log out", exact: true }));
    const box = await menu.boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    await page.keyboard.press("Escape"); await expect(menu).not.toBeVisible();
  });

  test(`Delete and error controls are red while dismiss and confirmation Cancel remain neutral in ${theme}`, async ({ page, baseURL }) => {
    await fixture(page, baseURL!, "BUSINESS_ADMIN", theme, true); await page.goto("/ai-providers", { waitUntil: "domcontentloaded" });
    const alert = page.getByRole("alert").filter({ hasText: "AI provider request failed" }); await readable(alert);
    await red(alert.locator("svg").first());
    const dismiss = alert.getByRole("button", { name: "Dismiss provider error" }); await readable(dismiss);
    expect((await styles(dismiss)).color).not.toBe((await styles(alert)).color);
    await red(page.getByRole("button", { name: "Delete", exact: true })); await page.getByRole("button", { name: "Delete", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Delete Fixture provider?" });
    await red(dialog.getByRole("button", { name: "Confirm delete" }));
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true }); await readable(cancel);
    expect((await styles(cancel)).color).not.toBe((await styles(dialog.getByRole("button", { name: "Confirm delete" }))).color);
    await cancel.click(); await expect(dialog).not.toBeVisible();
    await dismiss.click(); await expect(alert).not.toBeVisible();
  });

  test(`Shopify secondary, primary and native dropdown controls keep both-theme feedback in ${theme}`, async ({ page, baseURL }) => {
    await fixture(page, baseURL!, "BUSINESS_ADMIN", theme); await page.goto("/integrations/shopify", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Shopify workspace" })).toBeVisible();
    await hoverAndFocus(page.getByRole("button", { name: "Refresh webhook readiness", exact: true }), theme);
    await hoverAndFocus(page.getByRole("button", { name: "Set up webhooks", exact: true }), theme, true);
    const store = page.getByRole("combobox", { name: "Shopify store" });
    await readable(store); expect((await styles(store)).arrow).not.toBe("none");
  });

  test(`Partner purchase and setup entry preserve hover and keyboard contrast in ${theme}`, async ({ page, baseURL }) => {
    await fixture(page, baseURL!, "WHITE_LABEL_ADMIN", theme); await page.goto("/partner/plan", { waitUntil: "domcontentloaded" });
    await hoverAndFocus(page.getByRole("button", { name: /Buy now · ₹200 from wallet/ }), theme, true);
    await page.goto("/partner/whitelabel", { waitUntil: "domcontentloaded" });
    await hoverAndFocus(page.getByRole("link", { name: "Buy plan", exact: true }), theme, true);
    await hoverAndFocus(page.getByRole("link", { name: "Recharge wallet", exact: true }), theme);
  });

  for (const [role, path, label] of [
    ["BUSINESS_ADMIN", "/ai-providers", "Log out"], ["SUPER_ADMIN", "/ai-providers", "Log out"],
    ["WHITE_LABEL_ADMIN", "/partner/channels", "Sign out"], ["AGENT", "/agent/inbox", "Sign out"],
  ] as const) {
    test(`${role} shell logout is visibly destructive and keyboard readable in ${theme}`, async ({ page, baseURL }) => {
      await fixture(page, baseURL!, role, theme); await page.setViewportSize({ width: 1440, height: 960 }); await page.goto(path, { waitUntil: "domcontentloaded" });
      const logout = page.getByRole("button", { name: label, exact: true }).filter({ visible: true }).first();
      await red(logout); await logout.hover(); await red(logout); await logout.focus();
      await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab"); await expect(logout).toBeFocused(); expect((await styles(logout)).outlineWidth).toBeGreaterThanOrEqual(2);
    });
  }
}
