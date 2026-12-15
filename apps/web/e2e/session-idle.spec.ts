import { expect, test, type Page } from "@playwright/test";

const access = (platform = false) => `h.${Buffer.from(JSON.stringify({ userId: "idle-a", tenantId: "workspace", role: "BUSINESS_ADMIN", authSessionVersion: 1, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, ...(platform ? { platformSessionId: "idle-platform-a" } : {}) })).toString("base64url")}.fixture`;
const refresh = `h.${Buffer.from(JSON.stringify({ ss: 123456, iat: 123 })).toString("base64url")}.fixture`;
async function fixture(page: Page, baseURL: string, platform = false, theme = "light") {
  const origin = platform ? "https://whatsapp.nexadly.com" : new URL(baseURL).origin;
  const token = access(platform);
  const state = { logout: 0, reads: 0, touches: 0, unavailableLogout: false, lastActivityAt: Date.now(), expired: false, accessRenewals: 0, holdRead: false, readWaiting: false, releaseRead: () => undefined as void };
  await page.addInitScript(({ token, refresh, origin, theme }) => {
    if (location.origin !== origin || location.pathname === "/login") return;
    if (!localStorage.getItem("nx_access") && !sessionStorage.getItem("idle-fixture-initialized")) { localStorage.setItem("nx_access", token); localStorage.setItem("nx_refresh", refresh); }
    sessionStorage.setItem("idle-fixture-initialized", "true");
    localStorage.setItem("nx-theme", theme);
  }, { token, refresh, origin, theme });
  await page.routeWebSocket(url => url.pathname.startsWith("/realtime"), socket => socket.close());
  // The development client waits for its HMR handshake before hydration. Keep
  // the canonical-origin fixture entirely local, including this websocket.
  await page.routeWebSocket(url => url.pathname.startsWith("/_next/webpack-hmr"), socket => { socket.send(JSON.stringify({ action: "sync", hash: "idle-fixture", errors: [], warnings: [] })); });
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    const headers = { "Access-Control-Allow-Origin": req.headers().origin ?? origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Credentials": "true" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/platform-session/activity") {
      const now = await page.evaluate(() => Date.now());
      if (req.method() === "POST") { state.touches++; state.lastActivityAt = now; } else {
        state.reads++;
        if (state.holdRead) { state.holdRead = false; state.readWaiting = true; await new Promise<void>(resolve => { state.releaseRead = resolve; }); state.readWaiting = false; }
      }
      if (state.expired) return route.fulfill({ status: 401, headers, json: { success: false, error: { code: "UNAUTHORIZED" } } });
      // Keep fixture time in the browser-clock frame while retaining an explicit
      // remote activity offset. API status reads themselves do not renew it.
      if (state.lastActivityAt > now) state.lastActivityAt = now;
      return ok({ sessionId: "idle-platform-a", serverNow: now, lastActivityAt: state.lastActivityAt, idleTimeoutMs: 600000 });
    }
    if (url.pathname === "/api/v1/auth/platform-session/access") {
      state.accessRenewals++;
      if (state.expired) return route.fulfill({ status: 401, headers, json: { success: false, error: { code: "UNAUTHORIZED" } } });
      return ok({ accessToken: token });
    }
    if (url.pathname.endsWith("/logout")) { state.logout++; if (state.unavailableLogout) return route.abort("failed"); state.expired = true; return ok({ loggedOut: true }); }
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { id: "idle-a", tenantId: "workspace", role: "BUSINESS_ADMIN", name: "Idle fixture", email: "idle@example.test" }, access: null, products: {}, features: {} });
    if (url.pathname === "/api/v1/services" || url.pathname === "/api/v1/whatsapp/numbers") return ok([]);
    if (url.pathname.endsWith("unread-count")) return ok({ count: 0 });
    if (url.pathname.endsWith("/capacity")) return ok({ used: 0, limit: 1 });
    if (url.pathname.startsWith("/api/v1/")) return route.fulfill({ status: 404, headers, json: { success: false } });
    if (url.origin !== origin && !(platform && url.origin === "https://login.nexadly.com")) return route.abort();
    if (!platform) return route.continue();
    try { const response = await route.fetch({ url: new URL(url.pathname + url.search, baseURL).href }); return await route.fulfill({ status: response.status(), headers: response.headers(), body: await response.body() }); }
    catch (error) { if (!page.isClosed() && !(error instanceof Error && /disposed|Test ended|Target.*closed/.test(error.message))) throw error; }

  });
  await page.clock.install();
  await page.goto(platform ? `${origin}/services` : "/services");
  await expect(page.getByRole("heading", { name: "Services", exact: true })).toBeVisible();
  return state;
}

