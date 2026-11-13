// ============================================================================
// E-commerce integration events (Phase 3 — Shopify + WooCommerce).
//
// Automation-first design: an incoming store event upserts the contact,
// applies a well-known tag, and fires the flow engine's `tag_added`
// trigger. Tenants attach whatever they want to the tags (abandoned-cart
// nudge flow, order-confirmation template, drip enrolment) using the
// existing no-code builder — this layer never sends marketing itself.
//
// Tags emitted:
//   shopify-abandoned-cart   checkouts/create|update (has phone, no order)
//   shopify-order            orders/create
//   shopify-order-paid       orders/paid
//   woo-order                WooCommerce order created
//   woo-order-<status>       WooCommerce status changes (processing, completed…)
//
// Signature schemes (verified in the route over the RAW body):
//   Shopify: X-Shopify-Hmac-Sha256 = base64(HMAC-SHA256(rawBody, secret))
//   Woo:     X-WC-Webhook-Signature = base64(HMAC-SHA256(rawBody, secret))
// ============================================================================

import crypto from "node:crypto";
import { Prisma, prisma } from "@nexaflow/db";
import { isConversationChatbotPaused } from "./chatbotPause.service";
import { dispatchFlowTriggers, MAX_RUNS_PER_EVENT } from "./flow/flowTrigger.service";
import { decryptToken } from "../lib/tokenCrypto";
import { shopifyDomain, verifiedShopifyDomain } from "../lib/shopifyDomain";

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
    | "skipped_unhandled_topic"
    | "skipped_invalid_payload"
    | "skipped_duplicate"
    | "skipped_integration_inactive";
  tag?: string;
  contactId?: string;
  awb?: string;
  orderId?: string;
  shipmentStatus?: string;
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

function normalizeStorePhone(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[^\d+]/g, "").replace(/^\+/, "");
  if (!/^[1-9]\d{6,14}$/.test(digits)) return null;
  return `+${digits}`;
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

/**
 * Shared tail for every store event: contact upsert, tag apply, flow
 * trigger, lastSyncedAt stamp. Idempotent per tag — a repeated webhook
 * finds the tag already applied and skips the re-trigger.
 */
async function applyStoreEvent(
  input: StoreEventInput,
): Promise<IntegrationEventOutcome> {
  const phoneNumber = normalizeStorePhone(input.phone);
  if (!phoneNumber) {
    return { outcome: "skipped_no_phone" };
  }

  const contact = await upsertStoreContact(prisma, input, phoneNumber);

  const alreadyTagged = contact.tags.includes(input.tag);
  if (!alreadyTagged) {
    await prisma.contact.update({
      where: { id: contact.id, tenantId: input.tenantId },
      data: { tags: [...contact.tags, input.tag] },
    });
    // Only a NEW tag fires flows — Shopify re-sends checkouts/update on
    // every cart touch and we must not re-trigger the nudge each time.
    void dispatchFlowTriggers({
      tenantId: input.tenantId,
      trigger: "tag_added",
      contactId: contact.id,
      tag: input.tag,
      initialVars: { ...input.vars, integrationTag: input.tag },
    });
  }

  await prisma.integration.update({
    where: { id: input.integrationId, tenantId: input.tenantId },
    data: { lastSyncedAt: new Date(), error: null },
  });

  return { outcome: "processed", tag: input.tag, contactId: contact.id };
}

// ----------------------------------------------------------------------------
// Shopify
// ----------------------------------------------------------------------------

interface ShopifyPayload {
  id?: number | string;
  admin_graphql_api_id?: string;
  name?: string; // order name e.g. "#1001"
  abandoned_checkout_url?: string;
  total_price?: string;
  currency?: string;
  phone?: string | null;
  email?: string | null;
  customer?: {
    phone?: string | null;
    email?: string | null;
    first_name?: string | null;
    last_name?: string | null;
    default_address?: { phone?: string | null };
  };
  billing_address?: { phone?: string | null; name?: string | null };
  shipping_address?: { phone?: string | null };
}

function shopifyPhone(p: ShopifyPayload): string | null | undefined {
  return (
    p.phone ??
    p.customer?.phone ??
    p.customer?.default_address?.phone ??
    p.billing_address?.phone ??
    p.shipping_address?.phone
  );
}

function shopifyName(p: ShopifyPayload): string | null {
  const parts = [p.customer?.first_name, p.customer?.last_name]
    .filter(Boolean)
    .join(" ")
    .trim();
  return parts || p.billing_address?.name || null;
}

