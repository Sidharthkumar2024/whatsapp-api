import { expect, test, type Page } from "@playwright/test";

const fixtureAccess = (userId: string, seconds = 900) => `h.${Buffer.from(JSON.stringify({ userId, tenantId: "workspace", role: "BUSINESS_ADMIN", authSessionVersion: 1, exp: Math.floor(Date.now() / 1000) + seconds })).toString("base64url")}.fixture-signature`;
const accessA = fixtureAccess("a");
const accessB = fixtureAccess("b");
const draftKey = "nx_autosave:services-form:workspace:a";
type Mode = "normal" | "rate" | "server" | "network" | "401" | "403" | "delayed";
async function fixture(page: Page, baseURL: string, mode: Mode, theme: "light" | "dark" = "light") {
  const origin = new URL(baseURL).origin;
  const state = { meReads: 0, oldStarted: false, oldFinished: false, role: "BUSINESS_ADMIN", releaseOld: () => undefined as void,
    available: !["rate", "server", "network"].includes(mode), delayReplacementAuth: false, replacementAuthStarted: false, releaseReplacementAuth: () => undefined as void };
  const oldGate = new Promise<void>(resolve => { state.releaseOld = resolve; });
  const replacementGate = new Promise<void>(resolve => { state.releaseReplacementAuth = resolve; });
  await page.addInitScript(({ theme, draftKey, accessA }) => {
    localStorage.setItem("nx_access", accessA); localStorage.setItem("nx_refresh", "refresh-a"); localStorage.setItem("nx-theme", theme);
    localStorage.setItem(draftKey, JSON.stringify({ v: { name: "Keep my unsent service", description: "Saved before the session check failed", durationMinutes: 45, priceInPaisa: 75000 }, savedAt: Date.now() }));
  }, { theme, draftKey, accessA });
  await page.routeWebSocket(url => url.pathname.startsWith("/realtime"), socket => socket.close());
  await page.route("**/*", async route => {
    const request = route.request(); const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Expose-Headers": "Retry-After" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") {
      state.meReads += 1;
      const first = state.meReads === 1;
      const b = request.headers().authorization === `Bearer ${accessB}`;
      if (b) { state.replacementAuthStarted = true; if (state.delayReplacementAuth) await replacementGate; }
      if (first && mode === "delayed") { state.oldStarted = true; await oldGate; state.oldFinished = true; }
      else if (!state.available && mode === "rate") return route.fulfill({ status: 429, headers: { ...headers, "Retry-After": "2" }, body: "Too many requests" });
      else if (!state.available && mode === "server") return route.fulfill({ status: 503, headers, body: "Server is temporarily unavailable" });
      else if (!state.available && mode === "network") return route.abort("failed");
      else if (mode === "401" || mode === "403") return route.fulfill({ status: Number(mode), headers, json: { success: false, error: { code: mode === "401" ? "TOKEN_REVOKED" : "FORBIDDEN", message: "Session is not authorized." } } });
      return ok({ user: { id: b ? "b" : "a", tenantId: "workspace", role: state.role, name: b ? "Account B" : "Account A", email: b ? "b@example.test" : "a@example.test" }, access: null, products: {}, features: {} });
    }
    if (url.pathname === "/api/v1/services") return ok([]);
    if (url.pathname === "/api/v1/notifications/unread-count" || url.pathname === "/api/v1/conversations/unread-count") return ok({ count: 0 });
    if (url.pathname === "/api/v1/whatsapp/numbers") return ok([]);
    if (url.pathname === "/api/v1/whatsapp/numbers/capacity") return ok({ used: 0, limit: 1 });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { code: "NOT_FOUND", message: "Outside the session-recovery fixture." } } });
  });
  return state;
}

