import { expect, test, type Page, type Route } from "@playwright/test";
import { showCustomerTools } from "./helpers";

const plan = (platform = "META") => ({ id: platform === "GOOGLE" ? "cmtestadplangoogle00000001" : "cmtestadplan00000000000001", platform, name: "Summer launch", objective: platform === "META" ? "WHATSAPP_MESSAGES" : "WEBSITE_TRAFFIC", businessName: "Preview business", audience: "Opted-in returning shoppers", destinationUrl: "https://shop.example.test", currency: "INR", dailyBudgetMinor: 12550, durationDays: 7, countries: ["IN"], creative: { headline: "A fresh collection", primaryText: "Explore the new collection.", description: "Find your new favourite.", callToAction: "SHOP_NOW", imageUrl: null }, keywords: platform === "GOOGLE" ? ["summer collection"] : [], status: "DRAFT", revision: 1, readinessIssues: [] as string[], plannedSpendMinor: 87850, publication: { available: false, reason: "Live publication is unavailable." } });
type Ad = ReturnType<typeof plan>;
async function fixture(page: Page, baseURL: string, options: { permissions?: string[]; enabled?: boolean; handle?: (route: Route, path: string) => Promise<boolean | void> } = {}) {
  let saved: Ad[] = [];
  const writes: { path: string; method: string; body: Record<string, unknown> }[] = [];
  const reads: string[] = [];
  const origin = new URL(baseURL).origin;
  await page.addInitScript(() => { localStorage.setItem("nx_access", "ads-owner-fixture"); localStorage.setItem("nx-theme", "dark"); });
  await page.route("**/*", async route => {
    const request = route.request(); const url = new URL(request.url()); const path = url.pathname;
    if (!path.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type, X-Nexa-Creative-Brief", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET" && !["/api/v1/media/ad-creative-upload", "/api/v1/ad-creative/variants"].includes(path)) writes.push({ path, method: request.method(), body: request.postDataJSON() });
    else reads.push(path);
    if (await options.handle?.(route, path)) return;
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/auth/me") return success({ user: { id: "owner", tenantId: "preview", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN" }, access: options.permissions ? { permissions: options.permissions } : null, features: { adsIntegration: options.enabled ?? true, aiStudio: true } });
    if (path === "/api/v1/ad-plans" && request.method() === "GET") return success(saved.filter(p => p.platform === url.searchParams.get("platform")));
    if (path === "/api/v1/ad-plans" && request.method() === "POST") { const body = request.postDataJSON(); const next = { ...plan(body.platform), ...body }; saved = [...saved, next]; return success(next); }
    if (path.startsWith("/api/v1/ad-plans/")) {
      const existing = saved.find(item => item.id === path.split("/").at(-1));
      if (!existing) return route.fulfill({ status: 404, headers, json: { success: false, error: { message: "Plan not found." } } });
      if (request.method() === "GET") return success(existing);
      if (request.method() === "PATCH") {
        const body = request.postDataJSON();
        const next = { ...existing, ...body, revision: existing.revision + 1 };
        saved = saved.map(item => item.id === existing.id ? next : item);
        return success(next);
      }
    }
    if (path === "/api/v1/ai/copy/capabilities") return success({ available: true, reason: "Uses the fixture workspace own provider." });
    if (path === "/api/v1/ai/copy") return success({ variants: [{ text: "A new season of style" }] });
    return route.fulfill({ status: 404, headers, json: { success: false, error: { code: "NOT_FOUND", message: "Outside this local fixture." } } });
  });
  return { writes, reads, setSaved: (items: Ad[]) => { saved = items; } };
}

