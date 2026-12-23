import { expect, test, type Locator, type Page } from "@playwright/test";

const catalogId = "clcatalog00000000000000001";
const integrationId = "clshopifyconnection00000001";
const offerId = "cloffer000000000000000001";
const shirt = { id: "80001", retailerId: "BLUE-SHIRT", title: "Blue shirt", description: "Cotton shirt", priceLabel: "900.00 INR", imageUrl: null, available: true, inStock: true };
const soldOut = { ...shirt, id: "80002", retailerId: "SOLD-OUT", title: "Sold out jacket", available: false, inStock: false };
const preorder = { ...shirt, id: "80004", retailerId: "PREORDER", title: "Preorder sweater", available: true, inStock: false };
async function fixture(page: Page, baseURL: string, options: { theme?: "light" | "dark"; expired?: boolean; authorized?: boolean; canManage?: boolean; currency?: string; unknown?: boolean; failOnce?: boolean; unknownOffer?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  const sends: Record<string, unknown>[] = []; const creates: Record<string, unknown>[] = []; const shares: unknown[] = []; const previews: Record<string, unknown>[] = []; const authorizations: unknown[] = [];
  const offers: Record<string, unknown>[] = [];
  let failed = false;
  const contact = { id: "contact-a", name: "Mira", phoneNumber: "+919900000001", optedOut: false };
  const chat = { id: "chat-a", contact, channel: "WHATSAPP", agent: null, messages: [], labels: [], unreadCount: 0, lastInboundAt: new Date(Date.now() - (options.expired ? 25 * 3600000 : 1000)).toISOString(), chatbotPaused: false, isActive: true };
  const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS" };
  await page.context().addCookies([{ name: "nx-theme", value: options.theme ?? "light", url: origin }]);
  await page.addInitScript(theme => { localStorage.setItem("nx_access", "inbox-commerce-owner"); localStorage.setItem("nx-theme", theme); }, options.theme ?? "light");
  await page.route("**/*", async route => {
    const url = new URL(route.request().url()); const path = url.pathname; const method = route.request().method();
    if (!path.startsWith("/api/v1/")) return url.origin === origin && !path.startsWith("/realtime") ? route.continue() : route.abort();
    if (method === "OPTIONS") return route.fulfill({ headers, status: 204 });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "commerce-workspace", role: "BUSINESS_ADMIN", name: "Commerce owner", email: "owner@example.test" }, features: { channelWhatsApp: true, channelInstagram: false, channelMessenger: false, channelWebchat: false } });
    if (path === "/api/v1/whatsapp/numbers") return ok([]);
    if (path === "/api/v1/conversations") return ok([chat]);
    if (path === "/api/v1/conversations/chat-a") return ok(chat);
    if (path === "/api/v1/conversations/chat-a/read") return ok({});
    if (path === "/api/v1/teams/members") return ok({ members: [] });
    if (path === "/api/v1/conversations/chat-a/commerce") return ok({ catalogs: [{ id: catalogId, name: "Studio catalog" }], catalogId,
      products: url.searchParams.has("after") ? [{ ...shirt, id: "80003", title: "Green dress", retailerId: "GREEN-DRESS" }] : [shirt, soldOut, preorder], nextCursor: url.searchParams.has("after") ? null : "next-products", phoneNumberId: "55555", unavailableReason: null });
    if (path === "/api/v1/conversations/chat-a/commerce/send") {
      const input = route.request().postDataJSON(); sends.push(input);
      if (options.failOnce && !failed) { failed = true; return route.fulfill({ headers, status: 400, json: { success: false, error: { code: "BAD_REQUEST", message: "Reload the product before sending." } } }); }
      return ok({ messageId: "commerce-message", outcome: options.unknown ? "UNCONFIRMED" : "CONFIRMED", error: options.unknown ? "Meta did not confirm the send." : null });
    }
    if (path.startsWith("/api/v1/conversations/chat-a/commerce/sends/")) return ok({ messageId: "commerce-message", outcome: "UNCONFIRMED", error: null });
    if (path === "/api/v1/conversations/chat-a/commerce/offers" && method === "GET") return ok({ canManage: options.canManage !== false, stores: options.canManage === false ? [] : [{ id: integrationId, name: "Studio Shopify" }], integrationId: options.canManage === false ? null : integrationId,
      authorized: options.authorized !== false, shopDomain: "studio.myshopify.com", shopCurrency: options.currency ?? "INR", offers, reason: options.canManage === false ? "Store offers require integration and commerce management permission." : options.authorized === false ? "Authorize discount access first." : null });
    if (path === "/api/v1/conversations/chat-a/commerce/offers/preview") {
      const input = route.request().postDataJSON(); previews.push(input); return ok({ ...input, currency: options.currency ?? "INR", domain: "studio.myshopify.com", confirmationToken: "fixture-server-bound-confirmation-token" });
    }
    if (path === "/api/v1/conversations/chat-a/commerce/offers" && method === "POST") {
      const input = route.request().postDataJSON(); creates.push(input); const offer = { ...input, offerId, outcome: options.unknownOffer ? "UNKNOWN" : "CONFIRMED", currency: options.currency ?? "INR", domain: "studio.myshopify.com" }; offers.push(offer); return ok(offer);
    }
    if (path === `/api/v1/conversations/chat-a/commerce/offers/${offerId}/check`) { offers[0].outcome = "CONFIRMED"; return ok(offers[0]); }
    if (path === `/api/v1/conversations/chat-a/commerce/offers/${offerId}/share`) { shares.push(route.request().postDataJSON()); return ok({ outcome: "CONFIRMED", messageId: "offer-message" }); }
    if (path === "/api/v1/integrations/oauth/start") { authorizations.push(route.request().postDataJSON()); return ok({ authorizationUrl: "https://studio.myshopify.com/admin/oauth/authorize?scope=write_discounts" }); }
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside commerce fixture." } } });
  });
  return { sends, creates, shares, previews, authorizations, headers };
}
async function open(page: Page) {
  await page.goto("/inbox"); await page.getByRole("button", { name: /Mira/ }).click();
  await page.getByRole("button", { name: "Catalog & offers", exact: true }).click();
  return page.getByRole("dialog", { name: "Catalog & offers", exact: true });
}
async function contrast(locator: Locator) {
  return locator.evaluate(element => {
    let surface: Element | null = element; let background = getComputedStyle(element).backgroundColor;
    while (surface && ["transparent", "rgba(0, 0, 0, 0)"].includes(background)) { surface = surface.parentElement; if (surface) background = getComputedStyle(surface).backgroundColor; }
    const luminance = (value: string) => { const [r, g, b] = (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map(value => { const channel = value / 255; return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
    const [low, high] = [luminance(getComputedStyle(element).color), luminance(background)].sort((a, b) => a - b); return (high + .05) / (low + .05);
  });
}
for (const theme of ["light", "dark"] as const) {
  test(`catalog search, stock and explicit native product send stay readable on ${theme} mobile`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!, { theme }); await page.setViewportSize({ width: 390, height: 844 }); const dialog = await open(page);
    await expect(dialog.getByRole("list", { name: "Catalog products" })).toContainText("Blue shirt");
    await expect(dialog.getByRole("button", { name: "Review product Sold out jacket", exact: true })).toBeDisabled();
    await dialog.getByRole("checkbox", { name: "In stock only", exact: true }).check(); await expect(dialog.getByText("Sold out jacket", { exact: true })).toHaveCount(0);
    await expect(dialog.getByText("Preorder sweater", { exact: true })).toHaveCount(0);
    const search = dialog.getByRole("searchbox", { name: "Search products", exact: true }); await search.fill("BLUE-SHIRT");
    expect(await contrast(search)).toBeGreaterThanOrEqual(4.5); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await dialog.getByRole("button", { name: "Review product Blue shirt", exact: true }).click();
    const body = dialog.getByRole("textbox", { name: "Catalog message", exact: true }); await body.fill("Here is the shirt you asked about.");
    await dialog.getByRole("textbox", { name: "Catalog footer (optional)", exact: true }).fill("Studio team");
    expect(state.sends).toHaveLength(0); await page.screenshot({ path: `/private/tmp/nexa-inbox-commerce-${theme}.png`, fullPage: false });
    await dialog.getByRole("button", { name: "Send product", exact: true }).click();
    await expect(dialog.getByRole("status").filter({ hasText: "Sent to WhatsApp." })).toBeVisible();
    expect(state.sends[0]).toMatchObject({ catalogId, productId: "80001", kind: "PRODUCT", body: "Here is the shirt you asked about.", footer: "Studio team" });
  });
}
test("full catalog and a selected product collection each require a separate review", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); const dialog = await open(page);
  await dialog.getByRole("button", { name: "Review full catalog", exact: true }).click(); expect(state.sends).toHaveLength(0);
  await dialog.getByRole("button", { name: "Send full catalog", exact: true }).click();
  await dialog.getByRole("button", { name: "Browse products", exact: true }).click();
  await dialog.getByRole("button", { name: "Load more products", exact: true }).click();
  await dialog.getByRole("checkbox", { name: "Select product Blue shirt for collection", exact: true }).check();
  await dialog.getByRole("checkbox", { name: "Select product Green dress for collection", exact: true }).check();
  await dialog.getByRole("button", { name: "Review collection (2/30)", exact: true }).click(); expect(state.sends).toHaveLength(1);
  await dialog.getByRole("button", { name: "Send product collection", exact: true }).click();
  await expect.poll(() => state.sends.length).toBe(2); expect(state.sends[1]).toMatchObject({ kind: "COLLECTION", productIds: ["80001", "80003"] });
});
test("product insertion appends to the existing draft without sending", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); await page.goto("/inbox"); await page.getByRole("button", { name: /Mira/ }).click();
  await page.getByPlaceholder("Type a message", { exact: true }).fill("Existing reply draft.");
  await page.getByRole("button", { name: "Catalog & offers", exact: true }).click();
  await page.getByRole("button", { name: "Insert product Blue shirt in reply", exact: true }).click();
  await expect(page.getByPlaceholder("Type a message", { exact: true })).toHaveValue(/Existing reply draft\.\n\nBlue shirt/); expect(state.sends).toHaveLength(0);
});
test("rejected catalog validation retains the draft and an unknown send cannot be resubmitted", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { failOnce: true, unknown: true }); const dialog = await open(page);
  await dialog.getByRole("button", { name: "Review product Blue shirt", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Catalog message", exact: true }).fill("Keep this draft on rejection.");
  await dialog.getByRole("button", { name: "Send product", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Reload the product before sending.");
  await expect(dialog.getByRole("textbox", { name: "Catalog message", exact: true })).toHaveValue("Keep this draft on rejection.");
  await dialog.getByRole("button", { name: "Send product", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Send product", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Check recorded send", exact: true }).click(); expect(state.sends).toHaveLength(2);
  expect(state.sends[0].requestId).toBe(state.sends[1].requestId);
});
test("expired WhatsApp windows allow browsing and disable sending and insertion", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { expired: true }); const dialog = await open(page);
  await expect(dialog.getByRole("button", { name: "Review full catalog", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Review product Blue shirt", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Insert product Blue shirt in reply", exact: true })).toBeDisabled(); expect(state.sends).toHaveLength(0);
});
test("store discount authorization is explicit and bound to the existing integration", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { authorized: false }); const dialog = await open(page);
  await dialog.getByRole("tab", { name: "Offers", exact: true }).click();
  expect(state.authorizations).toHaveLength(0); await dialog.getByRole("button", { name: "Prepare discount authorization", exact: true }).click();
  await expect(dialog.getByRole("link", { name: "Authorize in Shopify", exact: true })).toHaveAttribute("target", "_blank");
  expect(state.authorizations).toEqual([{ provider: "SHOPIFY", purpose: "DISCOUNTS", integrationId }]); expect(state.creates).toHaveLength(0);
});
for (const discountType of ["PERCENTAGE", "FIXED_AMOUNT"] as const) {
  test(`${discountType} offers preview, create and share through three explicit actions`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!); const dialog = await open(page); await dialog.getByRole("tab", { name: "Offers", exact: true }).click();
    await dialog.getByRole("combobox", { name: "Discount type", exact: true }).selectOption(discountType);
    await dialog.getByRole("textbox", { name: discountType === "PERCENTAGE" ? "Discount percentage" : "Discount amount (INR)", exact: true }).fill(discountType === "PERCENTAGE" ? "15" : "125.50");
    await dialog.getByRole("textbox", { name: "Discount code (optional)", exact: true }).fill("SAVE15");
    await dialog.getByRole("button", { name: "Review discount", exact: true }).click(); expect(state.creates).toHaveLength(0);
    await dialog.getByRole("button", { name: "Create discount in Shopify", exact: true }).click();
    await expect(dialog.getByRole("region", { name: "Saved offer", exact: true })).toBeVisible(); expect(state.shares).toHaveLength(0); expect(state.sends).toHaveLength(0);
    expect(state.creates[0]).toMatchObject({ discountType, discountValue: discountType === "PERCENTAGE" ? 15 : 12550, confirmed: true, confirmationToken: "fixture-server-bound-confirmation-token" }); expect(state.creates[0]).not.toHaveProperty("currency");
    await dialog.getByRole("button", { name: "Share offer in chat", exact: true }).click(); await expect.poll(() => state.shares.length).toBe(1);
  });
}
test("offer management permissions remain explicit even with a contradictory capability response", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { canManage: false }); const dialog = await open(page); await dialog.getByRole("tab", { name: "Offers", exact: true }).click();
  await expect(dialog.getByRole("status").filter({ hasText: "management permission" })).toBeVisible(); await expect(dialog.getByRole("button", { name: "Review discount", exact: true })).toHaveCount(0);
});
test("fixed offers decline a live store currency with a non-two-decimal exponent", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { currency: "JPY" }); const dialog = await open(page); await dialog.getByRole("tab", { name: "Offers", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "Discount type", exact: true }).locator('option[value="FIXED_AMOUNT"]')).toHaveJSProperty("disabled", true);
  await expect(dialog.getByText("Fixed discounts currently support currencies with two decimal places. This store uses JPY.", { exact: true })).toBeVisible();
});
test("unknown discount creation is checked before sharing without another creation command", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, { unknownOffer: true }); const dialog = await open(page); await dialog.getByRole("tab", { name: "Offers", exact: true }).click();
  await dialog.getByRole("button", { name: "Review discount", exact: true }).click(); await dialog.getByRole("button", { name: "Create discount in Shopify", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Share offer in chat", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Check Shopify offer", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Share offer in chat", exact: true })).toBeVisible(); expect(state.creates).toHaveLength(1); expect(state.shares).toHaveLength(0);
  await dialog.getByRole("button", { name: "Insert offer in reply", exact: true }).click();
  await expect(page.getByPlaceholder("Type a message", { exact: true })).toHaveValue(/10% off all products with code NF/); expect(state.shares).toHaveLength(0);
});
test("an account change cancels the open picker before late catalog data can appear", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!); let finish!: () => void; let started = false;
  await page.route("**/api/v1/conversations/chat-a/commerce", async route => {
    started = true; await new Promise<void>(resolve => { finish = resolve; });
    await route.fulfill({ headers: state.headers, json: { success: true, data: { catalogs: [{ id: catalogId, name: "Old account catalog" }], catalogId, products: [shirt], nextCursor: null, phoneNumberId: "55555", unavailableReason: null } } }).catch(() => undefined);
  });
  const dialog = await open(page); await expect.poll(() => started).toBe(true);
  await page.evaluate(() => { localStorage.setItem("nx_access", "different-workspace"); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }); finish();
  await expect(dialog).not.toBeVisible(); await expect(page.getByText("Old account catalog", { exact: true })).toHaveCount(0); expect(state.sends).toHaveLength(0);
});
