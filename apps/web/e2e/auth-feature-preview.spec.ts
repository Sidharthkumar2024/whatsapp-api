import { expect, test, type Locator, type Page } from "@playwright/test";

async function fixture(page: Page, baseURL: string, partner = false, accent = "#8ea9ff") {
  const origin = new URL(baseURL).origin;
  const writes: string[] = [];
  await page.route("**/api/v1/**", route => {
    const request = route.request(), url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET") writes.push(url.pathname);
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/public/portal-status") return ok(partner ? { found: true, asleep: false, signupsOpen: true, brand: {
      name: "Bloom Studio", primaryColor: accent, logoUrl: `${origin}/brand/bloom-test.svg`, logoDarkUrl: `${origin}/brand/bloom-test.svg`,
      privacyUrl: null, termsUrl: null, supportEmail: null, supportPhone: null, supportWhatsapp: null, loginTitle: "Bloom members", loginSubtitle: null,
    } } : { found: false });
    if (url.pathname.startsWith("/api/v1/public/cms/PAGE/")) return partner ? ok({ title: "Your published headline", excerpt: "Your company introduction remains here.", body: "Your published footer remains here.", publishedAt: "2026-12-01T00:00:00.000Z" })
      : route.fulfill({ status: 404, headers, json: { success: false } });
    if (url.pathname === "/api/v1/auth/google/enabled") return ok({ enabled: false });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Outside this fixture." } } });
  });
  await page.route("**/brand/bloom-test.svg", route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="40"><text x="5" y="26" fill="white">Bloom Studio</text></svg>' }));
  return writes;
}

const preview = (page: Page) => page.getByRole("region", { name: "Product feature preview", exact: true });
const art = (page: Page) => preview(page).getByTestId("auth-pixel-art");

/** Read the rendered canvas, not CSS motion metadata or a screenshot. */
async function canvasFrame(canvas: Locator) {
  return canvas.evaluate((element: HTMLCanvasElement) => {
    const { width, height } = element;
    const bytes = element.getContext("2d")!.getImageData(0, 0, width, height).data;
    let hash = 2166136261;
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
    const alpha: number[] = [];
    let whiteCells = 0;
    let gridGapInk = 0;
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
      const at = (Math.min(height - 1, Math.floor((y + .5) * height / 24)) * width + Math.min(width - 1, Math.floor((x + .5) * width / 24))) * 4;
      alpha.push(bytes[at + 3]);
      if (bytes[at + 3] > 20 && Math.min(bytes[at], bytes[at + 1], bytes[at + 2]) > 230) whiteCells += 1;
    }
    // On this desktop size a full bitmap pixel fits in each fixed-grid gap.
    // A fade at fixed grid positions cannot put ink there; moving tiles can.
    if (width / 24 * .09 >= 1 && height / 24 * .09 >= 1) for (let line = 1; line < 24; line++) {
      const x = Math.floor(line * width / 24), y = Math.floor(line * height / 24);
      for (let at = 0; at < height; at++) if (bytes[(at * width + x) * 4 + 3] > 20) gridGapInk += 1;
      for (let at = 0; at < width; at++) if (bytes[(y * width + at) * 4 + 3] > 20) gridGapInk += 1;
    }
    return { width, height, hash: (hash >>> 0).toString(16), alpha, whiteCells, gridGapInk };
  });
}

async function frozenClock(page: Page) {
  const start = new Date("2026-12-04T12:00:00.000Z");
  await page.clock.install({ time: start });
  // Freeze before navigation so RAF has a reproducible initial phase.
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
}

