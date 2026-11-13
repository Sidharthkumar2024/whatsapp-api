import { expect, test } from "@playwright/test";

const samplePng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH0EAAAAASUVORK5CYII=", "base64");

test("template composer shows draft readiness and saves a reviewable draft without publishing", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const writes: Array<{ path: string; payload: unknown }> = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "template-composer-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.href === "https://media.example.test/sample.png") {
      return route.fulfill({ body: samplePng, contentType: "image/png" });
    }
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: {
      id: "owner", tenantId: "tenant", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN",
    } });
    if (request.method() === "POST" && url.pathname.startsWith("/api/v1/templates")) {
      writes.push({ path: url.pathname, payload: request.postDataJSON() });
      return success({ id: "order-template" });
    }
    if (url.pathname === "/api/v1/templates") return success([]);
    return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside fixture scope." } } });
  });

  await page.goto("/templates/create", { waitUntil: "domcontentloaded" });
  const basics = page.getByRole("region", { name: "Template basics" });
  const category = basics.getByRole("group", { name: "Category" });
  await expect(category.getByRole("button", { name: "Utility" })).toContainText("Order updates");
  await basics.getByRole("textbox", { name: "Template name" }).fill("order_ready");
  await basics.getByRole("combobox", { name: "Language" }).selectOption("hi");
  await category.getByRole("button", { name: "Utility" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "order_ready", exact: true })).toBeVisible();
  await expect(page.getByText("Hindi · Utility · Standard", { exact: true })).toBeVisible();
  const editor = page.getByRole("region", { name: "Message editor" });
  const preview = page.getByRole("region", { name: "Phone preview" });
  await expect(editor.getByText("Add the message body.")).toBeVisible();
  await editor.getByRole("combobox", { name: "Header type" }).selectOption("IMAGE");
  await expect(editor.getByRole("textbox", { name: "Header sample media URL" })).toBeHidden();
  await editor.getByRole("button", { name: "Use a link" }).click();
  await editor.getByRole("textbox", { name: "Header sample media URL" }).fill("https://media.example.test/sample.png");
  await expect.poll(() => preview.getByRole("img", { name: "Sample image" }).evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(1);
  await editor.getByRole("combobox", { name: "Header type" }).selectOption("TEXT");
  await editor.getByRole("textbox", { name: "Header text" }).fill("Order {{1}}");
  const body = editor.getByRole("textbox", { name: "Template body" });
  await body.fill("Hi {{1}}, your order is ready.");
  await body.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(0, 2));
  await editor.getByRole("button", { name: "Bold", exact: true }).click();
  await expect(body).toHaveValue("*Hi* {{1}}, your order is ready.");
  await body.evaluate((field: HTMLTextAreaElement) => {
    const start = field.value.indexOf("ready");
    field.setSelectionRange(start, start + "ready".length);
  });
  await editor.getByRole("button", { name: "Italic", exact: true }).click();
  await expect(preview.locator("strong").filter({ hasText: "Hi" })).toBeVisible();
  await expect(preview.locator("em").filter({ hasText: "ready" })).toBeVisible();
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  await save.click();
  await expect(editor.getByRole("alert")).toContainText("Add an example for the header variable.");
  await expect(editor.getByRole("alert")).toContainText("Add an example for each body variable.");
  expect(writes).toEqual([]);
  await editor.getByLabel("Header {{1}}").fill("1048");
  await editor.getByLabel("Body {{1}}").fill("Asha");
  await expect(preview).toContainText("Order 1048");
  await expect(preview).toContainText("Hi Asha, your order is ready.");
  const menu = editor.getByRole("button", { name: "Add a button" });
  for (const label of ["Check status", "Get help", "Contact us"]) {
    await menu.click();
    await page.getByRole("menuitem", { name: "Custom (quick reply)" }).click();
    await editor.getByRole("textbox", { name: "Button label" }).last().fill(label);
  }
  const order = editor.getByRole("list", { name: "Template button order" });
  await expect(order.getByRole("button", { name: "Move Check status up" })).toBeDisabled();
  await expect(order.getByRole("button", { name: "Move Contact us down" })).toBeDisabled();
  await order.getByRole("button", { name: "Move Contact us up" }).press("Enter");
  await order.getByTitle("Drag to reorder Contact us").dragTo(order.getByRole("listitem").first());
  await expect(preview.getByRole("list", { name: "Preview button order" }).getByRole("listitem"))
    .toHaveText(["Contact us", "Check status", "Get help"]);
  await menu.click();
  await page.getByRole("menuitem", { name: "Call phone number" }).click();
  await menu.click();
  await expect(page.getByRole("menuitem", { name: /Call phone number/ })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(order.getByRole("button", { name: "Move Call us up" })).toBeDisabled();
  await editor.getByRole("button", { name: "Move quick replies last" }).click();
  await expect(preview.getByRole("list", { name: "Preview button order" }).getByRole("listitem").first()).toHaveText("Call us");
  await order.getByRole("button", { name: "Remove Call us" }).click();
  await expect(page.getByText("Ready for review", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Publish|Submit to Meta/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await save.click();
  await expect(page).toHaveURL(/\/templates\?draft=order-template$/, { timeout: 15_000 });
  expect(writes).toEqual([{ path: "/api/v1/templates", payload: expect.objectContaining({
    name: "order_ready", language: "hi", category: "UTILITY", templateType: "CUSTOM",
    headerType: "TEXT", headerText: "Order {{1}}", bodyText: "*Hi* {{1}}, your order is _ready_.",
    samples: { header: "1048", body: ["Asha"] },
    buttons: ["Contact us", "Check status", "Get help"].map((text) => ({ type: "QUICK_REPLY", text })),
  }) }]);
});

test("carousel drag reorders buttons within one card and preserves the other card", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const writes: unknown[] = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "template-carousel-fixture"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: {
      id: "owner", tenantId: "tenant", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN",
    } });
    if (url.pathname === "/api/v1/templates") {
      if (request.method() === "POST") {
        writes.push(request.postDataJSON());
        return success({ id: "carousel-template" });
      }
      return success([]);
    }
    return route.fulfill({ headers, status: 404, json: { success: false } });
  });

  await page.goto("/templates/create", { waitUntil: "domcontentloaded" });
  await page.getByRole("textbox", { name: "Template name" }).fill("carousel_order");
  await page.getByRole("group", { name: "Template type" }).getByRole("button", { name: "Carousel" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  const editor = page.getByRole("region", { name: "Message editor" });
  await editor.getByRole("textbox", { name: "Template body" }).fill("Pick a collection below.");
  const cards = editor.getByRole("group", { name: "Carousel cards" });
  const order = editor.getByRole("list", { name: "Carousel card button order" });
  async function fillCard(name: string, labels: string[]) {
    await editor.getByRole("combobox", { name: "Card header" }).selectOption("NONE");
    await editor.getByRole("textbox", { name: "Carousel card body" }).fill(name);
    for (const label of labels) {
      await editor.getByRole("button", { name: "Add a button" }).click();
      await page.getByRole("menuitem", { name: "Custom (quick reply)" }).click();
      await order.getByRole("textbox", { name: "Card button label" }).last().fill(label);
    }
  }
  await fillCard("First collection", ["See details", "Ask a question"]);
  await cards.getByRole("button", { name: "Add Card" }).click();
  await fillCard("Second collection", ["Show items", "Contact team"]);
  await cards.getByRole("button", { name: "Card 1", exact: true }).click();
  await order.getByTitle("Drag to reorder Ask a question").dragTo(order.getByRole("listitem").first());

  const previewOrders = page.getByRole("list", { name: "Carousel preview button order" });
  await expect(previewOrders.nth(0).getByRole("listitem")).toHaveText(["Ask a question", "See details"]);
  await expect(previewOrders.nth(1).getByRole("listitem")).toHaveText(["Show items", "Contact team"]);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/templates\?draft=carousel-template$/, { timeout: 15_000 });
  expect(writes).toEqual([expect.objectContaining({
    templateType: "CAROUSEL",
    carousel: [["Ask a question", "See details"], ["Show items", "Contact team"]].map((labels) => expect.objectContaining({
      buttons: labels.map((text) => ({ type: "QUICK_REPLY", text })),
    })),
  })]);
});

