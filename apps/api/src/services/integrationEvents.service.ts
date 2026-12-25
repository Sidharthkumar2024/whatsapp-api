import { assertOwnedIntegrationDispatchAllowed } from "./planIntegrationAccess.service";
// ============================================================================
// E-commerce integration events (Phase 3 — Shopify + WooCommerce).
//
// Store order events can update contact tags and enqueue configured flows.
// Checkout activity is a recovery candidate until Shopify confirms abandonment.
//
// Tags emitted:
//   shopify-order            orders/create
//   shopify-order-paid       orders/paid
//   shopify-order-fulfilled  orders/fulfilled
//   shopify-order-cancelled  orders/cancelled
//   shopify-payment-failed   order_transactions/create
//   woo-order                WooCommerce order created
//   woo-order-<status>       WooCommerce status changes (processing, completed…)
//
// Signature schemes (verified in the route over the RAW body):
//   Shopify: X-Shopify-Hmac-Sha256 = base64(HMAC-SHA256(rawBody, secret))
//   Woo:     X-WC-Webhook-Signature = base64(HMAC-SHA256(rawBody, secret))
// ============================================================================

import crypto from "node:crypto";
import { isCashOnDelivery, storePhone } from "../lib/storePhone";
import { Prisma, prisma } from "@nexaflow/db";
import { z } from "zod";
import { isConversationChatbotPaused } from "./chatbotPause.service";
import { MAX_RUNS_PER_EVENT } from "./flow/flowTrigger.service";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import { shopifyBindingProof, shopifyDomain, verifiedShopifyDomain } from "../lib/shopifyDomain";
import { eventUsage, recordStoreEvent } from "./reminderEvents.service";
import { enqueueBusinessWhatsAppAlert } from "./businessWhatsAppAlerts.service";
import { queueShiprocketShipmentStatus, rememberStoreOrderCustomer } from "./shiprocketShipment.service";

