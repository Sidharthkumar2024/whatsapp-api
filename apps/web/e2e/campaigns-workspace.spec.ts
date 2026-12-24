import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const campaign = {
  id: "campaign-a", name: "Appointment offer", type: "BROADCAST", status: "SCHEDULED",
  scheduledFor: "2099-11-10T12:00:00Z", createdAt: "2026-11-10T12:00:00Z",
  sentCount: 0, totalContacts: 12, deliveredCount: 0, readCount: 0, failedCount: 0,
  template: { id: "template-a", name: "appointment_offer" },
};
const repeatSeries = { seriesId: "repeat-a", frequency: "WEEKLY", totalRuns: 4, timeZone: "Asia/Kolkata", stoppedAt: null as string | null, skippedAt: null as string | null };
const sequence = {
  id: "sequence-a", name: "Manual follow-up", status: "ACTIVE", trigger: "MANUAL",
  steps: [{ delayHours: 24, templateId: "template-a" }], _count: { enrollments: 0 },
};
const savedTemplate = {
  id: "template-draft",
  name: "service_feedback",
  bodyText: "Tell us how your visit went.",
  footerText: "Thank you.",
  headerText: null,
  language: "en_US",
  category: "UTILITY",
  status: "DRAFT",
  messageCount: 0,
  successRate: null,
};

async function mockMarketing(page: Page, baseURL: string, {
  role = "BUSINESS_ADMIN",
  includeRepeatSeries = false,
  recurrenceCapability = true,
  templateAiCapability = false,
  hasApprovedTemplate = () => true,
}: { role?: string; includeRepeatSeries?: boolean; recurrenceCapability?: boolean | null; templateAiCapability?: boolean | null; hasApprovedTemplate?: () => boolean } = {}) {
  const origin = new URL(baseURL).origin;
  let createdTemplate: typeof savedTemplate | undefined;
  let listedDraft: typeof savedTemplate | null = { ...savedTemplate };
  let campaignRow: Omit<typeof campaign, "scheduledFor"> & { scheduledFor: string | null } = campaign;
  let repeatRows = includeRepeatSeries ? [
    { ...campaign, id: "repeat-1", name: "Weekly appointment offer", status: "COMPLETED", sentCount: 12, deliveredCount: 9, recurrence: { ...repeatSeries, runNumber: 1 } },
    { ...campaign, id: "repeat-2", name: "Weekly appointment offer", status: "FAILED", scheduledFor: "2099-11-17T12:00:00Z", recurrence: { ...repeatSeries, runNumber: 2, skippedAt: "2099-11-17T14:00:00Z" } },
    { ...campaign, id: "repeat-3", name: "Weekly appointment offer", scheduledFor: "2099-11-24T12:00:00Z", recurrence: { ...repeatSeries, runNumber: 3 } },
    { ...campaign, id: "repeat-4", name: "Weekly appointment offer", scheduledFor: "2099-12-01T12:00:00Z", recurrence: { ...repeatSeries, runNumber: 4 } },
  ] : [];
  const mutations: Array<{ path: string; method: string; body: unknown }> = [];
  await page.addInitScript(() => localStorage.setItem("nx_access", "mock-marketing-access"));
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) {
      if (url.origin === origin) await route.continue();
      else await route.abort();
      return;
    }
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (request.method() !== "GET" && url.pathname !== "/api/v1/campaigns/audience-preview") {
      mutations.push({ path: url.pathname, method: request.method(), body: request.postDataJSON() });
    }
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    const failure = (message: string) => route.fulfill({ status: 503, headers, json: { success: false, error: { code: "SERVICE_UNAVAILABLE", message } } });
    switch (url.pathname) {
      case "/api/v1/templates/starters":
        return success([]);
      case "/api/v1/templates/performance":
        return success([{ templateId: savedTemplate.id, attempts: 12, sent: 11, delivered: 10, read: 7, failed: 1 }]);
      case "/api/v1/auth/me":
        return success({ user: { id: "operator", tenantId: "fixture", email: "operator@example.test", name: "Operator", role } });
      case "/api/v1/campaigns/capabilities":
        return recurrenceCapability === null ? failure("Campaign capabilities unavailable.") : success({ recurrenceEnabled: recurrenceCapability });
      case "/api/v1/campaigns/audience-preview":
        return success({ count: 12, excluded: 0 });
      case "/api/v1/campaigns":
        return success(request.method() === "POST" ? { id: "new-campaign" } : [
          campaignRow, { ...campaign, id: "review-campaign", name: "Salon review", type: "REVIEW_REQUEST", status: "COMPLETED" },
          ...repeatRows,
        ]);
      case "/api/v1/campaigns/campaign-a/stop-schedule":
        campaignRow = { ...campaign, status: "PAUSED", scheduledFor: null };
        return success({ status: campaignRow.status });
      case "/api/v1/campaigns/campaign-a/report": {
        const after = url.searchParams.get("after");
        const status = url.searchParams.get("status");
        const search = url.searchParams.get("search");
        const attempt = url.searchParams.get("attempt");
        const rows = [{
          id: after ? "attempt-b" : "attempt-a",
          attempt: attempt ? Number(attempt) : after ? 1 : 2,
          status: status ?? "READ",
          createdAt: "2026-11-10T12:00:00Z", deliveredAt: null, readAt: null,
          failureReason: status === "FAILED" ? "Provider rejected the number" : null,
          conversation: { contact: { name: search || (after ? "Second contact" : "First contact"), phoneNumber: "+15550001234" } },
        }];
        return success({
          campaign: {
            ...campaignRow, processingCount: 2,
            attemptBreakdown: [
              { attempt: 1, total: 12, processing: 2, sent: 8, delivered: 7, read: 5, failed: 2 },
              { attempt: 2, total: 2, processing: 0, sent: 1, delivered: 1, read: 1, failed: 1 },
            ],
            failureReasons: [{ reason: "Provider rejected the number", count: 3 }],
          },
          rows,
          next: after || search || attempt ? null : "attempt-a",
        });
      }
      case "/api/v1/campaigns/campaign-a/report.csv":
        return route.fulfill({ headers, contentType: "text/csv", body: `Contact,Status,Attempt\n${url.searchParams.get("search")},${url.searchParams.get("status")},${url.searchParams.get("attempt")}\n` });
      case "/api/v1/campaigns/repeat-3/stop-schedule":
        repeatRows = repeatRows.map((row) => ({
          ...row,
          status: row.status === "SCHEDULED" ? "PAUSED" : row.status,
          recurrence: { ...row.recurrence, stoppedAt: "2099-11-20T00:00:00Z" },
        }));
        return success({ status: "PAUSED" });
      case "/api/v1/campaigns/new-campaign/send":
        return failure("Queue is temporarily unavailable.");
      case "/api/v1/contact-groups":
        return success([{ id: "group-a", name: "VIP clients", memberCount: 12 }]);
      case "/api/v1/templates":
        if (request.method() === "POST") {
          createdTemplate = { ...savedTemplate, ...request.postDataJSON(), id: "new-template" };
          return success(createdTemplate);
        }
        return success([
          ...(listedDraft ? [listedDraft] : []),
          ...(createdTemplate ? [createdTemplate] : []),
          ...(hasApprovedTemplate() ? [{ id: "template-a", name: "appointment_offer", bodyText: "Hi {{1}}, an offer for your next appointment.", language: "en_US", category: "MARKETING", status: "APPROVED" }] : []),
          { id: "template-pending", name: "pending_offer", status: "PENDING" },
        ]);
      case "/api/v1/templates/template-draft/submit":
        listedDraft = { ...savedTemplate, status: "SUBMITTED" };
        return success(listedDraft);
      case "/api/v1/templates/template-draft":
        listedDraft = null;
        return success({});
      case "/api/v1/templates/ai/capabilities":
        return templateAiCapability === null ? failure("Template AI capability unavailable.") : success({ generationEnabled: templateAiCapability });
      case "/api/v1/templates/ai/generate":
        return success({ variants: [{ headerText: null, bodyText: "See what’s new this weekend.", footerText: null, rationale: "A brief announcement." }] });
      case "/api/v1/templates/sync":
        return failure("Connect your WhatsApp Business account before syncing templates.");
      case "/api/v1/drip-sequences":
        return success(request.method() === "POST" ? { id: "new-sequence" } : [
          sequence, { ...sequence, id: "sequence-draft", name: "Empty draft", status: "DRAFT", steps: [] },
        ]);
      case "/api/v1/drip-sequences/sequence-a":
        return success({ ...sequence, steps: [{ ...sequence.steps[0], languageCode: "en_GB", bodyParams: ["Existing guest"] }] });
      case "/api/v1/drip-sequences/sequence-a/enroll-numbers":
        return success({ requested: 2, enrolled: 1 });
      case "/api/v1/drip-sequences/sequence-a/enrollments":
        return success([]);
      default:
        return route.fulfill({ headers, status: 404, json: { success: false, error: { code: "NOT_FOUND", message: "Outside this fixture." } } });
    }
  });
  return mutations;
}