test("uploads an image header through the authenticated endpoint and keeps its URL in the draft", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const mediaPath = "/api/v1/media/file/stored-sample.png";
  const uploads: Array<{ kind: string | null; fileName: string | null; mime: string | undefined; bytes: Buffer | null }> = [];
  let releaseUpload!: () => void;
  const uploadGate = new Promise<void>((resolve) => { releaseUpload = resolve; });
  const writes: unknown[] = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "template-media-fixture"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({ user: {
      id: "owner", tenantId: "tenant", name: "Owner", email: "owner@example.test", role: "BUSINESS_ADMIN",
    } });
    if (url.pathname === "/api/v1/media/template-upload") {
      uploads.push({
        kind: url.searchParams.get("kind"), fileName: url.searchParams.get("fileName"),
        mime: request.headers()["content-type"], bytes: request.postDataBuffer(),
      });
      expect(request.headers().authorization).toBe("Bearer template-media-fixture");
      await uploadGate;
      return success({ url: mediaPath, kind: "image", mimeType: "image/png", sizeBytes: samplePng.length });
    }
    if (url.pathname === mediaPath) return route.fulfill({ body: samplePng, contentType: "image/png" });
    if (url.pathname === "/api/v1/templates") {
      if (request.method() === "POST") {
        writes.push(request.postDataJSON());
        return success({ id: "uploaded-template" });
      }
      return success([]);
    }
    return route.fulfill({ headers, status: 404, json: { success: false } });
  });

  await page.goto("/templates/create", { waitUntil: "domcontentloaded" });
  await page.getByRole("textbox", { name: "Template name" }).fill("header_upload");
  await page.getByRole("button", { name: "Continue" }).click();
  const header = page.getByRole("combobox", { name: "Header type" });
  await expect(header.getByRole("option")).toHaveText(["None", "Text", "Image", "Video", "Document", "Location", "GIF"]);
  await header.selectOption("VIDEO");
  await expect(page.getByRole("button", { name: "Upload video" })).toBeVisible();
  await header.selectOption("LOCATION");
  await expect(page.getByText("Enter the location coordinates when creating a campaign.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Phone preview" }).getByText("Location", { exact: true })).toBeVisible();
  await header.selectOption("GIF");
  await expect(page.getByLabel("Choose gif file")).toHaveAttribute("accept", "video/mp4");
  await expect(page.getByText("MP4 · up to 3.5 MB")).toBeVisible();
  await page.getByLabel("Choose gif file").setInputFiles({ name: "animation.gif", mimeType: "image/gif", buffer: samplePng });
  await expect(page.getByRole("alert").filter({ hasText: "Supported formats: MP4." })).toBeVisible();
  await header.selectOption("DOCUMENT");
  await expect(page.getByLabel("Choose document file")).toHaveAttribute("accept", "application/pdf");
  await header.selectOption("IMAGE");
  await page.getByRole("textbox", { name: "Template body" }).fill("Here is an update for you.");
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  const choose = page.getByRole("button", { name: "Upload image" });
  const file = page.getByLabel("Choose image file");
  await file.setInputFiles({ name: "invalid.gif", mimeType: "image/gif", buffer: samplePng });
  await expect(page.getByRole("alert").filter({ hasText: "JPEG or PNG" })).toBeVisible();
  expect(uploads).toHaveLength(0);
  const chooserPromise = page.waitForEvent("filechooser");
  await choose.click();
  await (await chooserPromise).setFiles({ name: "sample.png", mimeType: "image/png", buffer: samplePng });
  await expect(save).toBeDisabled();
  expect(writes).toEqual([]);
  releaseUpload();
  await expect(page.getByRole("status").filter({ hasText: "Uploaded sample.png" })).toBeVisible();
  const sample = page.getByRole("img", { name: "Sample image" });
  await expect.poll(() => sample.evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(1);
  await page.getByRole("button", { name: "Use a link" }).click();
  const mediaUrl = await page.getByRole("textbox", { name: "Header sample media URL" }).inputValue();
  expect(new URL(mediaUrl).pathname).toBe(mediaPath);
  await save.click();
  await expect(page).toHaveURL(/\/templates\?draft=uploaded-template$/, { timeout: 15_000 });
  expect(uploads).toEqual([{ kind: "image", fileName: "sample.png", mime: "image/png", bytes: samplePng }]);
  expect(writes).toEqual([expect.objectContaining({ headerType: "IMAGE", headerMediaUrl: mediaUrl })]);
});
