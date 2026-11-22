import { expect, test } from "@playwright/test";

// Smoke tests for routes that should render without auth. If any of these
// 500 or redirect-loop, this catches it before deploy.

const publicRoutes = [
  "/",
  "/login",
  "/signup",
  "/reset-password",
  "/verify-email",
];

test.describe("public pages render without auth", () => {
  test("Contact Us keeps the platform support email with published CMS content", async ({ page }) => {
    await page.route("**/api/v1/public/cms/PAGE/contact-us", (route) => route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { success: true, data: { title: "Contact Nexadly", body: "Our published contact details." } },
    }));
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/contact-us");
    await expect(page.getByRole("heading", { level: 1, name: "Contact Nexadly" })).toBeVisible();
    const email = page.getByRole("link", { name: "hello@nexadly.com", exact: true });
    await expect(email).toHaveAttribute("href", "mailto:hello@nexadly.com");
    expect((await email.boundingBox())?.height).toBeGreaterThanOrEqual(48);
    await expect(page.getByRole("link", { name: "Email support", exact: true })).toHaveAttribute("href", "mailto:hello@nexadly.com");
  });

  test("standalone public navigation actions have usable button styling on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const routes = [
      { from: "/", actions: [["Mobile setup", "/mobile"], ["Read the connection guide", "/docs"], ["Estimate your monthly charges", "/whatsapp-cost-calculator"], ["See how each industry uses it", "/industries"]] },
      { from: "/pricing", actions: [["Estimate your monthly WhatsApp charges", "/whatsapp-cost-calculator"], ["View partner program", "/partners"]] },
      { from: "/industries", actions: [["Tell us what you need", "/contact-us"]] },
    ];
    for (const { from, actions } of routes) {
      await page.goto(from);
      for (const [name, href] of actions) {
        const link = page.getByRole("link", { name, exact: true });
        await expect(link).toHaveAttribute("href", href);
        await link.scrollIntoViewIfNeeded();
        const box = await link.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect((box?.x ?? -1) + (box?.width ?? 1000)).toBeLessThanOrEqual(375);
        await expect(link).toHaveCSS("border-radius", /^[1-9]\d*px$/);
      }
    }
  });

  for (const path of publicRoutes) {
    test(`GET ${path} returns a 200 page`, async ({ page }) => {
      const response = await page.goto(path);
      expect(response?.status() ?? 0).toBeLessThan(400);
      // Defensive: confirm we didn't get redirected to /login when we
      // explicitly asked for an auth route (avoid silent loops).
      const url = page.url();
      if (path !== "/") {
        expect(url).toContain(path);
      }
    });
  }

  test("landing page presents the shared inbox and free signup", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1, name: /WhatsApp/ }),
    ).toBeVisible();
    await expect(page.getByRole("figure", { name: /Team Inbox/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Nexa Flow by Nexadly home" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create free account" }).first()).toHaveAttribute("href", /\/signup$/);
    await expect(page.getByRole("link", { name: "Download Android APK", exact: true })).toHaveAttribute("href", "https://whatsapp.nexadly.com/downloads/Nexa-Flow-Inbox-Preview-0.2.4.apk");
  });

  test("desktop landing menus open and close by pointer and keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");

    const header = page.getByRole("banner");
    await expect(header.getByRole("link", { name: "Create an account", exact: true })).toHaveAttribute("href", /\/signup$/);
    await expect(header.getByRole("link", { name: "Login", exact: true })).toHaveAttribute("href", /\/login$/);
    const navigation = page.getByRole("navigation", { name: "Main navigation" });
    const product = navigation.locator("summary").filter({ hasText: "Product" });
    const resources = navigation.locator("summary").filter({ hasText: "Resources" });
    const inbox = navigation.getByRole("link", { name: /Shared inbox/ });
    const docs = navigation.getByRole("link", { name: /Developer docs/ });

    await expect(navigation.getByRole("link", { name: "Partner Portal", exact: true })).toHaveAttribute("href", /\/partner\/dashboard$/);
    await product.focus();
    await page.keyboard.press("Enter");
    await expect(inbox).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(inbox).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(product).toBeFocused();
    await expect(inbox).toBeHidden();

    await product.click();
    await resources.click();
    await expect(docs).toBeVisible();
    await expect(navigation.getByRole("link", { name: /Partner program/ })).toHaveAttribute("href", "/partners");
    await expect(inbox).toBeHidden();
    await page.getByRole("heading", { level: 1 }).click();
    await expect(docs).toBeHidden();

    await resources.click();
    await navigation.getByRole("link", { name: /Help & FAQs/ }).click();
    await expect(page).toHaveURL(/\/#faq$/);
    await expect(docs).toBeHidden();
  });

  test("mobile landing menu and pricing fit the viewport", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.route("**/api/v1/pricing/plans", (route) => route.fulfill({
      headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin },
      json: { success: true, data: ["STARTER", "SOLO", "GROWTH", "PRO"].map((name, index) => ({
        id: name,
        name,
        displayName: name,
        priceInPaisa: index * 100_000,
        billingCycle: "annual",
        connectedNumberLimit: 10,
        contactLimit: 200,
        agentLimit: 10,
        campaignLimit: 10,
        features: [],
      })) },
    }));
    await page.goto("/");
    const button = page.locator('summary[aria-label="Site navigation"]');
    const menu = page.getByRole("navigation", { name: "Mobile navigation" });

    await expect(page.getByRole("banner").getByRole("link", { name: "Partner Portal", exact: true })).toHaveAttribute("href", /\/partner\/dashboard$/);
    await button.click();
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("link", { name: "Partner program", exact: true })).toHaveAttribute("href", "/partners");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();

    await button.click();
    await menu.getByRole("link", { name: "Pricing", exact: true }).click();
    await expect(page).toHaveURL(/\/pricing$/);
    await expect(menu).toBeHidden();
    const comparison = page.getByRole("region", { name: "Plan comparison" });
    await expect(comparison.getByRole("columnheader")).toHaveCount(5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    expect(await comparison.evaluate((table) => table.scrollWidth > table.clientWidth)).toBe(true);
  });

  test("account actions stay visible on a narrow phone", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/");
    const portal = page.getByRole("banner").getByRole("link", { name: "Partner Portal", exact: true });
    await expect(portal).toHaveAttribute("href", /\/partner\/dashboard$/);
    await expect(portal).toBeInViewport();
    const account = page.getByRole("navigation", { name: "Account access" });
    await expect(account.getByRole("link", { name: "Create an account", exact: true })).toHaveAttribute("href", /\/signup$/);
    await expect(account.getByRole("link", { name: "Login", exact: true })).toHaveAttribute("href", /\/login$/);
    await expect(account.getByRole("link", { name: "Create an account", exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  });

  test("landing walkthrough and all FAQs respond to clicks and keyboard focus", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "See how it works" }).click();
    await expect(page).toHaveURL(/\/#how-it-works$/);

    const tabs = page.getByRole("tablist", { name: "Customer journey" }).getByRole("tab");
    const panel = page.locator("#how-it-works").getByRole("tabpanel");
    const examples = ["Book appointment", "assigned to Priya", "Quote sent", "1 day before", "30+ days since last visit"];
    await expect(tabs).toHaveCount(examples.length);
    for (const [index, example] of examples.entries()) {
      await tabs.nth(index).click();
      await expect(tabs.nth(index)).toHaveAttribute("aria-selected", "true");
      await expect(panel).toContainText(example);
    }
    await page.keyboard.press("Home");
    await expect(tabs.first()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(tabs.nth(1)).toBeFocused();
    await page.keyboard.press("End");
    await expect(tabs.last()).toBeFocused();

    const faqs = page.locator("#faq details");
    await expect(faqs).toHaveCount(12);
    for (const faq of await faqs.all()) {
      const summary = faq.locator("summary");
      await summary.click();
      await expect(faq.locator("p")).toBeVisible();
      await summary.press("Enter");
      await expect(faq.locator("p")).toBeHidden();
    }
  });

  test("pricing keeps a free signup and sales route when the catalog fails", async ({ page }) => {
    await page.route("**/api/v1/pricing/plans", (route) => route.abort());
    await page.goto("/pricing");

    await expect(page.getByRole("status").filter({ hasText: "Paid plans are temporarily unavailable" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create free account" })).toHaveAttribute("href", /\/signup$/);
    await expect(page.getByRole("link", { name: "Ask about enterprise pricing" })).toHaveAttribute("href", "/contact-us");
    await expect(page.getByRole("table").getByRole("columnheader")).toHaveCount(2);
  });

  test("WhatsApp cost calculator updates every field and keeps table scrolling inside mobile", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const rate = (perMessageMicros: string) => ({ currency: "INR", perMessageMicros, taxBps: 0, gatewayFeeBps: 0 });
    const rates = { MARKETING: rate("250000"), UTILITY: rate("500000"), AUTHENTICATION: rate("250000"), SERVICE: rate("0") };
    await page.route("**/api/v1/public/whatsapp-rates", (route) => route.fulfill({
      headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin },
      json: { success: true, data: { checkedAt: "2026-11-12", countries: [
        { countryCode: "IN", rates },
        { countryCode: "US", rates: { ...rates, MARKETING: rate("1000000") } },
      ] } },
    }));

    await page.goto("/");
    await page.getByRole("link", { name: "Estimate your monthly charges" }).click();
    await expect(page).toHaveURL(/\/whatsapp-cost-calculator$/);
    await page.getByRole("combobox", { name: "Where your customers are" }).selectOption("US");
    for (const [name, amount] of [["Marketing", "100"], ["Utility", "400"], ["Authentication", "100"], ["Service replies", "600"]]) {
      await page.getByRole("spinbutton", { name: new RegExp(`^${name}`) }).fill(amount);
    }
    await expect(page.getByRole("region", { name: "Estimated WhatsApp charges" })).toContainText("₹325.00 a month");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
    const breakdown = page.getByRole("region", { name: "Message charge breakdown" });
    expect(await breakdown.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  });

  test("all partner plan buttons carry the choice into the application", async ({ page, baseURL }) => {
    const submissions: Array<{ tierCode: string; company: string }> = [];
    await page.route("**/api/v1/public/partner-applications", (route) => {
      const headers = {
        "Access-Control-Allow-Origin": new URL(baseURL!).origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      submissions.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, headers, json: { success: true, data: { received: true } } });
    });

    await page.goto("/partners");
    await expect(page.getByRole("link", { name: "Open Partner plan" })).toHaveAttribute("href", /\/partner\/plan$/);
    const form = page.getByRole("form", { name: "Partner application" });
    const tier = form.getByRole("combobox", { name: "How do you want to partner?" });
    await expect(tier).toHaveValue("");
    const choices = [
      ["Ask about referrals", "REFERRAL"],
      ["Apply for reseller access", "RESELLER"],
      ["Enquire about Starter", "FREE_WHITE_LABEL"],
      ["Request a Growth quote", "PAID_WHITE_LABEL"],
      ["Request a Scale quote", "WHITE_LABEL_2_YEAR"],
    ];
    await form.getByLabel("Company").fill("Local test company");
    for (const [link, code] of choices) {
      await page.getByRole("link", { name: link }).click();
      await expect(tier).toHaveValue(code);
      await expect(form.getByLabel("Company")).toHaveValue("Local test company");
    }

    await form.getByLabel("Your name").fill("Local Tester");
    await form.getByLabel("Work email").fill("tester@example.test");
    await form.getByLabel("Phone / WhatsApp").fill("+91 55555 12345");
    await form.getByRole("button", { name: "Apply to partner" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Application received" })).toBeVisible();
    expect(submissions).toMatchObject([{ tierCode: "WHITE_LABEL_2_YEAR", company: "Local test company" }]);
  });

  test("reseller Buy now opens zero-fee registration and the portal has its own sign-in", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const registrations: unknown[] = [];
    const passwordSetups: unknown[] = [];
    await page.route("**/api/v1/**", (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      const headers = {
        "Access-Control-Allow-Origin": new URL(baseURL!).origin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Allow-Credentials": "true",
      };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (pathname.endsWith("/partner-applications/register-reseller")) {
        registrations.push(request.postDataJSON());
        return route.fulfill({ status: 202, headers, json: { success: true, data: { received: true } } });
      }
      if (pathname.endsWith("/auth/reset-password")) {
        passwordSetups.push(request.postDataJSON());
        return route.fulfill({ status: 200, headers, json: { success: true, data: { message: "Password set" } } });
      }
      return route.fulfill({ status: 401, headers, json: { success: false } });
    });

    await page.goto("/partners");
    const partnerOptions = page.getByRole("list", { name: "Partner account options" });
    await expect(partnerOptions.getByRole("link", { name: "Create a reseller account" })).toHaveAttribute("href", "/partners/reseller");
    await expect(partnerOptions.getByRole("link", { name: "Create a White-label account" })).toHaveAttribute("href", "/partners/white-label");
    const reseller = page.locator("article").filter({ has: page.getByRole("heading", { name: "Reseller", exact: true }) });
    await expect(reseller.getByRole("link", { name: "Open reseller portal" })).toHaveAttribute("href", /\/partner\/dashboard\?portal=reseller$/);
    await reseller.getByRole("link", { name: "Buy now", exact: true }).click();
    await expect(page).toHaveURL(/\/partners\/reseller$/);
    await expect(page.getByRole("heading", { name: "Create a reseller account" })).toBeVisible();
    await expect(page.getByText("₹0", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    const form = page.getByRole("form", { name: "Reseller registration" });
    await form.getByLabel("Your name").fill("Local Tester");
    await form.getByLabel("Company").fill("Local test company");
    await form.getByLabel("Work email").fill("reseller@example.test");
    await form.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("heading", { name: "Check your work email" })).toBeVisible();
    expect(registrations).toEqual([{ name: "Local Tester", company: "Local test company", email: "reseller@example.test" }]);

    await page.goto("/reset-password?token=fixture-token&invite=1&portal=reseller");
    await expect(page.getByRole("heading", { name: "Set your reseller password" })).toBeVisible();
    await page.getByLabel("New password").fill("Fixture-password-12");
    await page.locator("form").getByRole("button", { name: "Update password" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Your reseller account is active" })).toBeVisible();
    expect(passwordSetups).toEqual([{ token: "fixture-token", newPassword: "Fixture-password-12" }]);
    await page.getByRole("link", { name: "Sign in to the reseller portal" }).click();
    await expect(page.getByRole("heading", { name: "Reseller portal sign in" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create account", exact: true })).toHaveAttribute("href", /\/partners\/reseller$/);

    await page.goto("/partners?tier=RESELLER#apply");
    await page.locator("#apply").getByRole("link", { name: "Open reseller portal" }).click();
    await expect(page).toHaveURL(/\/login\?portal=reseller$/);
    await expect(page.getByRole("heading", { name: "Reseller portal sign in" })).toBeVisible();
  });
});