for (const theme of ["light", "dark"]) test(`warning preserves unfinished work and explicit resume works in ${theme}`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await fixture(page, baseURL!, false, theme);
  await page.getByRole("button", { name: "+ New service", exact: true }).click();
  const draft = page.getByPlaceholder("Haircut + Beard Trim"); await draft.fill("Unfinished customer service");
  await page.clock.fastForward(540000);
  const dialog = page.getByRole("alertdialog", { name: "Still working?", exact: true }); await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox(); expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: `../../outputs/idle-loading-verification-2026-12-15/idle/warning-${theme}.png` });
  // Synthetic movement and API polling must not dismiss the warning.
  await page.evaluate(() => window.dispatchEvent(new Event("pointerdown")));
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Stay signed in", exact: true }).click();
  await expect(dialog).toHaveCount(0); await expect(draft).toHaveValue("Unfinished customer service");
  await page.clock.fastForward(61000); expect(state.logout).toBe(0);
});

test("frozen timer jump closes the browser session, clears credentials and returns to login", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await page.clock.fastForward(600001);
  await expect(page).toHaveURL(/\/login$/);
  expect(state.logout).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem("nx_access"))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("nx_refresh"))).toBeNull();
});

test("an expired persisted local lease cannot bootstrap a fresh login on reload", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith("nx_idle:local:")) { const record = JSON.parse(localStorage.getItem(key)!); record.lastActivityAt = Date.now() - 600001; localStorage.setItem(key, JSON.stringify(record)); } });
  await page.reload(); await expect(page).toHaveURL(/\/login$/); expect(state.logout).toBeGreaterThanOrEqual(1);
  await expect(page.getByRole("heading", { name: "Services", exact: true })).toHaveCount(0);
});

test("canonical-origin reads do not count as activity; expired-cookie logout failure keeps workspace locked", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, true);
  await page.clock.fastForward(30000); await expect.poll(() => state.reads).toBeGreaterThan(1); expect(state.touches).toBe(0);
  state.expired = true; state.unavailableLogout = true;
  await page.clock.fastForward(600001);
  await expect(page.getByRole("heading", { name: "Services", exact: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("nx_access"))).toBeNull();
  if (new URL(page.url()).origin === "https://login.nexadly.com") {
    // The existing auth gate may complete its sign-in redirect before the root
    // lock commits. The server lease must still reject cookie bootstrapping.
    await expect(page).toHaveURL("https://login.nexadly.com/login");
    expect(state.logout).toBeGreaterThanOrEqual(1); return;
  }
  await expect(page.getByRole("alertdialog", { name: "Workspace locked", exact: true })).toBeVisible();
  const renewals = state.accessRenewals;
  await page.clock.fastForward(30000); expect(state.accessRenewals).toBe(renewals);
  state.unavailableLogout = false;
  await page.getByRole("button", { name: "Retry session check / sign out", exact: true }).click();
  await expect(page).toHaveURL("https://login.nexadly.com/login"); expect(state.logout).toBeGreaterThanOrEqual(2);
});


test("a final cross-origin check masks temporarily and preserves the unfinished draft when another origin is active", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, true);
  await page.getByRole("button", { name: "+ New service", exact: true }).click();
  const draft = page.getByPlaceholder("Haircut + Beard Trim"); await draft.fill("Preserve this unfinished draft");
  // A second canonical portal has just recorded real activity; the local tab's
  // stale timer still reaches its own deadline before reading that update.
  const now = await page.evaluate(() => Date.now());
  state.lastActivityAt = now + 590000; state.holdRead = true;
  await page.clock.fastForward(600001); await expect.poll(() => state.readWaiting).toBe(true);
  await expect(page.getByRole("alertdialog", { name: "Checking your session", exact: true })).toBeVisible();
  await expect(draft).toHaveCount(1); await expect(draft).toBeHidden();
  state.releaseRead();
  await expect(draft).toBeVisible(); await expect(draft).toHaveValue("Preserve this unfinished draft"); expect(state.logout).toBe(0);
});

