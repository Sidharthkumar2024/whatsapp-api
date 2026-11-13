import { expect, test } from "@playwright/test";

test.use({ timezoneId: "America/Los_Angeles", viewport: { width: 390, height: 844 } });

test("public booking picks workspace slots and refreshes when another customer takes one", async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date("2026-11-14T02:00:00Z") });
  const tenant = { id: "test-tenant", name: "Test Salon", logoUrl: null, brandColors: null };
  const service = { id: "service-a", name: "Consultation", description: null, durationMinutes: 30, priceInPaisa: 20000 };
  const availability = { configured: true, timezone: "Asia/Kolkata" };
  const morning = { startsAt: "2026-11-14T03:30:00.000Z", localDate: "2026-11-14", localTime: "09:00" };
  const later = { startsAt: "2026-11-14T04:00:00.000Z", localDate: "2026-11-14", localTime: "09:30" };
  const submissions: Array<{ serviceId: string; scheduledAt: string }> = [];
  const origin = new URL(baseURL!).origin;
  await page.route("**/public/booking/test-tenant**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname.endsWith("/slots")) {
      expect(url.searchParams.get("serviceId")).toBe(service.id);
      expect(url.searchParams.get("from")).toBe("2026-11-14");
      return route.fulfill({ headers, json: { success: true, data: { ...availability, slots: submissions.length ? [later] : [morning, later] } } });
    }
    if (request.method() === "POST") {
      submissions.push(request.postDataJSON());
      if (submissions.length === 1) return route.fulfill({ status: 409, headers, json: { success: false, error: { message: "That time is not available." } } });
      return route.fulfill({ status: 201, headers, json: { success: true, data: { scheduledAt: later.startsAt, serviceName: service.name, message: "Booking received." } } });
    }
    return route.fulfill({ headers, json: { success: true, data: { tenant, services: [service], availability } } });
  });

  await page.goto("/book/test-tenant");
  const time = page.getByRole("combobox", { name: "Available time" });
  const book = page.getByRole("button", { name: "Book appointment" });
  await expect(page.getByText("Times shown in Asia/Kolkata.")).toBeVisible();
  await expect(page.getByLabel("Date", { exact: true })).toHaveValue("2026-11-14");
  await expect(book).toBeDisabled();
  await time.selectOption({ label: "09:00" });
  await page.getByLabel("Your name").fill("Customer");
  await page.getByLabel("WhatsApp number").fill("+12025550101");
  await book.click();
  await expect(page.getByText("That time is not available.")).toBeVisible();
  await expect(time.getByRole("option", { name: "09:00" })).toHaveCount(0);
  await expect(book).toBeDisabled();
  await time.selectOption({ label: "09:30" });
  await book.click();
  await expect(page.getByRole("heading", { name: "Booking received" })).toBeVisible();
  expect(submissions).toMatchObject([{ serviceId: service.id, scheduledAt: morning.startsAt }, { serviceId: service.id, scheduledAt: later.startsAt }]);
});

test("appointment calendar uses the workspace date for Day, Week and Today", async ({ page, baseURL }) => {
  await page.clock.install({ time: new Date("2026-11-14T02:00:00Z") });
  await page.addInitScript(() => localStorage.setItem("nx_access", "calendar-fixture"));
  const origin = new URL(baseURL!).origin;
  const dates: string[] = [];
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/v1/")) return url.origin === origin ? route.continue() : route.abort();
    const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "Authorization, Content-Type" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const success = (data: unknown) => route.fulfill({ headers, json: { success: true, data } });
    switch (url.pathname) {
      case "/api/v1/auth/me": return success({ user: { id: "owner", tenantId: "test-tenant", role: "BUSINESS_ADMIN", name: "Owner", email: "owner@example.test" } });
      case "/api/v1/appointments/availability": return success({ configured: true, timezone: "Asia/Kolkata" });
      case "/api/v1/appointments": {
        const start = url.searchParams.get("calendarStart");
        if (start) dates.push(`${start}:${url.searchParams.get("calendarDays")}`);
        return success(start === "2026-11-14" ? [{ id: "booking", scheduledAt: "2026-11-14T03:30:00.000Z", status: "CONFIRMED", contact: { name: "Calendar customer" }, service: { name: "Consultation" } }] : []);
      }
      case "/api/v1/appointments/blocks":
      case "/api/v1/services": return success([]);
      case "/api/v1/teams/members": return success({ members: [] });
      default: return route.fulfill({ status: 404, headers, json: { success: false } });
    }
  });
  await page.goto("/appointments");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Day", exact: true }).click();
  const date = main.getByRole("textbox", { name: "Calendar date" }).or(main.locator('input[type="date"]'));
  await expect(date).toHaveValue("2026-11-14");
  await expect(main.getByText(/09:00.*Calendar customer/)).toBeVisible();
  await main.getByRole("button", { name: "Next", exact: true }).click();
  await expect(date).toHaveValue("2026-11-15");
  await expect(main.getByText(/Calendar customer/)).toHaveCount(0);
  await main.getByRole("button", { name: "Week", exact: true }).click();
  await expect.poll(() => dates.at(-1)).toBe("2026-11-15:7");
  await main.getByRole("button", { name: "Today", exact: true }).click();
  await expect.poll(() => dates.at(-1)).toBe("2026-11-14:7");
  await expect(main.getByText(/09:00.*Calendar customer/)).toBeVisible();
});
