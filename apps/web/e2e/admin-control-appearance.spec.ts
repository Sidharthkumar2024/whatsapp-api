import { expect, test, type Locator, type Page } from "@playwright/test";

async function adminFixture(page: Page, baseURL: string) {
  const writes: string[] = [];
  const reads: string[] = [];
  const origin = new URL(baseURL).origin;
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "admin-appearance-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/api/v1/**", async route => {
    const request = route.request(), url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") {
      writes.push(`${request.method()} ${url.pathname}`);
      return route.fulfill({ status: 405, headers, json: { success: false, error: { message: "Read-only appearance fixture." } } });
    }
    reads.push(`${url.pathname}${url.search}`);
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: "admin-appearance", tenantId: "platform", role: "SUPER_ADMIN", platformRole: "OWNER", name: "Admin reviewer", email: "reviewer@example.test" } });
    if (url.pathname === "/api/v1/admin/partner-overview") return ok([
      { id: "sample-agency", name: "Sample Agency", type: "RESELLER", walletBalance: 1000, totalOrgs: 2 },
      { id: "second-agency", name: "Second Agency", type: "RESELLER", walletBalance: 500, totalOrgs: 1 },
    ]);
    if (url.pathname === "/api/v1/admin/rates") return ok([]);
    if (url.pathname === "/api/v1/admin/audit-logs") return ok({ items: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 1 } });
    if (url.pathname === "/api/v1/admin/smtp-config") return ok({ host: "smtp.example.test", port: 465, secure: true, username: "sender@example.test", fromEmail: "sender@example.test", fromName: "Sample portal", otpSubject: "Your verification code", otpTemplate: "Your code is {{code}}.", enabled: true, hasPassword: true, passwordLast4: "test" });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside appearance fixture." } } });
  });
  return { writes, reads };
}