test("Campaign report opens, paginates, filters and exports without sending messages", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 850 });
  await page.addInitScript(() => localStorage.setItem("nx-theme", "dark"));
  await page.goto("/campaigns");
  const row = page.getByRole("row").filter({ hasText: "Appointment offer" });
  await row.getByRole("link", { name: "Appointment offer" }).click();
  await expect(page).toHaveURL(/\/campaigns\/campaign-a\/report$/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Appointment offer" })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("rowheader", { name: "First attempt" })).toBeVisible();
  await expect(page.getByRole("rowheader", { name: "Second attempt" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Failure reasons" }).getByText("Provider rejected the number")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "View read recipients" }).click();
  await expect(page.getByLabel("Delivery status")).toHaveValue("READ");
  await expect(page.getByRole("heading", { name: "Delivery attempts" })).toBeFocused();
  await expect(page.getByText("First contact")).toBeVisible();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Second contact")).toBeVisible();
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(page.getByText("First contact")).toBeVisible();
  await page.getByRole("button", { name: "View failed attempts" }).click();
  await expect(page.getByLabel("Delivery status")).toHaveValue("FAILED");
  await expect(page.getByRole("region", { name: "Delivery attempts" }).getByText("Provider rejected the number")).toBeVisible();
  await page.getByLabel("Contact or phone").fill("Example contact");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("Example contact")).toBeVisible();
  const filtering = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname.endsWith("/report") && url.searchParams.get("attempt") === "2";
  });
  const attempt = page.getByRole("combobox", { name: "Attempt", exact: true });
  await attempt.selectOption({ label: "Second attempt" });
  const filteredUrl = new URL((await filtering).url());
  expect(Object.fromEntries(filteredUrl.searchParams)).toEqual({ search: "Example contact", status: "FAILED", attempt: "2" });
  await expect(attempt).toHaveValue("2");
  await expect(page.getByRole("region", { name: "Delivery attempts" }).getByRole("row").filter({ hasText: "Example contact" }).getByRole("cell", { name: "2", exact: true })).toBeVisible();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("campaign-delivery.csv");
  expect(await readFile(await download.path(), "utf8")).toContain("Example contact,FAILED,2");
  expect(mutations).toEqual([]);
});

