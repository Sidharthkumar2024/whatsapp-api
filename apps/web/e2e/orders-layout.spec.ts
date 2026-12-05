import { expect, test, type Page } from "@playwright/test";

interface Order {
  id: string; contactId: string | null; status: string; source: string;
  currency: string; subtotal: number; total: number; itemCount: number;
  note: string | null; paymentRef: string | null; notifiedStatus: string | null;
  notifiedAt: string | null; createdAt: string;
}
const contact = { id: "contact-mira", name: "Mira Customer", phoneNumber: "+12025550104", email: "mira@example.test" };
const manual: Order = { id: "ord-manual-abc123", contactId: contact.id, status: "PLACED", source: "MANUAL", currency: "INR", subtotal: 2490, total: 2490, itemCount: 1, note: "Collect on Friday", paymentRef: "recorded-reference", notifiedStatus: null, notifiedAt: null, createdAt: "2026-12-04T10:00:00Z" };
const cart: Order = { ...manual, id: "ord-cart-def456", status: "PACKED", source: "WHATSAPP_CART", note: "Blue shirt from catalog", total: 7500, subtotal: 7500, notifiedStatus: "PACKED", notifiedAt: "2026-12-04T11:00:00Z" };
const delivered: Order = { ...manual, id: "ord-done-ghi789", contactId: null, source: "MANUAL", status: "DELIVERED", note: null, paymentRef: null };
const currentOrder: Order = { ...manual, id: "ord-current-mno345", contactId: "current-contact", note: "Current workspace order", paymentRef: null };
const reference = (id: string) => `#${id.slice(-6).toUpperCase()}`;
const orderRow = (page: Page, id: string) => page.getByRole("table", { name: "Orders", exact: true }).getByRole("row").filter({ hasText: reference(id) });

