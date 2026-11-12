import { expect, test, type Page } from "@playwright/test";

const registrationToken = "local-fixture-firebase-device-token";
const deviceConfig = {
  enabled: true,
  firebaseConfig: { apiKey: "fixture-key", projectId: "header-fixture", messagingSenderId: "123456", appId: "1:123456:web:fixture" },
  vapidKey: Buffer.from([4, ...Array<number>(64).fill(1)]).toString("base64url"),
};

async function pushFixture(page: Page, baseURL: string | undefined, configured = true) {
  if (!baseURL) throw new Error("Browser push tests require a base URL.");
  const origin = new URL(baseURL).origin;
  let registered = false;
  let revokeFails = false;
  const registrationRequests: unknown[] = [];
  const statusRequests: unknown[] = [];
  const revocations: unknown[] = [];
  const cleanupRequests: string[] = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "browser-push-fixture"));
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const apiRequest = url.pathname.startsWith("/api/v1/");
    const firebaseRequest = url.hostname === "firebaseinstallations.googleapis.com" || url.hostname === "fcmregistrations.googleapis.com";
    if (!apiRequest && !firebaseRequest) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    if (firebaseRequest) {
      if (url.hostname === "firebaseinstallations.googleapis.com") {
        const authToken = { token: "fixture-fcm-auth", expiresIn: "604800s" };
        const json = url.pathname.endsWith("authTokens:generate")
          ? authToken
          : { fid: "ckFiXtUrEbRoWsEr01ABCD", refreshToken: "fixture-refresh", authToken };
        return route.fulfill({ headers, json });
      }
      return route.fulfill({ headers, json: { token: registrationToken } });
    }
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return ok({ user: { id: "web-push-user", tenantId: "web-push-tenant", name: "Operator", email: "operator@example.test", role: "BUSINESS_ADMIN" } });
      case "/api/v1/auth/logout":
        cleanupRequests.push("logout");
        return ok({});
      case "/api/v1/notifications":
        return ok({ items: [], unreadCount: 0, pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } });
      case "/api/v1/notifications/unread-count":
        return ok({ count: 0 });
      case "/api/v1/devices/web-push/config":
        return ok(configured ? deviceConfig : { enabled: false });
      case "/api/v1/devices/web-push/status":
        statusRequests.push(request.postDataJSON());
        return ok({ registered });
      case "/api/v1/devices/web-push":
        if (request.method() !== "DELETE") break;
        revocations.push(request.postDataJSON());
        cleanupRequests.push("revoke");
        if (revokeFails) return route.fulfill({ headers, status: 503, json: { success: false, error: { message: "Temporarily unavailable" } } });
        registered = false;
        return ok({ revoked: true });
      case "/api/v1/devices":
        if (request.method() !== "POST") break;
        registrationRequests.push(request.postDataJSON());
        registered = true;
        return ok({ id: "registered-browser", platform: "WEB" });
    }
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside this fixture" } } });
  });
  return { registrationRequests, statusRequests, revocations, cleanupRequests, failRevoke: (value: boolean) => { revokeFails = value; } };
}

function browserSettings(page: Page) {
  return page.getByRole("region", { name: "Browser notifications" });
}

test("missing Firebase configuration leaves browser notification permission untouched", async ({ page, baseURL }) => {
  await pushFixture(page, baseURL, false);
  await page.goto("/notifications");
  const settings = browserSettings(page);
  await expect(settings.getByRole("status")).toHaveText("Browser notifications aren’t available on this site yet.");
  await expect(settings.getByRole("button", { name: "Turn on browser notifications" })).toHaveCount(0);
  expect(await page.evaluate(() => Notification.permission)).toBe("default");
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistration("/nexa-browser-push/").then(Boolean))).toBe(false);
});

test("the permission request happens only after opt-in and denial never registers a device", async ({ page, baseURL }) => {
  const fixture = await pushFixture(page, baseURL);
  await page.addInitScript(() => {
    let permission: NotificationPermission = "default";
    Object.defineProperty(Notification, "permission", { get: () => permission });
    Notification.requestPermission = async () => {
      permission = "denied";
      return permission;
    };
  });
  await page.goto("/notifications");
  const settings = browserSettings(page);
  await expect(settings.getByRole("status")).toHaveText(/^Off in this browser/);
  expect(await page.evaluate(() => Notification.permission)).toBe("default");
  await settings.getByRole("button", { name: "Turn on browser notifications" }).click();
  await expect(settings.getByRole("status")).toHaveText(/^Notifications are blocked/);
  expect(fixture.registrationRequests).toEqual([]);
  expect(await page.evaluate(() => navigator.serviceWorker.getRegistration("/nexa-browser-push/").then(Boolean))).toBe(false);
});