export function verifyBase64Hmac(args: {
  rawBody: Buffer | undefined;
  signatureHeader: string | undefined;
  secret: string;
}): boolean {
  if (!args.rawBody || !args.signatureHeader) return false;
  const expected = crypto
    .createHmac("sha256", args.secret)
    .update(args.rawBody)
    .digest("base64");
  const sigBuf = Buffer.from(args.signatureHeader, "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  if (sigBuf.length !== expBuf.length) return false;
  try {
    return crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    return false;
  }
}

export interface IntegrationEventOutcome {
  outcome:
    | "processed"
    | "processed_tracking"
    | "skipped_no_phone"
    | "skipped_no_consent"
    | "skipped_unhandled_topic"
    | "skipped_invalid_payload"
    | "skipped_duplicate"
    | "skipped_integration_inactive";
  tag?: string;
  contactId?: string;
  awb?: string;
  orderId?: string;
  shipmentStatus?: string;
  shipmentAutomation?: { outcome: string; scheduled: number };
}

interface StoreEventInput {
  tenantId: string;
  integrationId: string;
  phone: string | null | undefined;
  name: string | null | undefined;
  email: string | null | undefined;
  tag: string;
  source: string; // Contact.source for new contacts
  vars: Record<string, unknown>; // handed to the flow trigger
}

function upsertStoreContact(
  db: Pick<Prisma.TransactionClient, "contact">,
  input: StoreEventInput,
  phoneNumber: string,
) {
  const email = typeof input.email === "string" && input.email ? input.email : null;
  return db.contact.upsert({
    where: { tenantId_phoneNumber: { tenantId: input.tenantId, phoneNumber } },
    update: { lastInteractionAt: new Date(), ...(email ? { email } : {}) },
    create: {
      tenantId: input.tenantId,
      phoneNumber,
      name: (typeof input.name === "string" && input.name.trim()) || phoneNumber,
      email,
      tags: [],
      source: input.source,
      lastInteractionAt: new Date(),
    },
  });
}

// ----------------------------------------------------------------------------
// Shopify
// ----------------------------------------------------------------------------

interface ShopifyPayload {
  id?: number | string;
  admin_graphql_api_id?: string;
  name?: string; // order name e.g. "#1001"
  abandoned_checkout_url?: string;
  token?: string | null;
  checkout_token?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  completed_at?: string | null;
  closed_at?: string | null;
  total_price?: string;
  currency?: string;
  fulfillment_status?: string | null;
  cancelled_at?: string | null;
  kind?: string;
  status?: string;
  phone?: string | null;
  email?: string | null;
  customer?: {
    phone?: string | null;
    email?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    default_address?: { phone?: string | null; country_code?: string | null };
  };
  billing_address?: { phone?: string | null; name?: string | null; country_code?: string | null };
  shipping_address?: { phone?: string | null; country_code?: string | null };
  payment_gateway_names?: unknown;
}

function shopifyPhone(p: ShopifyPayload): string | null | undefined {
  const { default_address: home } = p.customer ?? {};
  const country = p.shipping_address?.country_code ?? p.billing_address?.country_code ?? home?.country_code;
  return storePhone(p.phone, country) ?? storePhone(p.customer?.phone, country) ??
    storePhone(home?.phone, home?.country_code ?? country) ??
    storePhone(p.billing_address?.phone, p.billing_address?.country_code ?? country) ??
    storePhone(p.shipping_address?.phone, country);
}

function shopifyName(p: ShopifyPayload): string | null {
  const parts = [p.customer?.first_name, p.customer?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();
  return parts || p.billing_address?.name || null;
}

const SHOPIFY_ORDERS = {
  "orders/create": { tag: "shopify-order", trigger: "shopify_order_created" },
  "orders/paid": { tag: "shopify-order-paid", trigger: "shopify_order_paid" },
  "orders/fulfilled": { tag: "shopify-order-fulfilled", trigger: "shopify_order_fulfilled" },
  "orders/cancelled": { tag: "shopify-order-cancelled", trigger: "shopify_order_cancelled" },
} as const;

const SHOPIFY_PAYMENT_FAILED = "shopify_payment_failed";
const SHOPIFY_PAYMENT_FAILURES = new Set(["failure", "error"]);
const SHOPIFY_PAYMENT_KINDS = new Set(["authorization", "emv_authorization", "sale", "capture"]);
type ShopifyStoreTrigger = (typeof SHOPIFY_ORDERS)[keyof typeof SHOPIFY_ORDERS]["trigger"] | typeof SHOPIFY_PAYMENT_FAILED;
type ShopifyEventArgs = {
  tenantId: string;
  integrationId: string;
  topic: string;
  payload: ShopifyPayload;
  secretId?: string | null;
};

const SHOPIFY_CHECKOUT_COMPLETED = "shopify_checkout_completed";

function checkoutHash(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value)
    ? crypto.createHash("sha256").update(value).digest("hex")
    : null;
}

function checkoutDate(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function recoveryKey(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2_048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return /\/checkouts\/(?:ac\/)?([A-Za-z0-9_-]{1,128})\/recover\/?$/.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

const shopifyAddressPhone = z.object({ phone: z.string().nullable(), countryCodeV2: z.string().nullish() }).nullable();
const shopifyRecoveryResponse = z.object({
  errors: z.array(z.unknown()).optional(),
  data: z.object({ abandonedCheckouts: z.object({
    nodes: z.array(z.object({
      abandonedCheckoutUrl: z.string(), completedAt: z.string().nullable(), updatedAt: z.string(),
      billingAddress: shopifyAddressPhone,
      shippingAddress: shopifyAddressPhone,
    })),
    pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
  }) }).optional(),
});

const SHOPIFY_RECOVERY_QUERY = `query NexaFlowRecoverableCheckouts($query: String!, $after: String) {
  abandonedCheckouts(first: 50, after: $after, query: $query, sortKey: CREATED_AT) {
    nodes { abandonedCheckoutUrl completedAt updatedAt billingAddress { phone countryCodeV2 } shippingAddress { phone countryCodeV2 } }
    pageInfo { hasNextPage endCursor }
  }
}`;

type ShopifyConnection = Pick<ShopifyEventArgs, "tenantId" | "integrationId" | "secretId">;
type ShopifyCredential = { accessToken: string; refreshToken?: string | null };

const shopifyRefreshResponse = z.object({
  access_token: z.string().min(1), refresh_token: z.string().min(1), expires_in: z.number().int().positive().max(31_536_000),
});

async function loadShopifyOAuth(args: ShopifyConnection, appSecret: string) {
  await assertOwnedIntegrationDispatchAllowed(args.tenantId, args.integrationId, "SHOPIFY");
  const integration = await prisma.integration.findFirst({
    where: { ...shopifyIntegrationWhere(args), authMethod: "OAUTH" }, select: { secretId: true, tokenExpiresAt: true },
  });
  if (!integration?.secretId) return null;
  const secret = await prisma.secretVaultEntry.findFirst({
    where: { id: integration.secretId, tenantId: args.tenantId, status: "ACTIVE" }, select: { ciphertext: true },
  });
  if (!secret) return null;
  try {
    const credential = decryptToken(secret.ciphertext);
    const domain = verifiedShopifyDomain(appSecret, args.tenantId, credential);
    if (!domain) return null;
    const { accessToken, refreshToken } = JSON.parse(credential) as ShopifyCredential;
    return { domain, accessToken, refreshToken, secretId: integration.secretId, tokenExpiresAt: integration.tokenExpiresAt, ciphertext: secret.ciphertext, tenantId: args.tenantId, integrationId: args.integrationId };
  } catch {
    return null;
  }
}

export async function resolveShopifyOAuth(args: ShopifyConnection, signal: AbortSignal) {
  const appSecret = process.env.SHOPIFY_CLIENT_SECRET?.trim();
  if (!appSecret) return null;
  const oauth = await loadShopifyOAuth(args, appSecret);
  if (!oauth || !oauth.tokenExpiresAt || oauth.tokenExpiresAt.getTime() > Date.now() + 60_000) return oauth;
  const clientId = process.env.SHOPIFY_CLIENT_ID?.trim();
  if (!clientId || !oauth.refreshToken) return null;
  const { domain, refreshToken, secretId, tokenExpiresAt } = oauth;
  const where = { ...shopifyIntegrationWhere({ ...args, secretId }), authMethod: "OAUTH", tokenExpiresAt };
  const rotated = await prisma.$transaction(async (tx) => {
    // The compare-and-set holds the integration row lock through token rotation.
    // A concurrent worker reuses the committed token rather than rotating it twice.
    const claim = await tx.integration.updateMany({ where, data: { tokenExpiresAt } });
    if (!claim.count) return false;
    await assertOwnedIntegrationDispatchAllowed(args.tenantId, args.integrationId, "SHOPIFY", tx);
    const response = await fetch(`https://${domain}/admin/oauth/access_token`, {
      method: "POST", redirect: "error", signal,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token", client_id: clientId, client_secret: appSecret, refresh_token: refreshToken,
      }),
    });
    if (!response.ok) throw new Error("Shopify OAuth token refresh failed.");
    const parsed = shopifyRefreshResponse.safeParse(await response.json());
    if (!parsed.success) throw new Error("Shopify OAuth token refresh failed.");
    const { access_token, refresh_token, expires_in } = parsed.data;
    const expiresAt = new Date(Date.now() + expires_in * 1000);
    const now = new Date();
    const updated = await tx.secretVaultEntry.updateMany({
      where: { id: secretId, tenantId: args.tenantId, status: "ACTIVE", ciphertext: oauth.ciphertext },
      data: {
        ciphertext: encryptToken(JSON.stringify({
          accessToken: access_token, refreshToken: refresh_token, expiresAt: expiresAt.toISOString(), tokenType: "Bearer",
          shopDomain: domain, shopifyProof: shopifyBindingProof(appSecret, args.tenantId, domain, access_token),
        })),
        last4: access_token.slice(-4), lastRotatedAt: now,
      },
    });
    if (!updated.count) throw new Error("Shopify OAuth credential changed during refresh.");
    await tx.integration.updateMany({ where, data: { tokenExpiresAt: expiresAt, lastAuthenticatedAt: now } });
    return { domain, accessToken: access_token, secretId, tenantId: args.tenantId, integrationId: args.integrationId };
  });
  if (rotated) return rotated;
  const current = await loadShopifyOAuth(args, appSecret);
  return current?.tokenExpiresAt && current.tokenExpiresAt.getTime() > Date.now() ? current : null;
}

export async function shopifyAdminQuery(
  { domain, accessToken, tenantId, integrationId }: { domain: string; accessToken: string; tenantId: string; integrationId: string },
  query: string,
  variables: Record<string, unknown>,
  signal: AbortSignal,
  beforeRequest?: () => Promise<void>,
) {
  await assertOwnedIntegrationDispatchAllowed(tenantId, integrationId, "SHOPIFY");
  // Internal caller-specific authorization/claim finalization must finish
  // after the shared guard and before the first provider request is issued.
  await beforeRequest?.();
  return fetch(`https://${domain}/admin/api/2026-10/graphql.json`, {
    method: "POST", redirect: "error", signal,
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": accessToken },
    body: JSON.stringify({ query, variables }),
  });
}

/** Confirm the exact checkout is still recoverable before a reminder can send. */
export async function verifyShopifyCheckoutRecovery(args: {
  tenantId: string;
  integrationId: string;
  checkoutToken: string;
  checkoutUrl: string;
  checkoutCreatedAt: string;
  expectedPhone: string;
}): Promise<{ updatedAt: Date; checkoutUrl: string } | null> {
  const { tenantId, integrationId, checkoutToken } = args;
  const key = recoveryKey(args.checkoutUrl);
  const createdAt = checkoutDate(args.checkoutCreatedAt);
  const expectedPhone = storePhone(args.expectedPhone);
  if (!key || !createdAt || !expectedPhone || !/^[a-f0-9]{64}$/.test(checkoutToken)) return null;

  const completion = () => prisma.integrationObjectLink.findFirst({
    where: { tenantId, integrationId, objectType: SHOPIFY_CHECKOUT_COMPLETED, remoteId: checkoutToken }, select: { id: true },
  });
  if (await completion()) return null;
  try {
    const signal = AbortSignal.timeout(4_000);
    const oauth = await resolveShopifyOAuth(args, signal);
    if (!oauth) return null;
    const lower = new Date(createdAt.getTime() - 60_000).toISOString();
    const upper = new Date(createdAt.getTime() + 60_000).toISOString();
    const query = `created_at:>='${lower}' created_at:<='${upper}' status:open recovery_state:not_recovered`;
    let after: string | null = null;
    for (let page = 0; page < 2; page += 1) {
      const response = await shopifyAdminQuery(oauth, SHOPIFY_RECOVERY_QUERY, { query, after }, signal);
      if (!response.ok) return null;
      const parsed = shopifyRecoveryResponse.safeParse(await response.json());
      if (!parsed.success || parsed.data.errors?.length || !parsed.data.data) return null;
      const checkouts = parsed.data.data.abandonedCheckouts;
      const match = checkouts.nodes.find((checkout) => recoveryKey(checkout.abandonedCheckoutUrl) === key);
      if (match) {
        const updatedAt = checkoutDate(match.updatedAt);
        const currentPhone = storePhone(match.billingAddress?.phone, match.billingAddress?.countryCodeV2) ??
          storePhone(match.shippingAddress?.phone, match.shippingAddress?.countryCodeV2);
        if (match.completedAt !== null || !updatedAt || updatedAt < createdAt || currentPhone !== expectedPhone || await completion()) return null;
        const stillConnected = await prisma.integration.findFirst({
          where: { ...shopifyIntegrationWhere({ ...args, secretId: oauth.secretId }), authMethod: "OAUTH" }, select: { id: true },
        });
        if (!stillConnected) return null;
        return { updatedAt, checkoutUrl: match.abandonedCheckoutUrl };
      }
      if (!checkouts.pageInfo.hasNextPage || !checkouts.pageInfo.endCursor) return null;
      after = checkouts.pageInfo.endCursor;
    }
  } catch {
    // A disconnected store or temporary provider failure cannot authorize a send.
    return null;
  }
  return null;
}

function shopifyIntegrationWhere(input: { tenantId: string; integrationId: string; secretId?: string | null }): Prisma.IntegrationWhereInput {
  return {
    id: input.integrationId, tenantId: input.tenantId, provider: "SHOPIFY", status: "CONNECTED", tenant: { status: "ACTIVE" },
    ...(input.secretId !== undefined ? { secretId: input.secretId } : {}),
  };
}

async function markShopifyCheckoutCompleted(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; integrationId: string },
  tokenHash: string,
) {
  await tx.integrationObjectLink.createMany({
    data: { tenantId: input.tenantId, integrationId: input.integrationId, objectType: SHOPIFY_CHECKOUT_COMPLETED, localId: tokenHash, remoteId: tokenHash },
    skipDuplicates: true,
  });
}

