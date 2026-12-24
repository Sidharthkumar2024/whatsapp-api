// ============================================================================
// Payment links from the business's own gateway account (ADR-136).
//
// Razorpay keeps its own client (lib/razorpay). This file adds Cashfree,
// PhonePe, PayU and Stripe behind one small shape, so paymentInChat.service
// can create a link and read its state without knowing the gateway.
//
// Keys live in the Secret Vault (scope CUSTOMER). `metadata.chatPayments`
// marks an entry made here; other saved secrets are never used for links.
// Order.paymentRef starts with the gateway's prefix, so an open link is still
// read from the right account after the business picks another gateway.
// ============================================================================
import { prisma, type SecretProvider } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import { getWebUrl } from "./platformSettings.service";

export const CHAT_GATEWAYS = ["RAZORPAY", "CASHFREE", "PHONEPE", "PAYU", "STRIPE"] as const;
export type ChatGateway = (typeof CHAT_GATEWAYS)[number];
export type OtherGateway = Exclude<ChatGateway, "RAZORPAY">;

export const LINK_PREFIX: Record<ChatGateway, string> = {
  RAZORPAY: "plink_", CASHFREE: "cf_", PHONEPE: "pp_", PAYU: "pu_", STRIPE: "cs_",
};
const NAMES: Record<ChatGateway, string> = {
  RAZORPAY: "Razorpay", CASHFREE: "Cashfree", PHONEPE: "PhonePe", PAYU: "PayU", STRIPE: "Stripe",
};
const TIMEOUT_MS = 10_000;

/** One link, in minor units, whichever gateway made it. */
export interface GatewayLink {
  id: string;
  url: string | null;
  status: "open" | "paid" | "expired" | "cancelled";
  amount: number;
  amountPaid: number;
  currency: string;
  /** Null when the gateway does not send it back; the id is then ours already. */
  conversationId: string | null;
}

export interface GatewayAccount {
  gateway: OtherGateway;
  keyId: string;
  secret: string;
  live: boolean;
  merchantId?: string;
  clientVersion?: string;
}

interface Meta { keyId?: unknown; default?: unknown; chatPayments?: unknown; live?: unknown; merchantId?: unknown; clientVersion?: unknown }

function parseMeta(raw: string | null): Meta {
  try {
    const value: unknown = raw ? JSON.parse(raw) : null;
    return value && typeof value === "object" ? value as Meta : {};
  } catch {
    return {};
  }
}
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);
const usable = (row: { provider: SecretProvider; metadata: string | null }) => {
  const meta = parseMeta(row.metadata);
  return row.provider === "RAZORPAY" ? Boolean(text(meta.keyId)) : meta.chatPayments === true;
};

export function gatewayOfRef(ref: string): ChatGateway | null {
  return CHAT_GATEWAYS.find((gateway) => ref.startsWith(LINK_PREFIX[gateway])) ?? null;
}

async function savedAccounts(tenantId: string) {
  const rows = await prisma.secretVaultEntry.findMany({
    where: { tenantId, scope: "CUSTOMER", provider: { in: [...CHAT_GATEWAYS] }, status: "ACTIVE" },
    orderBy: { updatedAt: "desc" },
    select: { id: true, provider: true, metadata: true, last4: true },
  });
  const seen = new Set<string>();
  return rows.filter((row) => usable(row) && !seen.has(row.provider) && seen.add(row.provider));
}

/** The gateway new links use: the chosen one, else Razorpay, else the newest. */
export async function activeChatGateway(tenantId: string): Promise<ChatGateway> {
  const rows = await savedAccounts(tenantId);
  const chosen = rows.find((row) => parseMeta(row.metadata).default === true)
    ?? rows.find((row) => row.provider === "RAZORPAY") ?? rows[0];
  return (chosen?.provider as ChatGateway | undefined) ?? "RAZORPAY";
}

export async function listChatGateways(tenantId: string) {
  const [rows, active] = await Promise.all([savedAccounts(tenantId), activeChatGateway(tenantId)]);
  return CHAT_GATEWAYS.map((gateway) => {
    const row = rows.find((item) => item.provider === gateway);
    const meta = parseMeta(row?.metadata ?? null);
    return {
      gateway, name: NAMES[gateway], connected: Boolean(row), active: Boolean(row) && active === gateway,
      live: row ? (gateway === "RAZORPAY" ? text(meta.keyId)?.startsWith("rzp_live_") ?? false : meta.live === true) : null,
      keyHint: row ? `••••${row.last4 ?? ""}` : null,
    };
  });
}

