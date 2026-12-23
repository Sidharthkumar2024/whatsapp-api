import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { expandSidebar, showCustomerTools } from "./helpers";

const paths = {
  wa: "/api/v1/whatsapp/config", signup: "/api/v1/whatsapp/embedded-signup/config",
  ig: "/api/v1/instagram/account", fb: "/api/v1/social/accounts",
};
const full = {
  [paths.wa]: { phoneNumberId: "phone-1", displayPhoneNumber: "+12025550101", hasAccessToken: true, tokenExpiryWarning: "ok" },
  [paths.signup]: { appId: "app-1", configId: "config-1" },
  [paths.ig]: { connected: true, username: "studio", igUserId: "ig-1", hasAccessToken: true },
  [paths.fb]: [{ platform: "FACEBOOK", handle: "Bloom Studio", externalId: "page-1", status: "CONNECTED", hasToken: true }],
};
const card = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

async function fixture(page: Page, baseURL: string, options: {
  role?: string; permissions?: string[]; products?: Record<string, boolean>;
  handle?: (route: Route, path: string) => Promise<boolean | void>;
} = {}) {
  const origin = new URL(baseURL).origin;
  const calls: string[] = [];
  const writes: string[] = [];
  await page.addInitScript(() => { localStorage.setItem("nx_access", "channels-owner-fixture"); localStorage.setItem("nx-theme", "light"); });
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    calls.push(path);
    if (request.method() !== "GET") writes.push(path);
    if (await options.handle?.(route, path)) return;
    const data = path === "/api/v1/auth/me"
      ? { user: { id: "owner", tenantId: "workspace", role: options.role ?? "BUSINESS_ADMIN", name: "Studio owner", email: "owner@example.test" }, features: { integrations: true }, products: options.products, ...(options.permissions ? { access: { permissions: options.permissions } } : {}) }
      : full[path as keyof typeof full];
    await route.fulfill({ status: data === undefined ? 404 : 200, headers, json: data === undefined ? { success: false, error: { message: "Not included in this fixture." } } : { success: true, data } });
  });
  return { calls, writes };
}

