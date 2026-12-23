import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const access = (userId: string, seconds: number) => `h.${Buffer.from(JSON.stringify({
  userId, tenantId: "fixture-workspace", role: "BUSINESS_ADMIN", authSessionVersion: 1,
  exp: Math.floor(Date.now() / 1000) + seconds,
})).toString("base64url")}.fixture-signature`;

async function fixture(context: BrowserContext, baseURL: string) {
  const origin = new URL(baseURL).origin;
  const expiredAccess = access("fixture-a", -60), renewedAccess = access("fixture-a", 900), replacementAccess = access("fixture-b", 900);
  const state = { refreshReads: [] as string[], winnerStarted: false, loserRejected: false, winnerFinished: false, releaseWinner: () => {} };
  const winner = new Promise<void>(resolve => { state.releaseWinner = resolve; });
  await context.addInitScript(expiredAccess => {
    if (!localStorage.getItem("fixture-refresh-seeded")) {
      localStorage.setItem("fixture-refresh-seeded", "1");
      localStorage.setItem("nx_access", expiredAccess);
      localStorage.setItem("nx_refresh", "fixture-refresh-before");
    }
    const read = Storage.prototype.getItem;
    const instrumented = window as Window & { fixtureAuthReads: number };
    instrumented.fixtureAuthReads = 0;
    Storage.prototype.getItem = function (key: string) {
      if (key === "nx_refresh" && this === localStorage) instrumented.fixtureAuthReads += 1;
      return read.call(this, key);
    };
  }, expiredAccess);
  await context.routeWebSocket(url => url.pathname.startsWith("/realtime"), socket => socket.close());
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    const expired = () => route.fulfill({ status: 401, headers, json: { success: false, error: { code: "TOKEN_EXPIRED", message: "Fixture access expired." } } });
    if (url.pathname === "/api/v1/auth/refresh") {
      const refresh = request.postDataJSON()?.refreshToken as string;
      state.refreshReads.push(refresh);
      if (!state.winnerStarted && refresh === "fixture-refresh-before") {
        state.winnerStarted = true;
        // The server has revoked the old pair, but this tab has not received
        // its replacement. A concurrent use of the old pair is rejected.
        await winner;
        await ok({ accessToken: renewedAccess, refreshToken: "fixture-refresh-after", expiresIn: 900 });
        state.winnerFinished = true;
        return;
      }
      state.loserRejected = true;
      return route.fulfill({ status: 401, headers, json: { success: false, error: { code: "TOKEN_REVOKED", message: "Fixture refresh already rotated." } } });
    }
    if (url.pathname === "/api/v1/auth/me") {
      const token = request.headers().authorization;
      if (token !== `Bearer ${renewedAccess}` && token !== `Bearer ${replacementAccess}`) return expired();
      const replacement = token === `Bearer ${replacementAccess}`;
      return ok({ user: { id: replacement ? "fixture-b" : "fixture-a", tenantId: "fixture-workspace", role: "BUSINESS_ADMIN", name: replacement ? "Fixture B" : "Fixture A", email: "fixture@example.test" }, access: null, products: {}, features: {} });
    }
    if (url.pathname === "/api/v1/services" || url.pathname === "/api/v1/whatsapp/numbers") return ok([]);
    if (url.pathname.endsWith("/unread-count")) return ok({ count: 0 });
    if (url.pathname === "/api/v1/whatsapp/numbers/capacity") return ok({ used: 0, limit: 1 });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { code: "NOT_FOUND", message: "Outside the refresh fixture." } } });
  });
  return { state, expiredAccess, renewedAccess, replacementAccess };
}

async function startBoth(first: Page, second: Page, state: { winnerStarted: boolean }) {
  await first.goto("/services");
  await expect.poll(() => state.winnerStarted).toBe(true);
  await second.goto("/services");
  await second.bringToFront();
  await expect.poll(() => second.evaluate(() => (window as Window & { fixtureAuthReads: number }).fixtureAuthReads)).toBeGreaterThan(0);
  // This tab finishes all its current HTTP responses while the winner remains
  // held. A serialized renewal may be waiting locally without a network call.
  await second.waitForLoadState("networkidle");
}

test("two tabs renew one rotating session without a rejected loser signing both out", async ({ page, context, baseURL }) => {
  const f = await fixture(context, baseURL!), second = await context.newPage();
  try {
    await startBoth(page, second, f.state);
    f.state.releaseWinner();
    await expect.poll(() => f.state.winnerFinished).toBe(true);
    await expect(page.getByRole("heading", { name: "Services", exact: true })).toBeVisible();
    await expect(second.getByRole("heading", { name: "Services", exact: true })).toBeVisible();
    expect(f.state.refreshReads).toEqual(["fixture-refresh-before"]);
    expect(await second.evaluate(() => localStorage.getItem("nx_access"))).toBe(f.renewedAccess);
    expect(await second.evaluate(() => localStorage.getItem("nx_refresh"))).toBe("fixture-refresh-after");
  } finally { f.state.releaseWinner(); await second.close(); }
});

for (const change of ["logout", "replacement"] as const) {
  test(`a pending cross-tab renewal cannot overwrite ${change}`, async ({ page, context, baseURL }) => {
    const f = await fixture(context, baseURL!), second = await context.newPage();
    try {
      await startBoth(page, second, f.state);
      await second.evaluate(({ change, replacementAccess }) => {
        const previous = localStorage.getItem("nx_access");
        if (change === "logout") { localStorage.removeItem("nx_access"); localStorage.removeItem("nx_refresh"); }
        else { localStorage.setItem("nx_access", replacementAccess); localStorage.setItem("nx_refresh", "fixture-refresh-b"); }
        window.dispatchEvent(new StorageEvent("storage", { key: "nx_access", oldValue: previous, newValue: change === "logout" ? null : replacementAccess }));
      }, { change, replacementAccess: f.replacementAccess });
      f.state.releaseWinner();
      await expect.poll(() => f.state.winnerFinished).toBe(true);
      if (change === "logout") {
        await expect(page).toHaveURL(/\/login$/); await expect(second).toHaveURL(/\/login$/);
        expect(await page.evaluate(() => localStorage.getItem("nx_access"))).toBeNull();
        expect(await page.evaluate(() => localStorage.getItem("nx_refresh"))).toBeNull();
      } else {
        await second.goto("/services");
        await expect(second.getByRole("heading", { name: "Services", exact: true })).toBeVisible();
        expect(await second.evaluate(() => localStorage.getItem("nx_access"))).toBe(f.replacementAccess);
        expect(await second.evaluate(() => localStorage.getItem("nx_refresh"))).toBe("fixture-refresh-b");
      }
    } finally { f.state.releaseWinner(); await second.close(); }
  });
}
