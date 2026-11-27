import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { merchantPaymentUrl, parseMerchantResult, rupeesToPaise, verifySwiftMerchantWebhook } from "./partnerMerchantClient";
import type { MerchantCredentials } from "./partnerMerchantGateway.service";
const config: MerchantCredentials = { gateway: "SWIFTUPI", enabled: true, mode: "test", apiSecret: "sk_test_example", webhookSecret: "example-webhook-secret", baseUrl: "https://merchant.example.com", issuerName: "Merchant", taxBps: 0, autoChargeWholesale: false };
const order = { order_id: "ORD123", client_order_id: "checkout", amount: "100.00", requested_amount: "100.00", refunded_amount: "0.00", currency: "INR", mode: "test", status: "paid", method: "upi", payment_url: "https://merchant.example.com/pay/ORD123" };
describe("merchant provider verification", () => {
  it("parses decimal money without a floating point rounding decision", () => {
    expect(rupeesToPaise("999.01")).toBe(99901);
    expect(() => rupeesToPaise("1e4")).toThrow();
    expect(() => rupeesToPaise(1)).toThrow();
  });
  it("accepts exact SwiftUPI payment and retains test/live mode", () => {
    expect(parseMerchantResult(order, config)).toMatchObject({ reference: "checkout", amountInPaisa: 10000, paid: true, live: false });
  });
  it.each([{ amount: "100.56" }, { refunded_amount: "0.01" }, { method: "cash" }, { method: "cod" }, { status: "review" }])("does not automatically fulfill an ambiguous payment %j", change => {
    expect(parseMerchantResult({ ...order, ...change }, config).paid).toBe(false);
  });
  it.each(["https://evil.example/pay", "https://merchant.example.com.evil.test/pay", "http://merchant.example.com/pay", "https://user:pass@merchant.example.com/pay"])("blocks foreign checkout navigation %s", url => {
    expect(() => merchantPaymentUrl(url, config)).toThrow();
  });
  it("does not accept partial Razorpay payment", () => {
    const row = { id: "plink_example", reference_id: "checkout", amount: 10000, amount_paid: 9999, currency: "INR", status: "paid", short_url: "https://rzp.io/example" };
    expect(parseMerchantResult(row, { ...config, gateway: "RAZORPAY" }).paid).toBe(false);
  });
  it("requires both complete and paid for Stripe", () => {
    const row = { id: "cs_test_example", client_reference_id: "checkout", amount_total: 10000, currency: "inr", payment_status: "paid", status: "open", livemode: false, url: "https://checkout.stripe.com/example" };
    expect(parseMerchantResult(row, { ...config, gateway: "STRIPE" }).paid).toBe(false);
  });
  it("rejects replayed or modified signed SwiftUPI callbacks", () => {
    const time = 1800000000000; const ts = String(time / 1000); const body = Buffer.from('{"event":"payment.success"}');
    const signature = createHmac("sha256", config.webhookSecret).update(`${ts}.`).update(body).digest("hex");
    expect(verifySwiftMerchantWebhook(body, config.webhookSecret, ts, signature, time)).toBe(true);
    expect(verifySwiftMerchantWebhook(Buffer.from("changed"), config.webhookSecret, ts, signature, time)).toBe(false);
    expect(verifySwiftMerchantWebhook(body, config.webhookSecret, ts, signature, time + 301000)).toBe(false);
  });
});