test("the legacy Broadcast route shares Campaigns reporting and starts filtered", async ({ page, baseURL }) => {
  await mockMarketing(page, baseURL!);
  await page.goto("/broadcast");
  await expect(page.getByRole("heading", { name: "Campaigns", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "New campaign" })).toHaveAttribute("href", "/broadcast/create");
  const type = page.getByLabel("Campaign type");
  await expect(type).toHaveValue("broadcast");
  await expect(page.getByText("Appointment offer", { exact: true })).toBeVisible();
  await expect(page.getByText("Salon review", { exact: true })).toBeHidden();
  await type.selectOption("all");
  await expect(page.getByText("Salon review", { exact: true })).toBeVisible();
  const statuses = page.getByRole("group", { name: "Campaign status" });
  await statuses.getByRole("button", { name: "Completed" }).click();
  await expect(statuses.getByRole("button", { name: "Completed" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Appointment offer", { exact: true })).toBeHidden();
  await expect(page.getByText("Salon review", { exact: true })).toBeVisible();
  await statuses.getByRole("button", { name: "All", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search campaigns" }).fill("nonmatching");
  await expect(page.getByText("No campaigns match these filters.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByText("Appointment offer", { exact: true })).toBeVisible();
});

test("Team Lead can read saved templates and starter previews without forbidden controls", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!, { role: "TEAM_LEAD" });
  await page.goto("/templates");
  const template = page.getByRole("button", { name: /^service_feedback/ });
  await template.click();
  await expect(page.getByRole("dialog", { name: "Template details" })).toContainText(savedTemplate.bodyText);
  await expect(page.getByRole("dialog", { name: "Template details" }).getByRole("textbox")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save draft" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Sync with Meta|Predict approval|Delete template|Generate with AI/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "New template", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Close template details" }).click();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Message preview" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Use this template" })).toHaveCount(0);
  await page.getByRole("button", { name: "Back to templates" }).click();
  await template.click();
  await expect(page.getByRole("dialog", { name: "Template details" })).toContainText(savedTemplate.bodyText);
  await expect(page.getByRole("link", { name: "Flows", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "WhatsApp forms", exact: true })).toHaveCount(0);
  for (const path of ["/flows", "/whatsapp-forms", "/templates/create"]) {
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 15_000 });
    await expect(page.getByRole("navigation", { name: "Portal navigation" })).toBeVisible();
  }
  expect(mutations).toEqual([]);
});

test("Templates opens as a list and shows details only for an explicitly selected template", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.goto("/dashboard/templates", { waitUntil: "domcontentloaded" });
  const saved = page.getByRole("complementary", { name: "Saved templates" });
  const template = saved.getByRole("button", { name: /^service_feedback/ });
  const detail = page.getByRole("dialog", { name: "Template details" });
  await expect(template).toBeVisible();
  await expect(detail).toHaveCount(0);

  await template.click();
  await expect(detail).toContainText(savedTemplate.bodyText);
  await page.getByRole("button", { name: "Close template details" }).click();
  await expect(detail).toHaveCount(0);
  await expect(template).toBeVisible();

  await page.goto(`/templates?draft=${savedTemplate.id}`, { waitUntil: "domcontentloaded" });
  await expect(detail).toContainText(savedTemplate.bodyText);
  await page.getByRole("button", { name: "Close template details" }).click();
  await expect(page).toHaveURL(/\/templates$/);
  await expect(detail).toHaveCount(0);

  await page.goto("/templates?draft=missing", { waitUntil: "domcontentloaded" });
  await expect(template).toBeVisible();
  await expect(detail).toHaveCount(0);
  expect(mutations).toEqual([]);
});

test("template list keeps common actions available while AI access fails closed", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!, { templateAiCapability: null });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("nx-theme", "dark"));
  const capabilityResponse = page.waitForResponse((response) => response.url().endsWith("/templates/ai/capabilities") && response.request().method() === "GET");
  await page.goto("/dashboard/templates");
  expect((await capabilityResponse).status()).toBe(503);
  const toolbar = page.getByRole("group", { name: "Template actions" });
  await expect(toolbar.getByRole("button", { name: "Library" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Sync with Meta" })).toBeEnabled();
  await expect(toolbar.getByRole("link", { name: "New template" })).toHaveAttribute("href", "/templates/create");
  await expect(toolbar.getByRole("button", { name: "Generate with AI" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Copy to another language|Create copy/ })).toHaveCount(0);
  await expect(page.locator("[data-portal-appearance]")).toHaveAttribute("data-portal-appearance", "dark");
  const saved = page.getByRole("complementary", { name: "Saved templates" });
  const draftBadge = saved.getByText("DRAFT", { exact: true });
  await expect(draftBadge).toBeVisible();
  await expect(draftBadge).toHaveCSS("background-color", "rgb(27, 27, 31)");
  await expect(draftBadge).toHaveCSS("color", "rgb(244, 244, 245)");
  await saved.getByRole("button", { name: /^service_feedback/ }).click();
  const details = page.getByRole("dialog", { name: "Template details" });
  await expect(details.getByText("DRAFT", { exact: true })).toHaveCSS("background-color", "rgb(27, 27, 31)");
  await page.getByRole("button", { name: "Close template details" }).click();
  const filters = page.getByRole("group", { name: "Template filters" });
  await filters.getByRole("combobox", { name: "Status" }).selectOption({ label: "Approved" });
  await expect(saved.getByRole("button", { name: /^appointment_offer/ })).toBeVisible();
  await expect(saved.getByRole("button", { name: /^service_feedback/ })).toHaveCount(0);
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
  expect(mutations).toEqual([]);
});

test("template AI is available when the account capability is enabled", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!, { templateAiCapability: true });
  await page.goto("/templates");
  const trigger = page.getByRole("button", { name: "Generate with AI" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Generate template variants" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await dialog.getByRole("textbox", { name: "Industry" }).fill("Retail");
  await dialog.getByRole("textbox", { name: "Goal" }).fill("Announce the weekend arrivals");
  await dialog.getByRole("combobox", { name: "Category" }).selectOption("UTILITY");
  await dialog.getByRole("button", { name: "Generate 3 variants" }).click();
  await expect(dialog.getByText("See what’s new this weekend.")).toBeVisible();
  await dialog.getByRole("button", { name: "Use this", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel(/^Body \(required/)).toHaveValue("See what’s new this weekend.");
  await expect(page.getByRole("combobox", { name: "Category", exact: true }).last()).toHaveValue("UTILITY");
  expect(mutations).toContainEqual(expect.objectContaining({ path: "/api/v1/templates/ai/generate", method: "POST" }));
});

test("saved templates show recorded usage and delivery totals", async ({ page, baseURL }) => {
  await mockMarketing(page, baseURL!);
  await page.goto("/templates");
  const template = page.getByRole("button", { name: /^service_feedback/ });
  await expect(template).toContainText("11 sent");
  await template.click();
  const performance = page.getByRole("region", { name: "Recorded template sends" });
  await expect(performance.locator("dl")).toHaveText(/Attempts12Sent11Delivered10Read7Failed1/);
});

test("closing or switching away from a template preview gives the library a fresh start", async ({ page, baseURL }) => {
  await mockMarketing(page, baseURL!);
  await page.goto("/templates?view=library");
  const library = page.getByRole("region", { name: "Template library" });
  const preview = library.getByRole("complementary", { name: "Message preview" });
  await preview.getByRole("button", { name: "Close template preview" }).click();
  await expect(preview).toHaveCount(0);
  await library.getByRole("button", { name: /order confirmation/i }).first().click();
  await expect(preview).toBeVisible();
  await library.getByRole("searchbox").fill("order confirmation");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "hidden");
  });
  await expect(library).toHaveCount(0);
  await expect(page).toHaveURL(/\/templates$/);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await expect(library.getByRole("searchbox")).toHaveValue("");
});

