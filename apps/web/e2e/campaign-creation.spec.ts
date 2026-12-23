import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const approvedTemplates = [
  { id: "template-a", name: "appointment_offer", bodyText: "Hi {{1}}, your offer is ready.", language: "en_US", category: "MARKETING" },
  { id: "template-b", name: "order_update", bodyText: "Your order is on the way.", language: "hi", category: "UTILITY" },
  { id: "template-location", name: "shop_location", bodyText: "Find us here.", language: "en_US", category: "UTILITY", headerType: "LOCATION" },
  { id: "template-gif", name: "offer_animation", bodyText: "Watch the new collection.", language: "en_US", category: "MARKETING", headerType: "GIF" },
  ...Array.from({ length: 24 }, (_, index) => ({
    id: `template-${index}`, name: `existing_template_${index}`, bodyText: `Business update ${index}`, language: "en_US", category: "UTILITY",
  })),
].map((template) => ({ ...template, status: "APPROVED" }));

async function mockCampaignApi(page: Page, baseURL: string, nativeGifEnabled = false) {
  const origin = new URL(baseURL).origin;
  const writes: Array<{ path: string; payload: unknown }> = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "campaign-creation-fixture"));
  await page.route(/https?:\/\/fonts\.(?:googleapis|gstatic)\.com\//, (route) => route.abort());
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (path) {
      case "/api/v1/auth/me":
        return success({ user: { id: "operator", tenantId: "fixture", email: "operator@example.test", name: "Operator", role: "BUSINESS_ADMIN" } });
      case "/api/v1/templates":
        return success([...approvedTemplates, { id: "pending", name: "pending_template", status: "PENDING" }]);
      case "/api/v1/campaigns/capabilities":
        return success({ recurrenceEnabled: true, nativeGifEnabled });
      case "/api/v1/media/campaign-upload":
        if (request.method() === "POST" && nativeGifEnabled) {
          return success({ url: "https://media.example.test/uploaded.mp4", mimeType: "video/mp4" });
        }
        break;
      case "/api/v1/campaigns/audience-preview":
        return success(request.postDataJSON()?.audience?.allContacts ? { count: 8, excluded: 2 }
          : request.postDataJSON()?.audience?.retarget ? { count: 3, excluded: 2 } : { count: 12, excluded: 1 });
      case "/api/v1/campaigns":
        if (request.method() === "GET") return success([
          { id: "retarget-source", name: "Past offer", status: "COMPLETED", sentCount: 12, deliveredCount: 8, readCount: 5 },
          { id: "no-send", name: "Upcoming offer", status: "SCHEDULED", sentCount: 0, deliveredCount: 0, readCount: 0 },
        ]);
        break;
      case "/api/v1/contact-groups":
        return success([{ id: "group-a", name: "VIP clients", memberCount: 13 }]);
    }
    if (path.startsWith("/api/v1/campaigns") && request.method() === "POST") {
      writes.push({ path, payload: request.postDataJSON() });
      return success(path.endsWith("experiments") ? { variants: [{ id: "variant-a" }, { id: "variant-b" }] } : { id: "saved-campaign" });
    }
    return route.fulfill({ status: 404, headers, json: { success: false, error: { code: "NOT_FOUND", message: "No fixture for this endpoint." } } });
  });
  return writes;
}

const primaryPicker = (page: Page) => page.getByRole("button", { name: /^Template / });