test("ad accounts distinguish unknown status from a confirmed disconnection in both themes", async ({ page, baseURL }) => {
  let loads = 0;
  await fixture(page, baseURL!, { handle: async (route, path) => {
    if (path !== "/api/v1/google-ads/connection") return false;
    loads += 1;
    await route.fulfill({
      status: loads === 1 ? 503 : 200,
      headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin },
      json: loads === 1
        ? { success: false, error: { code: "TEMPORARY", message: "Connection status is temporarily unavailable." } }
        : { success: true, data: null },
    });
    return true;
  } });
  await showCustomerTools(page, baseURL!);
  await page.goto("/google-ads");
  const warning = page.getByRole("alert").filter({ hasText: "Connection status is temporarily unavailable." });
  await expect(warning).toBeVisible();
  const disconnected = page.getByRole("heading", { name: "Google Ads account is not connected", exact: true });
  await expect(disconnected).toHaveCount(0);
  await warning.getByRole("button", { name: "Retry connection check" }).click();
  await expect(disconnected).toHaveCSS("color", "rgb(252, 165, 165)");
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await expect(disconnected).toHaveCSS("color", "rgb(185, 28, 28)");
  await page.getByRole("link", { name: "Plan an ad", exact: true }).click();
  await expect(page.getByRole("button", { name: "Google Ads", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("a saved plan round-trips exact money and separates review from provider publication", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!);
  await page.goto("/ads-planner");
  await page.getByLabel("Plan name", { exact: true }).fill("Summer launch");
  await page.getByLabel("Business name", { exact: true }).fill("Preview business");
  await page.getByRole("button", { name: "2. Audience & budget", exact: true }).click();
  await page.getByLabel("Intended audience", { exact: true }).fill("Opted-in returning shoppers");
  await page.getByLabel("Country codes", { exact: true }).fill("IN, US");
  await page.getByLabel("Daily budget", { exact: true }).fill("125.50");
  await page.getByRole("button", { name: "3. Creative", exact: true }).click();
  await page.getByLabel("Headline", { exact: true }).fill("A fresh collection");
  await page.getByLabel("Primary ad text", { exact: true }).fill("Explore the new collection.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved. No ad has been published.", { exact: true })).toBeVisible();
  expect(writes[0].body).toMatchObject({ platform: "META", dailyBudgetMinor: 12550, durationDays: 7, countries: ["IN", "US"] });
  expect(writes[0].body).not.toHaveProperty("status");
  await page.getByRole("button", { name: "4. Review", exact: true }).click();
  await page.getByRole("button", { name: "Mark ready for review", exact: true }).click();
  await expect(page.getByText("Plan marked ready for review. No ad has been published.")).toBeVisible();
  expect(writes[1].body).toMatchObject({ expectedRevision: 1, status: "READY_FOR_REVIEW", dailyBudgetMinor: 12550 });
  await expect(page.getByRole("heading", { name: "Live publication is unavailable", exact: true })).toBeVisible();
  expect(writes.every(w => w.path.startsWith("/api/v1/ad-plans"))).toBe(true);
  await page.reload();
  await page.getByLabel("Saved plan", { exact: true }).selectOption("cmtestadplan00000000000001");
  await expect(page.getByLabel("Plan name", { exact: true })).toHaveValue("Summer launch");
});

test("Meta creative accepts a file, previews it and keeps it with the saved draft", async ({ page, baseURL }) => {
  const asset = "/api/v1/media/file/preview/ad-image-fixture.jpg";
  const uploadPath = "/api/v1/media/ad-creative-upload";
  let uploads = 0;
  const { writes } = await fixture(page, baseURL!, { handle: async (route, path) => {
    if (path === asset) {
      await route.fulfill({ contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7aUAAAAASUVORK5CYII=", "base64") });
      return true;
    }
    if (path !== uploadPath) return false;
    uploads += 1;
    expect(route.request().headers()["content-type"]).toBe("image/png");
    await route.fulfill({
      status: 201,
      headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin },
      json: { success: true, data: { url: asset, mimeType: "image/jpeg" } },
    });
    return true;
  } });
  await page.goto("/ads-planner");
  const platform = page.getByRole("group", { name: "Advertising platform" });
  await expect(platform.getByRole("button", { name: "Meta Ads", exact: true }).locator("img")).toBeVisible();
  await expect(platform.getByRole("button", { name: "Google Ads", exact: true }).locator("img")).toBeVisible();
  await page.getByRole("button", { name: "3. Creative", exact: true }).click();
  const file = page.getByLabel("Upload image", { exact: true });
  await file.setInputFiles({ name: "offer.gif", mimeType: "image/gif", buffer: Buffer.from("GIF") });
  await expect(page.getByRole("alert").filter({ hasText: "Choose a JPEG or PNG" })).toBeVisible();
  expect(uploads).toBe(0);
  await file.setInputFiles({ name: "offer.png", mimeType: "image/png", buffer: Buffer.from("fixture image") });
  await expect(page.getByRole("img", { name: "Ad image preview" })).toHaveAttribute("src", new RegExp(`${asset}$`));
  await page.getByLabel("Primary ad text", { exact: true }).fill("Customer reviews are open");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved. No ad has been published.", { exact: true })).toBeVisible();
  expect(writes.at(-1)?.body).toMatchObject({ creative: { imageUrl: asset, primaryText: "Customer reviews are open" } });
  await page.reload();
  await page.getByLabel("Saved plan", { exact: true }).selectOption("cmtestadplan00000000000001");
  await page.getByRole("button", { name: "3. Creative", exact: true }).click();
  await page.getByRole("button", { name: "Remove image", exact: true }).click();
  await expect(page.getByRole("img", { name: "Ad image preview" })).toHaveCount(0);
  expect(uploads).toBe(1);
});

test("Meta lead and audience choices save with an explicitly selected AI image", async ({ page, baseURL }) => {
  const asset = "/api/v1/media/file/preview/input.jpg";
  const variant = "/api/v1/media/file/preview/output.jpg";
  let variantRequests = 0;
  const { writes } = await fixture(page, baseURL!, { handle: async (route, path) => {
    const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin };
    const success = async (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (path === "/api/v1/ad-creative/capabilities") {
      await success({ available: true, model: "gpt-image-1.5", reason: null });
      return true;
    }
    if (path === "/api/v1/media/ad-creative-upload") {
      await success({ url: asset, mimeType: "image/jpeg" });
      return true;
    }
    if (path === "/api/v1/ad-creative/variants") {
      expect(new URL(route.request().url()).search).toBe("?format=STORY");
      expect(decodeURIComponent(route.request().headers()["x-nexa-creative-brief"])).toBe("Use a plain paper background");
      variantRequests += 1;
      await success({ model: "gpt-image-1.5", format: "STORY", variants: [{ id: "variant", url: variant, width: 1440, height: 2560 }] });
      return true;
    }
    return false;
  } });
  await page.goto("/ads-planner");
  await page.getByLabel("Objective", { exact: true }).selectOption("LEAD_GENERATION");
  await page.getByRole("combobox", { name: "Conversion location", exact: true }).selectOption("INSTANT_FORM");
  await page.getByLabel("Meta instant form name or ID", { exact: true }).fill("Consultation form");
  await page.getByRole("textbox", { name: /^Lead follow-up/ }).fill("Assign new requests to the booking team");
  await page.getByRole("button", { name: "2. Audience & budget", exact: true }).click();
  await page.getByRole("combobox", { name: /Audience approach/ }).selectOption("ADVANTAGE_PLUS");
  await page.getByRole("textbox", { name: /Locations within selected countries/ }).fill("Mumbai");
  await page.getByRole("spinbutton", { name: "Age range from" }).fill("24");
  await page.getByRole("textbox", { name: /Interest notes/ }).fill("Skin care");
  await page.getByRole("button", { name: "3. Creative", exact: true }).click();
  await page.getByRole("combobox", { name: "Preview placement", exact: true }).selectOption("STORY");
  await page.getByLabel("Upload image", { exact: true }).setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from("fixture image") });
  const imageAssistant = page.getByRole("region", { name: "AI image variations" });
  await imageAssistant.getByRole("textbox", { name: "Variation brief" }).fill("Use a plain paper background");
  await imageAssistant.getByRole("button", { name: "Generate image variations" }).click();
  await expect(imageAssistant.getByRole("img", { name: "Image variation 1" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Ad image preview" })).toHaveAttribute("src", new RegExp(`${asset}$`));
  await imageAssistant.getByRole("button", { name: "Use variation 1" }).click();
  await expect(page.getByRole("img", { name: "Ad image preview" })).toHaveAttribute("src", new RegExp(`${variant}$`));
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved. No ad has been published.", { exact: true })).toBeVisible();
  expect(writes.at(-1)?.body).toMatchObject({
    objective: "LEAD_GENERATION",
    creative: { imageUrl: variant, meta: {
      conversionLocation: "INSTANT_FORM", assetReference: "Consultation form", audienceMode: "ADVANTAGE_PLUS",
      location: "Mumbai", ageMin: 24, interests: "Skin care", placement: "STORY",
    } },
  });
  expect(variantRequests).toBe(1);
});

test("audience search saves the returned Meta targeting ID and selection is invalidated by category changes", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!, { handle: async (route, path) => {
    if (path !== "/api/v1/meta-ads/targeting-search") return false;
    const params = new URL(route.request().url()).searchParams;
    expect(params.get("q")).toBe("skin");
    expect(params.get("kind")).toBe("INTEREST");
    await route.fulfill({
      headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin },
      json: { success: true, data: { accountId: "act_12345", choices: [{ name: "Skin care", id: "9000001", kind: "INTEREST" }] } },
    });
    return true;
  } });
  await page.goto("/ads-planner");
  await page.getByRole("button", { name: "2. Audience & budget", exact: true }).click();
  const picker = page.getByRole("region", { name: "Meta targeting search" });
  await picker.getByRole("searchbox", { name: "Search Meta", exact: true }).fill("skin");
  await picker.getByRole("button", { name: "Search", exact: true }).click();
  await picker.getByRole("combobox", { name: "Meta search results", exact: true }).selectOption("9000001");
  await picker.getByRole("button", { name: "Add option", exact: true }).click();
  await expect(picker.getByRole("list", { name: "Selected Meta options" })).toContainText("Skin care");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved. No ad has been published.", { exact: true })).toBeVisible();
  expect(writes.at(-1)?.body).toMatchObject({ creative: { meta: {
    targetingAccountId: "act_12345", targetingSelections: [{ name: "Skin care", id: "9000001", kind: "INTEREST" }],
  } } });
  await page.getByRole("button", { name: "1. Goal", exact: true }).click();
  await page.getByRole("combobox", { name: "Special Ad Category", exact: true }).selectOption("HOUSING");
  await page.getByRole("button", { name: "2. Audience & budget", exact: true }).click();
  await expect(picker.getByRole("list", { name: "Selected Meta options" })).toHaveCount(0);
  await expect(picker.getByRole("combobox", { name: "Targeting category" })).toHaveCount(0);
});

