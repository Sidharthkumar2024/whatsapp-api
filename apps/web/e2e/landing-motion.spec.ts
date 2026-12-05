import { expect, test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

async function publicOnly(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  const writes: string[] = [];
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) writes.push(url.pathname);
    if (url.pathname.startsWith("/api/")) return route.fulfill({ status: 503,
      headers: { "Access-Control-Allow-Origin": origin }, json: { success: false, error: { message: "Public UI fixture only." } } });
    return url.origin === origin ? route.continue() : route.abort();
  });
  return writes;
}

const illustration = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const shots = process.env.NEXAFLOW_LANDING_SCREENSHOTS;

test("landing shows the four original illustrations with truthful calling and catalog copy", async ({ page, baseURL }) => {
  const writes = await publicOnly(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto("/");
  const calling = illustration(page, "Calling illustration");
  await calling.scrollIntoViewIfNeeded();
  await expect(calling.getByTestId("landing-microphone")).toBeVisible();
  await expect(page.locator("#calling")).toContainText("Availability depends on your connected number, provider and account.");
  await expect(page.locator("#calling")).not.toContainText(/human-grade|voice campaigns|sub-300ms|OpenAI Realtime/i);
  await expect(page.locator('#calling a[href="/features/calling"]')).toBeVisible();
  const ads = illustration(page, "Meta ads illustration"); await ads.scrollIntoViewIfNeeded();
  await expect(ads.getByAltText("Meta", { exact: true })).toHaveAttribute("src", /integrations%2Fmeta.svg|integrations\/meta.svg/);
  await expect(ads).toContainText("Meta owns ad spend");
  const commerce = illustration(page, "Illustrative catalog"); await commerce.scrollIntoViewIfNeeded();
  await expect(commerce).toContainText("Illustrative catalog · Sidhita");
  await expect(commerce.getByRole("button", { name: "Show Olive utility hoodie" })).toHaveAttribute("aria-pressed", "true");
  const closing = illustration(page, "Closing background"); await closing.scrollIntoViewIfNeeded();
  await expect(closing).toBeVisible();
  if (shots) {
    await mkdir(shots, { recursive: true });
    for (const id of ["calling", "ads", "commerce"]) {
      const section = page.locator(`#${id}`); await section.scrollIntoViewIfNeeded();
      await section.getByRole("button", { name: /^Pause / }).click(); await page.mouse.move(0, 0);
      await section.screenshot({ path: `${shots}/landing-${id}.png`, animations: "disabled" });
    }
    await closing.scrollIntoViewIfNeeded(); await closing.getByRole("button").click();
    await page.locator('section[aria-labelledby="closing-title"]').screenshot({ path: `${shots}/landing-closing.png`, animations: "disabled" });
  }
  expect(writes).toEqual([]);
});

test("Meta frame travels, explicit pause freezes it and keyboard focus preserves pause", async ({ page, baseURL }) => {
  await publicOnly(page, baseURL!); await page.goto("/");
  const ads = illustration(page, "Meta ads illustration"); await ads.scrollIntoViewIfNeeded(); await page.mouse.move(0, 0);
  await expect(ads).toHaveAttribute("data-running", "true");
  const frame = ads.locator('rect[stroke="#22c55e"]');
  const offset = () => frame.evaluate(element => getComputedStyle(element).strokeDashoffset);
  const initial = await offset(); await expect.poll(offset).not.toBe(initial);
  await ads.getByRole("button", { name: "Pause meta ads illustration" }).click(); await page.mouse.move(0, 0);
  await expect(ads).toHaveAttribute("data-running", "false");
  const frozen = await offset(); await page.waitForTimeout(250); expect(await offset()).toBe(frozen);
  await ads.getByRole("button", { name: "Resume meta ads illustration" }).click(); await page.mouse.move(0, 0);
  await expect(ads).toHaveAttribute("data-running", "true");
  await page.keyboard.press("Tab"); await ads.getByRole("button").focus();
  await expect(ads).toHaveAttribute("data-running", "false");
  await page.locator('#ads a[href="/features/integrations"]').focus();
  await expect(ads).toHaveAttribute("data-running", "false");
});

test("microphone levels change and freeze on hover without recording or sending", async ({ page, baseURL }) => {
  const writes = await publicOnly(page, baseURL!); await page.goto("/");
  const calling = illustration(page, "Calling illustration"); await calling.scrollIntoViewIfNeeded(); await page.mouse.move(0, 0);
  const canvas = calling.getByTestId("landing-microphone");
  await expect(canvas).toHaveAttribute("data-motion", "running");
  const pixels = () => canvas.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  const initial = await pixels(); await expect.poll(pixels).not.toBe(initial);
  await canvas.hover(); await expect(canvas).toHaveAttribute("data-motion", "paused");
  const frozen = await pixels(); await page.waitForTimeout(250); expect(await pixels()).toBe(frozen);
  expect(writes).toEqual([]);
});

test("catalog rotates, manual choice pauses and offscreen or hidden pages stop motion", async ({ page, baseURL }) => {
  await publicOnly(page, baseURL!); await page.goto("/");
  const catalog = illustration(page, "Illustrative catalog"); await catalog.scrollIntoViewIfNeeded(); await page.mouse.move(0, 0);
  await expect(catalog).toHaveAttribute("data-running", "true");
  await expect(catalog.getByRole("button", { name: "Show Charcoal travel hoodie" })).toHaveAttribute("aria-pressed", "true", { timeout: 7000 });
  const automaticImage = catalog.getByAltText("Charcoal travel hoodie", { exact: true });
  expect(await automaticImage.evaluate(element => getComputedStyle(element).animationName)).not.toBe("none");
  expect(await automaticImage.evaluate(element => Number(getComputedStyle(element).opacity))).toBeGreaterThanOrEqual(0.72);
  await catalog.getByRole("button", { name: "Show Olive utility hoodie" }).click(); await page.mouse.move(0, 0);
  await expect(catalog).toHaveAttribute("data-running", "false");
  await expect(catalog.getByAltText("Olive utility hoodie", { exact: true })).toBeVisible();
  await expect(catalog.getByAltText("Olive utility hoodie", { exact: true })).toHaveCSS("opacity", "1");
  await expect(catalog.getByAltText("Olive utility hoodie", { exact: true })).toHaveCSS("animation-name", "none");
  await catalog.getByRole("button", { name: "Resume illustrative catalog" }).click(); await page.mouse.move(0, 0);
  await expect(catalog).toHaveAttribute("data-running", "true");
  await page.locator("#hero-title").scrollIntoViewIfNeeded(); await expect(catalog).toHaveAttribute("data-running", "false");
  await catalog.scrollIntoViewIfNeeded(); await page.mouse.move(0, 0); await expect(catalog).toHaveAttribute("data-running", "true");
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect(catalog).toHaveAttribute("data-running", "false");
  await page.evaluate(() => { delete (document as unknown as { hidden?: boolean }).hidden; document.dispatchEvent(new Event("visibilitychange")); });
  await expect(catalog).toHaveAttribute("data-running", "true");
});

test("reduced motion keeps all illustrations still and product choice works at phone widths", async ({ page, baseURL }) => {
  await publicOnly(page, baseURL!); await page.emulateMedia({ reducedMotion: "reduce" }); await page.goto("/");
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    for (const name of ["Calling illustration", "Meta ads illustration", "Illustrative catalog", "Closing background"]) {
      const group = illustration(page, name); await group.scrollIntoViewIfNeeded();
      await expect(group).toHaveAttribute("data-running", "false"); await expect(group.getByRole("button", { name: /illustration|catalog|background/ }).last()).toBeDisabled();
      expect(await group.evaluate(element => element.getAnimations({ subtree: true }).filter(animation => animation.playState === "running").length)).toBe(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  const catalog = illustration(page, "Illustrative catalog"); await catalog.scrollIntoViewIfNeeded();
  await catalog.getByRole("button", { name: "Show Charcoal travel hoodie" }).click();
  await expect(catalog.getByAltText("Charcoal travel hoodie", { exact: true })).toBeVisible();
  await expect(catalog).toHaveAttribute("data-running", "false");
});