async function handleShopifyCheckout(args: {
  tenantId: string;
  integrationId: string;
  secretId?: string | null;
  payload: ShopifyPayload;
}): Promise<IntegrationEventOutcome> {
  const { tenantId, integrationId, payload } = args;
  const tokenHash = checkoutHash(payload.token);
  if (!tokenHash) return { outcome: "skipped_invalid_payload" };
  const closed = Boolean(payload.completed_at || payload.closed_at);
  const createdAt = checkoutDate(payload.created_at);
  const updatedAt = checkoutDate(payload.updated_at);
  const phone = storePhone(shopifyPhone(payload));
  if (!closed) {
    if (!createdAt || !updatedAt || updatedAt < createdAt || updatedAt.getTime() > Date.now() + 5 * 60_000 ||
        !recoveryKey(payload.abandoned_checkout_url)) return { outcome: "skipped_invalid_payload" };
  }

  return prisma.$transaction(async (tx) => {
    const { count: active } = await tx.integration.updateMany({
      where: { ...shopifyIntegrationWhere(args), authMethod: "OAUTH" }, data: { lastSyncedAt: new Date(), error: null },
    });
    if (!active) return { outcome: "skipped_integration_inactive" };
    if (closed) {
      await markShopifyCheckoutCompleted(tx, args, tokenHash);
      return { outcome: "processed" };
    }

    const externalId = `shopify-checkout:${integrationId}:${tokenHash}`;
    const where = { tenantId, name: "cart_abandoned", externalId };
    // Marketing recovery uses a contact who already gave WhatsApp consent.
    const contact = phone ? await tx.contact.findFirst({
      where: { tenantId, phoneNumber: phone, optedOut: false, optedInAt: { not: null } }, select: { id: true },
    }) : null;
    if (!contact) {
      await tx.reminderEvent.updateMany({ where: { ...where, source: "SHOPIFY", occurredAt: { lt: updatedAt! } },
        data: { occurredAt: updatedAt!, data: {} } });
      return { outcome: phone ? "processed" : "skipped_no_phone" };
    }
    const rules = await tx.reminderRule.findMany({ where: { tenantId, enabled: true, kind: "event" }, select: { config: true }, take: 200 });
    if (!eventUsage(rules, "cart_abandoned").starts) return { outcome: "processed" };
    const data = {
      integration_id: integrationId, checkout_token: tokenHash, checkout_url: payload.abandoned_checkout_url!,
      checkout_created_at: createdAt!.toISOString(),
      cart_total: payload.total_price ? `${payload.total_price}${payload.currency ? ` ${payload.currency}` : ""}` : null,
    };
    await tx.reminderEvent.createMany({ data: [{ ...where, contactId: contact.id, occurredAt: updatedAt!, source: "SHOPIFY", data }], skipDuplicates: true });
    await tx.reminderEvent.updateMany({
      where: { ...where, source: "SHOPIFY", occurredAt: { lt: updatedAt! } },
      data: { contactId: contact.id, occurredAt: updatedAt!, data },
    });
    return { outcome: "processed", contactId: contact.id };
  });
}