test("a stale save preserves edits and requires reloading the newer revision", async ({ page, baseURL }) => {
  const newer = { ...plan(), revision: 3, name: "Changed by teammate", dailyBudgetMinor: 25000 };
  const { writes, setSaved } = await fixture(page, baseURL!, { handle: async (route, path) => {
    if (path.endsWith(newer.id) && route.request().method() === "PATCH") { await route.fulfill({ status: 409, json: { success: false, error: { code: "CONFLICT", message: "Plan changed. Reload before saving." } } }); return true; }
    if (path.endsWith(newer.id) && route.request().method() === "GET") { await route.fulfill({ json: { success: true, data: newer } }); return true; }
  } });
  setSaved([plan()]); await page.goto("/ads-planner");
  await page.getByLabel("Saved plan", { exact: true }).selectOption(newer.id);
  await page.getByLabel("Plan name", { exact: true }).fill("My unsaved name");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByRole("region", { name: "Saved advertising plans", exact: true }).getByRole("alert")).toContainText("Plan changed");
  await expect(page.getByLabel("Plan name", { exact: true })).toHaveValue("My unsaved name");
  await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Refresh plans", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reload saved plan", exact: true })).toBeVisible();
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Reload saved plan", exact: true }).click();
  await expect(page.getByLabel("Plan name", { exact: true })).toHaveValue("Changed by teammate");
  await expect(page.getByLabel("Saved plan", { exact: true }).locator(`option[value="${newer.id}"]`)).toHaveText("Changed by teammate · Draft");
  expect(writes).toHaveLength(1);
});