test("campaign chooser is searchable, scrollable and closes cleanly without losing a committed template", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.addInitScript(() => localStorage.setItem("nx-theme", "dark"));
  const writes = await mockCampaignApi(page, baseURL!);
  await page.goto("/broadcast/create");
  await expect(page.getByRole("link", { name: "Back to campaigns" })).toHaveAttribute("href", "/dashboard/campaigns");
  await expect(page.getByRole("status", { name: "Recipients" })).toHaveText("0 recipients");
  await expect(page.getByRole("button", { name: "Details" })).toHaveAttribute("aria-current", "step");
  await expect(page.getByRole("button", { name: "Continue to audience" })).toBeDisabled();
  await page.getByLabel("Campaign name").fill("Mobile campaign");
  await expect(page.getByRole("heading", { name: "New campaign" })).toBeVisible();
  await expect(page.getByText("Mobile campaign", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Continue to audience" }).click();
  await page.getByRole("radio", { name: "Paste numbers" }).check();
  await page.getByLabel("Recipient phone numbers").fill("+15551234567\n+15551234568");
  await expect(page.getByRole("status", { name: "Recipients" })).toHaveText("2 recipients");
  await page.getByRole("button", { name: "Continue to message" }).click();
  const preview = page.getByRole("complementary", { name: "Message preview" });
  await expect(preview).toContainText("Pick a template to see it here");
  await primaryPicker(page).click();
  const dialog = page.getByRole("dialog", { name: "Choose a message template" });
  const search = dialog.getByRole("searchbox", { name: "Search templates" });
  const results = dialog.getByLabel("Approved template results");
  await expect(dialog).toHaveCSS("background-color", "rgb(20, 20, 22)");
  await expect(search).toHaveCSS("color", "rgb(244, 244, 245)");
  await expect(search).toBeFocused();
  await expect(dialog.getByRole("button", { name: /pending_template/ })).toHaveCount(0);
  expect(await results.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await search.fill("missing match");
  await expect(dialog.getByRole("status")).toHaveText("No approved templates match your search.");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(primaryPicker(page)).toBeFocused();
  await primaryPicker(page).click();
  await expect(search).toHaveValue("");
  await search.fill("appointment");
  await dialog.getByRole("button", { name: /appointment_offer/ }).click();
  await expect(preview).toContainText("Hi {{1}}, your offer is ready.");
  await primaryPicker(page).click();
  await expect(dialog.getByRole("button", { name: /appointment_offer/ })).toHaveAttribute("aria-pressed", "true");
  await page.mouse.click(1, 1);
  await expect(dialog).toBeHidden();
  await primaryPicker(page).click();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "hidden");
  });
  await expect(dialog).toBeHidden();
  await expect(primaryPicker(page)).toContainText("appointment_offer");
  expect(writes).toEqual([]);
});

test("CSV recipients and their mapped values are saved as a draft without scheduling or dispatch", async ({ page, baseURL }) => {
  const writes = await mockCampaignApi(page, baseURL!);
  await page.goto("/broadcast/create");
  await page.getByLabel("Campaign name").fill("India follow-up");
  await page.getByRole("radio", { name: "Schedule", exact: true }).check();
  await page.getByLabel("Date and time").fill("2099-01-02T10:30");
  await page.getByRole("checkbox", { name: /Show these messages in Inbox/ }).uncheck();
  await page.getByRole("button", { name: "Continue to audience" }).click();
  await page.getByRole("radio", { name: "Upload CSV" }).check();
  await page.getByLabel("Country code for local numbers").selectOption("IN");
  await page.getByLabel("Choose CSV file").setInputFiles({
    name: "audience.csv", mimeType: "text/csv", buffer: Buffer.from("Name,Alt,Phone\nAnu,7,9876543210\nRavi,8,9812345678\nDuplicate,9,9876543210"),
  });
  await expect(page.getByLabel("Phone number column")).toHaveValue("2");
  await expect(page.getByRole("status", { name: "Recipients" })).toHaveText("2 recipients");
  await page.getByRole("radio", { name: "Paste numbers" }).check();
  await expect(page.getByRole("status", { name: "Recipients" })).toHaveText("0 recipients");
  await page.getByRole("radio", { name: "Upload CSV" }).check();
  await page.getByRole("button", { name: "Continue to message" }).click();
  const saveDraft = page.getByRole("button", { name: "Save draft", exact: true });
  await expect(saveDraft).toBeDisabled();
  await primaryPicker(page).click();
  await page.getByRole("dialog").getByRole("button", { name: /appointment_offer/ }).click();
  await page.getByLabel("Value {{1}} comes from").selectOption("{{csv:Name}}");
  await saveDraft.click();
  await expect(page).toHaveURL(/\/dashboard\/campaigns$/, { timeout: 15_000 });
  expect(writes).toEqual([{ path: "/api/v1/campaigns", payload: {
    name: "India follow-up", type: "BROADCAST", templateId: "template-a", showInInbox: false,
    audience: {
      numbers: ["+919876543210", "+919812345678"], bodyParams: ["-"],
      recipientParams: { "919876543210": ["Anu"], "919812345678": ["Ravi"] },
    },
  } }]);
});