test("template library combines industry and format filters before opening a draft", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.goto("/templates");
  await page.getByRole("button", { name: "Library", exact: true }).click();
  const library = page.getByRole("region", { name: "Template library" });
  await expect(library.getByText(/^\d+ editable starters/)).toBeVisible();
  const industries = library.getByRole("group", { name: "Industry" });
  await expect(industries.getByRole("button", { name: "All templates" })).toHaveAttribute("aria-pressed", "true");
  await expect(industries.getByRole("button", { name: "E-commerce" })).toBeVisible();
  await industries.getByRole("button", { name: "Clinic", exact: true }).click();
  await library.getByLabel("Language").selectOption("en_US");
  await library.getByRole("searchbox", { name: "Search templates" }).fill("Clinic visit confirmation");
  await library.getByLabel("Format").selectOption({ label: "Text only" });
  await expect(library.getByText("No starters match your filters.")).toBeVisible();
  await library.getByLabel("Format").selectOption({ label: "With reply buttons" });
  await expect(library.getByRole("status")).toHaveText("1 starter");
  const preview = library.getByRole("complementary", { name: "Message preview" });
  await expect(preview.getByText("WhatsApp Business", { exact: true })).toBeVisible();
  await expect(preview.getByText("Need help", { exact: true })).toBeVisible();
  await library.getByRole("link", { name: "Use this template" }).click();
  await expect(page).toHaveURL(/\/templates\/create\?starter=clinic-visit$/, { timeout: 15_000 });
  await expect(page.getByText(/your visit is confirmed/i).last()).toBeVisible();
  expect(mutations).toEqual([]);
});

test("commerce message starters are searchable and open with their provider-specific samples", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.goto("/templates?view=library");
  const library = page.getByRole("region", { name: "Template library" });
  const search = library.getByRole("searchbox", { name: "Search templates" });
  for (const provider of ["Shopify", "WooCommerce", "Shiprocket"]) {
    await search.fill(provider);
    await expect(library.getByRole("list", { name: "Starter templates" }).getByRole("button", { name: new RegExp(provider, "i") }).first()).toBeVisible();
  }
  await library.getByRole("button", { name: /Shiprocket shipment dispatched/i }).click();
  await expect(library.getByRole("complementary", { name: "Message preview" })).toContainText("AWB80342");
  await library.getByRole("link", { name: "Use this template" }).click();
  await expect(page).toHaveURL(/\/templates\/create\?starter=shiprocket-template-shipment-dispatched$/);
  await expect(page.getByLabel("Body {{2}}")).toHaveValue("AWB80342");
  expect(mutations).toEqual([]);
});

test("new template opens Basics directly and previews supported formats before Compose", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("nx-theme", "dark"));
  await page.goto("/templates/create");
  const basics = page.getByRole("region", { name: "Template basics" });
  await expect(page.locator("[data-portal-appearance]")).toHaveAttribute("data-portal-appearance", "dark");
  await basics.getByRole("link", { name: "Browse ready templates" }).click();
  await expect(page.getByRole("link", { name: "Use this template" })).toBeVisible();
  await page.goBack();
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await expect(next).toBeDisabled();
  await basics.getByRole("textbox", { name: "Template name" }).fill("collection_preview");
  const format = page.getByRole("group", { name: "Template type" });
  const preview = page.getByRole("region", { name: "Phone preview" });
  await expect(format.getByRole("button", { name: "Standard", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(preview).toContainText("Hi Asha, we're running a special offer");
  await format.getByRole("button", { name: "Carousel", exact: true }).click();
  await expect(preview).toContainText("Featured collection");
  await expect(preview).toContainText("New arrivals");
  const catalogue = format.getByRole("button", { name: "Catalogue", exact: true });
  await catalogue.click();
  await expect(catalogue).toHaveCSS("background-color", "rgb(22, 48, 31)");
  await expect(preview.getByRole("heading", { name: "Catalogue preview" })).toBeVisible();
  await expect(preview).toContainText("View catalog");
  await expect(preview).toContainText("Full catalogue or multi-product layout");
  expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(390);
  await next.click();
  await expect(page.getByRole("region", { name: "Message editor" })).toContainText("Marketing · Catalogue");
  await expect(page.getByRole("textbox", { name: "Template body" })).toHaveValue("");
  await expect(preview).toContainText("View catalog");
  expect(mutations).toEqual([]);
});

test("template name suggestions insert separate Meta header and body examples", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.addInitScript(() => localStorage.setItem("nx-theme", "dark"));
  await page.goto("/templates/create?starter=clinic-visit");
  await page.getByLabel("Header type").selectOption("TEXT");
  const header = page.getByRole("textbox", { name: "Header text" });
  await header.fill("Hello ");
  await page.getByRole("button", { name: "Add header variable" }).press("Enter");
  await page.getByRole("menuitem", { name: /First name/ }).click();
  await expect(header).toHaveValue("Hello {{1}}");
  await expect(page.getByLabel("Header {{1}}")).toHaveValue("Asha");

  const body = page.getByRole("textbox", { name: "Template body" });
  await body.fill("Dear Ms. ");
  await page.getByRole("button", { name: "Body variable suggestions" }).click();
  await page.getByRole("menuitem", { name: /Last name/ }).click();
  await expect(body).toHaveValue("Dear Ms. {{1}}");
  await expect(page.getByLabel("Body {{1}}")).toHaveValue("Sharma");
  await page.getByLabel("Body {{1}}").fill("Patel");
  const preview = page.getByRole("region", { name: "Phone preview" });
  await expect(preview).toContainText("Hello Asha");
  await expect(preview).toContainText("Dear Ms. Patel");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page).toHaveURL(/\/templates\?draft=new-template$/);
  const savedDraft = page.getByRole("dialog", { name: "Template details" });
  await expect(savedDraft).toContainText("Dear Ms. {{1}}");
  await expect(savedDraft.getByRole("textbox")).toHaveCount(0);
  await expect(savedDraft.getByRole("button", { name: "Publish", exact: true })).toBeEnabled();
  expect(mutations).toContainEqual(expect.objectContaining({
    path: "/api/v1/templates", method: "POST", body: expect.objectContaining({
      headerText: "Hello {{1}}", bodyText: "Dear Ms. {{1}}", samples: { body: ["Patel"], header: "Asha" },
    }),
  }));
});