async function fixture(page: Page, baseURL: string, options: { failList?: boolean; failDetails?: boolean; holdDetails?: boolean; holdStatus?: boolean; contacts?: boolean; commerce?: boolean; commerceProduct?: boolean; theme?: string } = {}) {
  const origin = new URL(baseURL).origin;
  let actor = "owner", version = 1;
  const token = () => `fixture.${Buffer.from(JSON.stringify({ userId: actor, tenantId: `${actor}-workspace`, role: "BUSINESS_ADMIN", authSessionVersion: version, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.signature`;
  const state = { failList: !!options.failList, failDetails: !!options.failDetails, detailStarted: false, statusStarted: false, detailCompleted: false, statusCompleted: false, orders: [manual, cart, delivered].map(order => ({ ...order })) };
  const calls: Array<{ path: string; method: string; actor: string }> = [];
  const writes: Array<{ path: string; method: string; body: unknown }> = [];
  const writeActors: string[] = [];
  let releaseDetails: () => void = () => {};
  const held = new Promise<void>(resolve => { releaseDetails = resolve; });
  let releaseStatus: () => void = () => {};
  const heldStatus = new Promise<void>(resolve => { releaseStatus = resolve; });
  await page.addInitScript(({ token, theme }) => { localStorage.setItem("nx_access", token); localStorage.setItem("nx-theme", theme); }, { token: token(), theme: options.theme ?? "light" });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname, method = request.method();
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET,POST,PATCH,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Authorization,Content-Type" };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });
    const capturedActor = actor;
    calls.push({ path, method, actor: capturedActor });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    const fail = (message: string) => route.fulfill({ headers, status: 503, json: { success: false, error: { message } } }).catch(() => undefined);
    if (path === "/api/v1/auth/me") return ok({ user: { id: capturedActor, tenantId: `${capturedActor}-workspace`, role: "BUSINESS_ADMIN", name: capturedActor === "owner" ? "Owner" : "Current owner", email: "owner@example.test" }, products: { commerce: options.commerceProduct !== false }, access: { permissions: [...(options.commerce === false ? [] : ["commerce:manage"]), ...(options.contacts === false ? [] : ["contact:read"])] } });
    if (method !== "GET") { writes.push({ path, method, body: method === "DELETE" ? null : request.postDataJSON() }); writeActors.push(capturedActor); }
    if (path === "/api/v1/contacts") return ok([contact]);
    if (path === `/api/v1/contacts/${contact.id}`) return ok(contact);
    if (path === "/api/v1/commerce/orders") {
      if (method === "POST") { const body = request.postDataJSON(); const created = { ...manual, id: "ord-created-xyz012", contactId: body.contactId ?? null, note: body.note ?? null, total: 2490, subtotal: 2490 }; state.orders.push(created); return ok(created); }
      return state.failList ? fail("Order list temporarily unavailable.") : ok(capturedActor === "owner" ? state.orders : [currentOrder]);
    }
    if (path.startsWith("/api/v1/commerce/orders/")) {
      const id = decodeURIComponent(path.split("/").at(-1)!);
      const order = (capturedActor === "owner" ? state.orders : [currentOrder]).find(item => item.id === id);
      if (method === "DELETE") { state.orders = state.orders.filter(item => item.id !== id); return ok(null); }
      if (method === "PATCH") { const body = request.postDataJSON(); if (options.holdStatus) { state.statusStarted = true; await heldStatus; } order!.status = body.status; await ok({ ...order, ...(body.notifyCustomer ? { notification: { sent: false, reason: "window_closed" } } : {}) }); state.statusCompleted = true; return; }
      if (options.holdDetails && id === manual.id) { state.detailStarted = true; await held; }
      if (state.failDetails) return fail("Order detail temporarily unavailable.");
      await ok({ ...order, items: [{ id: "line-1", productId: null, title: "Saved voucher", unitPrice: 1245, quantity: 2 }] }); state.detailCompleted = true; return;
    }
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  return { state, calls, writes, writeActors, releaseDetails, releaseStatus, switchActor: async () => {
    actor = "current-owner"; version++;
    await page.evaluate(value => { localStorage.setItem("nx_access", value); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token());
  } };
}

test("search, source and order-status filters use saved fields without inventing store or financial states", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/commerce/orders");
  await expect(page.getByRole("table", { name: "Orders", exact: true }).getByRole("columnheader")).toHaveText(["Order", "Contact", "Source", "Items", "Total", "Order status", "Created", "Actions"]);
  const search = page.getByRole("searchbox", { name: "Search orders", exact: true });
  await search.fill("Friday"); await expect(orderRow(page, manual.id)).toBeVisible(); await expect(orderRow(page, cart.id)).toHaveCount(0);
  await search.fill("#DEF456"); await expect(orderRow(page, cart.id)).toBeVisible();
  await search.fill("recorded-reference"); await expect(orderRow(page, manual.id)).toBeVisible();
  await search.fill(""); await page.getByRole("combobox", { name: "Filter by source", exact: true }).selectOption("WHATSAPP_CART");
  await expect(orderRow(page, cart.id)).toBeVisible(); await expect(orderRow(page, manual.id)).toHaveCount(0);
  await page.getByRole("combobox", { name: "Filter by status", exact: true }).selectOption("PLACED"); await expect(page.getByText("No orders match these filters.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear filters", exact: true }).click(); await expect(orderRow(page, manual.id)).toBeVisible();
  await expect(page.getByRole("button", { name: /Sync.*orders/i })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: /Payment status|Fulfillment|Store/i })).toHaveCount(0);
  expect(f.calls.filter(call => call.path.startsWith("/api/v1/contacts/"))).toEqual([]); expect(f.writes).toEqual([]);
});

test("View reads saved items and permitted contact details, keeps writes separate and restores keyboard focus", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/commerce/orders");
  const open = page.getByRole("button", { name: `View order ${reference(manual.id)}`, exact: true }); await open.click();
  const dialog = page.getByRole("dialog", { name: `Order ${reference(manual.id)}`, exact: true });
  await expect(dialog.getByText(contact.name, { exact: true })).toBeVisible(); await expect(dialog.getByText(contact.phoneNumber, { exact: true })).toBeVisible();
  await expect(dialog.getByRole("rowheader", { name: "Saved voucher", exact: true })).toBeVisible();
  await expect(dialog.getByText("recorded-reference", { exact: true })).toBeVisible(); await expect(dialog.getByText("Collect on Friday", { exact: true })).toBeVisible();
  await expect(dialog.getByText("No status notification recorded.", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Close details", exact: true }).focus(); await page.keyboard.press("Tab"); await expect(dialog.getByRole("button", { name: "Close order details", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab"); await expect(dialog.getByRole("button", { name: "Close details", exact: true })).toBeFocused();
  await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(open).toBeFocused();
  expect(f.calls.filter(call => call.path === `/api/v1/contacts/${contact.id}`)).toHaveLength(1); expect(f.writes).toEqual([]);
});

test("failed list loads stay distinct from empty orders and recover only through a fresh read", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { failList: true }); await page.goto("/commerce/orders");
  await expect(page.getByRole("alert").filter({ hasText: "Order list temporarily unavailable." })).toBeVisible();
  await expect(page.getByText("No orders yet.", { exact: true })).toHaveCount(0); await expect(page.getByRole("button", { name: "New order", exact: true })).toBeDisabled();
  f.state.failList = false; f.state.orders = []; await page.getByRole("button", { name: "Retry orders", exact: true }).click();
  await expect(page.getByText("No orders yet.", { exact: true })).toBeVisible(); await expect(page.getByRole("button", { name: "New order", exact: true })).toBeEnabled(); expect(f.writes).toEqual([]);
});

