import { expect, test, type Page } from "@playwright/test";

const endpoint = "/api/v1/review-requests";
type ReviewInput = {
  name: string;
  businessName: string;
  reviewUrl: string;
  scheduledFor?: string;
  numbers: string[];
  bodyParams: string[];
  consentConfirmed: boolean;
};

async function reviewFixture(page: Page, baseURL: string, options: { ready?: boolean; partner?: boolean } = {}) {
  const origin = new URL(baseURL).origin;
  const creations: ReviewInput[] = [];
  const queued: string[] = [];
  const totals = { recipients: 2, customers: 1, batches: 1, sent: 1, delivered: 1, read: 1, failed: 1, refundedCredits: 562 };
  let queuedSuccessfully = false;
  await page.addInitScript(() => {
    localStorage.setItem("nx_access", "review-requests-fixture");
    localStorage.setItem("nx-theme", "dark");
  });
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    if (url.pathname === "/api/v1/auth/me") return success({
      user: {
        id: "operator", tenantId: "workspace", name: "Owner", email: "owner@example.test",
        role: options.partner ? "WHITE_LABEL_ADMIN" : "BUSINESS_ADMIN",
        ...(options.partner && { partnerRole: "OWNER" }),
      },
      features: { campaigns: true },
      products: { campaigns: true },
    });
    if (url.pathname === "/api/v1/partner/review-requests") {
      return success({ totals,
        customers: [{ tenantId: "customer", tenantName: "Rose Dental", ownership: "NEXAFLOW_OWNED", ...totals }] });
    }
    if (url.pathname === endpoint + "/config") return success({
      sender: {
        billing: "META_DIRECT", configured: options.ready !== false,
        displayPhoneNumber: options.ready === false ? null : "+91 90000 00001", phoneNumberId: "meta-id",
        error: options.ready === false ? "Connect and verify your own WhatsApp number." : null,
      },
      templates: options.ready === false ? [] : [
        { id: "review", name: "review_invitation", language: "en", bodyText: "Review {{1}} at {{2}} and thank {{3}}.", variableCount: 3 },
      ],
    });
    if (url.pathname === endpoint && request.method() === "POST") {
      creations.push(request.postDataJSON());
      return success({ id: "batch-" + creations.length, acceptedRecipients: 1, invalidInputCount: 1 });
    }
    if (url.pathname === endpoint + "/batch-1/send") {
      queued.push("batch-1");
      if (queued.length === 1) return route.fulfill({ headers, status: 503, json: { success: false } });
      queuedSuccessfully = true;
      return success({ dispatched: true });
    }
    if (url.pathname === endpoint) return success({
      totals, campaigns: creations.map((item, index) => ({
        id: "batch-" + (index + 1), name: item.name, status: item.scheduledFor ? "SCHEDULED" : queuedSuccessfully ? "COMPLETED" : "DRAFT",
        scheduledFor: item.scheduledFor, createdAt: "2026-11-28T10:00:00.000Z", totalContacts: 1,
        template: { name: "review_invitation", language: "en" }, sent: 1, delivered: 0, read: 0, failed: 1,
      })),
    });
    if (url.pathname === endpoint + "/batch-1") return success({
      id: "batch-1", pagination: { page: 1, total: 1, totalPages: 1 },
      messages: [{ id: "attempt", status: "FAILED", failureReason: "Provider unavailable", refundCredits: 562,
        conversation: { contact: { name: "Customer", phoneNumber: "+919876543210" } } }],
    });
    return route.fulfill({ headers, status: 404, json: { success: false } });
  });
  return { creations, queued };
}

