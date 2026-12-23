import { expect, test, type Locator } from "@playwright/test";

async function expectThemeToken(locator: Locator, property: "backgroundColor" | "borderTopColor" | "color", token: string) {
  const values = await locator.evaluate((element, { property, token }) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${token})`;
    element.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return { expected, actual: getComputedStyle(element)[property] };
  }, { property, token });
  expect(values.actual).toBe(values.expected);
}

async function expectReadable(locator: Locator) {
  await expect(locator).toBeVisible();
  // Colours fade when the theme changes, so wait for the settled value.
  await expect.poll(() => locator.evaluate((element) => {
    const luminance = (color: string) => {
      const channels = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map(value => {
        const c = value / 255;
        return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
      });
      return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
    };
    let ancestor: Element | null = element;
    let background = "rgb(255, 255, 255)";
    while (ancestor) {
      const value = getComputedStyle(ancestor).backgroundColor;
      if (value !== "rgba(0, 0, 0, 0)" && value !== "transparent") { background = value; break; }
      ancestor = ancestor.parentElement;
    }
    const [low, high] = [luminance(getComputedStyle(element).color), luminance(background)].sort((a, b) => a - b);
    return (high + .05) / (low + .05);
  })).toBeGreaterThanOrEqual(4.5);
}

test("Partner customer cards keep provisioning, filtering and status actions usable in both themes", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const plan = { id: "growth", name: "GROWTH", displayName: "Growth", priceInPaisa: 599900, billingCycle: "MONTHLY", messageQuota: 10000, contactLimit: 1000, agentLimit: 5, aiCreditsPerMonth: 0, campaignLimit: 50, features: ["Team inbox", "Campaigns"] };
  const makeCustomer = (id: string, name: string, status = "ACTIVE") => ({ id, name, status, createdAt: "2026-11-01T00:00:00Z", loginUrl: `${origin}/login`, primaryAdmin: { id: `${id}-admin`, name: `${name} Owner`, email: `${id}@example.test`, status: "ACTIVE", emailVerified: "2026-11-01T00:00:00Z", lastLoginAt: "2026-11-19T00:00:00Z" }, messageQuotaPerMonth: 10000, contactLimit: 1000, agentLimit: 5, aiCreditsPerMonth: 0, campaignLimit: 50, _count: { contacts: 750, users: 2, campaigns: 4 }, subscriptions: [{ id: `${id}-subscription`, status: "ACTIVE", currentPeriodEnd: "2026-12-01T00:00:00Z", plan }] });
  let customers = [makeCustomer("studio", "Studio Bloom"), makeCustomer("care", "Care Clinic", "SUSPENDED")];
  let created: Record<string, unknown> | null = null;
  let renewalApproval: unknown;
  let connectionRevision = "a".repeat(64);
  let resetComplete = false;
  const resets: Array<{ confirmation: string; revision: string }> = [];
  const renewalTerms = { subscriptionId: "new-subscription", planId: "growth", currentPeriodEnd: "2026-12-01T00:00:00.000Z", level: "FULL", chargedPaise: 2175, funding: "WALLET" };
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "partner-fixture");
    localStorage.setItem("nx-theme", "light");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: { id: "owner", tenantId: "partner", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", name: "Partner Owner", email: "owner@example.test" } });
    if (url.pathname === "/api/v1/partner/customers/studio/whatsapp-connection") {
      return success({ connected: !resetComplete, phoneNumber: "+919000000001", status: "CONNECTED", revision: connectionRevision, canReset: !resetComplete });
    }
    if (url.pathname === "/api/v1/partner/customers/studio/whatsapp-connection/reset") {
      resets.push(request.postDataJSON());
      if (resets.length === 1) {
        connectionRevision = "b".repeat(64);
        return route.fulfill({ headers, status: 409, json: { success: false, error: { code: "CONFLICT", message: "The connection changed. Reload before resetting." } } });
      }
      resetComplete = true;
      return success({ connected: false, phoneNumber: null, status: null, revision: null, canReset: false });
    }
    if (url.pathname === "/api/v1/partner/menu-config") return success(null);
    if (url.pathname === "/api/v1/partner/plans") return success([plan]);
    if (url.pathname === "/api/v1/partner/customers" && request.method() === "GET") return success(customers);
    if (url.pathname === "/api/v1/partner/customers" && request.method() === "POST") {
      created = request.postDataJSON();
      const customer = makeCustomer("new", String(created!.name));
      customers = [...customers, customer];
      return success({ tenant: { name: customer.name }, admin: { email: created!.adminEmail }, loginUrl: customer.loginUrl });
    }
    if (url.pathname === "/api/v1/partner/customers/studio/status") {
      customers = customers.map((customer) => customer.id === "studio" ? { ...customer, status: request.postDataJSON().status } : customer);
      return success(customers[0]);
    }
    if (url.pathname === "/api/v1/partner/customers/new/renew") {
      if (request.method() === "GET") return success({ terms: renewalTerms, planName: "Growth" });
      renewalApproval = request.postDataJSON();
      return success({ charge: { chargedPaise: renewalTerms.chargedPaise } });
    }
    return route.fulfill({ status: 404, headers, json: { success: false } });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/partner/customers");
  await expect(page.getByRole("heading", { name: "Customers", exact: true })).toBeVisible();
  await expect(page.getByText("Studio Bloom", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add customer", exact: true })).toHaveCSS("min-height", "40px");
  await page.screenshot({ path: test.info().outputPath("nexa-partner-customers-light.png"), fullPage: true, animations: "disabled" });
  await page.getByRole("combobox", { name: "Filter customers by status" }).selectOption("SUSPENDED");
  await expect(page.getByText("Studio Bloom", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Care Clinic", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Filter customers by status" }).selectOption("ALL");
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("tr").filter({ has: page.getByText("Studio Bloom", { exact: true }) }).getByRole("button", { name: "Suspend", exact: true }).click();
  await expect(page.locator("tr").filter({ has: page.getByText("Studio Bloom", { exact: true }) }).getByRole("button", { name: "Reactivate", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Add customer", exact: true }).click();
  await page.getByLabel("Business name", { exact: true }).fill("North Studio");
  await page.getByLabel("Admin name", { exact: true }).fill("North Owner");
  await page.getByLabel("Admin email", { exact: true }).fill("north@example.test");
  await page.getByLabel("Temporary password", { exact: true }).fill("Temporary123!");
  await page.getByRole("button", { name: "Create customer", exact: true }).click();
  await expect(page.getByText("Created North Studio", { exact: true })).toBeVisible();
  expect(created).toMatchObject({ name: "North Studio", adminEmail: "north@example.test", planId: "growth", seedStarterPack: true });

  const renew = page.locator("tr").filter({ has: page.getByText("North Studio", { exact: true }) }).getByRole("button", { name: "Review renewal" });
  const cancelledQuote = page.waitForEvent("dialog").then(async (dialog) => {
    const message = dialog.message();
    await dialog.dismiss();
    return message;
  });
  await renew.click();
  expect(await cancelledQuote).toContain("Partner wallet charge ₹21.75.");
  expect(renewalApproval).toBeUndefined();
  page.once("dialog", (dialog) => dialog.accept());
  await renew.click();
  await expect(page.getByText(/Renewed North Studio\. Paid from your partner wallet/)).toBeVisible();
  expect(renewalApproval).toEqual({ expectedQuote: renewalTerms });

  const studio = page.locator("tr").filter({ has: page.getByText("Studio Bloom", { exact: true }) });
  await studio.getByRole("button", { name: "WhatsApp connection", exact: true }).click();
  const connection = page.getByRole("dialog", { name: "Primary WhatsApp connection" });
  await expect(connection).toBeVisible();
  await expect(connection).toContainText("+919000000001");
  const reset = connection.getByRole("button", { name: "Reset WhatsApp connection", exact: true });
  await expect(reset).toBeDisabled();
  await connection.getByLabel("Type RESET to confirm").fill("reset");
  await expect(reset).toBeDisabled();
  expect(resets).toEqual([]);
  await connection.getByLabel("Type RESET to confirm").fill("RESET");
  await reset.click();
  await expect(connection.getByRole("alert")).toContainText("The connection changed");
  await expect(reset).toHaveCount(0);
  expect(resets).toEqual([{ confirmation: "RESET", revision: "a".repeat(64) }]);
  await connection.getByRole("button", { name: "Reload connection" }).click();
  await connection.getByLabel("Type RESET to confirm").fill("RESET");
  await reset.click();
  await expect(connection.getByRole("status")).toContainText("Connection reset");
  expect(resets[1]).toEqual({ confirmation: "RESET", revision: "b".repeat(64) });
  await connection.getByRole("button", { name: "Close WhatsApp connection" }).click();
  await expect(connection).toHaveCount(0);

  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator(".nx-partner-shell")).toHaveAttribute("data-portal-appearance", "dark");
  await expectThemeToken(page.locator(".nx-partner-shell"), "backgroundColor", "--nx-canvas");
  await expectThemeToken(page.locator(".nx-surface").first(), "borderTopColor", "--nx-border");
  await expectReadable(page.getByRole("heading", { name: "Customers", exact: true }));
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  await expectReadable(refresh);
  await refresh.hover();
  await expectReadable(refresh);
  await refresh.focus();
  await expect(refresh).toBeFocused();
  await expectReadable(refresh);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: test.info().outputPath("nexa-partner-customers-dark.png"), fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByRole("combobox", { name: "Filter customers by status" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("nexa-partner-customers-mobile.png"), fullPage: true, animations: "disabled" });
  await page.getByText("Studio Bloom", { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("nexa-partner-customers-mobile-account.png"), animations: "disabled" });
});