function shopifyOrderId(payload: ShopifyPayload): string | null {
  const gid = shopifyGraphqlId(payload.admin_graphql_api_id, "Order");
  if (gid) return gid;
  const id = typeof payload.id === "number" && Number.isSafeInteger(payload.id)
    ? String(payload.id)
    : payload.id;
  return typeof id === "string" && /^[1-9]\d{0,19}$/.test(id) ? id : null;
}

function shopifyGraphqlId(value: unknown, kind: "Order" | "OrderTransaction"): string | null {
  if (typeof value !== "string") return null;
  const prefix = `gid://shopify/${kind}/`;
  if (!value.startsWith(prefix)) return null;
  const id = value.slice(prefix.length);
  return /^[1-9]\d{0,19}$/.test(id) ? id : null;
}

/** A new order to be paid at the door, from either store. */
const COD_TRIGGER = "cod_order_created" as const;
type WooTrigger = "woo_order_created" | "woo_order_completed" | "woo_order_cancelled";

async function scheduleStoreFlows(
  tx: Prisma.TransactionClient,
  input: StoreEventInput,
  contactId: string,
  tagged: boolean,
  triggers: ReadonlyArray<ShopifyStoreTrigger | WooTrigger | typeof COD_TRIGGER | "calendly_booked" | "calendly_cancelled"> = [],
) {
  const select = { id: true };
  const scope = { tenantId: input.tenantId, isActive: true };
  const orderFlows = triggers.length ? await tx.chatbotFlow.findMany({
    where: { ...scope, trigger: triggers.length === 1 ? triggers[0] : { in: [...triggers] } }, select, take: MAX_RUNS_PER_EVENT,
  }) : [];
  const tagFlows = tagged ? await tx.chatbotFlow.findMany({
    where: {
      ...scope,
      trigger: "tag_added",
      OR: [{ triggerKeywords: { isEmpty: true } }, { triggerKeywords: { has: input.tag } }],
    },
    select, take: MAX_RUNS_PER_EVENT,
  }) : [];
  if (orderFlows.length === 0 && tagFlows.length === 0) return;

  const vars = { ...input.vars, integrationTag: input.tag };
  const orderContext = JSON.stringify(vars);
  const tagContext = JSON.stringify({ ...vars, triggerTag: input.tag });
  // The existing flow worker claims due WAITING runs. Keep the scheduled
  // runs and the order receipt in one transaction so a retry cannot lose a run.
  const schedule = { tenantId: input.tenantId, contactId, status: "WAITING" as const, resumeAt: new Date() };
  await tx.flowRun.createMany({
    data: [
      ...orderFlows.map((flow) => ({ ...schedule, flowId: flow.id, context: orderContext })),
      ...tagFlows.map((flow) => ({ ...schedule, flowId: flow.id, context: tagContext })),
    ],
  });
}

async function applyShopifyEvent(
  input: StoreEventInput,
  event: { id: string; trigger: ShopifyStoreTrigger; secretId?: string | null; checkoutToken?: string | null; requireConsent?: boolean; unpaidOrderId?: string; cashOnDelivery?: boolean },
): Promise<IntegrationEventOutcome> {
  const { id, trigger, secretId, checkoutToken, requireConsent } = event;
  const phoneNumber = storePhone(input.phone);
  if (!phoneNumber && !checkoutToken && trigger !== "shopify_order_created") return { outcome: "skipped_no_phone" };

  return prisma.$transaction(async (tx) => {
    const { count: active } = await tx.integration.updateMany({
      where: shopifyIntegrationWhere({ ...input, secretId }),
      data: { lastSyncedAt: new Date(), error: null },
    });
    if (!active) return { outcome: "skipped_integration_inactive" } as const;
    if (checkoutToken) await markShopifyCheckoutCompleted(tx, input, checkoutToken);
    if (!phoneNumber) return { outcome: "skipped_no_phone" } as const;

    // The integration update serializes this check with an orders/paid write.
    if (event.unpaidOrderId && await tx.integrationObjectLink.findFirst({
      where: { tenantId: input.tenantId, integrationId: input.integrationId, objectType: "shopify_order_paid", remoteId: event.unpaidOrderId },
      select: { id: true },
    })) return { outcome: "skipped_invalid_payload" } as const;

    const consented = requireConsent ? await tx.contact.findFirst({
      where: { tenantId: input.tenantId, phoneNumber, optedOut: false, optedInAt: { not: null } }, select: { id: true },
    }) : null;
    if (requireConsent && !consented) return { outcome: "skipped_no_consent" } as const;

    // An order or transaction ID stays stable across duplicate deliveries.
    const { count: claimed } = await tx.integrationObjectLink.createMany({
      data: {
        tenantId: input.tenantId,
        integrationId: input.integrationId,
        objectType: trigger,
        localId: id,
        remoteId: id,
      },
      skipDuplicates: true,
    });
    if (!claimed) return { outcome: "skipped_duplicate" } as const;

    const contact = consented ?? await upsertStoreContact(tx, input, phoneNumber);
    await rememberStoreOrderCustomer(tx, { tenantId: input.tenantId, integrationId: input.integrationId, contactId: contact.id,
      references: [input.vars.orderId, input.vars.orderName] });
    const { count: tagged } = await tx.contact.updateMany({
      where: { id: contact.id, tenantId: input.tenantId, NOT: { tags: { has: input.tag } } },
      data: { tags: { push: input.tag } },
    });
    if (!await isConversationChatbotPaused({ tenantId: input.tenantId, contactId: contact.id }, tx)) {
      await scheduleStoreFlows(tx, input, contact.id, tagged > 0, event.cashOnDelivery ? [trigger, COD_TRIGGER] : [trigger]);
    }
    return { outcome: "processed", tag: input.tag, contactId: contact.id } as const;
  });
}