async function controlStyle(control: Locator) {
  return control.evaluate(element => {
    const style = getComputedStyle(element);
    let surface: Element | null = element;
    while (surface && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
    return { color: style.color, background: style.backgroundColor, surface: surface ? getComputedStyle(surface).backgroundColor : "rgb(255, 255, 255)", colorScheme: style.colorScheme };
  });
}

async function expectLightReadable(control: Locator, nativeField = false) {
  const style = await controlStyle(control);
  const luminance = (value: string) => value.match(/[\d.]+/g)!.slice(0, 3).map(Number).reduce((sum, channel, index) => {
    const srgb = channel / 255;
    return sum + (srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index];
  }, 0);
  const fg = luminance(style.color), bg = luminance(style.surface);
  expect((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05), JSON.stringify(style)).toBeGreaterThanOrEqual(4.5);
  expect(style.colorScheme, JSON.stringify(style)).toBe("light");
  if (nativeField) expect(style.background, JSON.stringify(style)).toBe("rgb(255, 255, 255)");
}

async function expectAdminLight(page: Page) {
  await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", "light");
  expect(await page.evaluate(() => localStorage.getItem("nx-theme"))).toBe("dark");
}

for (const width of [1440, 390]) {
  test(`Admin partner search, credit overlay and header overlays stay light under dark preference at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    const { writes } = await adminFixture(page, baseURL!);
    await page.goto("/partner-overview", { waitUntil: "domcontentloaded" });
    const search = page.getByRole("searchbox", { name: "Search partners", exact: true });
    await expect(search).toBeVisible();
    await testInfo.attach("partner-search-computed-style", { body: JSON.stringify(await controlStyle(search)), contentType: "application/json" });
    await search.fill("Sample Agency");
    await expect(page.getByRole("cell", { name: "Sample Agency", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Second Agency", exact: true })).toHaveCount(0);
    await expectLightReadable(search, true);
    await expectAdminLight(page);
    await search.focus();
    await expect(search).toBeFocused();
    await expectLightReadable(search, true);
    await testInfo.attach("partner-search", { body: await search.locator("..").screenshot({ path: testInfo.outputPath("partner-search.png") }), contentType: "image/png" });
    await page.getByRole("button", { name: "Add credits", exact: true }).click();
    for (const field of [page.getByRole("spinbutton", { name: "Credits to add", exact: true }), page.getByRole("textbox", { name: "Reason", exact: true })]) {
      await expectLightReadable(field, true);
      await expectLightReadable(field.locator(".."));
    }
    await page.getByRole("spinbutton", { name: "Credits to add", exact: true }).fill("50");
    await page.getByRole("textbox", { name: "Reason", exact: true }).fill("Appearance review only");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("spinbutton", { name: "Credits to add", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Search pages and tools", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Search pages and tools", exact: true });
    await expect(dialog).toBeVisible();
    await expectLightReadable(dialog);
    const commandSearch = dialog.getByRole("searchbox", { name: "Search pages and tools", exact: true });
    await commandSearch.fill("Plans");
    await expectLightReadable(commandSearch);
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await page.getByRole("button", { name: "Open profile menu", exact: true }).click();
    const profile = page.locator('[aria-label="Profile menu"]');
    await expect(profile).toBeVisible();
    await expectLightReadable(profile);
    for (const label of await profile.locator("a, button").all()) await expectLightReadable(label);
    await testInfo.attach("admin-profile-overlay", { body: await profile.screenshot({ path: testInfo.outputPath("profile-overlay.png") }), contentType: "image/png" });
    await page.keyboard.press("Escape");
    expect(writes).toEqual([]);
  });

  test(`Admin rate filters and native date controls stay light under dark preference at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    const { writes, reads } = await adminFixture(page, baseURL!);
    await page.goto("/rates", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "WhatsApp rates", exact: true })).toBeVisible();
    await expectAdminLight(page);
    const country = page.getByPlaceholder("Country (IN, DEFAULT)", { exact: true });
    await expectLightReadable(country, true);
    await country.fill("IN");
    const selects = page.locator("main select");
    for (const select of await selects.all()) await expectLightReadable(select, true);
    await selects.filter({ has: page.getByRole("option", { name: "All categories", exact: true }) }).selectOption("UTILITY");
    await page.getByRole("checkbox", { name: "Active only", exact: true }).check();
    await expectLightReadable(page.getByRole("checkbox", { name: "Active only", exact: true }).locator(".."));
    await expect.poll(() => reads.some(url => url.includes("countryCode=IN") && url.includes("category=UTILITY") && url.includes("activeOnly=true"))).toBe(true);
    await page.getByRole("button", { name: "Add rate", exact: true }).click();
    const form = page.locator("section").filter({ has: page.getByRole("heading", { name: "New rate", exact: true }) });
    for (const field of await form.locator("input:not([type=checkbox]), select").all()) {
      await expectLightReadable(field, true);
      await expectLightReadable(field.locator(".."));
    }
    await form.locator('input[type="datetime-local"]').first().fill("2026-12-01T09:00");
    await expect(form.locator('input[type="datetime-local"]').first()).toHaveValue("2026-12-01T09:00");
    await testInfo.attach("admin-rate-form", { body: await form.screenshot({ path: testInfo.outputPath("rate-form.png") }), contentType: "image/png" });
    await page.getByRole("button", { name: "Close", exact: true }).click();
    expect(writes).toEqual([]);
  });

  test(`Admin SMTP radios, password, email and body stay light under dark preference at ${width}px`, async ({ page, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    const { writes } = await adminFixture(page, baseURL!);
    await page.goto("/smtp-config", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("textbox", { name: "SMTP host", exact: true })).toHaveValue("smtp.example.test");
    await expectAdminLight(page);
    for (const field of await page.locator("main input:not([type=radio]):not([type=checkbox]), main textarea").all()) await expectLightReadable(field, true);
    for (const label of await page.locator("main fieldset label").all()) await expectLightReadable(label);
    await page.getByRole("radio", { name: "Disable", exact: true }).check();
    await page.getByRole("radio", { name: "Enable", exact: true }).check();
    const body = page.getByRole("textbox", { name: "Body", exact: true });
    await body.focus();
    await expect(body).toBeFocused();
    await expectLightReadable(body, true);
    await testInfo.attach("admin-smtp-body", { body: await body.screenshot({ path: testInfo.outputPath("smtp-body.png") }), contentType: "image/png" });
    expect(writes).toEqual([]);
  });
}

test("Admin audit filters stay legible and read-only under dark preference", async ({ page, baseURL }) => {
  const { writes, reads } = await adminFixture(page, baseURL!);
  await page.goto("/audit-logs", { waitUntil: "domcontentloaded" });
  await expectAdminLight(page);
  const action = page.getByRole("textbox", { name: "Action", exact: true });
  const resource = page.getByRole("textbox", { name: "Resource", exact: true });
  for (const field of [action, resource]) {
    await expectLightReadable(field, true);
    await expectLightReadable(field.locator(".."));
  }
  await action.fill("UPDATE");
  await resource.fill("Tenant");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect.poll(() => reads.some(url => url.includes("action=UPDATE") && url.includes("resource=Tenant"))).toBe(true);
  expect(writes).toEqual([]);
});