test("AI suggestions require insertion and cannot overwrite a changed creative", async ({ page, baseURL }) => {
  let finish: (() => void) | undefined;
  let calls = 0;
  await fixture(page, baseURL!, { handle: async (route, path) => {
    if (path !== "/api/v1/ai/copy") return;
    calls += 1;
    if (calls === 1) await new Promise<void>(resolve => { finish = resolve; });
    await route.fulfill({ json: { success: true, data: { variants: [{ text: "AI suggestion" }] } } }).catch(() => undefined); return true;
  } });
  await page.goto("/ads-planner");
  await page.getByRole("button", { name: "3. Creative", exact: true }).click();
  await page.getByLabel("What should the ad say?", { exact: true }).fill("Our summer collection");
  await page.getByRole("button", { name: "Generate suggestion", exact: true }).click();
  await expect.poll(() => Boolean(finish)).toBe(true);
  await page.getByLabel("Primary ad text", { exact: true }).fill("My current creative");
  finish!();
  await expect(page.getByText(/creative changed while AI was drafting/)).toBeVisible();
  await expect(page.getByLabel("Primary ad text", { exact: true })).toHaveValue("My current creative");
  await page.getByRole("button", { name: "Generate suggestion", exact: true }).click();
  await expect(page.getByLabel("AI suggestion", { exact: true })).toHaveValue("AI suggestion");
  await expect(page.getByLabel("Primary ad text", { exact: true })).toHaveValue("My current creative");
  await page.getByRole("button", { name: "Use suggestion", exact: true }).click();
  await expect(page.getByLabel("Primary ad text", { exact: true })).toHaveValue("AI suggestion");
});

