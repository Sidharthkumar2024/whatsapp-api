import { expect, test, type Page, type Locator } from "@playwright/test";

async function readable(locator: Locator) {
  const ratio = await locator.evaluate(element => {
    const foreground = getComputedStyle(element).color;
    let surface: Element | null = element; let background = getComputedStyle(element).backgroundColor;
    while (surface && ["transparent", "rgba(0, 0, 0, 0)"].includes(background)) { surface = surface.parentElement; if (surface) background = getComputedStyle(surface).backgroundColor; }
    const luminance = (value: string) => { const colors = (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map(channel => { const c = channel / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }); return .2126 * colors[0] + .7152 * colors[1] + .0722 * colors[2]; };
    const [low, high] = [luminance(foreground), luminance(background)].sort((a, b) => a - b); return (high + .05) / (low + .05);
  });
  expect(ratio).toBeGreaterThanOrEqual(4.5);
}

type Template = { id: string; name: string; subject?: string; body: string; design?: unknown; updatedAt: string };
type Campaign = { id: string; subject: string; body: string; status: string; scheduledAt: string | null; _count: { deliveries: number }; deliveries: Array<{ id: string; email: string; status: string; error: null }> };
async function fixture(page: Page, baseURL: string, theme: string) {
  const origin = new URL(baseURL).origin;
  await page.context().addCookies([{ name: "nx-theme", value: theme, url: origin }]);
  await page.addInitScript(value => { localStorage.setItem("nx_access", "marketing-owner"); localStorage.setItem("nx-theme", value); }, theme);
  const email = new Map<string, Template>(); const sms = new Map<string, Template>();
  const campaigns: Campaign[] = [];
  const schedules: Array<{ id: string; to: string; body: string; status: string; scheduledAt: string; error: null }> = [];
  const writes: Array<{ path: string; method: string; data: Record<string, unknown> }> = [];
  let failedSave = false; let uploads = 0;
  await page.route("**/*", async route => {
    const url = new URL(route.request().url()); const path = url.pathname; const method = route.request().method();
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const ok = (data: unknown) => route.fulfill({ json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "owner", tenantId: "marketing-workspace", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" }, features: { campaigns: true } });
    if (path === "/api/v1/segments") return ok([{ id: "segment", name: "Customers", matchCount: 2 }]);
    if (path === "/api/v1/email-marketing/readiness") return ok({ configured: true, transport: "PLATFORM_SMTP", senderPolicy: "PLATFORM", reason: null, deliveryVerified: false });
    if (path === "/api/v1/sms/config") return ok({ enabled: true, provider: "GENERIC", hasApiKey: true, hasApiSecret: false, senderId: "STUDIO", baseUrl: "https://gateway.example.test" });
    if (path === "/api/v1/sms/messages") return ok([]);
    if (path === "/api/v1/media/email-upload") { uploads += 1; return ok({ url: "/api/v1/media/file/marketing-workspace/12345678-1234-1234-1234-123456789abc.png", mimeType: "image/png" }); }
    const library = path.startsWith("/api/v1/email-marketing/templates") ? email : path.startsWith("/api/v1/sms/templates") ? sms : null;
    if (library) {
      const prefix = library === email ? "/api/v1/email-marketing/templates" : "/api/v1/sms/templates";
      if (method === "GET") return ok(path === prefix ? [...library.values()] : library.get(path.slice(prefix.length + 1)));
      if (method === "DELETE") { library.delete(path.slice(prefix.length + 1)); return ok(null); }
      const data = route.request().postDataJSON(); writes.push({ path, method, data });
      if (failedSave) { failedSave = false; return route.fulfill({ status: 503, json: { success: false, error: { message: "Template save unavailable. Try again." } } }); }
      const id = path === prefix ? library === email ? "email-template" : "sms-template" : path.slice(prefix.length + 1);
      const value = { ...data, id, updatedAt: "2026-12-03T00:00:00Z" }; library.set(id, value); return ok(value);
    }
    if (path === "/api/v1/email-marketing/campaigns" && method === "GET") return ok(campaigns);
    if (path === "/api/v1/email-marketing/campaigns" && method === "POST") {
      const data = route.request().postDataJSON(); writes.push({ path, method, data });
      const value: Campaign = { ...data, id: "campaign", status: data.mode === "DRAFT" ? "DRAFT" : "SCHEDULED", scheduledAt: data.scheduledAt ?? null, _count: { deliveries: 2 }, deliveries: [{ id: "delivery", email: "asha@example.test", status: "PENDING", error: null }] }; campaigns.push(value); return ok(value);
    }
    if (path.startsWith("/api/v1/email-marketing/campaigns/")) {
      if (method === "GET") return ok(campaigns[0]);
      campaigns[0].status = path.endsWith("/cancel") ? "CANCELLED" : "SCHEDULED"; if (path.endsWith("/cancel")) campaigns[0].deliveries.forEach(item => { item.status = "CANCELLED"; }); return ok(campaigns[0]);
    }
    if (path === "/api/v1/sms/schedules" && method === "GET") return ok(schedules);
    if (path === "/api/v1/sms/schedules" && method === "POST") { const data = route.request().postDataJSON(); writes.push({ path, method, data }); schedules.push({ id: "scheduled-sms", to: data.to ?? "+919900000001", body: data.body, scheduledAt: data.scheduledAt, status: "SCHEDULED", error: null }); return ok({ scheduled: 1, skipped: 0 }); }
    if (path === "/api/v1/sms/messages/scheduled-sms/cancel") { schedules[0].status = "CANCELLED"; return ok(null); }
    return route.fulfill({ status: 404, json: { success: false, error: { message: "Outside marketing fixture." } } });
  });
  return { email, sms, writes, uploads: () => uploads, failNextSave: () => { failedSave = true; } };
}
const future = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 16);
for (const theme of ["light", "dark"]) {
  test(`visual email modules preview, save/reload, reuse and durable draft controls on ${theme} mobile`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!, theme); await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/email-marketing");
    await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", theme);
    await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Templates", exact: true }).click();
    const library = page.getByRole("region", { name: "Email templates", exact: true });
    await library.getByRole("button", { name: "New email template", exact: true }).click();
    let dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Template name", exact: true }).fill("Visual offer"); await dialog.getByRole("textbox", { name: "Template subject", exact: true }).fill("December offer"); await dialog.getByRole("combobox", { name: "Template format", exact: true }).selectOption("VISUAL");
    await dialog.getByRole("textbox", { name: "Block text 1", exact: true }).fill("See our new collection."); await dialog.getByRole("button", { name: "Add Title Header", exact: true }).click(); await dialog.getByRole("textbox", { name: "Block text 2", exact: true }).fill("Hello "); await dialog.getByRole("button", { name: "Move Title Header 2 up", exact: true }).click(); await dialog.getByRole("button", { name: "Insert first_name in block 1", exact: true }).click();
    await dialog.getByRole("button", { name: "Add Image Card", exact: true }).click(); await dialog.getByRole("textbox", { name: "Image description 3", exact: true }).fill("New collection");
    await dialog.getByLabel("Upload image 3", { exact: true }).setInputFiles({ name: "image.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO/a7S8AAAAASUVORK5CYII=", "base64") }); await expect(dialog.getByRole("textbox", { name: "Image URL 3", exact: true })).toHaveValue("/api/v1/media/file/marketing-workspace/12345678-1234-1234-1234-123456789abc.png");
    await dialog.getByRole("button", { name: "Add CTA Button", exact: true }).click(); await dialog.getByRole("textbox", { name: "Button label 4", exact: true }).fill("Shop now"); await dialog.getByRole("textbox", { name: "Button URL 4", exact: true }).fill("https://store.example.test/offer"); await dialog.getByRole("button", { name: "Add Horizontal Divider", exact: true }).click();
    await dialog.getByRole("button", { name: "Preview email", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Email preview", exact: true })).toBeVisible(); await expect(page.locator('iframe[title="Rendered email preview"]')).toHaveAttribute("sandbox", ""); await expect(page.frameLocator('iframe[title="Rendered email preview"]').getByRole("heading", { name: "Hello Asha" })).toBeVisible(); await page.getByRole("button", { name: "Close preview", exact: true }).click();
    dialog = page.getByRole("dialog"); await readable(dialog.getByRole("textbox", { name: "Template subject", exact: true })); await readable(dialog.getByRole("combobox", { name: "Template format", exact: true })); await dialog.getByRole("button", { name: "Save template", exact: true }).click(); await expect(library.getByRole("heading", { name: "Visual offer", exact: true })).toBeVisible(); expect(state.uploads()).toBe(1);
    await page.reload(); await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Templates", exact: true }).click(); await library.getByRole("button", { name: "Edit Visual offer", exact: true }).click(); dialog = page.getByRole("dialog"); await expect(dialog.getByRole("textbox", { name: "Block text 1", exact: true })).toHaveValue("Hello {{first_name}}"); await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await library.getByRole("button", { name: "Use Visual offer in campaign", exact: true }).click(); const campaign = page.getByRole("region", { name: "Compose campaign", exact: true }); await expect(campaign.getByRole("combobox", { name: "Campaign format", exact: true })).toHaveValue("VISUAL"); await campaign.getByRole("combobox", { name: "Segment", exact: true }).selectOption("segment"); await campaign.getByRole("button", { name: "Save campaign draft", exact: true }).click();
    await page.getByRole("navigation", { name: "Email marketing sections" }).getByRole("button", { name: "Campaign history", exact: true }).click();
    const history = page.getByRole("region", { name: "Email campaign history", exact: true }); await expect(history.getByText("Draft · 2 recipients", { exact: true })).toBeVisible(); expect(state.writes.find(item => item.path.endsWith("/campaigns"))?.data).toMatchObject({ mode: "DRAFT", design: { version: 1 } });
    page.once("dialog", prompt => prompt.accept()); await history.getByRole("button", { name: "Start saved draft", exact: true }).click(); await expect(history.getByText("Scheduled · 2 recipients", { exact: true })).toBeVisible(); page.once("dialog", prompt => prompt.accept()); await history.getByRole("button", { name: "Cancel remaining emails", exact: true }).click(); await expect(history.getByText("Cancelled · 2 recipients", { exact: true })).toBeVisible(); await history.getByRole("button", { name: "Open campaign December offer", exact: true }).click(); await expect(page.getByRole("list", { name: "Email delivery outcomes", exact: true })).toContainText("Cancelled"); await page.getByRole("button", { name: "Close campaign", exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await page.screenshot({ path: `/private/tmp/nexa-email-visual-${theme}.png`, fullPage: true });
  });
  test(`SMS templates retain failed edits, reuse safely and schedule/cancel on ${theme} mobile`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!, theme); await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/sms"); await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", theme);
    await page.getByRole("button", { name: "Templates & schedule", exact: true }).click();
    const library = page.getByRole("region", { name: "SMS templates", exact: true }); await library.getByRole("button", { name: "New SMS template", exact: true }).click(); const dialog = page.getByRole("dialog"); await dialog.getByRole("textbox", { name: "SMS template name", exact: true }).fill("Reminder"); await dialog.getByRole("textbox", { name: "SMS template message", exact: true }).fill("Your booking is tomorrow."); state.failNextSave(); await dialog.getByRole("button", { name: "Save SMS template", exact: true }).click(); await expect(dialog.getByRole("alert")).toContainText("Template save unavailable"); await readable(dialog.getByRole("alert")); await readable(dialog.getByRole("textbox", { name: "SMS template message", exact: true })); await expect(dialog.getByRole("textbox", { name: "SMS template message", exact: true })).toHaveValue("Your booking is tomorrow."); await dialog.getByRole("button", { name: "Save SMS template", exact: true }).click();
    await library.getByRole("button", { name: "Use Reminder in test SMS", exact: true }).click(); await expect(page.getByRole("textbox", { name: "Test message", exact: true })).toHaveValue("Your booking is tomorrow.");
    await page.getByRole("button", { name: "Templates & schedule", exact: true }).click();
    const schedule = page.getByRole("region", { name: "Schedule SMS", exact: true }); await schedule.getByRole("combobox", { name: "Use saved SMS template", exact: true }).selectOption("sms-template"); await schedule.getByRole("textbox", { name: "Scheduled recipient", exact: true }).fill("+919900000001"); await schedule.getByLabel("Send at (local time)", { exact: true }).fill(future()); await schedule.getByRole("button", { name: "Schedule SMS", exact: true }).click(); await expect(schedule.getByText("Scheduled", { exact: true })).toBeVisible(); expect(state.writes.find(item => item.path.endsWith("/schedules"))?.data).toMatchObject({ to: "+919900000001", body: "Your booking is tomorrow.", clientRequestId: expect.any(String) });
    page.once("dialog", prompt => prompt.accept()); await schedule.getByRole("button", { name: "Cancel scheduled SMS to +919900000001", exact: true }).click(); await expect(schedule.getByText("Cancelled", { exact: true })).toBeVisible(); await page.reload(); await page.getByRole("button", { name: "Templates & schedule", exact: true }).click(); await expect(library.getByRole("heading", { name: "Reminder", exact: true })).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); await page.screenshot({ path: `/private/tmp/nexa-sms-marketing-${theme}.png`, fullPage: true });
  });
}