test("the expanded starter library opens a Gujarati draft with samples and reply buttons", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.goto("/templates");
  await page.getByRole("button", { name: "Library", exact: true }).click();
  const library = page.getByRole("region", { name: "Template library" });
  await library.getByRole("searchbox", { name: "Search templates" }).fill("events");
  await library.getByRole("group", { name: "Industry" }).getByRole("button", { name: "Events", exact: true }).click();
  await library.getByLabel("Language").selectOption({ label: "Gujarati" });
  await library.getByLabel("Category").selectOption({ label: "Marketing" });
  await library.getByLabel("Format").selectOption({ label: "With reply buttons" });
  await expect(library.getByRole("status")).toHaveText("1 starter");
  await expect(library.getByText(/નમસ્તે લીના, મેકર્સ મેળો/)).toBeVisible();
  await expect(library.getByText("માહિતી મોકલો", { exact: true })).toBeVisible();
  await library.getByRole("link", { name: "Use this template" }).click();
  await expect(page).toHaveURL(/\/templates\/create\?starter=event-invitation-gu$/);
  await expect(page.getByRole("region", { name: "Message editor" })).toContainText("Gujarati");
  await expect(page.getByLabel("Body {{1}}")).toHaveValue("લીના");
  await expect(page.getByRole("region", { name: "Phone preview" })).toContainText("માહિતી મોકલો");
  expect(mutations).toEqual([]);
});

test("template preview keeps header and body examples independent", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.goto("/templates/create?starter=clinic-visit");
  await page.getByLabel("Header type").selectOption("TEXT");
  await page.getByLabel("Header text").fill("Clinic {{1}}");
  const body = page.getByLabel("Template body");
  await body.fill("Hello ");
  await page.getByRole("button", { name: /Add Variable/ }).click();
  await expect(body).toHaveValue("Hello {{1}}");
  await body.fill("Hi {{ 1 }}, your visit is confirmed.");
  await page.getByLabel("Header {{1}}").fill("North <Branch>");
  await page.getByLabel("Body {{1}}").fill("Asha");
  const preview = page.getByRole("region", { name: "Phone preview" });
  await expect(preview).toContainText("Clinic North <Branch>");
  await expect(preview).toContainText("Hi Asha, your visit is confirmed.");
  expect(mutations).toEqual([]);
});

test("template action menu works by keyboard on a narrow screen", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/templates/create?starter=clinic-visit");
  const addButton = page.getByRole("button", { name: "Add a button" });
  await addButton.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(addButton).toBeFocused();
  await addButton.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Visit website" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Phone preview" })).toContainText("Visit website");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(mutations).toEqual([]);
});

test("A saved template is read-only and publishes only through the Meta review action", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.goto("/templates");
  await page.getByRole("button", { name: /^service_feedback/ }).click();
  const detail = page.getByRole("dialog", { name: "Template details" });
  await expect(detail).toContainText(savedTemplate.bodyText);
  await expect(detail.getByRole("textbox")).toHaveCount(0);
  await expect(detail.getByRole("button", { name: /Save draft|Predict approval/ })).toHaveCount(0);
  const publish = detail.getByRole("button", { name: "Publish", exact: true });
  await expect(detail.getByRole("button", { name: "Delete template" })).toBeEnabled();
  expect(mutations).toEqual([]);
  await publish.click();
  await expect(detail.getByText("In review", { exact: true })).toBeVisible();
  await expect(publish).toHaveCount(0);
  expect(mutations).toEqual([{ path: "/api/v1/templates/template-draft/submit", method: "POST", body: {} }]);
  page.once("dialog", (dialog) => dialog.accept());
  await detail.getByRole("button", { name: "Delete template" }).click();
  await expect(detail).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^service_feedback/ })).toHaveCount(0);
});

