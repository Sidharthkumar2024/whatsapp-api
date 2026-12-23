import { expect, test, type Page } from "@playwright/test";

async function teamFixture(page: Page, baseURL: string, theme: "light" | "dark", failFirstRead = false) {
  const origin = new URL(baseURL).origin;
  let reads = 0;
  const writes: string[] = [];
  await page.addInitScript(value => {
    localStorage.setItem("nx_access", "partner-team-ui-fixture");
    localStorage.setItem("nx-theme", value);
  }, theme);
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") {
      writes.push(url.pathname);
      return route.fulfill({ status: 405, headers, json: { success: false, error: { message: "Read-only UI fixture." } } });
    }
    let data: unknown = null;
    if (url.pathname === "/api/v1/auth/me") data = { user: {
      id: "owner", tenantId: "partner", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER",
      name: "Partner Owner", email: "owner@example.test",
    } };
    if (url.pathname === "/api/v1/partner/team") {
      reads += 1;
      if (failFirstRead && reads === 1) return route.fulfill({ status: 503, headers, json: {
        success: false, error: { message: "Team temporarily unavailable." },
      } });
      data = [{ id: "owner", name: "Partner Owner", email: "owner@example.test", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", status: "ACTIVE", lastLoginAt: null, createdAt: "2026-12-01T00:00:00Z" }];
    }
    return route.fulfill({ status: 200, headers, json: { success: true, data } });
  });
  await page.setViewportSize({ width: 390, height: 740 });
  return { writes };
}