const shopifyPaymentResponse = z.object({
  errors: z.array(z.unknown()).optional(),
  data: z.object({ node: z.object({
    id: z.string(), kind: z.string(), status: z.string(), errorCode: z.string().nullable(),
    amountSet: z.object({ presentmentMoney: z.object({ amount: z.string(), currencyCode: z.string() }) }),
    order: z.object({
      id: z.string(), name: z.string(), fullyPaid: z.boolean(), cancelledAt: z.string().nullable(),
      phone: z.string().nullable(), billingAddress: shopifyAddressPhone, shippingAddress: shopifyAddressPhone,
    }).nullable(),
  }).nullable() }).optional(),
});

const SHOPIFY_PAYMENT_QUERY = `query NexaFlowPaymentTransaction($id: ID!) {
  node(id: $id) {
    ... on OrderTransaction {
      id kind status errorCode
      amountSet { presentmentMoney { amount currencyCode } }
      order { id name fullyPaid cancelledAt phone billingAddress { phone countryCodeV2 } shippingAddress { phone countryCodeV2 } }
    }
  }
}`;

async function handleShopifyPaymentFailure(args: ShopifyEventArgs): Promise<IntegrationEventOutcome> {
  const { kind, status, admin_graphql_api_id: gid } = args.payload;
  if (typeof kind !== "string" || typeof status !== "string") return { outcome: "skipped_invalid_payload" };
  if (!SHOPIFY_PAYMENT_KINDS.has(kind) || !SHOPIFY_PAYMENT_FAILURES.has(status)) {
    return { outcome: "skipped_unhandled_topic" };
  }
  const id = shopifyGraphqlId(gid, "OrderTransaction");
  if (!id || !gid) return { outcome: "skipped_invalid_payload" };
  const existing = await prisma.integrationObjectLink.findFirst({
    where: { tenantId: args.tenantId, integrationId: args.integrationId, objectType: SHOPIFY_PAYMENT_FAILED, remoteId: id },
    select: { id: true },
  });
  if (existing) return { outcome: "skipped_duplicate" };

  const signal = AbortSignal.timeout(3_000);
  const oauth = await resolveShopifyOAuth(args, signal);
  if (!oauth) return { outcome: "skipped_integration_inactive" };
  const response = await shopifyAdminQuery(oauth, SHOPIFY_PAYMENT_QUERY, { id: gid }, signal);
  if (!response.ok) throw new Error("Shopify payment verification failed.");
  const parsed = shopifyPaymentResponse.safeParse(await response.json());
  if (!parsed.success || parsed.data.errors?.length || !parsed.data.data) {
    throw new Error("Shopify payment verification failed.");
  }
  const transaction = parsed.data.data.node;
  const order = transaction?.order;
  const orderId = shopifyGraphqlId(order?.id, "Order");
  // Shopify's webhook order_id can exceed Number.MAX_SAFE_INTEGER. The
  // exact GID of the current store's OrderTransaction provides the order.
  if (!transaction || transaction.id !== gid || !orderId || !order || order.fullyPaid || order.cancelledAt ||
      transaction.kind !== kind.toUpperCase() || transaction.status !== status.toUpperCase()) {
    return { outcome: "skipped_invalid_payload" };
  }
  const phone = storePhone(order.phone, order.billingAddress?.countryCodeV2) ?? storePhone(order.billingAddress?.phone, order.billingAddress?.countryCodeV2) ??
    storePhone(order.shippingAddress?.phone, order.shippingAddress?.countryCodeV2);
  const { amount, currencyCode } = transaction.amountSet.presentmentMoney;
  return applyShopifyEvent({
    tenantId: args.tenantId, integrationId: args.integrationId,
    phone, name: null, email: null, tag: "shopify-payment-failed", source: "SHOPIFY",
    vars: {
      shopifyTopic: args.topic, orderId, orderName: order.name,
      transactionId: id, transactionKind: kind, transactionStatus: status, errorCode: transaction.errorCode,
      total: amount, currency: currencyCode,
    },
  }, { id, trigger: SHOPIFY_PAYMENT_FAILED, secretId: oauth.secretId, requireConsent: true, unpaidOrderId: orderId });
}

export async function handleShopifyEvent(args: ShopifyEventArgs): Promise<IntegrationEventOutcome> {
  if (!args.payload || typeof args.payload !== "object" || Array.isArray(args.payload)) {
    return { outcome: "skipped_invalid_payload" };
  }
  if (args.topic === "checkouts/create" || args.topic === "checkouts/update") return handleShopifyCheckout(args);
  if (args.topic === "order_transactions/create") return handleShopifyPaymentFailure(args);
  if (args.topic !== "orders/create" && args.topic !== "orders/paid" && args.topic !== "orders/fulfilled" && args.topic !== "orders/cancelled") {
    return { outcome: "skipped_unhandled_topic" };
  }
  // Shopify authenticates the body, while the topic header selects a handler.
  if (args.topic === "orders/fulfilled" && (args.payload.fulfillment_status !== "fulfilled" || args.payload.cancelled_at)) {
    return { outcome: "skipped_invalid_payload" };
  }
  if (args.topic === "orders/cancelled" && !args.payload.cancelled_at) return { outcome: "skipped_invalid_payload" };
  const { tag, trigger } = SHOPIFY_ORDERS[args.topic];
  const cashOnDelivery = isCashOnDelivery(args.payload.payment_gateway_names);
  const checkoutToken = checkoutHash(args.payload.checkout_token);
  const input: StoreEventInput = {
    tenantId: args.tenantId,
    integrationId: args.integrationId,
    phone: shopifyPhone(args.payload),
    name: shopifyName(args.payload),
    email: args.payload.email ?? args.payload.customer?.email ?? null,
    tag,
    source: "SHOPIFY",
    vars: {
      shopifyTopic: args.topic,
      orderId: args.payload.id ?? null,
      orderName: args.payload.name ?? null,
      cashOnDelivery: cashOnDelivery ? "yes" : "no",
      total: args.payload.total_price ?? null,
      currency: args.payload.currency ?? null,
      checkoutUrl: args.payload.abandoned_checkout_url ?? null,
    },
  };
  const orderId = shopifyOrderId(args.payload);
  if (!storePhone(input.phone) && !checkoutToken && (args.topic !== "orders/create" || !orderId)) {
    return { outcome: "skipped_no_phone" };
  }
  if (!orderId) return { outcome: "skipped_invalid_payload" };
  input.vars.orderId = orderId;
  input.vars.orderName ??= `#${orderId}`;
  const result = await applyShopifyEvent(input, {
    id: orderId, trigger, secretId: args.secretId, checkoutToken, requireConsent: args.topic === "orders/fulfilled" || args.topic === "orders/cancelled",
    cashOnDelivery: cashOnDelivery && args.topic === "orders/create",
  });
  if (args.topic === "orders/create" && (result.outcome === "processed" || result.outcome === "skipped_no_phone" || result.outcome === "skipped_duplicate")) {
    void enqueueBusinessWhatsAppAlert({
      tenantId: args.tenantId,
      eventType: "SHOPIFY_ORDER",
      referenceId: `${args.integrationId}:${orderId}`,
      details: `Shopify order #${orderId}`,
    });
  }
  if ((args.topic === "orders/create" || checkoutToken) && result.outcome === "processed" && result.contactId) {
    await recordStoreEvent({
      tenantId: args.tenantId, contactId: result.contactId, name: "order_placed", externalId: `shopify-order:${args.integrationId}:${orderId}`,
      data: {
        order_name: args.payload.name ?? null, order_total: args.payload.total_price ?? null,
        integration_id: args.integrationId, checkout_token: checkoutToken,
      },
      source: "SHOPIFY",
    });
  }
  return result;
}

