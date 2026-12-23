import { expect, test, type Page, type Locator } from "@playwright/test";

type Role = "BUSINESS_ADMIN" | "TEAM_LEAD" | "AGENT";
const primary = {
  id: "ckv89xei00001siv2n7bfqwgg",
  label: "Sales line",
  displayPhoneNumber: "+1 202 555 0101",
  isPrimary: true,
  status: "ACTIVE",
};
const disabled = {
  id: "ckv89xei00002siv2n7bfqwgg",
  label: "Former support line",
  displayPhoneNumber: "+1 202 555 0102",
  isPrimary: false,
  status: "DISABLED",
};
const notices = Array.from({ length: 3 }, (_, index) => ({
  id: `notification-${index + 1}`,
  type: "GENERAL",
  title: `Inbox update ${index + 1}`,
  body: null,
  linkUrl: null,
  createdAt: "2026-11-10T12:00:00.000Z",
}));

async function mockHeader(page: Page, baseURL: string | undefined, role: Role, options: { failFirstNumberRead?: boolean } = {}) {
  if (!baseURL) throw new Error("The header tests require a base URL.");
  const origin = new URL(baseURL).origin;
  let numberReads = 0;
  let unread = notices.length;
  let unreadChats = 385;
  let markAllCalls = 0;
  const healthReads: string[] = [];
  const inboxScopes: Array<string | null> = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "header-fixture-token"));
  await page.routeWebSocket((url) => url.pathname.startsWith("/realtime"), (socket) => socket.close());
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      return url.origin === origin && !url.pathname.startsWith("/realtime") ? route.continue() : route.abort();
    }
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const failure = (status: number, message: string) => route.fulfill({
      status, headers, json: { success: false, error: { message } },
    });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return ok({ user: { id: "header-user", tenantId: "header-tenant", name: "Header operator", email: "operator@example.test", role } });
      case "/api/v1/whatsapp/numbers":
        numberReads += 1;
        if (role !== "BUSINESS_ADMIN") return failure(403, "WhatsApp number access is required.");
        if (options.failFirstNumberRead) {
          return numberReads === 1 ? failure(503, "Temporarily unavailable.") : ok([]);
        }
        return ok([primary, disabled]);
      case "/api/v1/whatsapp/numbers/capacity":
        return ok({ used: 1, limit: 1 });
      case `/api/v1/whatsapp/numbers/${primary.id}/health`:
        healthReads.push(primary.id);
        return ok({
          status: "available", checkedAt: "2026-11-10T12:00:00.000Z",
          qualityRating: "GREEN", messagingLimit: "1000", phoneStatus: "CONNECTED",
          nameStatus: "APPROVED", verificationStatus: "VERIFIED", messagingStatus: "AVAILABLE", reason: null,
        });
      case "/api/v1/conversations/unread-count":
        return ok({ count: unreadChats });
      case "/api/v1/conversations": {
        const number = url.searchParams.get("wabaNumberId");
        inboxScopes.push(number);
        if (number !== disabled.id) return ok([]);
        return ok([{
          id: "conversation-historical",
          contact: { id: "contact-historical", name: "Historical support contact", phoneNumber: "+1 202 555 0103" },
          messages: [], agent: null, channel: "WHATSAPP", unreadCount: 0,
        }]);
      }
      case "/api/v1/notifications/unread-count":
        return ok({ count: unread });
      case "/api/v1/notifications":
        return ok({
          items: notices.map((notice) => ({ ...notice, read: unread === 0 })),
          unreadCount: unread,
          pagination: { page: 1, limit: 20, total: notices.length, totalPages: 1 },
        });
      case "/api/v1/notifications/read-all":
        if (request.method() !== "POST") return failure(405, "POST required.");
        markAllCalls += 1;
        unread = 0;
        return ok({ updated: notices.length });
      case "/api/v1/support-tickets":
        return ok([]);
      case "/api/v1/workforce/me/heartbeat":
        return ok({});
      default:
        return failure(404, "Outside this fixture.");
    }
  });
  return { numberReads: () => numberReads, markAllCalls: () => markAllCalls, inboxScopes, healthReads, setUnreadChats: (count: number) => { unreadChats = count; } };
}

function header(page: Page) {
  return page.locator("header").filter({ has: page.getByRole("button", { name: "Open profile menu" }) });
}