async function readable(locator: Locator) {
  await expect(locator).toBeVisible();
  // Colours animate on hover and theme changes; wait for the settled contrast.
  await expect.poll(() => locator.evaluate(element => {
    let parent: Element | null = element;
    let background = "rgb(255, 255, 255)";
    while (parent) {
      const color = getComputedStyle(parent).backgroundColor;
      if (color !== "transparent" && color !== "rgba(0, 0, 0, 0)") { background = color; break; }
      parent = parent.parentElement;
    }
    const luminance = (color: string) => (color.match(/[\d.]+/g) ?? []).slice(0, 3).map(value => {
      const c = Number(value) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const a = luminance(getComputedStyle(element).color);
    const b = luminance(background);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  })).toBeGreaterThanOrEqual(4.5);
}

test("channels show branded saved settings, real setup actions and visible commerce without automatic writes", async ({ page, baseURL }) => {
  test.setTimeout(60_000); // The first visit may compile either route on the shared dev server.
  const { calls, writes } = await fixture(page, baseURL!);
  await showCustomerTools(page, baseURL!);
  await page.goto("/channels");
  await expect(page.getByRole("heading", { name: "Connected channels", exact: true })).toBeVisible();
  for (const name of ["WhatsApp", "Instagram DMs", "Facebook Messenger"]) await expect(card(page, name).getByText("Settings saved", { exact: true })).toBeVisible();
  await expect(card(page, "Facebook Messenger").getByText("Bloom Studio", { exact: true })).toBeVisible();
  await expect(card(page, "Instagram DMs").getByText("@studio", { exact: true })).toBeVisible();
  await expect(card(page, "Website live chat").getByText("Installation not checked", { exact: true })).toBeVisible();
  await expect(card(page, "WhatsApp").getByText(/Meta sign-in is configured/)).toBeVisible();
  await expect(card(page, "Instagram DMs").getByText(/publishing sign-in below does not enable DMs/)).toBeVisible();
  for (const provider of ["whatsapp", "instagram", "messenger"]) await expect(page.locator(`[data-provider-icon="${provider}"] svg path`)).toHaveAttribute("d", /M/);
  for (const [label, href] of [["Manage WhatsApp", "/whatsapp-settings"], ["Manage Instagram", "/instagram?view=account"], ["Manage Facebook Pages", "/social#social-accounts-heading"], ["Set up website chat", "/webchat"], ["Open Shopify hub", "/integrations/shopify"], ["Open store integrations", "/integrations"], ["Open orders & catalogs", "/commerce"]]) await expect(page.getByRole("link", { name: label, exact: true })).toHaveAttribute("href", href);
  await expect(card(page, "Ecommerce & store integrations").getByRole("heading", { name: "WooCommerce", exact: true })).toBeVisible();
  const navigation = page.getByRole("navigation", { name: "Portal navigation", exact: true });
  await expandSidebar(page);
  await expect(navigation.getByRole("link", { name: "Website live chat", exact: true })).toHaveCount(1);
  await expect(navigation.getByRole("link", { name: "Commerce", exact: true })).toHaveAttribute("href", "/commerce");
  for (const path of Object.values(paths)) expect(calls).toContain(path);
  expect(calls.some(path => /oauth\/start|subscribe|register/.test(path))).toBe(false);
  expect(writes).toEqual([]);
  await page.getByRole("link", { name: "Manage Instagram", exact: true }).click();
  await expect(page).toHaveURL(/\/instagram\?view=account$/, { timeout: 30_000 });
});

test("incomplete saved tokens and expired credentials need attention rather than a connected claim", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { handle: async (route, path) => {
    const overrides: Record<string, unknown> = {
      [paths.wa]: { ...full[paths.wa], tokenExpiryWarning: "expired" },
      [paths.signup]: null,
      [paths.ig]: { ...full[paths.ig], hasAccessToken: false },
      [paths.fb]: [{ ...full[paths.fb][0], hasToken: false }, { platform: "INSTAGRAM", handle: "other", status: "CONNECTED", hasToken: true, externalId: "other" }],
    };
    if (!(path in overrides)) return;
    await route.fulfill({ json: { success: true, data: overrides[path] } });
    return true;
  } });
  await page.goto("/channels");
  for (const name of ["WhatsApp", "Instagram DMs", "Facebook Messenger"]) await expect(card(page, name).getByText("Needs attention", { exact: true })).toBeVisible();
  await expect(card(page, "WhatsApp").getByText(/saved token has expired/)).toBeVisible();
  await expect(card(page, "WhatsApp").getByText(/Meta sign-in is not configured/)).toBeVisible();
  await expect(card(page, "Facebook Messenger").getByText(/Review each Page/)).toBeVisible();
  await expect(page.getByText("Connected", { exact: true })).toHaveCount(0);
});