// ----------------------------------------------------------------------------
// WooCommerce
// ----------------------------------------------------------------------------

/** Pure: which order trigger a Woo delivery fires, if any (ADR-085). */
export function wooOrderTrigger(topic: string, status: string): WooTrigger | undefined {
  if (topic === "order.created") return "woo_order_created";
  if (topic === "order.updated" && status === "completed") return "woo_order_completed";
  if (topic === "order.updated" && status === "cancelled") return "woo_order_cancelled";
  return undefined;
}

interface WooPayload {
  id?: number | string;
  number?: string;
  status?: string; // pending | processing | on-hold | completed | cancelled…
  total?: string;
  currency?: string;
  billing?: {
    phone?: string | null;
    email?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    country?: string | null;
  };
  payment_method?: unknown;
  payment_method_title?: unknown;
}

export async function handleWooEvent(args: {
  tenantId: string;
  integrationId: string;
  /** X-WC-Webhook-Topic, e.g. "order.created" / "order.updated". */
  topic: string;
  payload: WooPayload;
  secretId?: string | null;
  verified?: boolean;
}): Promise<IntegrationEventOutcome> {
  if (!args.topic.startsWith("order.")) {
    return { outcome: "skipped_unhandled_topic" };
  }
  if (!args.payload || typeof args.payload !== "object" || Array.isArray(args.payload)) {
    return { outcome: "skipped_invalid_payload" };
  }
  const status = typeof args.payload.status === "string" ? args.payload.status.toLowerCase() : "";
  // order.created → woo-order; a status on updates refines the tag so a
  // "completed" flow can differ from the initial confirmation.
  const tag =
    args.topic === "order.created" || !status
      ? "woo-order"
      : `woo-order-${status}`;

  const name = [args.payload.billing?.first_name, args.payload.billing?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();

  const cashOnDelivery = isCashOnDelivery(args.payload.payment_method, args.payload.payment_method_title);
  const input: StoreEventInput = {
    tenantId: args.tenantId,
    integrationId: args.integrationId,
    phone: storePhone(args.payload.billing?.phone, args.payload.billing?.country),
    name: name || null,
    email: args.payload.billing?.email ?? null,
    tag,
    source: "WOOCOMMERCE",
    vars: {
      wooTopic: args.topic,
      orderId: args.payload.id ?? null,
      orderNumber: args.payload.number ?? args.payload.id ?? null,
      cashOnDelivery: cashOnDelivery ? "yes" : "no",
      orderStatus: status || null,
      total: args.payload.total ?? null,
      currency: args.payload.currency ?? null,
    },
  };
  const phoneNumber = storePhone(input.phone);
  // Order triggers (ADR-085): a new order, and an order marked completed.
  // Each fires once per order, like Shopify's.
  const wooTrigger = wooOrderTrigger(args.topic, status);
  const wooOrderId = typeof args.payload.id === "string" || Number.isSafeInteger(args.payload.id) ? String(args.payload.id) : "";
  const orderKey = /^[1-9]\d{0,19}$/.test(wooOrderId) ? wooOrderId : null;
  const alertOrder = args.verified && wooTrigger === "woo_order_created" && orderKey;
  if (!phoneNumber && !alertOrder) return { outcome: "skipped_no_phone" };

  const result = await prisma.$transaction(async (tx) => {
    const { count: active } = await tx.integration.updateMany({
      where: {
        id: input.integrationId,
        tenantId: input.tenantId,
        provider: "WOOCOMMERCE",
        status: "CONNECTED",
        tenant: { status: "ACTIVE" },
        ...(args.secretId !== undefined ? { secretId: args.secretId } : {}),
      },
      data: { lastSyncedAt: new Date(), error: null },
    });
    if (!active) return { outcome: "skipped_integration_inactive" } as const;
    if (!phoneNumber) return { outcome: "skipped_no_phone" } as const;

    const contact = await upsertStoreContact(tx, input, phoneNumber);
    if (orderKey) await rememberStoreOrderCustomer(tx, { tenantId: input.tenantId, integrationId: input.integrationId, contactId: contact.id,
      references: [input.vars.orderId, input.vars.orderNumber] });
    const { count: tagged } = await tx.contact.updateMany({
      where: { id: contact.id, tenantId: input.tenantId, NOT: { tags: { has: input.tag } } },
      data: { tags: { push: input.tag } },
    });
    let orderTrigger: WooTrigger | undefined;
    if (wooTrigger && orderKey) {
      const { count: claimed } = await tx.integrationObjectLink.createMany({
        data: { tenantId: input.tenantId, integrationId: input.integrationId, objectType: wooTrigger, localId: orderKey, remoteId: orderKey },
        skipDuplicates: true,
      });
      if (claimed) orderTrigger = wooTrigger;
    }
    // Preserve one run per newly applied tag (and per order event) and
    // persist it with that tag.
    if ((tagged || orderTrigger) && !await isConversationChatbotPaused({ tenantId: input.tenantId, contactId: contact.id }, tx)) {
      await scheduleStoreFlows(tx, input, contact.id, tagged > 0, !orderTrigger ? [] : cashOnDelivery && orderTrigger === "woo_order_created" ? [orderTrigger, COD_TRIGGER] : [orderTrigger]);
    }
    return { outcome: "processed", tag: input.tag, contactId: contact.id } as const;
  });
  if (alertOrder && (result.outcome === "processed" || result.outcome === "skipped_no_phone")) {
    void enqueueBusinessWhatsAppAlert({
      tenantId: args.tenantId,
      eventType: "WOOCOMMERCE_ORDER",
      referenceId: `${args.integrationId}:${orderKey}`,
      details: `WooCommerce order #${orderKey}`,
    });
  }
  if (result.outcome === "processed" && orderKey) {
    const eventName = wooTrigger === "woo_order_created"
      ? "order_placed"
      : wooTrigger === "woo_order_completed" ? "woo_order_completed" : null;
    if (eventName) {
      await recordStoreEvent({
        tenantId: args.tenantId,
        contactId: result.contactId,
        name: eventName,
        externalId: `woo-order:${args.integrationId}:${orderKey}`,
        data: {
          order_name: typeof args.payload.number === "string" ? args.payload.number : orderKey,
          order_total: typeof args.payload.total === "string" ? args.payload.total : null,
        },
        source: "WOOCOMMERCE",
      });
    }
  }
  return result;
}

// ----------------------------------------------------------------------------
// Calendly
// ----------------------------------------------------------------------------

const calendlyDelivery = z.object({
  event: z.string(),
  payload: z.object({
    uri: z.string().min(1).max(500),
    name: z.string().nullish(),
    email: z.string().nullish(),
    timezone: z.string().nullish(),
    text_reminder_number: z.string().nullish(),
    rescheduled: z.boolean().nullish(),
    cancel_url: z.string().nullish(),
    reschedule_url: z.string().nullish(),
    questions_and_answers: z.array(z.object({ question: z.string().nullish(), answer: z.string().nullish() })).nullish(),
    scheduled_event: z.object({ name: z.string().nullish(), start_time: z.string().nullish() }).nullish(),
  }),
});

function meetingTime(start: string | null | undefined, timeZone: string | null | undefined): string | null {
  const date = checkoutDate(start);
  if (!date) return null;
  const options = { dateStyle: "medium", timeStyle: "short" } as const;
  try { return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: timeZone || "UTC" }).format(date); }
  catch { return new Intl.DateTimeFormat("en-IN", { ...options, timeZone: "UTC" }).format(date); }
}