test("detail failures are retryable and do not hide or change the saved list", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { failDetails: true }); await page.goto("/commerce/orders");
  await page.getByRole("button", { name: `View order ${reference(cart.id)}`, exact: true }).click(); const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toHaveText("Order detail temporarily unavailable."); await expect(dialog.getByText("Saved voucher", { exact: true })).toHaveCount(0);
  f.state.failDetails = false; await dialog.getByRole("button", { name: "Retry order details", exact: true }).click();
  await expect(dialog.getByRole("rowheader", { name: "Saved voucher", exact: true })).toBeVisible(); expect(f.writes).toEqual([]);
});

test("contact-read restrictions keep order details useful without fetching the contact", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { contacts: false }); await page.goto("/commerce/orders");
  await page.getByRole("button", { name: `View order ${reference(manual.id)}`, exact: true }).click();
  const dialog = page.getByRole("dialog"); await expect(dialog.getByText("Contact details require contact-read access.", { exact: true })).toBeVisible();
  await expect(dialog.getByText(`Contact ID: ${contact.id}`, { exact: true })).toBeVisible(); await expect(dialog.getByText(contact.name, { exact: true })).toHaveCount(0);
  expect(f.calls.filter(call => call.path.startsWith("/api/v1/contacts"))).toEqual([]); expect(f.writes).toEqual([]);
});

test("operators without commerce permission receive no order data or write controls", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { commerce: false }); await page.goto("/commerce/orders");
  await expect(page.getByRole("status").filter({ hasText: "does not have permission to manage orders" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New order", exact: true })).toHaveCount(0);
  expect(f.calls.filter(call => call.path.startsWith("/api/v1/commerce/orders"))).toEqual([]); expect(f.writes).toEqual([]);
});

test("disabled Commerce product prevents list reads and order controls even with manage permission", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { commerceProduct: false }); await page.goto("/commerce/orders");
  await expect(page.getByRole("status").filter({ hasText: "Commerce is not enabled for this workspace." })).toBeVisible();
  await expect(page.getByRole("table", { name: "Orders", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New order", exact: true })).toHaveCount(0);
  expect(f.calls.filter(call => call.path.startsWith("/api/v1/commerce/orders"))).toEqual([]); expect(f.writes).toEqual([]);
});

test("valid status moves preserve the explicit notification choice and explain an unsent message", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/commerce/orders");
  const status = orderRow(page, manual.id).getByRole("combobox");
  await expect(status.locator("option")).toHaveText(["New", "Confirmed", "Paid", "Cancelled"]);
  await expect(orderRow(page, delivered.id).getByRole("combobox").locator("option")).toHaveText(["Delivered"]);
  const notify = page.getByRole("switch", { name: "Message the customer on WhatsApp when I change a status", exact: true }); await notify.press("Space"); await expect(notify).not.toBeChecked();
  await status.selectOption("CONFIRMED"); await expect(status).toHaveValue("CONFIRMED");
  await notify.press("Space"); await expect(notify).toBeChecked(); await status.selectOption("PACKED"); await expect(page.getByRole("status").filter({ hasText: "customer hasn't messaged in the last 24 hours" })).toBeVisible();
  expect(f.writes).toEqual([{ path: `/api/v1/commerce/orders/${manual.id}`, method: "PATCH", body: { status: "CONFIRMED", notifyCustomer: false } }, { path: `/api/v1/commerce/orders/${manual.id}`, method: "PATCH", body: { status: "PACKED", notifyCustomer: true } }]);
});

test("manual create retains minor-unit prices and deleting still needs explicit confirmation", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!); await page.goto("/commerce/orders"); await page.getByRole("button", { name: "New order", exact: true }).click();
  await page.getByPlaceholder("Search by name, phone or email").fill("Mira"); await page.getByRole("button", { name: /Mira Customer/ }).click();
  await page.getByPlaceholder("Item title", { exact: true }).fill("Fixture voucher"); await page.getByPlaceholder("Unit price", { exact: true }).fill("12.45"); await page.getByPlaceholder("Qty", { exact: true }).fill("2");
  await page.getByPlaceholder("Order note (optional)", { exact: true }).fill("Call before pickup"); await page.getByRole("button", { name: "Create order", exact: true }).click();
  const row = orderRow(page, "ord-created-xyz012"); await expect(row).toBeVisible();
  page.once("dialog", dialog => dialog.dismiss()); await row.getByRole("button", { name: "Delete", exact: true }).click(); expect(f.writes.filter(write => write.method === "DELETE")).toHaveLength(0);
  page.once("dialog", dialog => dialog.accept()); await row.getByRole("button", { name: "Delete", exact: true }).click(); await expect(row).toHaveCount(0);
  expect(f.writes[0]).toEqual({ path: "/api/v1/commerce/orders", method: "POST", body: { contactId: contact.id, note: "Call before pickup", items: [{ title: "Fixture voucher", unitPrice: 1245, quantity: 2 }] } }); expect(f.writes.filter(write => write.method === "DELETE")).toHaveLength(1);
});