test("a workspace operator can stop a scheduled send without queuing a broadcast", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.goto("/campaigns");
  const campaignRow = page.getByRole("row").filter({ hasText: "Appointment offer" });
  const stopSchedule = campaignRow.getByRole("button", { name: "Stop schedule" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await stopSchedule.click();
  await expect(stopSchedule).toBeVisible();
  expect(mutations).toEqual([]);

  page.once("dialog", (dialog) => dialog.accept());
  await stopSchedule.click();
  await expect(page.getByText("Scheduled send stopped. The campaign is paused and can be sent manually.")).toBeVisible();
  await expect(campaignRow.getByText("PAUSED", { exact: true })).toBeVisible();
  await expect(campaignRow.getByRole("button", { name: "Resume now" })).toBeVisible();
  await expect(stopSchedule).toHaveCount(0);
  expect(mutations).toEqual([{ path: "/api/v1/campaigns/campaign-a/stop-schedule", method: "POST", body: null }]);
});

test("stopping a recurring broadcast stops future runs and keeps results from completed runs", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!, { includeRepeatSeries: true });
  await page.goto("/campaigns");
  const firstRun = page.getByRole("row").filter({ hasText: "Run 1 of 4" });
  const secondRun = page.getByRole("row").filter({ hasText: "Run 2 of 4" });
  const thirdRun = page.getByRole("row").filter({ hasText: "Run 3 of 4" });
  const fourthRun = page.getByRole("row").filter({ hasText: "Run 4 of 4" });
  const stopSeries = thirdRun.getByRole("button", { name: "Stop future runs" });
  const delivered = page.locator("dl[aria-label='Campaign totals'] div").filter({ hasText: "Delivered" }).locator("dd");
  await expect(delivered).toHaveText(/^9\s*75% of sent$/);
  await page.getByLabel("More campaign statuses").selectOption("SKIPPED");
  await expect(secondRun).toContainText("SKIPPED");
  await expect(secondRun).toContainText("Send window elapsed");
  await expect(thirdRun).toHaveCount(0);
  await page.getByRole("group", { name: "Campaign status" }).getByRole("button", { name: "All", exact: true }).click();
  await expect(thirdRun).toContainText("Asia/Kolkata");
  await expect(thirdRun.getByRole("button", { name: /Send now/i })).toHaveCount(0);
  page.once("dialog", (dialog) => dialog.dismiss());
  await stopSeries.click();
  await expect(stopSeries).toBeVisible();
  expect(mutations).toEqual([]);

  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("Stop all future runs");
    await dialog.accept();
  });
  await stopSeries.click();
  await expect(page.getByText(/Future runs stopped/)).toBeVisible();
  await expect(firstRun).toContainText("COMPLETED");
  await expect(firstRun.getByRole("cell", { name: /^9\s*75%$/ })).toBeVisible();
  await expect(secondRun).toContainText("SKIPPED");
  for (const row of [thirdRun, fourthRun]) {
    await expect(row).toContainText("PAUSED");
    await expect(row.getByRole("button", { name: /Stop future runs|Resume now/ })).toHaveCount(0);
  }
  expect(mutations).toEqual([{ path: "/api/v1/campaigns/repeat-3/stop-schedule", method: "POST", body: null }]);
});

test("broadcast review preserves the saved draft after a failed queue request", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.goto("/broadcast/create");
  await page.getByLabel("Campaign name").fill("Quarterly offer");
  await page.getByRole("radio", { name: "Send now" }).check();
  await page.getByRole("button", { name: "Continue to audience" }).click();
  await page.getByLabel("Contact group", { exact: true }).selectOption("group-a");
  await page.getByRole("button", { name: "Continue to message" }).click();
  await page.getByRole("button", { name: /Template Pick an approved template/ }).click();
  const template = page.getByRole("dialog", { name: "Choose a message template" });
  await expect(template.getByRole("button", { name: /pending_offer/ })).toHaveCount(0);
  await template.getByRole("button", { name: /appointment_offer/ }).click();
  await page.getByLabel("Text for {{1}}").fill("Guest");
  await expect(page.getByText("Hi Guest, an offer for your next appointment.")).toBeVisible();
  await page.getByRole("button", { name: "Continue to review" }).click();
  const queue = page.getByRole("button", { name: "Queue broadcast" });
  await expect(queue).toBeDisabled();
  expect(mutations).toEqual([]);
  await page.getByRole("checkbox", { name: /I reviewed the audience/ }).check();
  await queue.click();
  await expect(page.getByRole("alert").filter({ hasText: "Queue is temporarily unavailable." })).toContainText("The draft is saved.");
  await expect(queue).toBeDisabled();
  expect(mutations).toEqual([
    { path: "/api/v1/campaigns", method: "POST", body: { name: "Quarterly offer", type: "BROADCAST", templateId: "template-a", audience: { groupIds: ["group-a"], bodyParams: ["Guest"] }, showInInbox: true } },
    { path: "/api/v1/campaigns/new-campaign/send", method: "POST", body: {} },
  ]);
  await expect(page.getByRole("link", { name: "Open campaigns" })).toHaveAttribute("href", "/dashboard/campaigns");
});