test("empty accounts provide actual setup links and do not imply web chat is installed", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, { handle: async (route, path) => {
    const empty: Record<string, unknown> = {
      [paths.wa]: { phoneNumberId: null, hasAccessToken: false, displayPhoneNumber: null },
      [paths.ig]: { connected: false, username: null, igUserId: null, hasAccessToken: false },
      [paths.fb]: [],
    };
    if (!(path in empty)) return;
    await route.fulfill({ json: { success: true, data: empty[path] } });
    return true;
  } });
  // Social publishing is hidden by default; Messenger setup must stay reachable.
  await page.goto("/channels");
  await expect(page.getByRole("link", { name: "Set up WhatsApp", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Set up Instagram", exact: true })).toBeVisible();
  const messenger = page.getByRole("link", { name: "Set up Messenger", exact: true });
  await expect(messenger).toBeVisible();
  await expect(page.getByRole("link", { name: "Open publishing connections", exact: true })).toHaveCount(0);
  await expect(card(page, "Website live chat").getByText(/cannot confirm whether the script is installed/)).toBeVisible();
  await messenger.click();
  await expect(page).toHaveURL(/\/social#social-accounts-heading$/);
});

test("independent channel checks survive a slow endpoint, show errors and recover with refresh", async ({ page, baseURL }) => {
  let release: (() => void) | undefined;
  let igAttempts = 0;
  await fixture(page, baseURL!, { handle: async (route, path) => {
    if (path === paths.wa && !release) {
      await new Promise<void>(resolve => { release = resolve; });
      await route.fulfill({ json: { success: true, data: full[paths.wa] } });
      return true;
    }
    if (path === paths.ig && igAttempts++ === 0) {
      await route.fulfill({ status: 503, json: { success: false, error: { message: "Unavailable" } } });
      return true;
    }
  } });
  await page.goto("/channels");
  await expect(card(page, "Facebook Messenger").getByText("Settings saved", { exact: true })).toBeVisible();
  await expect(card(page, "WhatsApp").getByText("Checking settings", { exact: true })).toBeVisible();
  await expect(card(page, "Instagram DMs").getByRole("alert")).toContainText("does not mean your account was disconnected");
  await expect(page.getByRole("button", { name: "Checking channels…", exact: true })).toBeDisabled();
  release!();
  await page.getByRole("button", { name: "Refresh channels", exact: true }).click();
  await expect(card(page, "Instagram DMs").getByText("Settings saved", { exact: true })).toBeVisible();
});

test("restricted operators do not fetch protected channel settings or receive unusable connect actions", async ({ page, baseURL }) => {
  const { calls } = await fixture(page, baseURL!, { role: "TEAM_LEAD", permissions: ["conversation:read"] });
  await page.goto("/channels");
  await expect(page.getByText("Admin access needed", { exact: true })).toHaveCount(3);
  await expect(page.getByRole("link", { name: "Manage WhatsApp", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open Shopify hub", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Ecommerce & store integrations", exact: true })).toBeVisible();
  expect(calls.filter(path => Object.values(paths).includes(path))).toEqual([]);
});

test("late results never reveal the previous browser account", async ({ page, baseURL }) => {
  let finish: (() => void) | undefined;
  await fixture(page, baseURL!, { handle: async (route, path) => {
    if (path !== paths.ig) return;
    await new Promise<void>(resolve => { finish = resolve; });
    await route.fulfill({ json: { success: true, data: { ...full[paths.ig], username: "previous-private-workspace" } } }).catch(() => undefined);
    return true;
  } });
  await page.goto("/channels");
  await expect.poll(() => Boolean(finish)).toBe(true);
  await page.evaluate(() => localStorage.setItem("nx_access", "another-workspace-account"));
  finish!();
  await expect(page.getByRole("heading", { name: "Your browser account changed", exact: true })).toBeVisible();
  await expect(page.getByText(/previous-private-workspace/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Manage Instagram", exact: true })).toHaveCount(0);
});

test("mobile channel actions remain readable on hover and keyboard focus in both themes", async ({ page, baseURL }) => {
  await fixture(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/channels");
  const button = page.getByRole("link", { name: "Manage Instagram", exact: true });
  await expect(button).toBeVisible();
  for (const appearance of ["Light", "Dark"]) {
    await page.getByRole("button", { name: "Appearance", exact: true }).click();
    await page.getByRole("button", { name: appearance, exact: true }).click();
    await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", appearance.toLowerCase());
    await readable(page.getByRole("heading", { name: "Connected channels", exact: true }));
    await readable(card(page, "Instagram DMs").getByText("Settings saved", { exact: true }));
    await readable(card(page, "Instagram DMs").getByText(/publishing sign-in below does not enable DMs/));
    await button.hover();
    await readable(button);
    await button.focus();
    await expect(button).toBeFocused();
    await readable(button);
    await expect(button).toHaveCSS("min-height", "44px");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/private/tmp/nexa-channels-${appearance.toLowerCase()}-20261127.png`, fullPage: true });
  }
});

test("webhook copy fails visibly and keeps provider instructions accessible from the keyboard", async ({ page, baseURL }) => {
  await fixture(page, baseURL!);
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("blocked"); } }, configurable: true }));
  await page.goto("/channels");
  const instagram = card(page, "Instagram DMs");
  const summary = instagram.locator("summary");
  await summary.focus();
  await page.keyboard.press("Enter");
  const button = instagram.getByRole("button", { name: "Copy Instagram DMs webhook URL", exact: true });
  await button.click();
  await expect(instagram.getByRole("status").filter({ hasText: "Copy was blocked" })).toBeVisible();
  await expect(instagram.locator("code")).toContainText("/api/v1/instagram/webhook");
  await expect(instagram.getByText(/destination alone does not subscribe/)).toBeVisible();
});