test("late detail responses cannot appear after the browser account changes", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { holdDetails: true }); await page.goto("/commerce/orders"); await page.getByRole("button", { name: `View order ${reference(manual.id)}`, exact: true }).click();
  await expect.poll(() => f.state.detailStarted).toBe(true); await expect(page.getByRole("dialog").getByText("Loading order details…", { exact: true })).toBeVisible();
  await f.switchActor(); const currentRow = orderRow(page, currentOrder.id); await expect(currentRow).toBeVisible(); f.releaseDetails();
  await expect.poll(() => f.state.detailCompleted).toBe(true); await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(currentRow).toBeVisible(); await expect(orderRow(page, manual.id)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0); await expect(page.getByText("Saved voucher", { exact: true })).toHaveCount(0);
  expect(f.calls.filter(call => call.path === `/api/v1/contacts/${contact.id}`)).toEqual([]);
  expect(f.calls.filter(call => call.path === "/api/v1/commerce/orders" && call.method === "GET").map(call => call.actor)).toEqual(["owner", "current-owner"]); expect(f.writes).toEqual([]);
});

test("an in-flight status response cannot refresh or announce success in a replacement account", async ({ page, baseURL }) => {
  const f = await fixture(page, baseURL!, { holdStatus: true }); await page.goto("/commerce/orders");
  const status = orderRow(page, manual.id).getByRole("combobox"); await status.selectOption("CONFIRMED"); await expect.poll(() => f.state.statusStarted).toBe(true);
  await f.switchActor(); const currentRow = orderRow(page, currentOrder.id); await expect(currentRow).toBeVisible(); f.releaseStatus();
  await expect.poll(() => f.state.statusCompleted).toBe(true); await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(currentRow).toBeVisible(); await expect(orderRow(page, manual.id)).toHaveCount(0);
  await expect(page.getByText(/is now confirmed/)).toHaveCount(0);
  expect(f.writes).toEqual([{ path: `/api/v1/commerce/orders/${manual.id}`, method: "PATCH", body: { status: "CONFIRMED", notifyCustomer: true } }]); expect(f.writeActors).toEqual(["owner"]);
  expect(f.calls.filter(call => call.path === "/api/v1/commerce/orders" && call.method === "GET").map(call => call.actor)).toEqual(["owner", "current-owner"]);
});

for (const theme of ["light", "dark"]) test(`orders toolbar, table and detail stay contained on mobile/desktop in ${theme}`, async ({ page, baseURL }, testInfo) => {
  const f = await fixture(page, baseURL!, { theme }); await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/commerce/orders");
  const table = page.getByRole("region", { name: "Orders table", exact: true }); await expect(orderRow(page, manual.id)).toBeVisible();
  await table.focus(); await page.keyboard.press("ArrowRight"); await expect.poll(() => table.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  for (const width of [390, 820, 1440]) { await page.setViewportSize({ width, height: 900 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); }
  await page.setViewportSize({ width: 390, height: 844 }); await page.getByRole("button", { name: `View order ${reference(manual.id)}`, exact: true }).click();
  const dialog = page.getByRole("dialog"); await expect(dialog.getByRole("rowheader", { name: "Saved voucher", exact: true })).toBeVisible();
  expect(await dialog.evaluate(element => element.getBoundingClientRect().right <= innerWidth && element.getBoundingClientRect().left >= 0)).toBe(true); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await dialog.screenshot({ path: testInfo.outputPath(`order-details-${theme}-390.png`), animations: "disabled" });
  await dialog.getByRole("button", { name: "Close details", exact: true }).click();
  await expect.poll(() => table.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => ({ contained: document.documentElement.scrollWidth <= innerWidth, pageScrollLeft: document.scrollingElement?.scrollLeft }))).toEqual({ contained: true, pageScrollLeft: 0 });
  expect(f.writes).toEqual([]);
});