test("Location header validates coordinates, previews the map pin and saves the campaign draft", async ({ page, baseURL }) => {
  const writes = await mockCampaignApi(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/broadcast/create");
  await page.getByLabel("Campaign name").fill("Location update");
  await page.getByRole("button", { name: "Continue to audience" }).click();
  await page.getByRole("radio", { name: "Paste numbers" }).check();
  await page.getByLabel("Recipient phone numbers").fill("+12025550100");
  await page.getByRole("button", { name: "Continue to message" }).click();
  await primaryPicker(page).click();
  await page.getByRole("dialog").getByRole("button", { name: /shop_location/ }).click();
  const group = page.getByRole("group", { name: "Campaign location header" });
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  await expect(group).toBeVisible();
  await expect(save).toBeDisabled();
  await group.getByRole("spinbutton", { name: /Latitude/ }).fill("91");
  await group.getByRole("spinbutton", { name: /Longitude/ }).fill("-180");
  await expect(group.getByRole("spinbutton", { name: /Latitude/ })).toHaveAttribute("aria-invalid", "true");
  await expect(save).toBeDisabled();
  await group.getByRole("spinbutton", { name: /Latitude/ }).fill("0");
  await group.getByLabel(/Location name/).fill("Main store");
  await group.getByLabel(/Address/).fill("Mumbai");
  const preview = page.getByRole("complementary", { name: "Message preview" });
  await expect(preview).toContainText("Main store");
  await expect(preview).toContainText("0, -180");
  await save.click();
  await expect(page).toHaveURL(/\/dashboard\/campaigns$/);
  expect(writes).toEqual([{ path: "/api/v1/campaigns", payload: expect.objectContaining({
    headerLocation: { latitude: 0, longitude: -180, name: "Main store", address: "Mumbai" },
  }) }]);
});

test("GIF headers can save only with a supported Meta Marketing Messages sender", async ({ page, baseURL }) => {
  const writes = await mockCampaignApi(page, baseURL!, true);
  await page.goto("/broadcast/create");
  await page.getByLabel("Campaign name").fill("GIF campaign");
  await page.getByRole("button", { name: "Continue to audience" }).click();
  await page.getByRole("radio", { name: "Paste numbers" }).check();
  await page.getByLabel("Recipient phone numbers").fill("+12025550100");
  await page.getByRole("button", { name: "Continue to message" }).click();
  await primaryPicker(page).click();
  await page.getByRole("dialog").getByRole("button", { name: /offer_animation/ }).click();
  const save = page.getByRole("button", { name: "Save draft", exact: true });
  await expect(save).toBeDisabled();
  const upload = page.getByLabel("Upload campaign GIF MP4");
  await expect(upload).toHaveAttribute("accept", "video/mp4");
  await upload.setInputFiles({ name: "old.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
  await expect(page.getByRole("alert").filter({ hasText: "MP4 up to 3.5 MB" })).toBeVisible();
  const uploadRequest = page.waitForRequest((request) => new URL(request.url()).pathname.endsWith("/media/campaign-upload"));
  await upload.setInputFiles({ name: "animation.mp4", mimeType: "video/mp4", buffer: Buffer.from("0000ftypisom") });
  expect(new URL((await uploadRequest).url()).searchParams.get("kind")).toBe("gif");
  await expect(page.getByText("Uploaded animation.mp4", { exact: true })).toBeVisible();
  await expect(page.getByLabel("GIF header preview")).toHaveAttribute("src", "https://media.example.test/uploaded.mp4");
  await page.getByLabel("Use a public HTTPS link").fill("https://example.test/campaign.mp4");
  await expect(page.getByLabel("GIF header preview")).toHaveAttribute("src", "https://example.test/campaign.mp4");
  await save.click();
  await expect(page).toHaveURL(/\/dashboard\/campaigns$/);
  expect(writes).toEqual([{ path: "/api/v1/campaigns", payload: expect.objectContaining({ headerMediaUrl: "https://example.test/campaign.mp4" }) }]);
});

test("the Campaign Audience CSV sample downloads and imports through the file chooser", async ({ page, baseURL }) => {
  const writes = await mockCampaignApi(page, baseURL!);
  await page.goto("/broadcast/create");
  await page.getByLabel("Campaign name").fill("Sample audience");
  await page.getByRole("button", { name: "Continue to audience" }).click();
  await page.getByRole("radio", { name: "Upload CSV" }).check();
  const next = page.getByRole("button", { name: "Continue to message" });
  await expect(next).toBeDisabled();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download sample CSV", exact: true }).click();
  const download = await downloadPromise;
  const filename = "campaign-audience-sample.csv";
  expect(download.suggestedFilename()).toBe(filename);
  const contents = await readFile(await download.path());
  expect(contents.toString("utf8")).toBe("phone,name,city\n+12025550100,Asha,Delhi\n+12025550101,Ravi,Patna\n");
  await expect(page.getByRole("status", { name: "Recipients" })).toHaveText("0 recipients");

  await expect(page.getByLabel("Choose CSV file", { exact: true })).toHaveAttribute("type", "file");
  const chooseFile = page.getByRole("button", { name: "Choose CSV file", exact: true });
  await expect(chooseFile).toBeVisible();
  const chooserPromise = page.waitForEvent("filechooser");
  await chooseFile.click();
  await (await chooserPromise).setFiles({ name: filename, mimeType: "text/csv", buffer: contents });

  await expect(page.getByLabel("Phone number column").locator("option:checked")).toHaveText("phone");
  await expect(page.getByText(`Loaded ${filename} · 2 rows, 3 columns`)).toBeVisible();
  await expect(page.getByRole("status", { name: "Recipients" })).toHaveText("2 recipients");
  await expect(next).toBeEnabled();
  expect(writes).toEqual([]);
});

test("the variant picker excludes the primary template and saves the Inbox preference for the experiment", async ({ page, baseURL }) => {
  const writes = await mockCampaignApi(page, baseURL!);
  await page.goto("/broadcast/create");
  await page.getByLabel("Campaign name").fill("Two offers");
  await page.getByRole("checkbox", { name: /Show these messages in Inbox/ }).uncheck();
  await page.getByRole("button", { name: "Continue to audience" }).click();
  await expect(page.getByRole("link", { name: "Manage contact groups" })).toHaveAttribute("href", "/contact-groups");
  await page.getByLabel("Contact group", { exact: true }).selectOption("group-a");
  await expect(page.getByRole("status", { name: "Recipients" })).toHaveText("12 recipients");
  await page.getByRole("button", { name: "Continue to message" }).click();
  await primaryPicker(page).click();
  await page.getByRole("dialog").getByRole("button", { name: /appointment_offer/ }).click();
  await page.getByLabel("Text for {{1}}").fill("Guest");
  await page.getByRole("switch", { name: "A/B test" }).press("Space");
  await page.getByRole("button", { name: /Variant B template Pick a different approved template/ }).click();
  const dialog = page.getByRole("dialog", { name: "Choose a variant B template" });
  await expect(dialog.getByRole("button", { name: /appointment_offer/ })).toHaveCount(0);
  await dialog.getByRole("searchbox").fill("order update");
  await dialog.getByRole("button", { name: /order_update/ }).click();
  await expect(page.getByRole("complementary", { name: "Message preview" })).toContainText("Your order is on the way.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/campaigns$/, { timeout: 15_000 });
  expect(writes).toEqual([{ path: "/api/v1/campaigns/experiments", payload: {
    name: "Two offers", templateAId: "template-a", templateBId: "template-b",
    bodyParamsA: ["Guest"], bodyParamsB: [], allocationA: 50,
    audience: { groupIds: ["group-a"] }, showInInbox: false,
  } }]);
});

test("all contacts and campaign retargeting preview eligible contacts and preserve the chosen source", async ({ page, baseURL }) => {
  const writes = await mockCampaignApi(page, baseURL!);
  await page.goto("/broadcast/create");
  await page.getByLabel("Campaign name").fill("Follow-up");
  await page.getByRole("button", { name: "Continue to audience" }).click();
  await page.getByRole("radio", { name: "All contacts" }).check();
  await expect(page.getByText(/Includes reachable WhatsApp contacts/)).toBeVisible();
  await expect(page.getByRole("status", { name: "Recipients" })).toHaveText("8 recipients");
  await page.getByRole("radio", { name: "Retarget" }).check();
  const next = page.getByRole("button", { name: "Continue to message" });
  await expect(next).toBeDisabled();
  const source = page.getByRole("combobox", { name: "Source campaign" });
  await expect(source.getByRole("option", { name: "Upcoming offer" })).toHaveCount(0);
  await source.selectOption("retarget-source");
  await page.getByRole("checkbox", { name: "Read", exact: true }).check();
  await expect(page.getByRole("status", { name: "Recipients" })).toHaveText("3 recipients");
  await next.click();
  await primaryPicker(page).click();
  await page.getByRole("dialog").getByRole("button", { name: /order_update/ }).click();
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect.poll(() => writes).toEqual([{ path: "/api/v1/campaigns", payload: {
    name: "Follow-up", type: "BROADCAST", templateId: "template-b", showInInbox: true,
    audience: { retarget: { campaignId: "retarget-source", states: ["read"] }, bodyParams: [] },
  } }]);
});

test("the message language can be switched, and a new language is saved as a draft", async ({ page, baseURL }) => {
  await mockCampaignApi(page, baseURL!);
  const headers = { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization, Content-Type" };
  const versions = [
    { id: "offer-en", name: "festive_offer", bodyText: "Your offer is ready.", language: "en_US", category: "MARKETING", status: "APPROVED" },
    { id: "offer-hi", name: "festive_offer", bodyText: "आपका ऑफ़र तैयार है।", language: "hi", category: "MARKETING", status: "APPROVED" },
  ];
  let clone: unknown;
  await page.route("**/api/v1/templates**", (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() === "POST") {
      clone = request.postDataJSON();
      return route.fulfill({ headers, json: { success: true, data: { ...versions[0], id: "offer-ta", language: "ta", status: "DRAFT" } } });
    }
    return route.fulfill({ headers, json: { success: true, data: versions } });
  });
  await page.goto("/broadcast/create");
  await page.getByLabel("Campaign name").fill("Festive");
  await page.getByRole("button", { name: "Continue to audience" }).click();
  await page.getByRole("radio", { name: "Paste numbers" }).check();
  await page.getByLabel("Recipient phone numbers").fill("+15551234567");
  await page.getByRole("button", { name: "Continue to message" }).click();
  await primaryPicker(page).click();
  await page.getByRole("dialog", { name: "Choose a message template" }).getByRole("button", { name: /Your offer is ready/ }).click();
  const preview = page.getByRole("complementary", { name: "Message preview" });
  await expect(preview).toContainText("Your offer is ready.");
  await page.getByRole("combobox", { name: "Message language" }).selectOption("offer-hi");
  await expect(preview).toContainText("आपका ऑफ़र तैयार है।");
  await page.getByRole("combobox", { name: "Add another language" }).selectOption("ta");
  await page.getByRole("button", { name: "Translate with AI" }).click();
  await expect(page.getByRole("link", { name: "Review the draft" })).toHaveAttribute("href", "/templates?draft=offer-ta");
  expect(clone).toEqual({ language: "ta", translate: true });
  await expect(page.getByRole("combobox", { name: "Message language" }).getByRole("option")).toHaveCount(2);
});