const SHOPIFY_TOPIC_TAGS: Record<string, string> = {
  "checkouts/create": "shopify-abandoned-cart",
  "checkouts/update": "shopify-abandoned-cart",
  "orders/create": "shopify-order",
  "orders/paid": "shopify-order-paid",
};

function shopifyOrderId(payload: ShopifyPayload): string | null {
  const gid = typeof payload.admin_graphql_api_id === "string"
    ? /^gid:\/\/shopify\/Order\/([1-9]\d{0,19})$/.exec(payload.admin_graphql_api_id)?.[1]
    : undefined;
  if (gid) return gid;
  const id = typeof payload.id === "number" && Number.isSafeInteger(payload.id)
    ? String(payload.id)
    : payload.id;
  return typeof id === "string" && /^[1-9]\d{0,19}$/.test(id) ? id : null;
}

async function scheduleStoreFlows(
  tx: Prisma.TransactionClient,
  input: StoreEventInput,
  contactId: string,
  tagged: boolean,
  trigger?: "shopify_order_created" | "shopify_order_paid" | "woo_order_created" | "woo_order_completed",
) {
  const select = { id: true };
  const scope = { tenantId: input.tenantId, isActive: true };
  const orderFlows = trigger ? await tx.chatbotFlow.findMany({
    where: { ...scope, trigger }, select, take: MAX_RUNS_PER_EVENT,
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

async function applyShopifyOrder(
  input: StoreEventInput,
  orderId: string,
  trigger: "shopify_order_created" | "shopify_order_paid",
  secretId?: string | null,
): Promise<IntegrationEventOutcome> {
  const phoneNumber = normalizeStorePhone(input.phone);
  if (!phoneNumber) return { outcome: "skipped_no_phone" };

  return prisma.$transaction(async (tx) => {
    const { count: active } = await tx.integration.updateMany({
      where: {
        id: input.integrationId,
        tenantId: input.tenantId,
        provider: "SHOPIFY",
        status: "CONNECTED",
        tenant: { status: "ACTIVE" },
        ...(secretId !== undefined ? { secretId } : {}),
      },
      data: { lastSyncedAt: new Date(), error: null },
    });
    if (!active) return { outcome: "skipped_integration_inactive" } as const;

    // A signed order ID and its lifecycle topic stay stable even when several
    // Shopify subscriptions send different delivery IDs for the same order.
    const { count: claimed } = await tx.integrationObjectLink.createMany({
      data: {
        tenantId: input.tenantId,
        integrationId: input.integrationId,
        objectType: trigger,
        localId: orderId,
        remoteId: orderId,
      },
      skipDuplicates: true,
    });
    if (!claimed) return { outcome: "skipped_duplicate" } as const;

    const contact = await upsertStoreContact(tx, input, phoneNumber);
    const { count: tagged } = await tx.contact.updateMany({
      where: { id: contact.id, tenantId: input.tenantId, NOT: { tags: { has: input.tag } } },
      data: { tags: { push: input.tag } },
    });
    await scheduleStoreFlows(tx, input, contact.id, tagged > 0, trigger);
    return { outcome: "processed", tag: input.tag, contactId: contact.id } as const;
  });
}

export async function handleShopifyEvent(args: {
  tenantId: string;
  integrationId: string;
  topic: string;
  payload: ShopifyPayload;
  secretId?: string | null;
}): Promise<IntegrationEventOutcome> {
  if (!Object.prototype.hasOwnProperty.call(SHOPIFY_TOPIC_TAGS, args.topic)) {
    return { outcome: "skipped_unhandled_topic" };
  }
  const tag = SHOPIFY_TOPIC_TAGS[args.topic];
  if (!args.payload || typeof args.payload !== "object" || Array.isArray(args.payload)) {
    return { outcome: "skipped_invalid_payload" };
  }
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
      total: args.payload.total_price ?? null,
      currency: args.payload.currency ?? null,
      checkoutUrl: args.payload.abandoned_checkout_url ?? null,
    },
  };
  if (args.topic === "orders/create" || args.topic === "orders/paid") {
    if (!normalizeStorePhone(input.phone)) return { outcome: "skipped_no_phone" };
    const orderId = shopifyOrderId(args.payload);
    if (!orderId) return { outcome: "skipped_invalid_payload" };
    input.vars.orderId = orderId;
    return applyShopifyOrder(
      input,
      orderId,
      args.topic === "orders/create" ? "shopify_order_created" : "shopify_order_paid",
      args.secretId,
    );
  }
  return applyStoreEvent(input);
}

// ----------------------------------------------------------------------------
// WooCommerce
// ----------------------------------------------------------------------------

/** Pure: which order trigger a Woo delivery fires, if any (ADR-085). */
export function wooOrderTrigger(topic: string, status: string): "woo_order_created" | "woo_order_completed" | undefined {
  if (topic === "order.created") return "woo_order_created";
  if (topic === "order.updated" && status === "completed") return "woo_order_completed";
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
  };
}