test("opt-in, reload, revoke retry and sign-out reflect this browser’s device", async ({ page, context, baseURL }) => {
  const fixture = await pushFixture(page, baseURL);
  const origin = new URL(baseURL!).origin;
  await context.grantPermissions(["notifications"], { origin });
  const cdp = await context.newCDPSession(page);
  let registrationId: string | undefined;
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    const worker = registrations.find(({ scopeURL }) => scopeURL === `${origin}/nexa-browser-push/`);
    if (worker) registrationId = worker.registrationId;
  });
  await cdp.send("ServiceWorker.enable");
  await page.addInitScript(() => {
    const subscriptionKey = "fixture-push-subscription";
    const subscription = {
      endpoint: "https://fcm.googleapis.com/fcm/send/browser-fixture",
      getKey: () => new Uint8Array([11, 12, 13, 14]).buffer,
      unsubscribe: async () => {
        sessionStorage.removeItem(subscriptionKey);
        return true;
      },
    };
    PushManager.prototype.getSubscription = async () => sessionStorage.getItem(subscriptionKey) ? subscription as PushSubscription : null;
    PushManager.prototype.subscribe = async () => {
      sessionStorage.setItem(subscriptionKey, "active");
      return subscription as PushSubscription;
    };
  });

  await page.goto("/notifications");
  const settings = browserSettings(page);
  await settings.getByRole("button", { name: "Turn on browser notifications" }).click();
  await expect(settings.getByRole("status")).toHaveText("On in this browser for your account.", { timeout: 15_000 });
  expect(fixture.registrationRequests).toEqual([{ fcmToken: registrationToken, platform: "WEB" }]);
  await expect.poll(() => registrationId).toBeTruthy();
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin,
    registrationId: registrationId!,
    data: JSON.stringify({ data: { kind: "nexaflow-browser-notification", body: "Private fixture value" } }),
  });
  const notices = () => page.evaluate(async () => {
    const worker = await navigator.serviceWorker.getRegistration("/nexa-browser-push/");
    return (await worker?.getNotifications() ?? []).map(({ title, body }) => ({ title, body }));
  });
  await expect.poll(notices).toEqual([{ title: "New WhatsApp message", body: "Open your Inbox to view it." }]);
  await page.reload();
  await expect(settings.getByRole("status")).toHaveText("On in this browser for your account.");
  expect(fixture.statusRequests).toEqual(expect.arrayContaining([{ fcmToken: registrationToken }]));
  expect(fixture.registrationRequests).toHaveLength(1);

  fixture.failRevoke(true);
  await settings.getByRole("button", { name: "Turn off browser notifications" }).click();
  await expect(settings.getByRole("status")).toHaveText(/^Alerts are off in this browser/);
  expect(await page.evaluate(() => sessionStorage.getItem("fixture-push-subscription"))).toBeNull();
  await expect.poll(notices).toEqual([]);
  fixture.failRevoke(false);
  await settings.getByRole("button", { name: "Retry device removal" }).click();
  await expect(settings.getByRole("status")).toHaveText(/^Off in this browser/);
  expect(fixture.revocations).toEqual([{ fcmToken: registrationToken }, { fcmToken: registrationToken }]);

  await settings.getByRole("button", { name: "Turn on browser notifications" }).click();
  await expect(settings.getByRole("status")).toHaveText("On in this browser for your account.");
  await page.getByRole("button", { name: "Open profile menu" }).click();
  await page.getByRole("dialog", { name: "Profile menu" }).getByRole("button", { name: "Log out", exact: true }).click();
  await expect(page).toHaveURL(/\/login(?:[?#]|$)/);
  expect(fixture.cleanupRequests.slice(-2)).toEqual(["revoke", "logout"]);
  expect(await page.evaluate(async () => Boolean(await caches.match("/nexa-browser-push/device", { cacheName: "nexaflow-browser-push" })))).toBe(false);
  expect(await page.evaluate(() => sessionStorage.getItem("fixture-push-subscription"))).toBeNull();
});