test("real activity beyond access-JWT expiry renews the bound token without extending idle by read polling", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, true);
  await page.getByRole("button", { name: "+ New service", exact: true }).click();
  const draft = page.getByPlaceholder("Haircut + Beard Trim");
  // Replace only the exp display claim with a near-expiry fixture token; the
  // activity request must use cookie renewal before posting its bearer.
  await page.evaluate(() => {
    const old = localStorage.getItem("nx_access")!; const claims = JSON.parse(atob(old.split(".")[1])); claims.exp = Math.floor(Date.now() / 1000) + 20;
    localStorage.setItem("nx_access", `h.${btoa(JSON.stringify(claims)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}.fixture`);
    window.dispatchEvent(new Event("nexaflow:auth-token-changed"));
  });
  await page.clock.fastForward(21000); await draft.click(); await draft.fill("Continue after token renewal");
  await expect.poll(() => state.accessRenewals).toBeGreaterThan(0);
  await expect.poll(() => state.touches).toBeGreaterThan(0);
  await expect(draft).toHaveValue("Continue after token renewal"); expect(state.logout).toBe(0);
});

test("account replacement starts its own lease and cannot retain the previous account's unfinished form", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  await page.getByRole("button", { name: "+ New service", exact: true }).click();
  const draft = page.getByPlaceholder("Haircut + Beard Trim"); await draft.fill("Previous account private draft");
  await page.clock.fastForward(530000);
  await page.evaluate(() => {
    const token = localStorage.getItem("nx_access")!; const claims = JSON.parse(atob(token.split(".")[1])); claims.userId = "idle-b";
    localStorage.setItem("nx_access", `h.${btoa(JSON.stringify(claims)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}.fixture`);
    window.dispatchEvent(new Event("nexaflow:auth-token-changed"));
  });
  await expect(draft).toHaveCount(0);
  await page.clock.fastForward(80000); expect(state.logout).toBe(0);
  await expect(page.getByRole("alertdialog", { name: "Still working?", exact: true })).toHaveCount(0);
});

test("only a matching owned connected call counts as work, including in a background tab", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!);
  const signal = async (identityMatches: boolean) => page.evaluate(identityMatches => {
    const token = localStorage.getItem("nx_access")!; const p = JSON.parse(atob(token.split(".")[1]));
    const identity = identityMatches ? JSON.stringify([p.userId, p.tenantId, p.role, p.platformSessionId, p.authSessionVersion ?? 0, p.actorUserId, p.actorRole, p.supportAccessGrantId]) : "another-account";
    window.dispatchEvent(new CustomEvent("nexaflow:owned-call-activity", { detail: { identity, active: true } }));
  }, identityMatches);
  await signal(false); await page.clock.fastForward(540000);
  await expect(page.getByRole("alertdialog", { name: "Still working?", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Stay signed in", exact: true }).click();
  await signal(true);
  for (let i = 0; i < 22; i++) await page.clock.fastForward(30000);
  expect(state.logout).toBe(0);
  await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
  for (let i = 0; i < 22; i++) await page.clock.fastForward(30000);
  expect(state.logout).toBe(0);
  await signal(false);
  await page.clock.fastForward(600001); await expect(page).toHaveURL(/\/login$/); expect(state.logout).toBe(1);
});


test("manual warning signout stays signed out across sibling login and reload when cookie revocation is offline", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, true);
  await page.clock.fastForward(540000);
  const warning = page.getByRole("alertdialog", { name: "Still working?", exact: true }); await expect(warning).toBeVisible();
  state.unavailableLogout = true;
  // The simulated server cookie is still live. Any anonymous bootstrap would
  // succeed unless the explicit captured-session signout block reaches login.
  expect(state.expired).toBe(false);
  await warning.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect.poll(() => state.logout).toBe(1);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("nx_access"))).toBeNull();
  if (new URL(page.url()).origin !== "https://login.nexadly.com") await page.goto("https://login.nexadly.com/login");
  await expect(page).toHaveURL("https://login.nexadly.com/login");
  expect(await page.evaluate(() => document.cookie)).toContain("nx_idle_sign_out_idle-platform-a=1");
  await page.reload();
  const renewals = state.accessRenewals;
  // Reopening the original protected portal forces its anonymous cookie lookup.
  // The mock deliberately returns still-live A; the captured block must stop it.
  await page.goto("https://whatsapp.nexadly.com/services");
  await expect.poll(() => state.accessRenewals).toBeGreaterThan(renewals);
  await expect(page).toHaveURL("https://login.nexadly.com/login");
  expect(await page.evaluate(() => localStorage.getItem("nx_access"))).toBeNull();
  await expect(page.getByRole("heading", { name: "Services", exact: true })).toHaveCount(0);
});