export async function getGatewayAccount(tenantId: string, gateway: OtherGateway): Promise<GatewayAccount> {
  const rows = await prisma.secretVaultEntry.findMany({
    where: { tenantId, scope: "CUSTOMER", provider: gateway, status: "ACTIVE" },
    orderBy: { updatedAt: "desc" },
    select: { provider: true, ciphertext: true, metadata: true },
  });
  const row = rows.find(usable);
  const secret = row && decryptToken(row.ciphertext);
  if (!row || !secret) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Connect your ${NAMES[gateway]} account under Payments first.`);
  const meta = parseMeta(row.metadata);
  return {
    gateway, secret, keyId: text(meta.keyId) ?? "", live: meta.live === true,
    merchantId: text(meta.merchantId), clientVersion: text(meta.clientVersion),
  };
}

// ---- HTTP ------------------------------------------------------------------

class GatewayHttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

async function call(account: GatewayAccount, url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || !body || typeof body !== "object") {
    const nested = body?.error as { message?: unknown } | undefined;
    const detail = text(body?.message) ?? text(nested?.message) ?? "no details";
    throw new GatewayHttpError(response.status, `${NAMES[account.gateway]} answered ${response.status}: ${detail.slice(0, 200)}`);
  }
  return body;
}

const json = (headers: Record<string, string>, body?: unknown): RequestInit => ({
  method: body === undefined ? "GET" : "POST",
  headers: { "Content-Type": "application/json", ...headers },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const form = (fields: Record<string, string>, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(fields).toString(),
});

const cashfreeBase = (a: GatewayAccount) => (a.live ? "https://api.cashfree.com/pg" : "https://sandbox.cashfree.com/pg");
const cashfreeHeaders = (a: GatewayAccount) => ({ "x-api-version": "2026-01-01", "x-client-id": a.keyId, "x-client-secret": a.secret });
const phonePeBase = (a: GatewayAccount) => (a.live ? "https://api.phonepe.com/apis/pg" : "https://api-preprod.phonepe.com/apis/pg-sandbox");
const payuBase = (a: GatewayAccount) => (a.live ? "https://oneapi.payu.in" : "https://uatoneapi.payu.in");
const stripeHeaders = (a: GatewayAccount) => ({ Authorization: `Bearer ${a.secret}` });

async function bearer(account: GatewayAccount): Promise<string> {
  const phonePe = account.gateway === "PHONEPE";
  const url = phonePe
    ? account.live ? "https://api.phonepe.com/apis/identity-manager/v1/oauth/token" : `${phonePeBase(account)}/v1/oauth/token`
    : account.live ? "https://accounts.payu.in/oauth/token" : "https://uat-accounts.payu.in/oauth/token";
  const body = await call(account, url, form({
    client_id: account.keyId, client_secret: account.secret, grant_type: "client_credentials",
    ...(phonePe ? { client_version: account.clientVersion ?? "1" } : { scope: "create_payment_links read_payment_links" }),
  }));
  const token = text(body.access_token);
  if (!token) throw new GatewayHttpError(502, `${NAMES[account.gateway]} did not return an access token.`);
  return token;
}
const phonePeHeaders = async (a: GatewayAccount) => ({ Authorization: `O-Bearer ${await bearer(a)}` });
const payuHeaders = async (a: GatewayAccount) => ({ Authorization: `Bearer ${await bearer(a)}`, merchantId: a.merchantId ?? "" });

/** Rupees (or any two-decimal amount) from the gateway → minor units. */
const minor = (value: unknown) => {
  const amount = Math.round(Number(value) * 100);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : 0;
};
const whole = (value: unknown) => (Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : 0);
const istDate = (at: Date) => new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 19).replace("T", " ");

/** PayU still writes some links as http; the same address works over https. */
const payuUrl = (value: unknown) => (typeof value === "string" ? value.replace(/^http:/i, "https:") : value);

function httpsUrl(value: unknown): string | null {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

// ---- Links -----------------------------------------------------------------

export interface NewLink {
  orderId: string; conversationId: string; amount: number; currency: string; description: string;
  customerName?: string; customerPhone?: string;
}

export function assertGatewayCurrency(gateway: ChatGateway, currency: string): void {
  if (currency !== "INR" && (gateway === "CASHFREE" || gateway === "PHONEPE" || gateway === "PAYU")) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `${NAMES[gateway]} links are in rupees. Choose INR or another gateway.`);
  }
}

export async function createGatewayLink(account: GatewayAccount, input: NewLink): Promise<{ id: string; url: string }> {
  const id = `${LINK_PREFIX[account.gateway]}${input.orderId}`;
  const phone = (input.customerPhone ?? "").replace(/\D/g, "").slice(-10);
  const major = input.amount / 100;
  const back = await getWebUrl();
  let made: { id: string; url: unknown };
  if (account.gateway === "CASHFREE") {
    const body = await call(account, `${cashfreeBase(account)}/links`, json(cashfreeHeaders(account), {
      link_id: id, link_amount: major, link_currency: input.currency, link_purpose: input.description.slice(0, 500),
      customer_details: { customer_phone: phone, ...(input.customerName ? { customer_name: input.customerName.slice(0, 100) } : {}) },
      link_partial_payments: false, link_notify: { send_sms: false, send_email: false },
      link_notes: { nexaflow_conversation_id: input.conversationId },
    }));
    made = { id, url: body.link_url };
  } else if (account.gateway === "PHONEPE") {
    const body = await call(account, `${phonePeBase(account)}/checkout/v2/pay`, json(await phonePeHeaders(account), {
      merchantOrderId: id, amount: input.amount, expireAfter: 3600, // PhonePe's longest checkout
      metaInfo: { udf1: input.conversationId },
      paymentFlow: { type: "PG_CHECKOUT", merchantUrls: { redirectUrl: back } },
    }));
    made = { id, url: body.redirectUrl };
  } else if (account.gateway === "PAYU") {
    const body = await call(account, `${payuBase(account)}/payment-links`, json(await payuHeaders(account), {
      subAmount: major, currency: input.currency, description: input.description.slice(0, 200), source: "API", invoiceNumber: id,
      isPartialPaymentAllowed: false, maxPaymentsAllowed: 1, viaEmail: false, viaSms: false,
      expiryDate: istDate(new Date(Date.now() + 7 * 86_400_000)),
      customer: { name: input.customerName?.slice(0, 100) || "Customer", phone },
      udf: { udf1: input.conversationId },
    }));
    const result = body.result as Record<string, unknown> | null;
    if (body.status !== 0 || !result) throw new GatewayHttpError(502, `PayU did not create the link: ${text(body.message) ?? "no details"}`);
    made = { id, url: payuUrl(result.paymentLink) };
  } else {
    const body = await call(account, "https://api.stripe.com/v1/checkout/sessions", form({
      mode: "payment", client_reference_id: input.orderId, success_url: back,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": input.currency.toLowerCase(),
      "line_items[0][price_data][unit_amount]": String(input.amount),
      "line_items[0][price_data][product_data][name]": input.description.slice(0, 200),
      "metadata[nexaflow_conversation_id]": input.conversationId,
    }, { ...stripeHeaders(account), "Idempotency-Key": `nexaflow-chat-${input.orderId}` }));
    made = { id: text(body.id) ?? "", url: body.url };
  }
  const url = httpsUrl(made.url);
  if (!url || !made.id.startsWith(LINK_PREFIX[account.gateway])) throw new GatewayHttpError(502, `${NAMES[account.gateway]} did not return a payment link.`);
  return { id: made.id, url };
}

export async function readGatewayLink(account: GatewayAccount, id: string): Promise<GatewayLink & { referenceId: string }> {
  const ref = encodeURIComponent(id);
  const ownReference = id.slice(LINK_PREFIX[account.gateway].length);
  if (account.gateway === "CASHFREE") {
    const body = await call(account, `${cashfreeBase(account)}/links/${ref}`, json(cashfreeHeaders(account)));
    const state = String(body.link_status);
    return {
      id: String(body.link_id), referenceId: ownReference, url: httpsUrl(body.link_url), currency: String(body.link_currency),
      amount: minor(body.link_amount), amountPaid: minor(body.link_amount_paid),
      status: state === "PAID" ? "paid" : state === "EXPIRED" ? "expired" : state === "CANCELLED" ? "cancelled" : "open",
      conversationId: text((body.link_notes as Record<string, unknown> | null)?.nexaflow_conversation_id) ?? null,
    };
  }
  if (account.gateway === "PHONEPE") {
    const body = await call(account, `${phonePeBase(account)}/checkout/v2/order/${ref}/status?details=false`, json(await phonePeHeaders(account)));
    const paid = body.state === "COMPLETED";
    return {
      id, referenceId: ownReference, url: null, currency: "INR", amount: whole(body.amount), amountPaid: paid ? whole(body.amount) : 0,
      status: paid ? "paid" : body.state === "FAILED" ? "expired" : "open",
      conversationId: text((body.metaInfo as Record<string, unknown> | null)?.udf1) ?? null,
    };
  }
  if (account.gateway === "PAYU") {
    const body = await call(account, `${payuBase(account)}/payment-links/${ref}`, json(await payuHeaders(account)));
    const result = body.result as Record<string, unknown> | null;
    if (body.status !== 0 || !result) throw new GatewayHttpError(502, "PayU did not return the payment link.");
    const amount = minor(result.totalAmount), amountPaid = minor(result.totalAmountCollected);
    return {
      id: String(result.invoiceNumber), referenceId: ownReference, url: httpsUrl(payuUrl(result.paymentLink)), currency: text(result.currency) ?? "INR", amount, amountPaid,
      // A paid link also turns inactive, so it only counts as expired when PayU says nothing was collected.
      status: amount > 0 && amountPaid >= amount ? "paid"
        : result.active === false && result.totalAmountCollected != null && amountPaid === 0 ? "expired" : "open",
      conversationId: null,
    };
  }
  const body = await call(account, `https://api.stripe.com/v1/checkout/sessions/${ref}`, { headers: stripeHeaders(account) });
  const paid = body.payment_status === "paid";
  return {
    id: String(body.id), referenceId: String(body.client_reference_id), url: httpsUrl(body.url), currency: String(body.currency).toUpperCase(),
    amount: whole(body.amount_total), amountPaid: paid ? whole(body.amount_total) : 0,
    status: paid ? "paid" : body.status === "expired" ? "expired" : "open",
    conversationId: text((body.metadata as Record<string, unknown> | null)?.nexaflow_conversation_id) ?? null,
  };
}