for (const theme of ["light", "dark"] as const) {
  test(`429 retains sign-in and saved drafts, locks access, and waits for explicit retry in ${theme}`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!, "rate", theme);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.install(); await page.goto("/services");
    const recovery = page.getByRole("alertdialog", { name: "Session check unavailable", exact: true });
    await expect(recovery).toBeVisible(); await expect(page).toHaveURL(/\/services$/);
    await expect(page.getByRole("heading", { name: "Services", exact: true })).toHaveCount(0);
    const retry = recovery.getByRole("button", { name: "Retry session check", exact: true }); await expect(retry).toBeDisabled();
    expect(await page.evaluate(() => localStorage.getItem("nx_access"))).toBe(accessA);
    expect(await page.evaluate(key => localStorage.getItem(key), draftKey)).toContain("Keep my unsent service");
    const readsBeforeRetry = state.meReads;
    await page.clock.fastForward(2500); await expect(retry).toBeEnabled(); expect(state.meReads).toBe(readsBeforeRetry);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const contrast = await recovery.evaluate(element => {
      const ctx = document.createElement("canvas").getContext("2d")!;
      const rgba = (color: string) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = (rgb: number[]) => { const [r, g, b] = rgb.map(v => { const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
      const [a, b] = [lum(rgba(getComputedStyle(element).color)), lum(rgba(getComputedStyle(element).backgroundColor))].sort((a, b) => a - b);
      return (b + .05) / (a + .05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
    state.available = true; await retry.click(); await expect(recovery).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Services", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "+ New service", exact: true }).click();
    await expect(page.getByPlaceholder("Haircut + Beard Trim", { exact: true })).toHaveValue("Keep my unsent service");
    expect(state.meReads).toBe(readsBeforeRetry + 1); expect(await page.evaluate(() => localStorage.getItem("nx_refresh"))).toBe("refresh-a");
  });
}

for (const mode of ["network", "server"] as const) {
  test(`${mode} failure keeps credentials and recovers only after a deliberate retry`, async ({ page, baseURL }) => {
    const state = await fixture(page, baseURL!, mode); await page.goto("/services");
    const recovery = page.getByRole("alertdialog", { name: "Session check unavailable", exact: true });
    await expect(recovery).toBeVisible(); const readsBeforeRetry = state.meReads;
    expect(await page.evaluate(() => localStorage.getItem("nx_access"))).toBe(accessA);
    state.available = true; await recovery.getByRole("button", { name: "Retry session check", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Services", exact: true })).toBeVisible(); expect(state.meReads).toBe(readsBeforeRetry + 1);
  });
}

for (const mode of ["401", "403"] as const) {
  test(`confirmed${mode} still clears credentials and returns to sign-in`, async ({ page, baseURL }) => {
    await fixture(page, baseURL!, mode); await page.goto("/services"); await expect(page).toHaveURL(/\/login$/);
    expect(await page.evaluate(() => localStorage.getItem("nx_access"))).toBeNull(); expect(await page.evaluate(() => localStorage.getItem("nx_refresh"))).toBeNull();
    await expect(page.getByRole("alertdialog", { name: "Session check unavailable", exact: true })).toHaveCount(0);
  });
}

test("a delayed accountA session response cannot overwrite replacement accountB", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "delayed"); await page.goto("/services"); await expect.poll(() => state.oldStarted).toBe(true);
  await page.evaluate(({ accessA, accessB }) => { localStorage.setItem("nx_access", accessB); localStorage.setItem("nx_refresh", "refresh-b"); window.dispatchEvent(new StorageEvent("storage", { key: "nx_access", oldValue: accessA, newValue: accessB })); }, { accessA, accessB });
  await expect(page.getByRole("heading", { name: "Services", exact: true })).toBeVisible();
  state.releaseOld(); await expect.poll(() => state.oldFinished).toBe(true);
  await page.getByRole("button", { name: "Open profile menu", exact: true }).click();
  await expect(page.getByLabel("Profile menu", { exact: true }).getByText("Account B", { exact: true })).toBeVisible();
  await expect(page.getByText("Account A", { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("nx_access"))).toBe(accessB);
});

test("same-principal token rotation keeps an unsent form, while verified account replacement discards it", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "normal"); await page.goto("/services");
  await page.getByRole("button", { name: "+ New service", exact: true }).click();
  const field = page.getByPlaceholder("Haircut + Beard Trim", { exact: true });
  await field.fill("Account A private unsent service");
  await page.evaluate(token => {
    localStorage.setItem("nx_access", token); window.dispatchEvent(new Event("nexaflow:auth-token-changed"));
  }, fixtureAccess("a", 1200));
  await expect(field).toHaveValue("Account A private unsent service");
  await expect(page.getByRole("button", { name: "Save service", exact: true })).toBeVisible();
  const readsBeforeRotation = state.meReads;
  expect(readsBeforeRotation).toBeGreaterThanOrEqual(1);
  state.delayReplacementAuth = true;
  await page.evaluate(accessB => {
    localStorage.setItem("nx_access", accessB); localStorage.setItem("nx_refresh", "refresh-b");
    window.dispatchEvent(new Event("nexaflow:auth-token-changed"));
  }, accessB);
  await expect.poll(() => state.replacementAuthStarted).toBe(true);
  await expect(page.getByRole("heading", { name: "Services", exact: true })).toHaveCount(0);
  await expect(field).toHaveCount(0);
  state.releaseReplacementAuth();
  await expect(page.getByRole("heading", { name: "Services", exact: true })).toBeVisible();
  await expect(field).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save service", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Open profile menu", exact: true }).click();
  await expect(page.getByLabel("Profile menu", { exact: true }).getByText("Account B", { exact: true })).toBeVisible();
});

test("logout during recovery removes the old dialog and its retry action", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "rate"); await page.goto("/services");
  await expect(page.getByRole("alertdialog", { name: "Session check unavailable", exact: true })).toBeVisible();
  const readsBeforeLogout = state.meReads;
  await page.evaluate(accessA => { localStorage.removeItem("nx_access"); localStorage.removeItem("nx_refresh"); window.dispatchEvent(new StorageEvent("storage", { key: "nx_access", oldValue: accessA, newValue: null })); }, accessA);
  await expect(page).toHaveURL(/\/login$/); await expect(page.getByRole("alertdialog", { name: "Session check unavailable", exact: true })).toHaveCount(0);
  expect(state.meReads).toBe(readsBeforeLogout); expect(await page.evaluate(() => localStorage.getItem("nx_access"))).toBeNull();
});