test("Customer asks for reviews from their Meta number and recovers a saved batch after a queue error", async ({ page, baseURL }) => {
  const events = await reviewFixture(page, baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/review-requests");
  const sender = page.getByRole("region", { name: "Your WhatsApp sender" });
  await expect(sender).toContainText("+91 90000 00001");
  await expect(sender).toContainText("Meta bills message charges directly.");
  await expect(sender.getByRole("link", { name: "Open WhatsApp settings" })).toHaveAttribute("href", "/whatsapp-settings");

  const form = page.getByRole("region", { name: "Create a review request" });
  const numbers = form.getByRole("textbox", { name: "Customer WhatsApp numbers" });
  const consent = form.getByRole("checkbox", { name: "Every recipient opted in to receive this WhatsApp review request." });
  await form.getByRole("textbox", { name: "Business name" }).fill("Rose Dental");
  await form.getByRole("textbox", { name: "Review link" }).fill("https://reviews.example.test/rose");
  await form.getByRole("textbox", { name: "Template variable 3" }).pressSequentially("our team");
  await expect(form).toContainText("Review Rose Dental at https://reviews.example.test/rose and thank our team.");
  await numbers.fill("+919876543210\n+919876543210");
  await expect(form).toContainText("1 unique · 1 invalid or duplicate");
  await expect(form.getByText(/wallet|credit/i)).toHaveCount(0);
  await form.getByRole("button", { name: "Send review requests", exact: true }).click();
  expect(events.creations).toHaveLength(0);
  await consent.check();
  await form.getByRole("button", { name: "Send review requests", exact: true }).click();
  await expect(page.getByText("The request was saved as a draft. Select Send batch in the report to retry.")).toBeVisible();
  const report = page.getByRole("region", { name: "Campaign report" });
  await report.getByRole("button", { name: "Send batch" }).click();
  await expect(page.getByText("Review requests queued. Follow delivery in the campaign report.")).toBeVisible();
  expect(events.creations).toHaveLength(1);
  expect(events.creations[0]).toMatchObject({
    businessName: "Rose Dental", reviewUrl: "https://reviews.example.test/rose",
    bodyParams: ["Rose Dental", "https://reviews.example.test/rose", "our team"],
    numbers: ["+919876543210", "+919876543210"], consentConfirmed: true,
  });
  expect(events.queued).toEqual(["batch-1", "batch-1"]);
  await report.getByRole("button", { name: "View recipient report" }).click();
  await expect(report.getByText("Provider unavailable")).toBeVisible();
  await expect(report.getByRole("columnheader", { name: /credit/i })).toHaveCount(0);

  await numbers.fill("+919000000002");
  await form.getByRole("button", { name: "Schedule", exact: true }).click();
  await form.getByLabel("Scheduled date and time").fill("2099-12-25T10:30");
  await consent.check();
  await form.getByRole("button", { name: "Schedule review requests", exact: true }).click();
  await expect(report.getByText("SCHEDULED", { exact: true })).toBeVisible();
  expect(events.creations[1].scheduledFor).toMatch(/^2099-12-/);
  expect(events.queued).toHaveLength(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("unverified customers see WhatsApp setup and cannot queue a review request", async ({ page, baseURL }) => {
  const events = await reviewFixture(page, baseURL!, { ready: false });
  await page.goto("/review-requests");
  await expect(page.getByText("Connect and verify your own WhatsApp number.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open WhatsApp settings" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send review requests", exact: true })).toBeDisabled();
  expect(events.creations).toEqual([]);
  expect(events.queued).toEqual([]);
});

test("Partner review usage shows delivery totals without legacy billing fields", async ({ page, baseURL }) => {
  await reviewFixture(page, baseURL!, { partner: true });
  await page.goto("/partner/review-requests");
  await expect(page.getByRole("heading", { name: "Ask for Reviews usage" })).toBeVisible();
  const report = page.getByRole("region", { name: "Customer accounts" });
  await expect(report.getByRole("rowheader", { name: "Rose Dental" })).toBeVisible();
  await expect(report.getByRole("columnheader", { name: "Delivered" })).toBeVisible();
  await expect(report.getByText(/NEXAFLOW OWNED|credits|562/i)).toHaveCount(0);
});