test("Google drafts retain their own fields and read-only/disabled accounts cannot write", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!, { permissions: ["google_ads:view"] });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ads-planner");
  await expect(page.getByRole("group", { name: "Advertising platform" }).getByRole("button", { name: "Meta Ads", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Plan name", { exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "2. Audience & budget", exact: true }).click();
  await expect(page.getByLabel("Search keywords", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  for (const theme of ["Light", "Dark"]) {
    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    await page.getByRole("button", { name: theme, exact: true }).click();
    await page.getByRole("button", { name: "Close menu", exact: true }).click();
    await expect(page.locator(".nx-console")).toHaveAttribute("data-portal-appearance", theme.toLowerCase());
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(writes).toHaveLength(0);
});

test("an account change discards pending AI output and saved plan data", async ({ page, baseURL }) => {
  let finish: (() => void) | undefined;
  await fixture(page, baseURL!, { handle: async (route, path) => {
    if (path !== "/api/v1/ai/copy") return;
    await new Promise<void>(resolve => { finish = resolve; });
    await route.fulfill({ json: { success: true, data: { variants: [{ text: "Previous account creative" }] } } }).catch(() => undefined); return true;
  } });
  await page.goto("/ads-planner");
  await page.getByRole("button", { name: "3. Creative", exact: true }).click();
  await page.getByLabel("What should the ad say?", { exact: true }).fill("An account specific offer");
  await page.getByRole("button", { name: "Generate suggestion", exact: true }).click();
  await expect.poll(() => Boolean(finish)).toBe(true);
  await page.evaluate(() => localStorage.setItem("nx_access", "another-account"));
  finish!();
  await expect(page.getByRole("heading", { name: "Your browser account changed" })).toBeVisible();
  await expect(page.getByText("Previous account creative", { exact: true })).toHaveCount(0);
});

test("Google writable plans persist keywords, currency and creative without leaking Meta fields or publishing", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!, { permissions: ["google_ads:view", "google_ads:manage"] });
  await page.goto("/ads-planner");
  await page.getByLabel("Plan name", { exact: true }).fill("Google summer search");
  await page.getByLabel("Business name", { exact: true }).fill("Preview business");
  await page.getByLabel("Destination website", { exact: true }).fill("https://shop.example.test/search");
  await page.getByRole("button", { name: "2. Audience & budget", exact: true }).click();
  await page.getByLabel("Intended audience", { exact: true }).fill("People looking for summer fashion");
  await page.getByLabel("Country codes", { exact: true }).fill("US, CA");
  await page.getByRole("region", { name: "Advertising plan editor", exact: true }).getByLabel("Currency", { exact: true }).selectOption("USD");
  await page.getByLabel("Daily budget", { exact: true }).fill("99.95");
  await page.getByLabel("Duration in days", { exact: true }).fill("14");
  await page.getByLabel("Search keywords", { exact: true }).fill("summer collection\nfashion collection");
  await page.getByRole("button", { name: "3. Creative", exact: true }).click();
  await expect(page.getByLabel("Primary ad text", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Image URL", { exact: true })).toHaveCount(0);
  await page.getByLabel("Headline", { exact: true }).fill("Summer styles are here");
  await page.getByLabel("Description", { exact: true }).fill("Explore the latest collection online.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved. No ad has been published.", { exact: true })).toBeVisible();
  expect(writes[0].body).toMatchObject({ platform: "GOOGLE", objective: "WEBSITE_TRAFFIC", dailyBudgetMinor: 9995, currency: "USD", durationDays: 14, countries: ["US", "CA"], keywords: ["summer collection", "fashion collection"], creative: { headline: "Summer styles are here", primaryText: "", description: "Explore the latest collection online.", imageUrl: null } });
  await page.reload();
  await page.getByLabel("Saved plan", { exact: true }).selectOption(plan("GOOGLE").id);
  await expect(page.getByLabel("Plan name", { exact: true })).toHaveValue("Google summer search");
  await page.getByRole("button", { name: "2. Audience & budget", exact: true }).click();
  await expect(page.getByLabel("Search keywords", { exact: true })).toHaveValue("summer collection\nfashion collection");
  await expect(page.getByLabel("Daily budget", { exact: true })).toHaveValue("99.95");
  await expect(page.getByRole("region", { name: "Advertising plan editor", exact: true }).getByLabel("Currency", { exact: true })).toHaveValue("USD");
  await page.getByRole("button", { name: "4. Review", exact: true }).click();
  await page.getByRole("button", { name: "Mark ready for review", exact: true }).click();
  await expect(page.getByText("Plan marked ready for review. No ad has been published.", { exact: true })).toBeVisible();
  expect(writes[1].body).toMatchObject({ expectedRevision: 1, status: "READY_FOR_REVIEW", keywords: ["summer collection", "fashion collection"] });
  expect(writes.every(write => write.path.startsWith("/api/v1/ad-plans"))).toBe(true);
});

test("feature-off accounts never load advertising plans, offer AI or write a draft", async ({ page, baseURL }) => {
  const { writes, reads } = await fixture(page, baseURL!, { enabled: false });
  await page.goto("/ads-planner");
  await expect(page.getByRole("status").filter({ hasText: "Ads planning requires advertising access" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save draft", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Generate suggestion", exact: true })).toHaveCount(0);
  expect(reads.some(path => path.startsWith("/api/v1/ad-plans"))).toBe(false);
  expect(writes).toEqual([]);
});

test("an older list cannot replace the plan and revision returned by a successful save", async ({ page, baseURL }) => {
  let listCalls = 0;
  let release: (() => void) | undefined;
  let oldReadFinished = false;
  const { setSaved } = await fixture(page, baseURL!, { handle: async (route, path) => {
    if (path !== "/api/v1/ad-plans" || route.request().method() !== "GET" || ++listCalls !== 2) return;
    await new Promise<void>(resolve => { release = resolve; });
    await route.fulfill({ json: { success: true, data: [plan()] } }).catch(() => undefined);
    oldReadFinished = true;
    return true;
  } });
  setSaved([plan()]);
  await page.goto("/ads-planner");
  await page.getByLabel("Saved plan", { exact: true }).selectOption(plan().id);
  await page.getByRole("button", { name: "Refresh plans", exact: true }).click();
  await expect.poll(() => Boolean(release)).toBe(true);
  await page.getByLabel("Plan name", { exact: true }).fill("Latest saved plan");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByText("Draft saved. No ad has been published.", { exact: true })).toBeVisible();
  release!();
  await expect.poll(() => oldReadFinished).toBe(true);
  await expect(page.getByLabel("Saved plan", { exact: true }).locator(`option[value="${plan().id}"]`)).toHaveText("Latest saved plan · Draft");
  await expect(page.getByLabel("Plan name", { exact: true })).toHaveValue("Latest saved plan");
  await expect(page.getByRole("button", { name: "Refresh plans", exact: true })).toBeEnabled();
});

test("unsaved drafts survive cancelled platform and reporting navigation", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!);
  await page.goto("/ads-planner");
  await page.getByLabel("Plan name", { exact: true }).fill("Keep my draft");
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("group", { name: "Advertising platform" }).getByRole("button", { name: "Google Ads", exact: true }).click();
  await expect(page.getByRole("group", { name: "Advertising platform" }).getByRole("button", { name: "Meta Ads", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Plan name", { exact: true })).toHaveValue("Keep my draft");
  page.once("dialog", dialog => dialog.dismiss());
  await page.getByRole("link", { name: "Connected account & reports", exact: true }).click();
  await expect(page).toHaveURL(/\/ads-planner$/);
  await expect(page.getByLabel("Plan name", { exact: true })).toHaveValue("Keep my draft");
  expect(writes).toEqual([]);
});

test("invalid budget never writes and server validation preserves the editable draft", async ({ page, baseURL }) => {
  const { writes } = await fixture(page, baseURL!, { handle: async (route, path) => {
    if (path !== "/api/v1/ad-plans" || route.request().method() !== "POST" || route.request().postDataJSON().durationDays !== 0) return;
    await route.fulfill({ status: 400, json: { success: false, error: { code: "BAD_REQUEST", message: "Duration must be between 1 and 90 days." } } });
    return true;
  } });
  await page.goto("/ads-planner");
  await page.getByLabel("Plan name", { exact: true }).fill("A draft worth keeping");
  await page.getByRole("button", { name: "2. Audience & budget", exact: true }).click();
  await page.getByLabel("Daily budget", { exact: true }).fill("12.345");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByRole("region", { name: "Saved advertising plans", exact: true }).getByRole("alert")).toContainText("at most two decimal places");
  expect(writes).toEqual([]);
  await page.getByLabel("Daily budget", { exact: true }).fill("12.34");
  await page.getByLabel("Duration in days", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByRole("region", { name: "Saved advertising plans", exact: true }).getByRole("alert")).toContainText("Duration must be between");
  await expect(page.getByLabel("Daily budget", { exact: true })).toHaveValue("12.34");
  await page.getByRole("button", { name: "1. Goal", exact: true }).click();
  await expect(page.getByLabel("Plan name", { exact: true })).toHaveValue("A draft worth keeping");
  expect(writes).toHaveLength(1);
});
