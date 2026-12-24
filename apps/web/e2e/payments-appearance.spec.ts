import { expect, test, type Locator, type Page } from "@playwright/test";

async function paymentFixture(page: Page, baseURL: string, theme: string) {
  const origin = new URL(baseURL).origin;
  const writes: string[] = [];
  await page.addInitScript(({ theme }) => {
    localStorage.setItem("nx_access", "payments-appearance-fixture");
    localStorage.setItem("nx-theme", theme);
  }, { theme });
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, PATCH, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") writes.push(path);
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return ok({ user: { id: "payment-reviewer", tenantId: "platform", name: "Payment reviewer", email: "reviewer@example.test", role: "SUPER_ADMIN", platformRole: "FINANCE" } });
    if (path === "/api/v1/admin/payments/settings") return ok({
      gateways: [{ gateway: "RAZORPAY", label: "Razorpay", description: "Card and UPI payments", enabled: false, mode: "live", credentialHint: "Saved in Secret Vault", instructions: "Review before enabling checkout." }],
      notifications: [{ event: "PAYMENT_SUCCESS", label: "Successful payment", description: "Email sent after payment confirmation.", enabled: true, subject: "Payment received for :app_name", message: "Hi :name, your :amount payment was received." }],
    });
    if (path === "/api/v1/admin/payments/settings/checkout-tax") return ok({ taxBps: 1800, source: "saved", canManage: true });
    if (path === "/api/v1/admin/payments/settings/swiftupi") return ok({ enabled: false, mode: "live", configured: false, apiKeyLast4: null, hasWebhookSecret: false, webhookPath: "/api/v1/webhooks/swiftupi", canManage: true });
    if (path === "/api/v1/admin/payments/orders" || path === "/api/v1/admin/payments/webhooks") return ok([]);
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside read-only appearance fixture." } } });
  });
  return writes;
}

async function expectReadable(control: Locator, theme: string, field = false) {
  const style = await control.evaluate(element => {
    const computed = getComputedStyle(element);
    let surface: Element | null = element;
    while (surface && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
    return { foreground: computed.color, background: computed.backgroundColor, surface: surface ? getComputedStyle(surface).backgroundColor : "rgb(255, 255, 255)" };
  });
  const rgb = (value: string) => value.match(/[\d.]+/g)!.slice(0, 3).map(Number);
  const luminance = (value: string) => rgb(value).reduce((sum, channel, index) => {
    const srgb = channel / 255;
    return sum + (srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index];
  }, 0);
  const foreground = luminance(style.foreground), background = luminance(style.surface);
  expect((Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05), JSON.stringify(style)).toBeGreaterThanOrEqual(4.5);
  if (field) expect(style.background).toBe(theme === "light" ? "rgb(255, 255, 255)" : "rgb(20, 20, 22)");
}

for (const appearance of [
  { preference: "light", surface: "light", forceDark: false },
  { preference: "dark", surface: "light", forceDark: false },
  { preference: "dark", surface: "dark", forceDark: true },
] as const) {
  for (const viewport of [{ width: 1440, height: 1100 }, { width: 390, height: 844 }]) {
    test(`Payments ${appearance.surface} surface with ${appearance.preference} preference${appearance.forceDark ? " and dark fixture" : ""} at ${viewport.width}px retains contrast without writes`, async ({ page, baseURL }, testInfo) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ colorScheme: appearance.preference });
      const writes = await paymentFixture(page, baseURL!, appearance.preference);
      await page.goto("/payments", { waitUntil: "domcontentloaded" });
      if (appearance.forceDark) await page.locator(".nx-console:not([data-portal-loading])").evaluate(element => element.setAttribute("data-portal-appearance", "dark"));
      const theme = appearance.surface;
      const tax = page.getByLabel("Tax (%)", { exact: true });
      const notification = page.locator("article").filter({ has: page.getByRole("button", { name: /^Successful payment/ }) });
      await expect(tax).toHaveValue("18");
      for (const field of [tax, notification.getByRole("textbox", { name: "Email subject", exact: true }), notification.getByRole("textbox", { name: "Email message", exact: true })]) {
        await expectReadable(field, theme, true);
        await field.focus();
        await expect(field).toBeFocused();
        await expectReadable(field, theme, true);
      }
      for (const label of await page.locator("fieldset label").all()) await expectReadable(label, theme);
      await notification.getByRole("radio", { name: "Disable", exact: true }).check();
      await expect(notification.getByRole("radio", { name: "Disable", exact: true })).toBeChecked();
      await notification.getByRole("radio", { name: "Enable", exact: true }).check();
      const mode = page.getByRole("combobox", { name: "Mode", exact: true });
      await expectReadable(mode, theme, true);
      await mode.selectOption("test");
      await expect(mode).toHaveValue("test");
      const instructions = page.getByRole("textbox", { name: "Operator instructions", exact: true });
      await expectReadable(instructions, theme, true);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const taxCard = page.getByRole("region", { name: "Checkout tax rate" });
      await taxCard.evaluate(element => element.scrollIntoView({ block: "center" }));
      await testInfo.attach(`checkout-tax-${theme}-${viewport.width}`, { body: await taxCard.screenshot({ path: testInfo.outputPath("checkout-tax.png") }), contentType: "image/png" });
      await notification.evaluate(element => element.scrollIntoView({ block: "center" }));
      await testInfo.attach(`payment-email-${theme}-${viewport.width}`, { body: await notification.screenshot({ path: testInfo.outputPath("payment-email.png") }), contentType: "image/png" });
      expect(writes).toEqual([]);
    });
  }
}