test("retry rechecks the current role instead of retaining owner access", async ({ page, baseURL }) => {
  const state = await fixture(page, baseURL!, "server"); await page.goto("/services");
  const recovery = page.getByRole("alertdialog", { name: "Session check unavailable", exact: true }); await expect(recovery).toBeVisible();
  state.role = "AGENT"; state.available = true; await recovery.getByRole("button", { name: "Retry session check", exact: true }).click();
  await expect(page).toHaveURL(/\/agent\/home$/); await expect(page.getByRole("heading", { name: "Services", exact: true })).toHaveCount(0);
});

for (const status of [401, 403]) {
  test(`a confirmed platform${status} does not restart cookie access while sign-in navigation is pending`, async ({ page, baseURL }) => {
    const origin = "https://whatsapp.nexadly.com";
    const token = `h.${Buffer.from(JSON.stringify({ userId: "a", tenantId: "workspace", role: "BUSINESS_ADMIN", platformSessionId: "platform-a", exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.s`;
    let meReads = 0; let renewals = 0; let signInRequests = 0; let release!: () => void;
    const observedAccess: Array<string | null> = [];
    const navigation = new Promise<void>(resolve => { release = resolve; });
    await page.exposeFunction("observeAuthAccess", (value: string | null) => { observedAccess.push(value); });
    await page.addInitScript(({ token, origin }) => {
      if (location.origin !== origin) return;
      localStorage.setItem("nx_access", token);
      window.addEventListener("nexaflow:auth-token-changed", () => {
        void (window as Window & { observeAuthAccess(value: string | null): Promise<void> }).observeAuthAccess(localStorage.getItem("nx_access"));
      });
    }, { token, origin });
    await page.routeWebSocket(url => url.pathname.startsWith("/realtime"), socket => socket.close());
    await page.route("**/*", async route => {
      const url = new URL(route.request().url());
      const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Credentials": "true" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
      if (url.origin === "https://login.nexadly.com") {
        signInRequests += 1; await navigation; return route.fulfill({ contentType: "text/html", body: "<h1>Sign in</h1>" });
      }
      if (url.pathname === "/api/v1/auth/me") { meReads += 1; return route.fulfill({ status, headers, json: { success: false, error: { code: "TOKEN_REVOKED" } } }); }
      if (url.pathname === "/api/v1/auth/platform-session/access") { renewals += 1; return route.fulfill({ headers, json: { success: true, data: { accessToken: token } } }); }
      if (url.pathname.startsWith("/api/v1/")) return route.fulfill({ status: 404, headers, json: { success: false } });
      if (url.origin !== origin) return route.abort();
      return route.fulfill({ response: await route.fetch({ url: new URL(url.pathname + url.search, baseURL!).href }) });
    });
    await page.goto(`${origin}/services`);
    await expect.poll(() => signInRequests).toBe(1);
    // The cross-origin document request is intentionally held before commit.
    // Calling the browser clock/evaluate here waits on that pending document;
    // observe the cleared session through its pre-navigation event instead.
    await new Promise(resolve => setTimeout(resolve, 2500));
    expect(meReads).toBeLessThanOrEqual(4); // Includes the independent global Calling discovery check.
    expect(signInRequests).toBe(1); expect(renewals).toBe(1); expect(observedAccess.at(-1)).toBeNull();
    release(); await expect(page).toHaveURL("https://login.nexadly.com/login");
  });
}