/** A booking or a cancellation. Moving a booking arrives as a new booking. */
export async function handleCalendlyEvent(args: { tenantId: string; integrationId: string; body: unknown }): Promise<IntegrationEventOutcome> {
  const parsed = calendlyDelivery.safeParse(args.body);
  if (!parsed.success) return { outcome: "skipped_invalid_payload" };
  const { event, payload } = parsed.data;
  if (event !== "invitee.created" && event !== "invitee.canceled") return { outcome: "skipped_unhandled_topic" };
  if (event === "invitee.canceled" && payload.rescheduled) return { outcome: "skipped_unhandled_topic" };
  const trigger = event === "invitee.created" ? "calendly_booked" as const : "calendly_cancelled" as const;
  // The number is in the reminder field, or in a question that asks for it.
  const answer = payload.questions_and_answers?.find((item) => /phone|mobile|whatsapp|contact number/i.test(item.question ?? ""))?.answer;
  const phoneNumber = storePhone(payload.text_reminder_number) ??
    storePhone(answer, payload.timezone === "Asia/Kolkata" || payload.timezone === "Asia/Calcutta" ? "IN" : null);
  if (!phoneNumber) return { outcome: "skipped_no_phone" };
  const input: StoreEventInput = {
    tenantId: args.tenantId, integrationId: args.integrationId, phone: phoneNumber, name: payload.name, email: payload.email,
    tag: trigger === "calendly_booked" ? "calendly-booked" : "calendly-cancelled", source: "CALENDLY",
    vars: {
      meetingName: payload.scheduled_event?.name ?? null, meetingTime: meetingTime(payload.scheduled_event?.start_time, payload.timezone),
      cancelUrl: payload.cancel_url ?? null, rescheduleUrl: payload.reschedule_url ?? null,
    },
  };
  return prisma.$transaction(async (tx) => {
    const { count: active } = await tx.integration.updateMany({
      where: { id: args.integrationId, tenantId: args.tenantId, provider: "CALENDLY", status: "CONNECTED", tenant: { status: "ACTIVE" } },
      data: { lastSyncedAt: new Date(), error: null },
    });
    if (!active) return { outcome: "skipped_integration_inactive" } as const;
    const { count: claimed } = await tx.integrationObjectLink.createMany({
      data: { tenantId: args.tenantId, integrationId: args.integrationId, objectType: trigger, localId: payload.uri, remoteId: payload.uri }, skipDuplicates: true,
    });
    if (!claimed) return { outcome: "skipped_duplicate" } as const;
    const contact = await upsertStoreContact(tx, input, phoneNumber);
    const { count: tagged } = await tx.contact.updateMany({
      where: { id: contact.id, tenantId: args.tenantId, NOT: { tags: { has: input.tag } } }, data: { tags: { push: input.tag } },
    });
    if (!await isConversationChatbotPaused({ tenantId: args.tenantId, contactId: contact.id }, tx)) {
      await scheduleStoreFlows(tx, input, contact.id, tagged > 0, [trigger]);
    }
    return { outcome: "processed", tag: input.tag, contactId: contact.id } as const;
  });
}

// ----------------------------------------------------------------------------
// Shiprocket
// ----------------------------------------------------------------------------

export interface ShiprocketTrackingPayload {
  awb?: string | number;
  courier_name?: string;
  current_status?: string;
  current_status_id?: number;
  shipment_status?: string;
  shipment_status_id?: number;
  current_timestamp?: string;
  order_id?: string | number;
  sr_order_id?: string | number;
  etd?: string;
  scans?: unknown[];
}

function cleanTrackingText(value: unknown, maxLength = 180): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  return text ? text.slice(0, maxLength) : null;
}

function trackingIdentity(value: unknown): string | null {
  if (typeof value === "number" && (!Number.isSafeInteger(value) || value < 0)) return null;
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  return text && text.length <= 180 && !/[\u0000-\u001f\u007f]/.test(text) ? text : null; // eslint-disable-line no-control-regex -- control characters are matched on purpose
}