test("focused illustration stays in place until the operator explicitly resumes", async ({ page, baseURL }) => {
  await fixture(page, baseURL!); await page.setViewportSize({ width: 1440, height: 1000 }); await page.clock.install();
  await page.goto("/login"); const panel = preview(page);
  const scene = panel.getByRole("tabpanel");
  await scene.focus(); await expect(panel).toHaveAttribute("data-running", "false");
  await page.clock.fastForward(20000);
  await expect(scene).toBeFocused();
  await expect(panel.getByRole("tab", { name: "Inbox", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByLabel("Password", { exact: true }).focus(); await page.clock.fastForward(6500);
  await expect(panel).toHaveAttribute("data-running", "false");
  await panel.getByRole("button", { name: "Resume preview", exact: true }).click(); await page.clock.fastForward(6500);
  await expect(panel.getByRole("tab", { name: "Automation", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("login illustration rotates and pauses without changing a typed password", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!); await page.setViewportSize({ width: 1440, height: 1000 }); await page.clock.install();
  await page.goto("/login"); const panel = preview(page);
  await expect(panel).toHaveAttribute("data-running", "true");
  expect(await panel.evaluate(element => element.getAnimations({ subtree: true }).filter(animation => animation.playState === "running").length)).toBeGreaterThanOrEqual(3);
  if (process.env.NEXAFLOW_ACCEPTANCE_SCREENSHOTS === "1") {
    await panel.getByRole("tab", { name: "Inbox", exact: true }).click();
    await expect(panel).toHaveAttribute("data-running", "false");
    await expect(panel.getByRole("tabpanel")).toHaveCSS("opacity", "1");
    await expect(panel.getByTestId("auth-pixel-art")).toHaveAttribute("data-scene", "Inbox");
    await page.screenshot({ path: test.info().outputPath("nexa-login-pixel-desktop.png"), fullPage: true });
    await panel.getByRole("button", { name: "Resume preview", exact: true }).click();
  }
  await page.getByLabel("Password", { exact: true }).fill("Typed password stays here");
  await page.clock.fastForward(6500);
  await expect(panel.getByRole("tab", { name: "Automation", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("Typed password stays here");
  await panel.getByRole("button", { name: "Pause preview", exact: true }).click();
  await expect(panel).toHaveAttribute("data-running", "false"); await page.clock.fastForward(20000);
  expect(await panel.evaluate(element => element.getAnimations({ subtree: true }).some(animation => animation.playState === "running"))).toBe(false);
  await expect(panel.getByRole("tab", { name: "Automation", exact: true })).toHaveAttribute("aria-selected", "true");
  await panel.getByRole("button", { name: "Resume preview", exact: true }).click(); await page.clock.fastForward(6500);
  await expect(panel.getByRole("tab", { name: "Ad preparation", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("Typed password stays here"); expect(writes).toEqual([]);
});

test("reduced-motion signup keeps typed fields while scenes remain keyboard operable", async ({ page, baseURL }) => {
  await fixture(page, baseURL!); await page.emulateMedia({ reducedMotion: "reduce" }); await page.setViewportSize({ width: 1440, height: 1000 }); await page.clock.install();
  await page.goto("/signup"); const panel = preview(page);
  if (process.env.NEXAFLOW_ACCEPTANCE_SCREENSHOTS === "1") {
    await panel.getByRole("tab", { name: "Inbox", exact: true }).click();
    await expect(panel.getByRole("tabpanel")).toHaveCSS("opacity", "1");
    await expect(panel.getByTestId("auth-pixel-art")).toHaveAttribute("data-scene", "Inbox");
    await page.screenshot({ path: test.info().outputPath("nexa-signup-pixel-desktop.png"), fullPage: true });
  }
  await page.getByLabel("Your name", { exact: true }).fill("Mira Customer"); await page.getByLabel("Password", { exact: true }).fill("Unsubmitted password");
  await expect(panel).toHaveAttribute("data-running", "false"); await expect(panel.getByRole("button", { name: "Reduced motion enabled" })).toBeDisabled();
  await panel.getByRole("tab", { name: "Inbox", exact: true }).focus(); await page.keyboard.press("ArrowRight");
  const automation = panel.getByRole("tab", { name: "Automation", exact: true }); await expect(automation).toBeFocused();
  await expect(automation).toHaveAttribute("aria-selected", "true"); await page.clock.fastForward(20000);
  await expect(automation).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(panel.getByRole("tab", { name: "Ad preparation", exact: true })).toBeFocused();
  await expect(panel.getByTestId("auth-pixel-art")).toHaveAttribute("data-scene", "Ad preparation");
  await page.keyboard.press("Home");
  await expect(panel.getByRole("tab", { name: "Inbox", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(panel.getByRole("tab", { name: "Ad preparation", exact: true })).toHaveAttribute("aria-selected", "true");
  expect(await panel.evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
  await expect(page.getByLabel("Your name", { exact: true })).toHaveValue("Mira Customer"); await expect(page.getByLabel("Password", { exact: true })).toHaveValue("Unsubmitted password");
  await page.setViewportSize({ width: 390, height: 844 }); await expect(page.locator('section[aria-label="Product feature preview"]')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await expect(page.getByLabel("Your name", { exact: true })).toHaveValue("Mira Customer");
});

test("published partner branding and CMS copy remain unchanged during manual feature changes", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, true); await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto("/login"); const panel = preview(page);
  await expect(page.getByRole("heading", { name: "Your published headline", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Bloom Studio", exact: true }).first()).toBeVisible();
  await panel.getByRole("tab", { name: "Ad preparation", exact: true }).click();
  await expect(panel.getByRole("tabpanel")).toContainText("review your setup before launch");
  await expect(page.getByRole("heading", { name: "Your published headline", exact: true })).toBeVisible();
  await expect(page.getByText("Your company introduction remains here.", { exact: true })).toBeVisible();
  await expect(page.getByText("Your published footer remains here.", { exact: true })).toBeVisible();
  expect(await panel.evaluate(element => getComputedStyle(element).getPropertyValue("--auth-preview-accent").trim())).toBe("#8ea9ff");
  await page.setViewportSize({ width: 390, height: 844 }); await expect(page.getByRole("heading", { name: "Log in", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("hidden-tab state stops automatic scenes and resumes only the previously running preview", async ({ page, baseURL }) => {
  await fixture(page, baseURL!); await page.setViewportSize({ width: 1440, height: 1000 }); await page.clock.install(); await page.goto("/login"); const panel = preview(page);
  await expect(panel).toHaveAttribute("data-running", "true");
  await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect(panel).toHaveAttribute("data-running", "false"); await page.clock.fastForward(20000);
  await expect(panel.getByRole("tab", { name: "Inbox", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect(panel).toHaveAttribute("data-running", "true"); await page.clock.fastForward(6500);
  await expect(panel.getByRole("tab", { name: "Automation", exact: true })).toHaveAttribute("aria-selected", "true");
  await panel.getByRole("button", { name: "Pause preview", exact: true }).click();
  for (const state of ["hidden", "visible"]) await page.evaluate(value => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value }); document.dispatchEvent(new Event("visibilitychange")); }, state);
  await expect(panel).toHaveAttribute("data-running", "false"); await page.clock.fastForward(6500);
  await expect(panel.getByRole("tab", { name: "Automation", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("original white canvas scenes and centered copy sit on the dark panel above a moving icon strip", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 1000 }); await frozenClock(page); await page.goto("/login");
  const panel = preview(page), art = panel.getByTestId("auth-pixel-art");
  const strip = panel.locator('div[aria-hidden="true"]').filter({ hasText: "Shared inbox" }).locator(":scope > div");
  await expect(panel).toHaveAttribute("data-running", "true");
  await expect(art).toBeVisible(); await expect(art).toHaveAttribute("data-scene", "Inbox");
  await expect(art).toHaveAttribute("aria-hidden", "true");
  expect(await art.evaluate(element => ({ tag: element.tagName, tabIndex: (element as HTMLCanvasElement).tabIndex }))).toEqual({ tag: "CANVAS", tabIndex: -1 });
  await expect(panel.getByRole("heading", { name: "One inbox. Clear ownership.", exact: true })).toHaveCSS("text-align", "center");
  await expect(panel.getByText("Keep customer conversations, assignments and follow-ups together.", { exact: true })).toHaveCSS("text-align", "center");
  const background = await art.evaluate(element => getComputedStyle(element.closest("aside")!).backgroundColor.match(/[\d.]+/g)!.slice(0, 3).map(Number));
  expect(Math.max(...background)).toBeLessThan(25);
  expect((await canvasFrame(art)).whiteCells).toBeGreaterThan(0);
  await expect(strip).toBeVisible(); expect(await strip.locator("svg").count()).toBeGreaterThan(0);
  expect(await strip.evaluate(element => element.getAnimations().some(animation => animation.playState === "running"))).toBe(true);
  const inboxShape = await canvasFrame(art);
  await panel.getByRole("tab", { name: "Automation", exact: true }).click();
  await expect(panel).toHaveAttribute("data-running", "false");
  await expect(art).toHaveAttribute("data-scene", "Automation");
  const automationShape = await canvasFrame(art);
  expect(automationShape.hash).not.toBe(inboxShape.hash);
  await panel.getByRole("tab", { name: "Ad preparation", exact: true }).click();
  await expect(art).toHaveAttribute("data-scene", "Ad preparation");
  const adShape = await canvasFrame(art);
  expect(adShape.hash).not.toBe(inboxShape.hash); expect(adShape.hash).not.toBe(automationShape.hash);
  expect(await strip.evaluate(element => element.getAnimations().every(animation => animation.playState === "paused"))).toBe(true);
  expect(writes).toEqual([]);
});

test("canvas pixels move while running, freeze on pause and resume without consuming paused time", async ({ page, baseURL }) => {
  await fixture(page, baseURL!); await page.setViewportSize({ width: 1440, height: 1000 }); await frozenClock(page);
  await page.goto("/login"); await expect(art(page)).toHaveAttribute("data-motion", "running");
  const start = await canvasFrame(art(page)); await page.clock.runFor(800);
  expect((await canvasFrame(art(page))).hash).not.toBe(start.hash);
  await page.clock.runFor(64); const uninterrupted = await canvasFrame(art(page));
  // A fresh mount at the same active-frame phase provides a continuation
  // reference without relying on an internal elapsed-time test API.
  await page.reload(); await expect(art(page)).toHaveAttribute("data-motion", "running"); await page.clock.runFor(800);
  await preview(page).getByRole("button", { name: "Pause preview", exact: true }).click();
  await expect(art(page)).toHaveAttribute("data-motion", "paused"); const paused = await canvasFrame(art(page));
  await page.clock.fastForward(20000); expect((await canvasFrame(art(page))).hash).toBe(paused.hash);
  await preview(page).getByRole("button", { name: "Resume preview", exact: true }).click(); await page.clock.runFor(64);
  const resumed = await canvasFrame(art(page));
  expect(resumed.hash).not.toBe(paused.hash);
  expect([resumed.width, resumed.height]).toEqual([uninterrupted.width, uninterrupted.height]);
  const differences = resumed.alpha.map((value, index) => Math.abs(value - uninterrupted.alpha[index]));
  expect(Math.max(...differences), "resumed active phase matches uninterrupted rendering, not twenty seconds of catch-up").toBeLessThanOrEqual(2);
  expect(differences.reduce((sum, value) => sum + value, 0) / differences.length).toBeLessThan(.2);
  await expect(preview(page).getByRole("tab", { name: "Inbox", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("six-second scene change morphs the existing canvas and transitions only the accessible current copy", async ({ page, baseURL }) => {
  await fixture(page, baseURL!); await page.setViewportSize({ width: 1440, height: 1000 }); await frozenClock(page); await page.goto("/login");
  const panel = preview(page), canvas = art(page), element = await canvas.elementHandle();
  await expect(canvas).toHaveAttribute("data-motion", "running");
  const aligned = await canvasFrame(canvas); expect(aligned.width).toBeGreaterThanOrEqual(268); expect(aligned.gridGapInk).toBe(0);
  await page.clock.runFor(5900); const inbox = await canvasFrame(canvas);
  await expect(panel.getByRole("tab", { name: "Inbox", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.clock.runFor(100); await expect(canvas).toHaveAttribute("data-scene", "Automation");
  expect(await element!.evaluate(node => node === document.querySelector('[data-testid="auth-pixel-art"]'))).toBe(true);
  const outgoing = panel.locator('[aria-hidden="true"]').filter({ has: page.locator("h3", { hasText: "One inbox. Clear ownership." }) });
  await expect(outgoing).toHaveCount(1);
  await expect(panel.getByRole("heading", { name: "One inbox. Clear ownership.", exact: true })).toHaveCount(0);
  const title = panel.getByRole("heading", { name: "Build the next step.", exact: true });
  const timing = await title.locator("..").evaluate(node => node.getAnimations().map(animation => ({ duration: animation.effect!.getTiming().duration, delay: animation.effect!.getTiming().delay })));
  expect(timing).toContainEqual({ duration: 550, delay: 180 });
  await page.clock.runFor(160); const morphing = await canvasFrame(canvas); await page.clock.runFor(900); const flowed = await canvasFrame(canvas);
  expect(morphing.hash).not.toBe(inbox.hash); expect(flowed.hash).not.toBe(morphing.hash);
  expect(morphing.gridGapInk, "tiles cross fixed grid gaps, proving position morph rather than a fixed-grid fade").toBeGreaterThan(0);
  await panel.getByRole("tabpanel").focus(); await expect(panel).toHaveAttribute("data-running", "false");
  await expect(panel.locator('[aria-hidden="true"]').filter({ has: page.locator("h3") })).toHaveCount(0);
  await expect(title.locator("..")).toHaveCSS("opacity", "1");
  await panel.getByRole("tab", { name: "Ad preparation", exact: true }).click();
  await panel.getByRole("tab", { name: "Automation", exact: true }).click();
  expect((await canvasFrame(canvas)).gridGapInk, "manual paused selection snaps the new glyph to its canonical grid").toBe(0);
});

test("a live reduced-motion change freezes canvas pixels and preserves manual scenes and form fields", async ({ page, baseURL }) => {
  await fixture(page, baseURL!); await page.setViewportSize({ width: 1440, height: 1000 }); await frozenClock(page); await page.goto("/signup");
  await page.getByLabel("Your name", { exact: true }).fill("Local motion example"); await expect(art(page)).toHaveAttribute("data-motion", "running"); await page.clock.runFor(600);
  await page.emulateMedia({ reducedMotion: "reduce" }); await expect(art(page)).toHaveAttribute("data-motion", "reduced");
  const reduced = await canvasFrame(art(page)); await page.clock.fastForward(10000); expect((await canvasFrame(art(page))).hash).toBe(reduced.hash);
  expect(await preview(page).evaluate(element => element.getAnimations({ subtree: true }).length)).toBe(0);
  await page.emulateMedia({ reducedMotion: "no-preference" }); await expect(art(page)).toHaveAttribute("data-motion", "running"); await page.clock.runFor(500);
  expect((await canvasFrame(art(page))).hash).not.toBe(reduced.hash);
  await page.emulateMedia({ reducedMotion: "reduce" }); await expect(art(page)).toHaveAttribute("data-motion", "reduced");
  await preview(page).getByRole("tab", { name: "Automation", exact: true }).click(); await expect(art(page)).toHaveAttribute("data-scene", "Automation");
  expect((await canvasFrame(art(page))).hash).not.toBe(reduced.hash);
  await page.emulateMedia({ reducedMotion: "no-preference" }); await expect(art(page)).toHaveAttribute("data-motion", "paused");
  const manual = await canvasFrame(art(page)); await page.clock.runFor(500); expect((await canvasFrame(art(page))).hash).toBe(manual.hash);
  await expect(page.getByLabel("Your name", { exact: true })).toHaveValue("Local motion example");
});

test("offscreen and hidden-document canvas work stops without discarding its shown frame", async ({ page, baseURL }) => {
  await fixture(page, baseURL!); await page.setViewportSize({ width: 1440, height: 1000 }); await frozenClock(page); await page.goto("/login");
  await expect(art(page)).toHaveAttribute("data-motion", "running"); await page.clock.runFor(500);
  await art(page).evaluate((node: HTMLCanvasElement) => { node.style.transform = "translateY(2000px)"; });
  await expect(art(page)).toHaveAttribute("data-motion", "paused"); const offscreen = await canvasFrame(art(page));
  await page.clock.runFor(500); expect((await canvasFrame(art(page))).hash).toBe(offscreen.hash);
  await art(page).evaluate((node: HTMLCanvasElement) => { node.style.transform = ""; });
  await expect(art(page)).toHaveAttribute("data-motion", "running"); await page.clock.runFor(500); expect((await canvasFrame(art(page))).hash).not.toBe(offscreen.hash);
  await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect(art(page)).toHaveAttribute("data-motion", "paused"); const hidden = await canvasFrame(art(page));
  await page.clock.fastForward(15000); expect((await canvasFrame(art(page))).hash).toBe(hidden.hash);
  await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect(art(page)).toHaveAttribute("data-motion", "running");
});

if (process.env.NEXAFLOW_AUTH_MOTION_CLIP === "1") test("records a silent local auth motion example without credentials or provider actions", async ({ browser, baseURL }) => {
  test.setTimeout(20000);
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 1000 }, reducedMotion: "no-preference",
    recordVideo: { dir: test.info().outputPath("silent-auth-motion"), size: { width: 1440, height: 1000 } } });
  const page = await context.newPage(); const writes = await fixture(page, baseURL!); const video = page.video();
  try {
    await page.goto("/login"); const first = await canvasFrame(art(page));
    await expect.poll(async () => (await canvasFrame(art(page))).hash).not.toBe(first.hash);
    await expect(preview(page).getByRole("tab", { name: "Automation", exact: true })).toHaveAttribute("aria-selected", "true", { timeout: 10000 });
    await expect(preview(page).getByRole("heading", { name: "Build the next step.", exact: true }).locator("..")).toHaveCSS("opacity", "1");
    await preview(page).getByRole("button", { name: "Pause preview", exact: true }).click(); const frozen = await canvasFrame(art(page));
    await expect(preview(page)).toHaveAttribute("data-running", "false");
    expect((await canvasFrame(art(page))).hash).toBe(frozen.hash); expect(writes).toEqual([]);
  } finally { await context.close(); }
  const path = test.info().outputPath("nexa-auth-canvas-motion.webm"); await video!.saveAs(path); await video!.delete();
  await test.info().attach("Silent local Canvas preview", { path, contentType: "video/webm" });
});

test("pixel panel and form remain bounded on narrow and short desktop login and signup", async ({ page, baseURL }) => {
  const writes = await fixture(page, baseURL!); await page.emulateMedia({ reducedMotion: "reduce" });
  for (const viewport of [{ width: 1280, height: 720 }, { width: 1024, height: 640 }]) {
    await page.setViewportSize(viewport);
    for (const path of ["/login", "/signup"]) {
      await page.goto(path);
      const panel = preview(page), art = panel.getByTestId("auth-pixel-art");
      await expect(art).toBeVisible(); await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
      await expect(panel.getByRole("heading", { name: "One inbox. Clear ownership.", exact: true })).toBeVisible();
      const bounds = await panel.evaluate(element => {
        const aside = element.closest("aside")!, parent = aside.getBoundingClientRect();
        const illustration = element.querySelector('[data-testid="auth-pixel-art"]')!.getBoundingClientRect();
        return { noHorizontalPageOverflow: document.documentElement.scrollWidth <= innerWidth,
          noAsideClipping: aside.scrollHeight <= aside.clientHeight + 1,
          illustrationInside: illustration.left >= parent.left && illustration.right <= parent.right && illustration.top >= parent.top && illustration.bottom <= parent.bottom };
      });
      expect(bounds).toEqual({ noHorizontalPageOverflow: true, noAsideClipping: true, illustrationInside: true });
    }
  }
  expect(writes).toEqual([]);
});

test("a black partner accent remains decorative while keyboard scene focus stays readable", async ({ page, baseURL }) => {
  await fixture(page, baseURL!, true, "#000000");
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto("/login");
  const panel = preview(page), scene = panel.getByRole("tabpanel");
  await expect(page.getByRole("heading", { name: "Your published headline", exact: true })).toBeVisible();
  expect(await panel.evaluate(element => getComputedStyle(element).getPropertyValue("--auth-preview-accent").trim())).toBe("#000000");
  await scene.focus(); await page.keyboard.press("Tab"); await page.keyboard.press("Shift+Tab");
  await expect(scene).toBeFocused(); await expect(panel).toHaveAttribute("data-running", "false");
  const focus = await scene.evaluate(element => {
    const style = getComputedStyle(element), background = getComputedStyle(element.closest("aside")!).backgroundColor;
    const channels = (color: string) => color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
    const luminance = (color: string) => {
      const linear = channels(color).map(value => { const channel = value / 255; return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4; });
      return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
    };
    const [low, high] = [luminance(background), luminance(style.outlineColor)].sort((a, b) => a - b);
    return { outline: style.outlineStyle, width: parseFloat(style.outlineWidth), lightestMinimum: Math.min(...channels(style.outlineColor)), contrast: (high + .05) / (low + .05) };
  });
  expect(focus.outline).not.toBe("none"); expect(focus.width).toBeGreaterThanOrEqual(2);
  expect(focus.lightestMinimum).toBeGreaterThan(230); expect(focus.contrast).toBeGreaterThanOrEqual(3);
  await expect(page.getByText("Your company introduction remains here.", { exact: true })).toBeVisible();
});