for (const theme of ["light", "dark"] as const) {
  test(`partner team invite contains keyboard focus and returns it after Escape in ${theme}`, async ({ page, baseURL }) => {
    const { writes } = await teamFixture(page, baseURL!, theme);
    await page.goto("/partner/team-members");
    const opener = page.getByRole("button", { name: "Add team member", exact: true });
    await expect(opener).toBeEnabled();
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Add a team member", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("textbox", { name: "Full name", exact: true })).toBeFocused();
    const close = dialog.getByRole("button", { name: "Close invite dialog", exact: true });
    const create = dialog.getByRole("button", { name: "Create member", exact: true });
    await create.focus();
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(create).toBeFocused();
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    expect(writes).toHaveLength(0);
  });

  test(`partner team read failure offers retry without presenting an empty roster in ${theme}`, async ({ page, baseURL }) => {
    const { writes } = await teamFixture(page, baseURL!, theme, true);
    await page.goto("/partner/team-members");
    await expect(page.getByRole("alert").filter({ hasText: "Team temporarily unavailable." })).toBeVisible();
    const opener = page.getByRole("button", { name: "Add team member", exact: true });
    await expect(opener).toBeDisabled();
    await expect(page.getByText("No members match this view", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Retry loading team members", exact: true }).click();
    await expect(page.getByRole("row").filter({ hasText: "owner@example.test" })).toBeVisible();
    await expect(opener).toBeEnabled();
    await expect(page.getByRole("alert").filter({ hasText: "Team temporarily unavailable." })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(writes).toHaveLength(0);
  });
}

async function switchingTeamFixture(page: Page, baseURL: string, hold: "read" | "invite", oldReadFails = false) {
  const origin = new URL(baseURL).origin;
  let actor = "earlier-owner", version = 1;
  let releaseOld: () => void = () => {};
  const held = new Promise<void>(resolve => { releaseOld = resolve; });
  const state = { reads: {} as Record<string, number>, writes: [] as Array<{ name: string; email: string; partnerRole: string }>, oldCompleted: false, arrived: false };
  const token = () => `fixture.${Buffer.from(JSON.stringify({ userId: actor, tenantId: actor + "-workspace", role: "WHITE_LABEL_ADMIN", authSessionVersion: version, exp: Math.floor(Date.now() / 1000) + 900 })).toString("base64url")}.signature`;
  await page.addInitScript(value => localStorage.setItem("nx_access", value), token());
  const member = (id: string) => ({ id, name: id === "earlier-owner" ? "Earlier owner" : "Current owner", email: id === "earlier-owner" ? "earlier@example.test" : "current@example.test", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", status: "ACTIVE", lastLoginAt: null, createdAt: "2026-12-01T00:00:00Z" });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } }).catch(() => undefined);
    if (url.pathname === "/api/v1/auth/me") return ok({ user: { ...member(actor), tenantId: actor + "-workspace" } });
    if (url.pathname === "/api/v1/partner/team" && request.method() === "GET") {
      const captured = actor;
      state.reads[captured] = (state.reads[captured] ?? 0) + 1;
      if (hold === "read" && captured === "earlier-owner") {
        state.arrived = true;
        await held;
        if (oldReadFails) await route.fulfill({ status: 503, headers, json: { success: false, error: { message: "Earlier roster failed." } } }).catch(() => undefined);
        else await ok([member(captured)]);
        state.oldCompleted = true;
        return;
      }
      return ok([member(captured)]);
    }
    if (url.pathname === "/api/v1/partner/team" && request.method() === "POST") {
      const body = request.postDataJSON();
      state.writes.push({ name: body.name, email: body.email, partnerRole: body.partnerRole });
      state.arrived = true;
      await held;
      await ok({ id: "synthetic-invite" });
      state.oldCompleted = true;
      return;
    }
    return ok(null);
  });
  return {
    state,
    release: releaseOld,
    switchActor: async () => {
      actor = "current-owner";
      version += 1;
      await page.evaluate(value => { localStorage.setItem("nx_access", value); window.dispatchEvent(new Event("nexaflow:auth-token-changed")); }, token());
    },
  };
}

for (const oldReadFails of [false, true]) {
  test(`a late previous partner roster ${oldReadFails ? "failure" : "success"} cannot replace the current account`, async ({ page, baseURL }) => {
    const f = await switchingTeamFixture(page, baseURL!, "read", oldReadFails);
    await page.goto("/partner/team-members");
    await expect.poll(() => f.state.arrived).toBe(true);
    await f.switchActor();
    const currentRow = page.getByRole("row").filter({ hasText: "current@example.test" });
    await expect(currentRow).toBeVisible();
    f.release();
    await expect.poll(() => f.state.oldCompleted).toBe(true);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(currentRow).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: "earlier@example.test" })).toHaveCount(0);
    await expect(page.getByText("Earlier roster failed.", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add team member", exact: true })).toBeEnabled();
    expect(f.state.reads).toEqual({ "earlier-owner": 1, "current-owner": 1 });
    expect(f.state.writes).toEqual([]);
  });
}

test("a pending team invite locks its draft and cannot refresh or restore it under another account", async ({ page, baseURL }) => {
  const f = await switchingTeamFixture(page, baseURL!, "invite");
  await page.goto("/partner/team-members");
  const opener = page.getByRole("button", { name: "Add team member", exact: true });
  await expect(opener).toBeEnabled();
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Add a team member", exact: true });
  await dialog.getByRole("textbox", { name: "Full name", exact: true }).fill("Synthetic member");
  await dialog.getByRole("textbox", { name: "Email address", exact: true }).fill("member@example.test");
  await dialog.getByLabel("Temporary password", { exact: true }).fill("not-a-real-password");
  await dialog.getByRole("button", { name: "Create member", exact: true }).click();
  await expect.poll(() => f.state.arrived).toBe(true);
  await expect(dialog.getByRole("textbox", { name: "Full name", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Creating…", exact: true })).toBeDisabled();
  await page.keyboard.press("Enter");
  expect(f.state.writes).toEqual([{ name: "Synthetic member", email: "member@example.test", partnerRole: "STAFF" }]);
  const close = dialog.getByRole("button", { name: "Close invite dialog", exact: true });
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
  await close.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await f.switchActor();
  await expect(page.getByRole("row").filter({ hasText: "current@example.test" })).toBeVisible();
  await expect(dialog).toBeHidden();
  f.release();
  await expect.poll(() => f.state.oldCompleted).toBe(true);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(page.getByText(/Member created\. Share the temporary password/)).toHaveCount(0);
  expect(f.state.reads).toEqual({ "earlier-owner": 1, "current-owner": 1 });
  await opener.click();
  await expect(dialog.getByRole("textbox", { name: "Full name", exact: true })).toHaveValue("");
  await expect(dialog.getByRole("textbox", { name: "Email address", exact: true })).toHaveValue("");
  await expect(dialog.getByLabel("Temporary password", { exact: true })).toHaveValue("");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(f.state.writes).toHaveLength(1);
});
