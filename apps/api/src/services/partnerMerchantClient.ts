import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { requestPublicUrl } from "./flow/flowHttp";
import type { MerchantCredentials } from "./partnerMerchantGateway.service";

export type MerchantIntent = { id: string; amountInPaisa: number; currency: string; expiresAt: Date; returnUrl: string; description?: string };
export type MerchantResult = { id: string; reference: string; amountInPaisa: number; currency: string; paid: boolean; failed: boolean; paymentUrl: string | null; live: boolean };
const unavailable = () => new ApiError(ErrorCodes.BAD_REQUEST, 502, "The merchant payment provider could not verify this payment. Please try checking its status again.");

export function rupeesToPaise(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) throw unavailable();
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function merchantPaymentUrl(raw: string | null | undefined, value: MerchantCredentials) {
  if (!raw) return null;
  const url = new URL(raw);
  const permitted = value.gateway === "SWIFTUPI" ? [new URL(value.baseUrl!).hostname]
    : value.gateway === "STRIPE" ? ["checkout.stripe.com"] : ["rzp.io", "pages.razorpay.com"];
  if (url.protocol !== "https:" || url.username || url.password || url.port || !permitted.includes(url.hostname)) throw unavailable();
  return url.toString();
}

async function providerRequest(url: string, credentials: MerchantCredentials, method: "GET" | "POST", body?: string, idempotencyKey?: string, allowNotFound = false) {
  const authorization = credentials.gateway === "RAZORPAY"
    ? `Basic ${Buffer.from(`${credentials.keyId}:${credentials.apiSecret}`).toString("base64")}`
    : `Bearer ${credentials.apiSecret}`;
  const response = await requestPublicUrl(url, {
    method, httpsOnly: true, signal: AbortSignal.timeout(12_000), maxResponseBytes: 256_000,
    headers: { Authorization: authorization, "Content-Type": credentials.gateway === "STRIPE" ? "application/x-www-form-urlencoded" : "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}) }, body,
  });
  if (allowNotFound && response.status === 404) return null;
  if (response.status < 200 || response.status >= 300 || !response.body) throw unavailable();
  try { return JSON.parse(response.body) as unknown; } catch { throw unavailable(); }
}

const stripeResult = z.object({ id: z.string().regex(/^cs_(?:test_|live_)?[A-Za-z0-9]+$/), client_reference_id: z.string(), amount_total: z.number().int().positive(), currency: z.string(), payment_status: z.string(), status: z.string(), livemode: z.boolean(), url: z.string().nullable().optional() });
const razorpayResult = z.object({ id: z.string().regex(/^plink_[A-Za-z0-9]+$/), reference_id: z.string(), amount: z.number().int().positive(), currency: z.string(), amount_paid: z.number().int().nonnegative().default(0), status: z.string(), short_url: z.string().nullable().optional() });
const swiftResult = z.object({ order_id: z.string().regex(/^[\w-]{1,64}$/), client_order_id: z.string(), amount: z.string(), requested_amount: z.string(), refunded_amount: z.string(), currency: z.string(), mode: z.enum(["live", "test"]), status: z.string(), method: z.string(), payment_url: z.string().nullable().optional() });

export function parseMerchantResult(raw: unknown, value: MerchantCredentials): MerchantResult {
  if (value.gateway === "STRIPE") {
    const row = stripeResult.parse(raw);
    return { id: row.id, reference: row.client_reference_id, amountInPaisa: row.amount_total, currency: row.currency.toUpperCase(), paid: row.payment_status === "paid" && row.status === "complete", failed: row.status === "expired", live: row.livemode, paymentUrl: merchantPaymentUrl(row.url, value) };
  }
  if (value.gateway === "RAZORPAY") {
    const row = razorpayResult.parse(raw);
    return { id: row.id, reference: row.reference_id, amountInPaisa: row.amount, currency: row.currency, paid: row.status === "paid" && row.amount_paid === row.amount, failed: ["expired", "cancelled"].includes(row.status), live: value.mode === "live", paymentUrl: merchantPaymentUrl(row.short_url, value) };
  }
  const row = swiftResult.parse(raw);
  // Exact-amount checkout only. SwiftUPI phone-unique-paise, cash/COD and
  // refunds must be reconciled separately rather than granting extra access.
  const exactUpi = row.method === "upi" && rupeesToPaise(row.amount) === rupeesToPaise(row.requested_amount);
  return { id: row.order_id, reference: row.client_order_id, amountInPaisa: rupeesToPaise(row.requested_amount), currency: row.currency,
    paid: row.status === "paid" && exactUpi && rupeesToPaise(row.refunded_amount) === 0,
    failed: ["failed", "cancelled", "expired"].includes(row.status), live: row.mode === "live",
    paymentUrl: exactUpi ? merchantPaymentUrl(row.payment_url, value) : null };
}

export async function createMerchantIntent(value: MerchantCredentials, intent: MerchantIntent) {
  if (value.gateway === "SWIFTUPI") {
    const minutes = Math.floor((intent.expiresAt.getTime() - Date.now()) / 60_000);
    if (minutes < 1) throw unavailable();
    const raw = await providerRequest(`${value.baseUrl!.replace(/\/$/, "")}/api/orders`, value, "POST", JSON.stringify({ amount: (intent.amountInPaisa / 100).toFixed(2), client_order_id: intent.id, expiry_minutes: minutes, note: intent.description ?? "Software subscription", redirect_url: intent.returnUrl }), intent.id);
    return parseMerchantResult(raw, value);
  }
  if (value.gateway === "STRIPE") {
    const body = new URLSearchParams({ mode: "payment", client_reference_id: intent.id, success_url: intent.returnUrl, cancel_url: intent.returnUrl,
      "line_items[0][price_data][currency]": intent.currency.toLowerCase(), "line_items[0][price_data][unit_amount]": String(intent.amountInPaisa),
      "line_items[0][price_data][product_data][name]": "Software subscription", "line_items[0][quantity]": "1", expires_at: String(Math.floor(intent.expiresAt.getTime() / 1000)) });
    return parseMerchantResult(await providerRequest("https://api.stripe.com/v1/checkout/sessions", value, "POST", body.toString(), intent.id), value);
  }
  // Razorpay Payment Links do not share Stripe's idempotency header. Recover
  // an uncertain previous create by its immutable reference before retrying.
  const existing = z.object({ payment_links: z.array(razorpayResult) }).parse(await providerRequest(`https://api.razorpay.com/v1/payment_links?reference_id=${encodeURIComponent(intent.id)}`, value, "GET"));
  const matching = existing.payment_links.filter(row => row.reference_id === intent.id);
  if (matching.length > 1) throw unavailable();
  if (matching.length) return parseMerchantResult(matching[0], value);
  return parseMerchantResult(await providerRequest("https://api.razorpay.com/v1/payment_links", value, "POST", JSON.stringify({ amount: intent.amountInPaisa, currency: intent.currency, reference_id: intent.id,
    accept_partial: false, expire_by: Math.floor(intent.expiresAt.getTime() / 1000), description: "Software subscription", callback_url: intent.returnUrl, callback_method: "get", notify: { email: false, sms: false } })), value);
}

export async function checkMerchantIntent(value: MerchantCredentials, orderId: string) {
  if (!/^[\w-]{1,160}$/.test(orderId)) throw unavailable();
  const endpoint = value.gateway === "STRIPE" ? `https://api.stripe.com/v1/checkout/sessions/${orderId}`
    : value.gateway === "RAZORPAY" ? `https://api.razorpay.com/v1/payment_links/${orderId}`
    : `${value.baseUrl!.replace(/\/$/, "")}/api/orders/${orderId}`;
  return parseMerchantResult(await providerRequest(endpoint, value, "GET"), value);
}

export async function findSwiftUpiIntent(credentials: MerchantCredentials, referenceId: string) {
  if (credentials.gateway !== "SWIFTUPI" || !/^[\w-]{1,64}$/.test(referenceId)) throw unavailable();
  const origin = new URL(credentials.baseUrl!).origin;
  const raw = await providerRequest(`${origin}/api/orders/${referenceId}`, credentials, "GET", undefined, undefined, true);
  return raw === null ? null : parseMerchantResult(raw, credentials);
}

export function verifySwiftMerchantWebhook(body: Buffer, secret: string, timestamp: string, signature: string, now = Date.now()) {
  if (!/^\d{10}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300 || !/^[a-f0-9]{64}$/i.test(signature) || secret.length < 16) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.`).update(body).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}
