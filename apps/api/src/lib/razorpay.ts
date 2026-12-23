// ============================================================================
// Razorpay HTTP client (Claude FINAL §4, slice 2)
//
// Intentionally NOT using the official `razorpay` npm package. The
// subset we need is two endpoints — Orders.create and webhook
// signature verification — and both are trivial to do with fetch +
// Node's crypto. Keeping it dep-free avoids a 14-MB transitive tree
// and side-steps the SDK's CommonJS-only export shape (which has
// historically broken our ESM build).
//
// Configuration:
//   RAZORPAY_KEY_ID       — required for live mode (test or live keys)
//   RAZORPAY_KEY_SECRET   — required for live mode
//   RAZORPAY_WEBHOOK_SECRET — required by the webhook handler in slice 3
//
// When RAZORPAY_KEY_ID is unset, the client runs in **stub mode**:
// createOrder returns a deterministic fake order id so dev / test envs
// don't need real Razorpay credentials. The webhook signature check
// always fails in stub mode (the handler treats that as a soft no-op).
// ============================================================================

import crypto from "node:crypto";

export interface RazorpayOrderRequest {
  /** Smallest currency unit (paise / cents). Integer. */
  amount: number;
  currency: string;
  /** Receipt — Razorpay surfaces this in dashboards. <= 40 chars. */
  receipt: string;
  /** Free-form key/value pairs Razorpay echoes back on the order. */
  notes?: Record<string, string>;
}

export interface RazorpayOrderResponse {
  id: string;
  amount: number;
  currency: string;
  status: string;
  receipt?: string;
  notes?: Record<string, string>;
}

/**
 * True when the env is configured for real Razorpay calls. Used by
 * route handlers to short-circuit to the stub branch in dev / tests.
 */
export function isRazorpayConfigured(): boolean {
  return Boolean(
    process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET,
  );
}

/**
 * POST https://api.razorpay.com/v1/orders. Returns the parsed JSON.
 * Throws when the HTTP call fails or Razorpay returns an error body.
 *
 * In stub mode (no env), returns a deterministic fake order so dev
 * environments work without secrets.
 */
export async function createRazorpayOrder(
  req: RazorpayOrderRequest,
): Promise<RazorpayOrderResponse> {
  if (!isRazorpayConfigured()) {
    return {
      id: `order_stub_${crypto.randomBytes(8).toString("hex")}`,
      amount: req.amount,
      currency: req.currency,
      status: "created",
      receipt: req.receipt,
      notes: req.notes,
    };
  }

  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
  ).toString("base64");

  const res = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: req.amount,
      currency: req.currency,
      receipt: req.receipt,
      notes: req.notes ?? {},
      payment_capture: 1,
    }), signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `Razorpay /orders failed (${res.status}): ${text.slice(0, 500)}`,
    );
  }
  return JSON.parse(text) as RazorpayOrderResponse;
}