test("New campaign opens the template library separately and can refresh its approved templates", async ({ page, baseURL }) => {
  let approved = false;
  const mutations = await mockMarketing(page, baseURL!, { hasApprovedTemplate: () => approved });
  await page.goto("/broadcast/create");
  await expect(page.getByRole("heading", { name: "New campaign" })).toBeVisible();
  await page.getByLabel("Campaign name").fill("Keep this draft");
  await page.getByRole("button", { name: "Continue to audience" }).click();
  await page.getByLabel("Contact group", { exact: true }).selectOption("group-a");
  await page.getByRole("button", { name: "Continue to message" }).click();
  const libraryLink = page.getByRole("link", { name: "Open template library" });
  await expect(libraryLink).toHaveAttribute("target", "_blank");
  await expect(libraryLink).toHaveAttribute("href", "/templates?view=library");
  await expect(page.getByText("1 draft", { exact: true })).toBeVisible();
  await expect(page.getByText("1 in review", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sync with Meta", exact: true }).click();
  await expect(page.getByRole("region", { name: "No approved templates yet" }).getByRole("alert")).toContainText("Connect your WhatsApp Business account");
  await expect(page.getByRole("button", { name: "Continue to review" })).toBeDisabled();
  approved = true;
  await page.getByRole("button", { name: "Refresh templates" }).click();
  await page.getByRole("button", { name: /Template Pick an approved template/ }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: /appointment_offer/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await expect(page.getByLabel("Campaign name")).toHaveValue("Keep this draft");
  expect(mutations).toEqual([{ path: "/api/v1/templates/sync", method: "POST", body: {} }]);

  await page.goto("/templates?view=library");
  await expect(page.getByRole("heading", { name: "Message preview" })).toBeVisible();
  expect(mutations).toEqual([{ path: "/api/v1/templates/sync", method: "POST", body: {} }]);
});

test("Campaign Message step links to WhatsApp setup when the account has no connection", async ({ page, baseURL }) => {
  await mockMarketing(page, baseURL!, { hasApprovedTemplate: () => false });
  const origin = new URL(baseURL!).origin;
  await page.route("**/api/v1/whatsapp/config", (route) => {
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization", "Access-Control-Allow-Methods": "GET, OPTIONS" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    return route.fulfill({ headers, json: { success: true, data: { wabaId: null, hasAccessToken: false } } });
  });
  await page.goto("/broadcast/create");
  await page.getByLabel("Campaign name").fill("No WhatsApp connection");
  await page.getByRole("button", { name: "Continue to audience" }).click();
  await page.getByLabel("Contact group", { exact: true }).selectOption("group-a");
  await page.getByRole("button", { name: "Continue to message" }).click();
  await expect(page.getByRole("link", { name: "Connect WhatsApp", exact: true })).toHaveAttribute("href", "/whatsapp-settings#primary-connection");
  await expect(page.getByRole("button", { name: "Sync with Meta", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Continue to review" })).toBeDisabled();
});

test.describe("broadcast timing", () => {
  test.use({ timezoneId: "Asia/Kolkata" });

  for (const capability of [false, null]) {
    test(`one-time scheduling remains available when recurring schedules are ${capability === null ? "unavailable" : "disabled"}`, async ({ page, baseURL }) => {
      const mutations = await mockMarketing(page, baseURL!, { recurrenceCapability: capability });
      const capabilityResponse = page.waitForResponse((response) => response.url().endsWith("/api/v1/campaigns/capabilities") && response.request().method() === "GET");
      await page.goto("/broadcast/create");
      await capabilityResponse;
      await page.getByLabel("Campaign name").fill("One-time only");
      await page.getByRole("radio", { name: "Schedule", exact: true }).check();
      await page.getByLabel("Date and time").fill("2099-11-12T09:30");
      await expect(page.getByRole("checkbox", { name: "Repeat this broadcast" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Continue to audience" })).toBeEnabled();
      expect(mutations).toEqual([]);
    });
  }

  test("a scheduled broadcast saves local time as UTC and skips immediate dispatch", async ({ page, baseURL }) => {
    const mutations = await mockMarketing(page, baseURL!);
    await page.goto("/broadcast/create");
    await page.getByLabel("Campaign name").fill("Scheduled offer");
    await page.getByRole("radio", { name: "Schedule", exact: true }).check();
    await page.getByLabel("Date and time").fill("2099-11-12T09:30");
    await expect(page.getByText(/Times use your browser time zone/)).toContainText(/Asia\/(Kolkata|Calcutta)/);
    const repeat = page.getByRole("checkbox", { name: "Repeat this broadcast" });
    await expect(repeat).not.toBeChecked();
    await expect(repeat).toHaveCSS("width", "20px");
    await page.getByRole("button", { name: "Continue to audience" }).click();
    await page.getByRole("radio", { name: "Paste numbers" }).check();
    await page.getByLabel("Recipient phone numbers").fill("+12025550101\n+1 (202) 555-0101\ninvalid");
    await expect(page.getByText(/1 unique number/)).toContainText("1 duplicate removed");
    await page.getByRole("button", { name: "Continue to message" }).click();
    await page.getByRole("button", { name: /Template Pick an approved template/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /appointment_offer/ }).click();
    await page.getByLabel("Text for {{1}}").fill("Guest");
    await page.getByRole("button", { name: "Continue to review" }).click();
    await page.getByRole("checkbox", { name: /I reviewed the audience/ }).check();
    await page.getByRole("button", { name: "Schedule broadcast" }).click();
    await expect.poll(() => mutations).toEqual([{
      path: "/api/v1/campaigns", method: "POST", body: {
        name: "Scheduled offer", type: "BROADCAST", templateId: "template-a",
        audience: { numbers: ["+12025550101"], bodyParams: ["Guest"] },
        scheduledFor: "2099-11-12T04:00:00.000Z", showInInbox: true,
      },
    }]);
    await expect(page).toHaveURL(/\/dashboard\/campaigns$/, { timeout: 10_000 });
  });

  test("a recurring broadcast reviews exact run times, requires a finite count, and schedules without sending now", async ({ page, baseURL }) => {
    const mutations = await mockMarketing(page, baseURL!);
    await page.goto("/broadcast/create");
    await page.getByLabel("Campaign name").fill("Three offers every two days");
    await page.getByRole("radio", { name: "Schedule", exact: true }).check();
    await page.getByLabel("Date and time").fill("2099-11-12T09:30");
    await page.getByRole("checkbox", { name: "Repeat this broadcast" }).check();
    const next = page.getByRole("button", { name: "Continue to audience" });
    const count = page.getByLabel("Total runs");
    await expect(next).toBeDisabled();
    for (const invalid of ["1", "25", "2.5"]) {
      await count.fill(invalid);
      await expect(next).toBeDisabled();
    }
    await count.fill("3");
    await page.getByLabel("Repeat frequency").selectOption("DAILY");
    const interval = page.getByLabel("Repeat every (days)");
    await interval.fill("13");
    await expect(next).toBeDisabled();
    await interval.fill("2");
    await next.click();
    await expect(page.getByText(/Current group membership and recipient eligibility/)).toBeVisible();
    await page.getByRole("radio", { name: "Paste numbers" }).check();
    await expect(page.getByText(/Each run uses the same list/)).toBeVisible();
    await page.getByRole("radio", { name: "Saved contact group" }).check();
    await page.getByLabel("Contact group", { exact: true }).selectOption("group-a");
    await page.getByRole("button", { name: "Continue to message" }).click();
    await expect(page.getByRole("switch", { name: "A/B test" })).toHaveCount(0);
    await page.getByRole("button", { name: /Template Pick an approved template/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: /appointment_offer/ }).click();
    await page.getByLabel("Text for {{1}}").fill("Guest");
    await page.getByRole("button", { name: "Continue to review" }).click();
    await expect(page.getByText("Every 2 days at the same local time · 3 total runs")).toBeVisible();
    const runTimes = page.locator("details").filter({ hasText: /Upcoming runs/ });
    await runTimes.locator("summary").click();
    await expect(runTimes.locator("time")).toHaveCount(3);
    await expect(runTimes.locator("time").last()).toHaveAttribute("datetime", "2099-11-16T04:00:00.000Z");
    const schedule = page.getByRole("button", { name: "Schedule recurring broadcast" });
    await expect(schedule).toBeDisabled();
    expect(mutations).toEqual([]);
    await page.getByRole("checkbox", { name: /I reviewed the audience/ }).check();
    await schedule.click();
    await expect(page).toHaveURL(/\/dashboard\/campaigns$/);
    expect(mutations).toEqual([{
      path: "/api/v1/campaigns", method: "POST", body: {
        name: "Three offers every two days", type: "BROADCAST", templateId: "template-a",
        audience: { groupIds: ["group-a"], bodyParams: ["Guest"] },
        scheduledFor: "2099-11-12T04:00:00.000Z", showInInbox: true,
        recurrence: { frequency: "DAILY", interval: 2, totalRuns: 3, timeZone: expect.stringMatching(/^Asia\/(Kolkata|Calcutta)$/) },
      },
    }]);
  });
});

test("a recurring broadcast cannot schedule a run at a skipped daylight-saving time", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ timezoneId: "America/New_York", baseURL });
  try {
    const page = await context.newPage();
    await mockMarketing(page, baseURL!);
    await page.goto("/broadcast/create");
    await page.getByLabel("Campaign name").fill("DST boundary");
    await page.getByRole("radio", { name: "Schedule", exact: true }).check();
    // March 8, 2099 is the second Sunday in March, when 02:30 does not exist here.
    await page.getByLabel("Date and time").fill("2099-03-07T02:30");
    await page.getByRole("checkbox", { name: "Repeat this broadcast" }).check();
    await page.getByLabel("Repeat frequency").selectOption("DAILY");
    await page.getByLabel("Total runs").fill("2");
    await expect(page.getByText(/A run lands at a time skipped by daylight saving/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue to audience" })).toBeDisabled();
    await page.getByLabel("Date and time").fill("2099-03-07T03:30");
    await expect(page.getByRole("button", { name: "Continue to audience" })).toBeEnabled();
  } finally {
    await context.close();
  }
});

test("archived drip sequence can be restored to draft", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  let status = "ARCHIVED";
  await page.route("**/api/v1/drip-sequences", route => route.request().method() === "OPTIONS" ? route.fallback() : route.fulfill({
    headers: { "Access-Control-Allow-Origin": new URL(baseURL!).origin, "Access-Control-Allow-Headers": "Authorization" },
    json: { success: true, data: [{ ...sequence, status }] },
  }));
  await page.route("**/api/v1/drip-sequences/sequence-a", async route => {
    if (route.request().method() !== "PATCH") return route.fallback();
    status = route.request().postDataJSON().status;
    return route.fallback();
  });
  await page.goto("/drip-sequences");
  await page.getByRole("combobox", { name: "Sequence status" }).selectOption("ARCHIVED");
  await page.getByRole("button", { name: "Unarchive" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sequence restored to drafts" })).toBeVisible();
  await page.getByRole("combobox", { name: "Sequence status" }).selectOption("DRAFT");
  await expect(page.getByRole("button", { name: "Activate" })).toBeVisible();
  expect(mutations).toContainEqual({ path: "/api/v1/drip-sequences/sequence-a", method: "PATCH", body: { status: "DRAFT" } });
});

test("drip CSV enrollment is available only after activation and displays the server result", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.goto("/dashboard/workflow-builder");
  await expect(page.getByRole("heading", { name: "Drip sequences" })).toBeVisible();
  const emptyDraft = page.locator("article").filter({ hasText: "Empty draft" });
  await expect(emptyDraft.getByRole("button", { name: "Activate" })).toBeDisabled();
  await expect(emptyDraft.getByRole("button", { name: "Enroll contacts" })).toHaveCount(0);

  await page.getByRole("button", { name: "Enroll contacts" }).click();
  const dialog = page.getByRole("dialog", { name: "Enroll contacts" });
  await dialog.getByLabel("Contact CSV").setInputFiles({
    name: "contacts.csv", mimeType: "text/csv", buffer: Buffer.from("name,phone\nOne,+12025550101\nTwo,+12025550102\nAgain,+12025550101"),
  });
  await expect(dialog.getByText(/2 unique numbers/)).toBeVisible();
  await dialog.getByRole("button", { name: "Enroll contacts" }).click();
  await expect(page.getByText("Enrollment processed for 1 of 2 submitted numbers.")).toBeVisible();
  expect(mutations).toEqual([
    { path: "/api/v1/drip-sequences/sequence-a/enroll-numbers", method: "POST", body: { numbers: ["+12025550101", "+12025550102"] } },
  ]);
});

test("drip step edits preserve the saved language and template values", async ({ page, baseURL }) => {
  const mutations = await mockMarketing(page, baseURL!);
  await page.goto("/drip-sequences/sequence-a/edit");
  const messageValue = page.getByLabel("Message value {{1}}");
  await expect(messageValue).toHaveValue("Existing guest");
  await expect(page.getByText("Delay before this message")).toBeVisible();
  await page.getByRole("spinbutton", { name: "Delay value" }).fill("2");
  await page.getByRole("button", { name: "Save sequence" }).click();
  await expect(page).toHaveURL(/\/drip-sequences$/);
  expect(mutations).toEqual([{
    path: "/api/v1/drip-sequences/sequence-a",
    method: "PATCH",
    body: { steps: [{ delayHours: 48, templateId: "template-a", languageCode: "en_GB", bodyParams: ["Existing guest"] }] },
  }]);
});

test("starter template cards keep their text inside the card at every width", async ({ page, baseURL }) => {
  await mockMarketing(page, baseURL!);
  for (const width of [1280, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/templates?view=library");
    const cards = page.getByRole("list", { name: "Starter templates" }).getByRole("button");
    await expect(cards.first()).toBeVisible();
    const spilling = await cards.evaluateAll((buttons) => buttons.filter((button) => {
      const card = button.getBoundingClientRect();
      return [...button.querySelectorAll("span")].some((span) => {
        const text = span.getBoundingClientRect();
        return text.bottom > card.bottom + 1 || text.right > card.right + 1 || text.left < card.left - 1;
      });
    }).map((button) => button.textContent));
    expect(spilling, `cards at ${width}px`).toEqual([]);
  }
});