export async function handleWooEvent(args: {
  tenantId: string;
  integrationId: string;
  /** X-WC-Webhook-Topic, e.g. "order.created" / "order.updated". */
  topic: string;
  payload: WooPayload;
  secretId?: string | null;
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

  const input: StoreEventInput = {
    tenantId: args.tenantId,
    integrationId: args.integrationId,
    phone: args.payload.billing?.phone,
    name: name || null,
    email: args.payload.billing?.email ?? null,
    tag,
    source: "WOOCOMMERCE",
    vars: {
      wooTopic: args.topic,
      orderId: args.payload.id ?? null,
      orderNumber: args.payload.number ?? null,
      orderStatus: status || null,
      total: args.payload.total ?? null,
      currency: args.payload.currency ?? null,
    },
  };
  const phoneNumber = normalizeStorePhone(input.phone);
  if (!phoneNumber) return { outcome: "skipped_no_phone" };
  // Order triggers (ADR-085): a new order, and an order marked completed.
  // Each fires once per order, like Shopify's.
  const wooTrigger = wooOrderTrigger(args.topic, status);
  const wooOrderId = typeof args.payload.id === "number" || typeof args.payload.id === "string" ? String(args.payload.id) : "";
  const orderKey = /^[1-9]\d{0,19}$/.test(wooOrderId) ? wooOrderId : null;

  return prisma.$transaction(async (tx) => {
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

    const contact = await upsertStoreContact(tx, input, phoneNumber);
    const { count: tagged } = await tx.contact.updateMany({
      where: { id: contact.id, tenantId: input.tenantId, NOT: { tags: { has: input.tag } } },
      data: { tags: { push: input.tag } },
    });
    let orderTrigger: "woo_order_created" | "woo_order_completed" | undefined;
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
      await scheduleStoreFlows(tx, input, contact.id, tagged > 0, orderTrigger);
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
 * The provider webhook does not include a customer phone number, so this slice
 * deliberately does not guess a Contact or send a WhatsApp notification.
 * Order/contact correlation is a separate, explicit outbound-order sync step.
 */
export async function handleShiprocketTrackingEvent(args: {
  tenantId: string;
  integrationId: string;
  payload: ShiprocketTrackingPayload;
}): Promise<IntegrationEventOutcome> {
  const awb = cleanTrackingText(args.payload.awb);
  const orderId = cleanTrackingText(args.payload.order_id);
  const shipmentStatus = cleanTrackingText(
    args.payload.shipment_status ?? args.payload.current_status,
  );
  if (!awb || !orderId || !shipmentStatus) {
    return { outcome: "skipped_invalid_payload" };
  }

  const integration = await prisma.integration.findFirst({
    where: {
      id: args.integrationId,
      tenantId: args.tenantId,
      provider: "SHIPROCKET",
      status: "CONNECTED",
    },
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

  await prisma.integration.updateMany({
    where: {
      id: args.integrationId,
      tenantId: args.tenantId,
      provider: "SHIPROCKET",
      status: "CONNECTED",
    },
    data: {
      config: { ...currentConfig, lastTrackingEvent },
      lastSyncedAt: receivedAt,
      error: null,
    },
  });

  return {
    outcome: "processed_tracking",
    awb,
    orderId,
    shipmentStatus,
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
  provider: "SHOPIFY" | "WOOCOMMERCE" | "SHIPROCKET",
): Promise<ResolvedIntegration | null> {
  const integration = await prisma.integration.findFirst({
    where: {
      id: integrationId, provider, status: "CONNECTED",
      ...(provider === "SHOPIFY" ? { tenant: { status: "ACTIVE" } } : {}),
    },
    select: { id: true, tenantId: true, provider: true, secretId: true, authMethod: true, config: true },
  });
  if (!integration) return null;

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
    ...(provider === "SHOPIFY" || provider === "WOOCOMMERCE" ? { secretId: integration.secretId } : {}),
  };
}