/** Constant-time comparison for Shiprocket's `x-api-key` security token. */
export function verifyWebhookToken(args: {
  tokenHeader: string | undefined;
  secret: string;
}): boolean {
  if (!args.tokenHeader || !args.secret) return false;
  const supplied = Buffer.from(args.tokenHeader, "utf8");
  const expected = Buffer.from(args.secret, "utf8");
  if (supplied.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(supplied, expected);
  } catch {
    return false;
  }
}

/**
 * Persist the latest Shiprocket tracking event on the Integration connection.
 * The provider webhook has no customer phone number. Verified tracking updates
 * can alert opted-in workspace admins using their saved delivery number.
 */
export async function handleShiprocketTrackingEvent(args: {
  tenantId: string;
  integrationId: string;
  payload: ShiprocketTrackingPayload;
  verified?: boolean;
  secretId?: string | null;
}): Promise<IntegrationEventOutcome> {
  const awb = trackingIdentity(args.payload.awb);
  const orderId = trackingIdentity(args.payload.order_id);
  const shipmentStatus = cleanTrackingText(
    args.payload.shipment_status ?? args.payload.current_status,
  );
  if (!awb || !orderId || !shipmentStatus) {
    return { outcome: "skipped_invalid_payload" };
  }

  const where = {
    id: args.integrationId,
    tenantId: args.tenantId,
    provider: "SHIPROCKET",
    status: "CONNECTED",
    ...(args.secretId !== undefined ? { secretId: args.secretId } : {}),
  } satisfies Prisma.IntegrationWhereInput;
  const integration = await prisma.integration.findFirst({
    where,
    select: { config: true },
  });
  if (!integration) return { outcome: "skipped_integration_inactive" };

  const currentConfig =
    integration.config &&
    typeof integration.config === "object" &&
    !Array.isArray(integration.config)
      ? (integration.config as Record<string, unknown>)
      : {};
  const receivedAt = new Date();
  const lastTrackingEvent = {
    awb,
    orderId,
    shiprocketOrderId: cleanTrackingText(args.payload.sr_order_id),
    courierName: cleanTrackingText(args.payload.courier_name),
    currentStatus: cleanTrackingText(args.payload.current_status),
    currentStatusId: args.payload.current_status_id ?? null,
    shipmentStatus,
    shipmentStatusId: args.payload.shipment_status_id ?? null,
    eventTimestamp: cleanTrackingText(args.payload.current_timestamp),
    estimatedDelivery: cleanTrackingText(args.payload.etd),
    receivedAt: receivedAt.toISOString(),
  };

  const updated = await prisma.integration.updateMany({
    where,
    data: {
      config: { ...currentConfig, lastTrackingEvent },
      lastSyncedAt: receivedAt,
      error: null,
    },
  });
  if (!updated.count) return { outcome: "skipped_integration_inactive" };
  const shipmentAutomation = args.verified ? await queueShiprocketShipmentStatus({
    tenantId: args.tenantId, integrationId: args.integrationId, awb, providerOrderId: orderId,
    status: shipmentStatus, verified: true, ...(args.secretId !== undefined ? { secretId: args.secretId } : {}),
  }) : undefined;
  if (args.verified) {
    const shipmentKey = JSON.stringify([awb.toUpperCase(), shipmentStatus.toLowerCase().replace(/\s+/g, " ")]);
    void enqueueBusinessWhatsAppAlert({
      tenantId: args.tenantId,
      eventType: "SHIPROCKET_SHIPMENT",
      referenceId: `${args.integrationId}:${shipmentKey}`,
      details: `Shiprocket AWB ${awb} · ${shipmentStatus}`,
    });
  }

  return {
    outcome: "processed_tracking",
    awb,
    orderId,
    shipmentStatus,
    ...(shipmentAutomation ? { shipmentAutomation } : {}),
  };
}

// ----------------------------------------------------------------------------
// Shared integration + secret lookup for the public receiver route.
// ----------------------------------------------------------------------------

export interface ResolvedIntegration {
  id: string;
  tenantId: string;
  provider: string;
  /** Webhook signing secret from the vault; null when none configured. */
  webhookSecret: string | null;
  shopDomain?: string;
  secretId?: string | null;
}

export async function resolveIntegrationForEvent(
  integrationId: string,
  provider: "SHOPIFY" | "WOOCOMMERCE" | "SHIPROCKET" | "CALENDLY",
): Promise<ResolvedIntegration | null> {
  const integration = await prisma.integration.findFirst({
    where: {
      id: integrationId, provider, status: "CONNECTED",
      ...(provider === "SHOPIFY" || provider === "CALENDLY" ? { tenant: { status: "ACTIVE" } } : {}),
    },
    select: { id: true, tenantId: true, provider: true, secretId: true, authMethod: true, config: true },
  });
  if (!integration) return null;
  try { await assertOwnedIntegrationDispatchAllowed(integration.tenantId, integration.id, provider); } catch { return null; }

  let webhookSecret: string | null = null;
  let boundShop: string | null = null;
  if (integration.secretId) {
    const entry = await prisma.secretVaultEntry.findFirst({
      where: {
        id: integration.secretId,
        tenantId: integration.tenantId,
        status: "ACTIVE",
      },
      select: { ciphertext: true },
    });
    if (entry) {
      try {
        webhookSecret = decryptToken(entry.ciphertext);
      } catch {
        webhookSecret = null;
      }
    }
  }
  if (provider === "CALENDLY") {
    try { webhookSecret = (JSON.parse(webhookSecret ?? "{}") as { signingKey?: string }).signingKey ?? null; } catch { webhookSecret = null; }
  }
  if (provider === "SHOPIFY") {
    if (integration.authMethod === "OAUTH") {
      const appSecret = process.env.SHOPIFY_CLIENT_SECRET?.trim();
      // Existing OAuth credentials without a verified store require reconnection.
      boundShop = appSecret && webhookSecret
        ? verifiedShopifyDomain(appSecret, integration.tenantId, webhookSecret)
        : null;
      webhookSecret = boundShop && appSecret ? appSecret : null;
    } else {
      boundShop = shopifyDomain((integration.config as { shopDomain?: unknown } | null)?.shopDomain);
    }
  }
  return {
    id: integration.id,
    tenantId: integration.tenantId,
    provider: integration.provider,
    webhookSecret,
    ...(boundShop ? { shopDomain: boundShop } : {}),
    secretId: integration.secretId,
  };
}