/** Ask the gateway for something harmless, so a wrong key is caught on save. */
async function checkAccount(account: GatewayAccount): Promise<void> {
  try {
    if (account.gateway === "STRIPE") await call(account, "https://api.stripe.com/v1/checkout/sessions?limit=1", { headers: stripeHeaders(account) });
    else if (account.gateway === "CASHFREE") await call(account, `${cashfreeBase(account)}/links/nexaflow-key-check`, json(cashfreeHeaders(account)));
    else await bearer(account);
  } catch (error) {
    // Cashfree: the link does not exist, which proves the keys were accepted.
    if (error instanceof GatewayHttpError && error.status === 404 && account.gateway === "CASHFREE") return;
    if (error instanceof GatewayHttpError && error.status < 500) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `${NAMES[account.gateway]} did not accept these keys. Check them, and whether they are test or live keys.`);
    }
    throw new ApiError(ErrorCodes.INTERNAL_SERVER_ERROR, 502, `${NAMES[account.gateway]} could not be reached. Try again in a minute.`);
  }
}

// ---- Setup -----------------------------------------------------------------

export async function connectChatGateway(tenantId: string, userId: string, account: GatewayAccount): Promise<void> {
  await checkAccount(account);
  const provider = account.gateway;
  const hadOne = (await savedAccounts(tenantId)).length > 0;
  await prisma.$transaction(async (tx) => {
    const old = (await tx.secretVaultEntry.findMany({
      where: { tenantId, scope: "CUSTOMER", provider, status: "ACTIVE" }, orderBy: { updatedAt: "desc" }, select: { id: true, provider: true, metadata: true },
    })).find(usable);
    const metadata = JSON.stringify({
      chatPayments: true, keyId: account.keyId, live: account.live,
      ...(account.merchantId ? { merchantId: account.merchantId } : {}), ...(account.clientVersion ? { clientVersion: account.clientVersion } : {}),
      default: old ? parseMeta(old.metadata).default === true : !hadOne,
    });
    const data = { ciphertext: encryptToken(account.secret), last4: account.secret.slice(-4), metadata, lastTestedAt: new Date(), lastTestOk: true };
    if (old) await tx.secretVaultEntry.update({ where: { id: old.id, tenantId }, data: { ...data, lastRotatedAt: new Date() } });
    else await tx.secretVaultEntry.create({ data: { ...data, tenantId, scope: "CUSTOMER", provider, label: `${NAMES[provider]} payment links`, createdByUserId: userId } });
  });
}

export async function chooseChatGateway(tenantId: string, gateway: ChatGateway): Promise<void> {
  const rows = await savedAccounts(tenantId);
  if (!rows.some((row) => row.provider === gateway)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Connect ${NAMES[gateway]} first.`);
  await prisma.$transaction(rows.map((row) => prisma.secretVaultEntry.update({
    where: { id: row.id, tenantId }, data: { metadata: JSON.stringify({ ...parseMeta(row.metadata), default: row.provider === gateway }) },
  })));
}

/** Open links can no longer be checked once the keys are gone, so say so first. */
export async function disconnectChatGateway(tenantId: string, gateway: ChatGateway): Promise<void> {
  const row = (await savedAccounts(tenantId)).find((item) => item.provider === gateway);
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, `${NAMES[gateway]} is not connected.`);
  await prisma.secretVaultEntry.deleteMany({ where: { id: row.id, tenantId } });
}
