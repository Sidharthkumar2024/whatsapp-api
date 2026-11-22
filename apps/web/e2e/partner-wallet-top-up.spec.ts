import { expect, test } from "@playwright/test";

const apiPath = "/api/v1/partner/wallet-top-up";
const orderId = "wallet-order-fixture";
const hostedCheckout = "https://payments.example.test/partner-top-up";

test("partner top-ups use SwiftUPI and refresh the partner credit wallet after settlement", async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  let pending = false;
  let settled = false;
  const topUps: unknown[] = [];
  const walletTypes = new Set<string | null>();

  await page.addInitScript(() => localStorage.setItem("nx_access", "partner-wallet-owner"));
  await page.route(hostedCheckout, (route) => route.fulfill({
    contentType: "text/html",
    body: `<h1>Top-up checkout fixture</h1><a href="${origin}/partner/wallet?topUpOrder=${orderId}">Return to partner wallet</a>`,
  }));
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const { pathname } = url;
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (pathname === apiPath + "/checkout") {
      topUps.push(request.postDataJSON());
      pending = true;
    }
    if (pathname === apiPath + `/orders/${orderId}/verify`) {
      settled = true;
    }

    let data: unknown = null;
    if (pathname === "/api/v1/auth/me") {
      data = { user: { id: "owner", tenantId: "reseller", role: "WHITE_LABEL_ADMIN", partnerRole: "OWNER", name: "Reseller Owner", email: "owner@example.test" } };
    } else if (pathname === "/api/v1/partner/program") {
      data = { tier: { code: "RESELLER", name: "Reseller", whiteLabel: false, isActive: true } };
    } else if (pathname === "/api/v1/wallets/reseller") {
      walletTypes.add(url.searchParams.get("walletType"));
      data = {
        wallet: { status: "ACTIVE", billingMode: "PREPAID", balanceCredits: settled ? 25_050 : 0, reservedCredits: 0, creditLimit: 0, lowBalanceThreshold: 100 },
      };
    } else if (pathname === "/api/v1/wallets/reseller/transactions") {
      walletTypes.add(url.searchParams.get("walletType"));
      data = { items: settled ? [{
        id: "settled-ledger-entry", direction: "CREDIT", amountCredits: 25_050, balanceAfterCredits: 25_050,
        reason: "SwiftUPI partner wallet top-up", createdAt: "2026-11-22T11:00:00.000Z",
      }] : [] };
    } else if (pathname.startsWith(apiPath)) {
      data = {
        available: true, currency: "INR", minimumPaise: 100, maximumPaise: 10_000_000,
        order: pending ? {
          id: orderId, status: settled ? "SUCCEEDED" : "PENDING", amountPaise: 25_050, walletCredits: 25_050,
          checkoutUrl: settled ? null : hostedCheckout, expiresAt: null,
        } : null,
      };
    }

    return route.fulfill({ headers, json: { success: true, data } });
  });

  await page.goto("/partner/wallet");
  await expect(page.getByRole("region", { name: "Available balance" })).toContainText(/0 credits/);
  await page.getByRole("textbox", { name: "Top-up amount (₹)" }).fill("250.50");
  await page.getByRole("button", { name: "Pay with SwiftUPI" }).click();
  await expect(page.getByRole("heading", { name: "Top-up checkout fixture" })).toBeVisible();
  expect(topUps).toEqual([{ amountPaise: 25_050, idempotencyKey: expect.any(String) }]);

  await page.getByRole("link", { name: "Return to partner wallet" }).click();
  await expect(page.getByText("Payment confirmed. 25,050 credits added.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Available balance" })).toContainText(/25,050 credits/);
  await expect(page.getByText("SwiftUPI partner wallet top-up", { exact: true })).toBeVisible();
  expect([...walletTypes]).toEqual(["PARTNER_CREDIT"]);
  expect(topUps).toHaveLength(1);
});
