import { expect, test, type Page } from "@playwright/test";

const root = "/api/v1/admin/payments";
const timestamp = "2026-11-15T08:30:00.000Z";
const invoice = {
  id: "invoice-1", tenantId: "workspace-1", tenant: { name: "Example workspace", type: "DIRECT", status: "ACTIVE" },
  invoiceNumber: "INV-2611-0001", status: "paid", currency: "INR", amountInPaisa: 12_400,
  subtotalInPaisa: 12_000, taxInPaisa: 400, paymentOrderId: "payment-1", rechargeRequestId: null,
  dueAt: timestamp, paidAt: timestamp, createdAt: timestamp,
};

async function invoiceFixture(page: Page, baseURL: string, platformRole: "FINANCE" | "AUDITOR" | "SUPPORT") {
  const origin = new URL(baseURL).origin;
  const reads: URL[] = [];
  const updates: unknown[] = [];
  let savedTemplate = { issuerName: "Nexa Flow", footerText: "Contact billing for invoice questions." };
  await page.addInitScript(() => localStorage.setItem("nx_access", "admin-invoice-fixture"));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, PATCH, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const ok = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me":
        return ok({ user: { id: "invoice-user", name: "Example operator", email: "finance@example.test", role: "SUPER_ADMIN", platformRole } });
      case `${root}/invoices`:
        reads.push(url);
        if (url.searchParams.has("cursor")) return ok([{ ...invoice, id: "old-invoice", invoiceNumber: "INV-2610-0001" }]);
        return ok(Array.from({ length: 50 }, (_, index) => index === 0 ? invoice : { ...invoice, id: `invoice-${index + 1}`, invoiceNumber: `INV-2611-${String(index + 1).padStart(4, "0")}` }));
      case `${root}/invoice-template`:
        if (request.method() === "PATCH") {
          const changes = request.postDataJSON();
          updates.push(changes);
          savedTemplate = { ...savedTemplate, ...changes };
        }
        return ok(savedTemplate);
      case `${root}/invoice-template/pdf`:
      case `${root}/invoices/invoice-1/pdf`:
        expect(request.headers().authorization).toBe("Bearer admin-invoice-fixture");
        return route.fulfill({ headers, contentType: "application/pdf", body: "%PDF-1.4\nFixture PDF\n%%EOF" });
      default:
        return route.fulfill({ headers, status: 404, json: { success: false, error: { message: "Outside fixture." } } });
    }
  });
  return {
    reads, updates,
    changeTemplate: (changes: Partial<typeof savedTemplate>) => { savedTemplate = { ...savedTemplate, ...changes }; },
  };
}

test("Finance opens invoices from the sidebar, pages records, downloads PDFs and saves the template", async ({ page, baseURL }) => {
  const { reads, updates } = await invoiceFixture(page, baseURL!, "FINANCE");
  await page.goto("/invoices");
  const nav = page.getByRole("navigation", { name: "Super Admin navigation" });
  await expect(nav.getByRole("link", { name: "Invoices", exact: true })).toHaveAttribute("href", "/invoices");
  const records = page.getByRole("region", { name: "Invoice records" });
  await records.getByRole("combobox", { name: "Status" }).selectOption("paid");
  await records.getByRole("textbox", { name: "Workspace ID" }).fill("workspace-1");
  await records.getByRole("button", { name: "Apply filters" }).click();
  await expect.poll(() => reads.at(-1)?.searchParams.get("status")).toBe("paid");
  expect(reads.at(-1)?.searchParams.get("tenantId")).toBe("workspace-1");

  await records.getByRole("button", { name: invoice.invoiceNumber, exact: true }).press("Enter");
  const detail = page.getByRole("dialog", { name: invoice.invoiceNumber });
  await expect(detail.getByText("INR 4.00", { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await detail.getByRole("button", { name: "Download invoice PDF" }).click();
  expect((await download).suggestedFilename()).toBe("INV-2611-0001.pdf");
  await detail.getByRole("button", { name: "Close" }).click();

  await records.getByRole("button", { name: "Next", exact: true }).click();
  await expect(records.getByRole("button", { name: "INV-2610-0001" })).toBeVisible();
  expect(reads.at(-1)?.searchParams.get("cursor")).toBe("invoice-50");
  await records.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(records.getByRole("button", { name: invoice.invoiceNumber, exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Invoice template", exact: true }).click();
  const template = page.getByRole("region", { name: "Invoice template", exact: true });
  await template.getByLabel("Issuer name").fill("Example issuer");
  await template.getByLabel("Footer text").fill("Example finance contact");
  await expect(template.getByRole("article", { name: "Invoice preview" })).toContainText("Example issuer");
  await template.getByRole("button", { name: "Save template" }).click();
  await expect(template.getByRole("status")).toHaveText("Invoice template saved.");
  expect(updates).toEqual([{ issuerName: "Example issuer", footerText: "Example finance contact" }]);
  const preview = page.waitForEvent("download");
  await template.getByRole("button", { name: "Download saved sample PDF" }).click();
  expect((await preview).suggestedFilename()).toBe("invoice-template-sample.pdf");
});

test("Auditor can inspect an invoice template, while Support cannot open invoice records", async ({ page, context, baseURL }) => {
  const { updates } = await invoiceFixture(page, baseURL!, "AUDITOR");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/invoices");
  await page.getByRole("button", { name: "Invoice template", exact: true }).click();
  await expect(page.getByLabel("Issuer name")).toHaveAttribute("readonly", "");
  await expect(page.getByRole("button", { name: "Save template" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(updates).toEqual([]);

  const support = await context.newPage();
  const { reads } = await invoiceFixture(support, baseURL!, "SUPPORT");
  await support.goto("/invoices");
  await expect(support.getByRole("alert").filter({ hasText: "Your platform role cannot view invoice records." })).toBeVisible();
  expect(reads).toEqual([]);
});

test("Editing one template field preserves a concurrent change to the other", async ({ page, baseURL }) => {
  const { updates, changeTemplate } = await invoiceFixture(page, baseURL!, "FINANCE");
  await page.goto("/invoices");
  await page.getByRole("button", { name: "Invoice template", exact: true }).click();
  const issuerName = page.getByRole("textbox", { name: "Issuer name" });
  const footerText = page.getByRole("textbox", { name: "Footer text" });
  await expect(footerText).toHaveValue("Contact billing for invoice questions.");
  changeTemplate({ footerText: "Updated by another administrator." });
  await issuerName.fill("Updated issuer");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(footerText).toHaveValue("Updated by another administrator.");
  expect(updates).toEqual([{ issuerName: "Updated issuer" }]);
});