// Canvas normalizes browser RGB/color(srgb) serialization without changing the
// approved CSS palette. Check the actual color channels and readable text.
async function renderedColors(locator: Locator) {
  return locator.evaluate(element => {
    const style = getComputedStyle(element);
    const context = document.createElement("canvas").getContext("2d")!;
    const rgba = (value: string) => {
      context.clearRect(0, 0, 1, 1); context.fillStyle = value; context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data);
    };
    const background = rgba(style.backgroundColor), color = rgba(style.color);
    const luminance = (rgb: number[]) => { const [r, g, b] = rgb.slice(0, 3).map(value => { const c = value / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
    const under = rgba(getComputedStyle(element.closest("[data-portal-appearance]") ?? document.querySelector("[data-portal-appearance]")!).getPropertyValue("--nx-canvas"));
    const alpha = background[3] / 255;
    const painted = background.slice(0, 3).map((value, index) => value * alpha + under[index] * (1 - alpha));
    const [low, high] = [luminance(color), luminance(painted)].sort((a, b) => a - b);
    return { surface: style.getPropertyValue("--nx-surface").trim(), background, contrast: (high + .05) / (low + .05) };
  });
}

test("the owner header opens account shortcuts and page help", async ({ page, baseURL }) => {
  await mockHeader(page, baseURL, "BUSINESS_ADMIN");
  await page.goto("/dashboard/settings");
  const bar = header(page);
  const profile = bar.getByRole("button", { name: "Open profile menu" });
  const profileMenu = page.getByRole("dialog", { name: "Profile menu" });
  const help = bar.getByRole("button", { name: "Help for this page" });
  const ask = bar.getByRole("link", { name: "Ask Nexadly", exact: true });

  await expect(bar.getByRole("link", { name: "Open Inbox", exact: true })).toHaveAttribute("href", "/inbox");
  await expect(ask).toHaveAttribute("href", "/dashboard/support#support-guides-heading");
  await profile.click();
  await expect(profile).toHaveAttribute("aria-expanded", "true");
  await expect(profileMenu.getByRole("link", { name: "Account settings", exact: true })).toHaveAttribute("href", "/dashboard/settings");
  await expect(profileMenu.getByRole("link", { name: "Security", exact: true })).toHaveAttribute("href", "/security");
  await expect(profileMenu.getByRole("link", { name: "Agents & roles", exact: true })).toHaveAttribute("href", "/settings/teams");
  await expect(profileMenu.getByRole("link", { name: "Plan & billing", exact: true })).toHaveAttribute("href", "/dashboard/billing");
  await expect(profileMenu.getByRole("link", { name: "Mobile app guide", exact: true })).toHaveAttribute("href", "/mobile");
  await expect(profileMenu.getByRole("link", { name: "Contact support", exact: true })).toHaveAttribute("href", "/dashboard/support");
  await expect(profileMenu.getByRole("button", { name: "Log out", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(profile).toHaveAttribute("aria-expanded", "false");
  await expect(profile).toBeFocused();

  await profile.click();
  await page.getByRole("heading", { name: "Account & profile", exact: true }).click();
  await expect(profile).toHaveAttribute("aria-expanded", "false");

  await help.click();
  const helpPanel = page.getByRole("dialog", { name: "Help for this page" });
  await expect(helpPanel.getByRole("heading", { name: "Account settings", exact: true })).toBeVisible();
  await expect(helpPanel.getByRole("link", { name: "Open Learn Hub" })).toHaveAttribute("href", "/learn");
  await expect(helpPanel.getByRole("link", { name: "Read the Account settings guide" })).toHaveAttribute("href", "/learn/guide/account");
  await expect(helpPanel.getByRole("link", { name: "Support guides and Ask Nexadly", exact: true })).toHaveAttribute("href", "/dashboard/support#support-guides-heading");
  await page.keyboard.press("Escape");
  await expect(help).toHaveAttribute("aria-expanded", "false");
  await expect(help).toBeFocused();
  await ask.click();
  await expect(page).toHaveURL(/\/dashboard\/support#support-guides-heading$/);
  await expect(page.getByRole("heading", { name: "Ask Nexadly", exact: true })).toBeVisible();
});

test("the header bell opens the notification feed and reflects a successful read-all", async ({ page, baseURL }) => {
  const fixture = await mockHeader(page, baseURL, "BUSINESS_ADMIN");
  await page.goto("/dashboard/settings");
  const bell = header(page).getByRole("link", { name: "Notifications", exact: true });
  await expect(bell).toHaveText("3");
  await bell.click();
  await expect(page).toHaveURL(/\/notifications$/);
  await expect(page.getByRole("heading", { name: "Notifications", exact: true })).toBeVisible();
  await expect(page.getByText("Inbox update 1", { exact: true })).toBeVisible();
  await expect(bell).toHaveText("3");
  await page.getByRole("button", { name: "Mark all read", exact: true }).click();
  await expect(bell).toHaveText("");
  expect(fixture.markAllCalls()).toBe(1);
});

test("page search finds translated navigation labels using the keyboard shortcut", async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    localStorage.setItem("nexaflow.locale", "hi");
    localStorage.setItem("nx-theme", "dark");
  });
  await mockHeader(page, baseURL, "BUSINESS_ADMIN");
  await page.goto("/dashboard/settings");
  await expect(page.locator("html")).toHaveAttribute("lang", "hi");
  await expect(header(page).getByRole("button", { name: "Search pages and tools" })).toBeVisible();
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Search pages and tools" });
  const search = dialog.getByRole("searchbox", { name: "Search pages and tools" });
  await expect(search).toBeFocused();
  await expect(search).toHaveCSS("outline-style", "none");
  await expect(search.locator("..")).not.toHaveCSS("box-shadow", "none");
  await expect(dialog).not.toHaveCSS("background-color", "rgb(255, 255, 255)");
  await search.fill("बिलिंग");
  await expect(dialog.getByRole("link", { name: "बिलिंग", exact: true })).toHaveAttribute("href", "/dashboard/billing");
  await search.fill("segments");
  await expect(dialog.locator('a[href="/segments"]')).toHaveCount(0);
  await search.fill("contacts");
  await expect(dialog.locator('a[href="/dashboard/contacts"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("the number menu opens an owner-scoped Inbox, including disabled number history", async ({ page, baseURL }) => {
  const fixture = await mockHeader(page, baseURL, "BUSINESS_ADMIN");
  await page.goto("/dashboard/settings");
  const numbers = header(page).getByRole("button", { name: "WhatsApp numbers", exact: true });
  await expect(numbers).toBeVisible();
  expect(fixture.numberReads()).toBe(0);
  await numbers.click();
  const panel = page.getByRole("dialog", { name: "WhatsApp numbers" });
  await expect(panel.getByRole("link", { name: /Sales line/ })).toHaveAttribute("href", `/inbox?number=${primary.id}`);
  await expect(panel.getByText("Active", { exact: true })).toBeVisible();
  await expect(panel.getByRole("link", { name: "All numbers" })).toHaveAttribute("href", "/inbox?number=");
  const history = panel.getByRole("link", { name: /Former support line/ });
  await expect(panel.getByText("Disabled", { exact: true })).toBeVisible();
  await expect(panel.getByRole("link", { name: "Add or manage numbers" })).toHaveAttribute("href", "/whatsapp-settings");
  await expect(panel.getByText("Plan limit reached · 1 / 1")).toBeVisible();
  expect(fixture.numberReads()).toBe(1);

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(numbers).toBeFocused();
  await numbers.click();
  await history.click();
  await expect(page).toHaveURL(new URL(`/inbox?number=${disabled.id}`, baseURL).toString());
  await expect(page.getByText("Historical support contact", { exact: true })).toBeVisible();
  expect(fixture.inboxScopes.length).toBeGreaterThan(0);
  expect(fixture.inboxScopes.every((number) => number === disabled.id)).toBe(true);
});

test("Home number selection and unread chat badge use separate scopes", async ({ page, baseURL }) => {
  const fixture = await mockHeader(page, baseURL, "BUSINESS_ADMIN");
  await page.goto("/dashboard");
  const bar = header(page);
  const inbox = bar.getByRole("link", { name: "Open Inbox", exact: true });
  await expect(inbox).toHaveAttribute("aria-description", "385 unread chats");
  await expect(inbox).toContainText("385");
  await bar.getByRole("button", { name: "WhatsApp numbers", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "WhatsApp numbers" });
  const allNumbers = panel.getByRole("link", { name: "All numbers" });
  await expect(allNumbers).toHaveAttribute("href", "/dashboard");
  await expect(allNumbers).toHaveAttribute("aria-current", "page");
  await panel.getByRole("link", { name: /Sales line/ }).click();
  await expect(page).toHaveURL(new URL(`/dashboard?number=${primary.id}`, baseURL).toString());
  await expect(inbox).toHaveAttribute("href", "/inbox");
  fixture.setUnreadChats(0);
  await page.evaluate(() => window.dispatchEvent(new Event("nexa:inbox-changed")));
  await expect(inbox).not.toHaveAttribute("aria-description", /unread chats/);
  await expect(bar.getByRole("link", { name: "Notifications" })).toHaveAttribute("aria-description", "3 unread notifications");

  const health = page.getByRole("region", { name: "Selected number health" });
  await expect(health).toBeVisible();
  expect(fixture.healthReads).toEqual([]);
  await health.getByRole("button", { name: "Check Meta health" }).click();
  await expect(health.getByRole("status")).toContainText("GREEN");
  await health.getByRole("button", { name: "Recheck now" }).click();
  await expect(health.getByRole("status")).toContainText("AVAILABLE");
  expect(fixture.healthReads).toEqual([primary.id, primary.id]);
  await bar.getByRole("button", { name: "WhatsApp numbers", exact: true }).click();
  const selected = panel.getByRole("link", { name: /Sales line/ });
  await expect(selected).toHaveAttribute("aria-current", "page");
  await expect(selected.getByText(primary.displayPhoneNumber, { exact: true })).toBeVisible();
  await allNumbers.focus();
  await page.keyboard.press("Tab");
  await expect(selected).toBeFocused();
  await expect(selected).toHaveCSS("outline-style", "solid");
  await allNumbers.click();
  await expect(health).toHaveCount(0);
});

test("the mobile number menu fits, allows a retry, and shows the empty state", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const fixture = await mockHeader(page, baseURL, "BUSINESS_ADMIN", { failFirstNumberRead: true });
  await page.goto("/dashboard/settings");
  const bar = header(page);
  await expect(bar.getByRole("button", { name: "Open menu", exact: true })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Notifications", exact: true })).toBeInViewport();
  await expect(bar.getByRole("button", { name: "Open profile menu" })).toBeInViewport();
  await bar.getByRole("button", { name: "WhatsApp numbers", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "WhatsApp numbers" });
  await expect(panel.getByText("Unable to load WhatsApp numbers.")).toBeVisible();
  await expect(panel).toBeInViewport({ ratio: 1 });
  await panel.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(panel.getByText("No WhatsApp numbers have been added yet.")).toBeVisible();
  await expect(panel.getByRole("link", { name: "Add or manage numbers" })).toBeInViewport({ ratio: 1 });
  expect(fixture.numberReads()).toBe(2);
});

test("Team Lead retains personal and team shortcuts without owner controls", async ({ page, baseURL }) => {
  const fixture = await mockHeader(page, baseURL, "TEAM_LEAD");
  await page.goto("/dashboard/settings");
  const bar = header(page);
  await expect(bar.getByRole("link", { name: "Open Inbox", exact: true })).toHaveAttribute("href", "/inbox");
  await expect(bar.getByRole("button", { name: "Help for this page" })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Ask Nexadly" })).toHaveCount(0);
  await expect(bar.getByRole("button", { name: "WhatsApp numbers" })).toHaveCount(0);
  await bar.getByRole("button", { name: "Open profile menu" }).click();
  const profileMenu = page.getByRole("dialog", { name: "Profile menu" });
  await expect(profileMenu.getByRole("link", { name: "Account settings", exact: true })).toBeVisible();
  await expect(profileMenu.getByRole("link", { name: "Security", exact: true })).toBeVisible();
  await expect(profileMenu.getByRole("link", { name: "Agents & roles", exact: true })).toBeVisible();
  await expect(profileMenu.getByRole("link", { name: "Mobile app guide", exact: true })).toHaveAttribute("href", "/mobile");
  await expect(profileMenu.getByRole("link", { name: /^(Plan & billing|Contact support)$/ })).toHaveCount(0);
  expect(fixture.numberReads()).toBe(0);
});

test("Agent notifications and profile work on desktop and mobile without account management", async ({ page, baseURL }) => {
  const fixture = await mockHeader(page, baseURL, "AGENT");
  await page.goto("/agent/home");
  const bar = header(page);
  for (const viewport of [{ width: 1280, height: 720 }, { width: 360, height: 740 }]) {
    await page.setViewportSize(viewport);
    const profile = bar.getByRole("button", { name: "Open profile menu" });
    const bell = bar.getByRole("link", { name: "Notifications", exact: true });
    await expect(bell).toHaveAttribute("href", "/notifications");
    await expect(bell).toHaveText("3");
    await expect(bar.getByRole("button", { name: "WhatsApp numbers" })).toHaveCount(0);
    await profile.click();
    const profileMenu = page.getByRole("dialog", { name: "Profile menu" });
    await expect(profileMenu.getByRole("link", { name: "Security", exact: true })).toHaveAttribute("href", "/security");
    await expect(profileMenu.getByRole("link", { name: "Mobile app guide", exact: true })).toHaveAttribute("href", "/mobile");
    await expect(profileMenu.getByRole("button", { name: "Log out", exact: true })).toBeVisible();
    await expect(profileMenu.getByRole("link", { name: /^(Account settings|Plan & billing|Team|Contact support)$/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(profile).toBeFocused();
    await expect(profile).toHaveAttribute("aria-expanded", "false");
  }
  expect(fixture.numberReads()).toBe(0);
});

test("owner appearance follows System and keeps explicit choices through reload and Inbox navigation", async ({ page, baseURL }) => {
  await mockHeader(page, baseURL, "BUSINESS_ADMIN");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/dashboard/settings");
  const bar = header(page);
  const shell = page.locator("[data-portal-appearance]");
  const button = bar.getByRole("button", { name: "Appearance", exact: true });
  const menu = page.getByRole("dialog", { name: "Appearance", exact: true });

  await expect(shell).toHaveAttribute("data-portal-appearance", "dark");
  await expect.poll(() => renderedColors(bar).then(value => value.surface)).toBe("#141416");
  expect((await renderedColors(bar)).background).toEqual([20, 20, 22, 255]);
  expect((await renderedColors(bar)).contrast).toBeGreaterThanOrEqual(4.5);
  await button.click();
  await expect(menu).toBeInViewport({ ratio: 1 });
  expect((await renderedColors(menu)).surface).toBe("#141416");
  expect((await renderedColors(menu)).background).toEqual([20, 20, 22, 255]);
  expect((await renderedColors(menu)).contrast).toBeGreaterThanOrEqual(4.5);
  await expect(menu.getByRole("button", { name: "System", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();

  await page.emulateMedia({ colorScheme: "light" });
  await expect(shell).toHaveAttribute("data-portal-appearance", "light");
  await expect.poll(() => renderedColors(bar).then(value => value.surface)).toBe("#ffffff");
  expect((await renderedColors(bar)).background).toEqual([255, 255, 255, 255]);
  expect((await renderedColors(bar)).contrast).toBeGreaterThanOrEqual(4.5);
  await button.click();
  await menu.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(shell).toHaveAttribute("data-portal-appearance", "dark");
  await page.reload();
  await expect(shell).toHaveAttribute("data-portal-appearance", "dark");

  await bar.getByRole("link", { name: "Open Inbox", exact: true }).click();
  await expect(page).toHaveURL(/\/inbox$/);
  await button.click();
  await menu.getByRole("button", { name: "Light", exact: true }).click();
  await expect(shell).toHaveAttribute("data-portal-appearance", "light");
  await page.reload();
  await expect(shell).toHaveAttribute("data-portal-appearance", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(shell).toHaveAttribute("data-portal-appearance", "light");
  await button.click();
  await expect(menu.getByRole("button", { name: "Light", exact: true })).toHaveAttribute("aria-pressed", "true");
  await menu.getByRole("button", { name: "System", exact: true }).click();
  await expect(shell).toHaveAttribute("data-portal-appearance", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(shell).toHaveAttribute("data-portal-appearance", "light");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("nx-theme"))).toBe("system");
});

test("Agent mobile appearance reads the existing Inbox preference and updates the shell", async ({ page, baseURL }) => {
  await mockHeader(page, baseURL, "AGENT");
  await page.addInitScript(() => localStorage.setItem("nx-theme", "dark"));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/agent/home");
  const shell = page.locator("[data-portal-appearance]");
  const button = header(page).getByRole("button", { name: "Appearance", exact: true });
  const menu = page.getByRole("dialog", { name: "Appearance", exact: true });

  await expect(shell).toHaveAttribute("data-portal-appearance", "dark");
  await button.click();
  await expect(menu).toBeInViewport({ ratio: 1 });
  await expect(menu.getByRole("button", { name: "Dark", exact: true })).toHaveAttribute("aria-pressed", "true");
  await menu.getByRole("button", { name: "Light", exact: true }).click();
  await expect(shell).toHaveAttribute("data-portal-appearance", "light");
  await expect(button).toBeFocused();
});

test("personal menu opens only the current group and saves only explicit preferences",async({page,baseURL})=>{
  await mockHeader(page,baseURL,"BUSINESS_ADMIN");
  await page.goto("/dashboard");
  const sidebar=page.locator("aside[data-portal-sidebar]:visible");
  await page.getByRole("button",{name:"Choose my menu"}).click();
  const dialog=page.getByRole("dialog",{name:"Customise menu"});
  await dialog.getByRole("button",{name:"Sales",exact:true}).click();
  await expect(dialog.locator("section").first()).toContainText("Audience & CRM");
  await dialog.getByText("Reset to default").click();
  await dialog.getByLabel("Show frequently used pages first").check();
  await dialog.getByRole("checkbox",{name:"Needs attention",exact:true}).uncheck();
  await dialog.getByRole("button",{name:"Move Conversations section up"}).click();
  await dialog.getByRole("button",{name:"Save menu"}).click();
  await page.reload();
  // Home is in both of these groups, so both start open and the rest stay closed.
  await expect(sidebar.getByRole("button",{name:"Frequently used"})).toHaveAttribute("aria-expanded","true");
  await expect(sidebar.locator('button[aria-expanded="true"]')).toHaveCount(2);
  await expect(sidebar.locator('button[aria-expanded]').nth(1)).toHaveText(/Conversations/i);
  await expect(sidebar.getByRole("button",{name:"Overview"})).toHaveAttribute("aria-expanded","true");
  await expect(sidebar.getByRole("link",{name:"Needs attention"})).toHaveCount(0);
  await sidebar.getByRole("button",{name:"Customise menu"}).click();
  await dialog.getByText("Reset to default").click();
  await dialog.getByText("Save menu").click();
  await expect(sidebar.getByRole("link",{name:"Needs attention"})).toBeVisible();
});

test("mobile drawer can customise, cancel and reopen with its groups closed", async ({page,baseURL})=>{
  await page.setViewportSize({width:375,height:760});
  await mockHeader(page,baseURL,"BUSINESS_ADMIN");
  await page.goto("/dashboard/settings");
  await page.getByRole("button",{name:"Open menu", exact:true}).click();
  const drawer=page.getByRole("dialog",{name:"Portal navigation"});
  await drawer.getByRole("button",{name:"Customise menu"}).click();
  const editor=page.getByRole("dialog",{name:"Customise menu"});
  await editor.getByRole("checkbox",{name:"Home",exact:true}).uncheck();
  await editor.getByText("Cancel").click();
  await expect(drawer.getByRole("button",{name:"Overview"})).toHaveAttribute("aria-expanded","false");
  await drawer.getByRole("button",{name:"Overview"}).click();
  await expect(drawer.getByRole("link",{name:"Home",exact:true})).toBeVisible();
});

test("Overview stays mounted across Needs attention and back", async ({ page, baseURL }) => {
  await mockHeader(page, baseURL, "BUSINESS_ADMIN");
  await page.goto("/dashboard/settings");
  const sidebar = page.locator("aside[data-portal-sidebar]:visible");
  const overview = sidebar.getByRole("button", { name: "Overview", exact: true });
  await expect(overview).toHaveAttribute("aria-expanded", "false");
  await overview.click();
  await sidebar.evaluate(el => el.setAttribute("data-same-sidebar", "yes"));
  const attention = sidebar.locator('[data-nav-href="/needs-attention"]');
  await attention.click();
  await expect(page).toHaveURL(/\/needs-attention$/);
  await expect(attention).toHaveAttribute("aria-current", "page");
  await expect(sidebar).toHaveAttribute("data-same-sidebar", "yes");
  await expect(overview).toHaveAttribute("aria-expanded", "true");
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard\/settings$/);
  await expect(sidebar).toHaveAttribute("data-same-sidebar", "yes");
  await expect(overview).toHaveAttribute("aria-expanded", "true");
});
