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
import { prisma } from "@nexaflow/db";
import { dispatchFlowTriggers } from "./flow/flowTrigger.service";
import { decryptToken } from "../lib/tokenCrypto";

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
    | "skipped_no_phone"
    | "skipped_unhandled_topic"
    | "skipped_integration_inactive";
  tag?: string;
  contactId?: string;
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
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, "").replace(/^\+/, "");
  if (!/^[1-9]\d{6,14}$/.test(digits)) return null;
  return `+${digits}`;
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

  const contact = await prisma.contact.upsert({
    where: {
      tenantId_phoneNumber: { tenantId: input.tenantId, phoneNumber },
    },
    update: {
      lastInteractionAt: new Date(),
      ...(input.email ? { email: input.email } : {}),
    },
    create: {
      tenantId: input.tenantId,
      phoneNumber,
      name: input.name?.trim() || phoneNumber,
      email: input.email ?? null,
      tags: [],
      source: input.source,
      lastInteractionAt: new Date(),
    },
  });

  const alreadyTagged = contact.tags.includes(input.tag);
  if (!alreadyTagged) {
    await prisma.contact.update({
      where: { id: contact.id },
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
    where: { id: input.integrationId },
    data: { lastSyncedAt: new Date(), error: null },
  });

  return { outcome: "processed", tag: input.tag, contactId: contact.id };
}

// ----------------------------------------------------------------------------
// Shopify
// ----------------------------------------------------------------------------

interface ShopifyPayload {
  id?: number | string;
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

export async function handleShopifyEvent(args: {
  tenantId: string;
  integrationId: string;
  topic: string;
  payload: ShopifyPayload;
}): Promise<IntegrationEventOutcome> {
  const tag = SHOPIFY_TOPIC_TAGS[args.topic];
  if (!tag) return { outcome: "skipped_unhandled_topic" };

  return applyStoreEvent({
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
  });
}

// ----------------------------------------------------------------------------
// WooCommerce
// ----------------------------------------------------------------------------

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
}): Promise<IntegrationEventOutcome> {
  if (!args.topic.startsWith("order.")) {
    return { outcome: "skipped_unhandled_topic" };
  }
  const status = (args.payload.status ?? "").toLowerCase();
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

  return applyStoreEvent({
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
  });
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
}

export async function resolveIntegrationForEvent(
  integrationId: string,
  provider: "SHOPIFY" | "WOOCOMMERCE",
): Promise<ResolvedIntegration | null> {
  const integration = await prisma.integration.findFirst({
    where: { id: integrationId, provider, status: "CONNECTED" },
    select: { id: true, tenantId: true, provider: true, secretId: true },
  });
  if (!integration) return null;

  let webhookSecret: string | null = null;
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
  return {
    id: integration.id,
    tenantId: integration.tenantId,
    provider: integration.provider,
    webhookSecret,
  };
}