export async function getRazorpayOrder(id: string): Promise<RazorpayOrderResponse> {
  if (!isRazorpayConfigured()) throw new Error("Razorpay is not configured.");
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  const response = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Basic ${auth}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Razorpay order lookup failed (${response.status}).`);
  return response.json() as Promise<RazorpayOrderResponse>;
}

/**
 * Charge a customer's saved payment token off-session (auto-recharge).
 *
 * Razorpay has no "create payment from token" endpoint — server-initiated
 * charges go through the recurring-payments flow:
 *   1. POST /v1/orders            — normal order for the amount
 *   2. POST /v1/payments/create/recurring
 *        { email, contact, amount, currency, order_id, customer_id,
 *          token, recurring: "1" }
 * The token must have been saved with a mandate (checkout with
 * `recurring: 1` against the same customer_id), or Razorpay rejects.
 *
 * @returns Payment result with ID or error
 */
export async function chargeWithSavedToken(params: {
  amount: number; // in paise (INR cents)
  currency: string;
  customerId: string; // Razorpay cust_* the token belongs to
  token: string; // saved token id (token_*)
  email: string; // required by create/recurring
  contact: string; // required by create/recurring
  receipt: string;
  notes?: Record<string, string>;
  beforeCharge: (orderId: string) => Promise<void>;
}): Promise<{
  success: boolean;
  paymentId?: string;
  orderId?: string;
  error?: string;
}> {
  if (!isRazorpayConfigured()) {
    // Never fake a successful charge — a fake paymentId would credit
    // real wallet credits with no money behind them.
    return {
      success: false,
      error:
        "Razorpay not configured (set RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET).",
    };
  }

  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
  ).toString("base64");
  const headers = {
    Authorization: `Basic ${auth}`,
    "Content-Type": "application/json",
  };

  try {
    // Step 1 — order. payment_capture makes the recurring payment
    // auto-capture on success.
    const orderRes = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers,
      body: JSON.stringify({
        amount: params.amount,
        currency: params.currency,
        receipt: params.receipt.slice(0, 40),
        notes: params.notes ?? {},
        payment_capture: 1,
      }), signal: AbortSignal.timeout(20_000) });
    const orderData = await orderRes.json();
    if (!orderRes.ok) {
      return {
        success: false,
        error: orderData.error?.description ?? "Razorpay order create failed",
      };
    }

    if (typeof orderData.id !== "string" || !/^order_[A-Za-z0-9]+$/.test(orderData.id)) {
      return { success: false, error: "Razorpay did not return a valid order ID." };
    }
    await params.beforeCharge(orderData.id);

    // Step 2 — charge the saved token against the order.
    const payRes = await fetch(
      "https://api.razorpay.com/v1/payments/create/recurring",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          email: params.email,
          contact: params.contact,
          amount: params.amount,
          currency: params.currency,
          order_id: orderData.id,
          customer_id: params.customerId,
          token: params.token,
          recurring: "1",
          description: "Wallet auto-recharge",
          notes: params.notes ?? {},
        }),
      },
    );
    const payData = await payRes.json();
    if (!payRes.ok) {
      return {
        success: false,
        orderId: orderData.id,
        error: payData.error?.description ?? "Razorpay recurring charge failed",
      };
    }

    return {
      success: true,
      paymentId: payData.razorpay_payment_id ?? payData.id,
      orderId: orderData.id,
    };
  } catch (error) {
    console.error("[razorpay] charge error:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Unknown error",
    };
  }
}

export async function listRazorpayOrderPayments(orderId: string): Promise<RazorpayPayment[]> {
  if (!isRazorpayConfigured()) throw new Error("Razorpay is not configured.");
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  const response = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}/payments`, {
    headers: { Authorization: `Basic ${auth}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Razorpay payment lookup failed (${response.status}).`);
  const data = await response.json();
  if (!Array.isArray(data.items)) throw new Error("Razorpay payment lookup returned an invalid response.");
  return data.items as RazorpayPayment[];
}

// ----------------------------------------------------------------------------
// Payment Links (Phase 2c — payments in chat). These run against the
// TENANT's own Razorpay account (creds from the Secret Vault), never the
// platform keys: the customer's money goes to the tenant.
// ----------------------------------------------------------------------------

export interface RazorpayPaymentLink {
  id: string;
  short_url: string;
  status: string; // created | partially_paid | paid | cancelled | expired
  amount: number;
  amount_paid?: number;
  currency: string;
  reference_id?: string;
  expire_by?: number;
  updated_at?: number;
  notes?: Record<string, unknown> | null;
  payments?: Array<{
    amount: number;
    payment_id: string;
    plink_id: string;
    status: string;
  }> | null;
}

export async function createRazorpayPaymentLink(params: {
  keyId: string;
  keySecret: string;
  amount: number; // smallest unit
  currency: string;
  description: string;
  referenceId: string; // our Order id — echoed back for reconciliation
  conversationId: string;
  customerName?: string;
  customerContact?: string;
}): Promise<RazorpayPaymentLink> {
  const auth = Buffer.from(`${params.keyId}:${params.keySecret}`).toString(
    "base64",
  );
  const res = await fetch("https://api.razorpay.com/v1/payment_links", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: params.amount,
      currency: params.currency,
      description: params.description.slice(0, 2048),
      reference_id: params.referenceId,
      notes: { nexaflow_conversation_id: params.conversationId },
      customer: {
        name: params.customerName,
        contact: params.customerContact,
      },
      // We deliver the link ourselves inside the WhatsApp conversation.
      notify: { sms: false, email: false },
    }), signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  if (!res.ok) {
    let detail = text.slice(0, 300);
    try {
      detail = (JSON.parse(text).error?.description as string) ?? detail;
    } catch {
      // keep raw body
    }
    throw new Error(`Razorpay /payment_links failed (${res.status}): ${detail}`);
  }
  return JSON.parse(text) as RazorpayPaymentLink;
}

export async function getRazorpayPaymentLink(params: {
  keyId: string;
  keySecret: string;
  paymentLinkId: string;
}): Promise<RazorpayPaymentLink> {
  const auth = Buffer.from(`${params.keyId}:${params.keySecret}`).toString(
    "base64",
  );
  const res = await fetch(
    `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(params.paymentLinkId)}`,
    // Bounded: also called from Razorpay's webhook, which times out at ~5 s.
    { headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(4_000) },
  );
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `Razorpay GET /payment_links failed (${res.status}): ${text.slice(0, 300)}`,
    );
  }
  return JSON.parse(text) as RazorpayPaymentLink;
}

