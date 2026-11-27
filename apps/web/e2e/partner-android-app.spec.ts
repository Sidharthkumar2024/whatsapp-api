import { expect, test } from "@playwright/test";

const endpoint = "/api/v1/partner/android-app";
const orderId = "android-order-fixture";
const pricePaise = 3_500_000;
const checkoutUrl = "https://payments.example.test/android-app";
const customerDownloadUrl = "https://portal.example.test/app/android.apk";

test("White-label APK access opens after verified payment and the download waits for publication", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  let step: "available" | "pending" | "queued" | "published" = "available";
  let verificationRequests = 0;
  const checkoutRequests: unknown[] = [];

  await page.addInitScript(() => localStorage.setItem("nx_access", "partner-android-owner"));
  await page.route(`${checkoutUrl}`, (route) => route.fulfill({
    contentType: "text/html",
    body: `<h1>Checkout fixture</h1><a href="${origin}/partner/android-app?order=${orderId}">Return to partner portal</a>`,
  }));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });

    if (pathname === endpoint + "/checkout") {
      checkoutRequests.push(request.postDataJSON());
      step = "pending";
    }
    if (pathname === endpoint + `/orders/${orderId}/verify`) {
      verificationRequests += 1;
      step = "queued";
    }

    const paymentConfirmed = step === "queued" || step === "published";
    const now = "2026-11-22T11:00:00.000Z";
    let data: unknown = null;
    switch (pathname) {
      case "/api/v1/auth/me":
        data = { user: { id: "owner-fixture", tenantId: "white-label-fixture", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", name: "Studio Bloom", email: "owner@example.test" } };
        break;
      case "/api/v1/partner/program":
        data = { tier: { code: "PAID_WHITE_LABEL", name: "White-label Growth", whiteLabel: true, isActive: true } };
        break;
      case endpoint:
      case endpoint + "/checkout":
      case endpoint + `/orders/${orderId}/verify`:
        data = {
          pricePaise, currency: "INR", canPurchase: step === "available", purchaseBlockReason: null,
          entitlement: paymentConfirmed ? { orderId, activatedAt: now } : null,
          order: step === "available" ? null : {
            id: orderId,
            status: step === "pending" ? "PENDING" : "PAID",
            amountPaise: pricePaise, checkoutUrl: step === "pending" ? checkoutUrl : null, createdAt: now, expiresAt: null,
          },
          build: paymentConfirmed ? {
            id: "fixture-build", status: step === "published" ? "PUBLISHED" : "QUEUED", createdAt: now, updatedAt: now,
            publishedAt: step === "published" ? now : null,
            downloadUrl: customerDownloadUrl,
            failureMessage: null,
          } : null,
        };
        break;
    }
    return route.fulfill({ headers, json: { success: true, data } });
  });

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/partner/android-app");
  await expect(page.getByRole("heading", { name: "Branded Android app", exact: true })).toBeVisible();
  await expect(page.getByText(/₹\s*35,000/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "APK access active" })).toHaveCount(0);
  await page.getByRole("button", { name: "Pay with SwiftUPI" }).click();
  await expect(page.getByRole("heading", { name: "Checkout fixture" })).toBeVisible();
  expect(checkoutRequests).toEqual([{ expectedAmountPaise: pricePaise, idempotencyKey: expect.any(String) }]);
  await page.getByRole("link", { name: "Return to partner portal" }).click();
  await expect(page.getByRole("heading", { name: "APK access active" })).toBeVisible();
  expect(verificationRequests).toBe(1);
  await expect(page.getByText(/Your build is queued/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Customer APK download" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);

  step = "published";
  await expect(page.getByRole("link", { name: "Customer APK download" })).toHaveAttribute("href", customerDownloadUrl, { timeout: 12_000 });
  expect(verificationRequests).toBe(1);
  expect(checkoutRequests).toHaveLength(1);
});