async function platformPaymentLinkRequest(path: string, body?: object): Promise<Response> {
  if (!isRazorpayConfigured()) throw new Error("Razorpay is unavailable.");
  const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString("base64");
  const response = await fetch(`https://api.razorpay.com/v1/payment_links${path}`, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(4_000),
  });
  if (!response.ok) throw new Error(`Razorpay payment link request failed (${response.status}).`);
  return response;
}

export async function findPlatformPaymentLink(referenceId: string): Promise<RazorpayPaymentLink | null> {
  const response = await platformPaymentLinkRequest(`?${new URLSearchParams({ reference_id: referenceId })}`);
  const data = await response.json() as { payment_links?: RazorpayPaymentLink[] };
  if (!Array.isArray(data.payment_links)) throw new Error("Razorpay returned invalid payment links.");
  return data.payment_links.find(link => link.reference_id === referenceId) ?? null;
}

export async function createPlatformPlanPaymentLink(input: {
  referenceId: string; amount: number; currency: string; description: string; callbackUrl: string; expiresAt: Date;
}): Promise<RazorpayPaymentLink> {
  const response = await platformPaymentLinkRequest("", {
    reference_id: input.referenceId, amount: input.amount, currency: input.currency, description: input.description,
    callback_url: input.callbackUrl, callback_method: "get", expire_by: Math.floor(input.expiresAt.getTime() / 1000),
    accept_partial: false, notify: { sms: false, email: false }, reminder_enable: false,
  });
  return await response.json() as RazorpayPaymentLink;
}

export async function getPlatformPaymentLink(paymentLinkId: string): Promise<RazorpayPaymentLink> {
  const response = await platformPaymentLinkRequest(`/${encodeURIComponent(paymentLinkId)}`);
  return await response.json() as RazorpayPaymentLink;
}

/**
 * Creates (or reuses) a Razorpay Customer. `fail_existing: 0` makes the
 * call idempotent on (email, contact) — Razorpay returns the existing
 * customer instead of erroring.
 */
export async function createRazorpayCustomer(params: {
  name: string;
  email: string;
  contact: string;
  notes?: Record<string, string>;
}): Promise<{ id: string }> {
  if (!isRazorpayConfigured()) {
    throw new Error(
      "Razorpay not configured (set RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET).",
    );
  }
  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
  ).toString("base64");
  const res = await fetch("https://api.razorpay.com/v1/customers", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: params.name,
      email: params.email,
      contact: params.contact,
      fail_existing: 0,
      notes: params.notes ?? {},
    }), signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Razorpay /customers failed (${res.status}): ${text.slice(0, 500)}`);
  }
  return JSON.parse(text) as { id: string };
}

export interface RazorpayPayment {
  id: string;
  status: string;
  order_id: string | null;
  customer_id: string | null;
  token_id: string | null;
  email: string | null;
  contact: string | null;
  amount: number;
  currency: string;
}

/**
 * Fetches a payment by id. The payment-method confirm endpoint uses
 * this to pull the token_id Razorpay minted during a `recurring: 1`
 * checkout — the client is never trusted with the token.
 */
export async function getRazorpayPayment(id: string): Promise<RazorpayPayment> {
  if (!isRazorpayConfigured()) {
    throw new Error(
      "Razorpay not configured (set RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET).",
    );
  }
  const auth = Buffer.from(
    `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`,
  ).toString("base64");
  const res = await fetch(
    `https://api.razorpay.com/v1/payments/${encodeURIComponent(id)}`,
    { headers: { Authorization: `Basic ${auth}` }, signal: AbortSignal.timeout(20_000) },
  );
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Razorpay GET /payments failed (${res.status}): ${text.slice(0, 500)}`);
  }
  return JSON.parse(text) as RazorpayPayment;
}

/**
 * Verifies the X-Razorpay-Signature header against the raw request
 * body using HMAC-SHA256 with the webhook secret. Returns true iff
 * the signature matches.
 *
 * The signature is hex-encoded, so we compare via timing-safe equals
 * to dodge timing-attack leakage.
 */
export function verifyRazorpayWebhookSignature(args: {
  rawBody: string;
  signatureHeader: string | undefined;
}): boolean {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !args.signatureHeader) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(args.rawBody)
    .digest("hex");
  // Both sides must be the same length for timingSafeEqual.
  const sigBuf = Buffer.from(args.signatureHeader, "utf-8");
  const expBuf = Buffer.from(expected, "utf-8");
  if (sigBuf.length !== expBuf.length) return false;
  try {
    return crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    return false;
  }
}
