// =====================================================================
// The business's own Razorpay webhook for payment links (ADR-083).
//
// Setup: NexaFlow makes a random webhook secret (stored encrypted, shown
// once) and a URL. The business adds both in its Razorpay dashboard with the
// events payment_link.paid, payment_link.cancelled and payment_link.expired.
//
// Delivery:
//   1. verify X-Razorpay-Signature = hex HMAC-SHA256(raw body, secret),
//      constant time;
//   2. ignore a repeated X-Razorpay-Event-Id (48 h);
//   3. find the order in this business by the link id, then call
//      syncPaymentLink, which re-reads the link from Razorpay with the
//      business's key — the webhook body is only a hint;
//   4. on a processing error answer 500 (and forget the event id) so
//      Razorpay retries.
// =====================================================================
import crypto from "node:crypto";
import { prisma, IntegrationProvider, IntegrationStatus, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import { getRedis } from "../lib/redis";
import { getOrder } from "./order.service";
import { syncPaymentLink } from "./paymentInChat.service";

export const PAYMENT_LINK_EVENTS = ["payment_link.paid", "payment_link.cancelled", "payment_link.expired"] as const;
const DEDUPE_SECONDS = 48 * 60 * 60;

interface WebhookConfig {
  secretEnc: string;
  secretHint: string;
}

/** Pure: Razorpay's signature check (hex HMAC-SHA256 over the raw body). */
export function verifyRazorpaySignature(rawBody: Buffer | undefined, signature: string | undefined, secret: string): boolean {
  if (!rawBody || !signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest();
  const given = Buffer.from(signature, "hex");
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

function newSecret(): string {
  return crypto.randomBytes(24).toString("base64url");
}

async function findWebhook(tenantId: string) {
  return prisma.integration.findFirst({ where: { tenantId, provider: IntegrationProvider.RAZORPAY } });
}

function view(row: { id: string; status: string; lastSyncedAt: Date | null; error: string | null; config: Prisma.JsonValue } | null, apiBase: string) {
  if (!row) return { connected: false as const, events: PAYMENT_LINK_EVENTS };
  const c = row.config as unknown as WebhookConfig;
  return {
    connected: true as const, id: row.id, status: row.status, url: `${apiBase}/webhooks/integrations/razorpay/${row.id}`,
    secretHint: c.secretHint, lastEventAt: row.lastSyncedAt, lastError: row.error, events: PAYMENT_LINK_EVENTS,
  };
}

export async function getPaymentLinkWebhook(tenantId: string, apiBase: string) {
  const [row, key] = await Promise.all([
    findWebhook(tenantId),
    prisma.secretVaultEntry.findFirst({ where: { tenantId, scope: "CUSTOMER", provider: "RAZORPAY", status: "ACTIVE" }, select: { id: true } }),
  ]);
  return { ...view(row, apiBase), razorpayKeyConnected: !!key };
}

/** Create the webhook (or a new secret for it). The secret is returned once. */
export async function setupPaymentLinkWebhook(tenantId: string, userId: string, apiBase: string) {
  const secret = newSecret();
  const config: WebhookConfig = { secretEnc: encryptToken(secret), secretHint: secret.slice(-4) };
  const existing = await findWebhook(tenantId);
  const row = existing
    ? await prisma.integration.update({ where: { id: existing.id }, data: { config: config as unknown as Prisma.InputJsonValue, status: IntegrationStatus.CONNECTED, error: null } })
    : await prisma.integration.create({
        data: {
          tenantId, provider: IntegrationProvider.RAZORPAY, label: "Razorpay payment links", config: config as unknown as Prisma.InputJsonValue,
          authMethod: "WEBHOOK_SECRET", syncMode: "INBOUND", createdByUserId: userId,
        },
      });
  return { webhook: view(row, apiBase), secret };
}

export async function removePaymentLinkWebhook(tenantId: string) {
  const row = await findWebhook(tenantId);
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "No Razorpay webhook is set up.");
  await prisma.integration.deleteMany({ where: { id: row.id, tenantId } });
}

export interface WebhookResult {
  status: number;
  body: Record<string, unknown>;
}

async function note(integrationId: string, error: string | null) {
  await prisma.integration.update({ where: { id: integrationId }, data: { lastSyncedAt: new Date(), error: error?.slice(0, 300) ?? null } }).catch(() => undefined);
}

export async function handlePaymentLinkWebhook(args: {
  integrationId: string;
  rawBody: Buffer | undefined;
  signature: string | undefined;
  eventId: string | undefined;
  payload: unknown;
}): Promise<WebhookResult> {
  const row = await prisma.integration.findFirst({
    where: { id: args.integrationId, provider: IntegrationProvider.RAZORPAY },
    select: { id: true, tenantId: true, status: true, config: true, tenant: { select: { status: true } } },
  });
  const config = row?.config as unknown as WebhookConfig | undefined;
  let secret: string | null = null;
  try {
    secret = config?.secretEnc ? decryptToken(config.secretEnc) : null;
  } catch {
    secret = null;
  }
  // Same answer for an unknown webhook and a bad signature.
  if (!row || !secret || !verifyRazorpaySignature(args.rawBody, args.signature, secret)) {
    return { status: 401, body: { success: false, error: "Invalid signature." } };
  }
  if (row.status !== IntegrationStatus.CONNECTED || row.tenant.status !== "ACTIVE") {
    return { status: 200, body: { success: true, data: { outcome: "ignored_disabled" } } };
  }

  const p = (args.payload ?? {}) as { event?: unknown; payload?: { payment_link?: { entity?: { id?: unknown } } } };
  const event = typeof p.event === "string" ? p.event : "";
  if (!(PAYMENT_LINK_EVENTS as readonly string[]).includes(event)) {
    return { status: 200, body: { success: true, data: { outcome: "ignored_event", event } } };
  }
  const linkId = p.payload?.payment_link?.entity?.id;
  if (typeof linkId !== "string" || !/^plink_[A-Za-z0-9]{6,40}$/.test(linkId)) {
    await note(row.id, `Event ${event} had no payment link id.`);
    return { status: 200, body: { success: true, data: { outcome: "ignored_no_link" } } };
  }

  let dedupeKey: string | null = null;
  if (args.eventId && args.eventId.length <= 100) {
    dedupeKey = `razorpay-plink:${row.id}:${args.eventId}`;
    const first = await (await getRedis()).set(dedupeKey, "1", { NX: true, EX: DEDUPE_SECONDS });
    if (!first) return { status: 200, body: { success: true, data: { outcome: "duplicate" } } };
  }

  try {
    const order = await prisma.order.findFirst({ where: { tenantId: row.tenantId, paymentRef: linkId }, select: { id: true, contactId: true } });
    if (!order?.contactId) {
      await note(row.id, `No order in NexaFlow for ${linkId}.`);
      return { status: 200, body: { success: true, data: { outcome: "unknown_link" } } };
    }
    const result = await syncPaymentLink({
      tenantId: row.tenantId,
      order: await getOrder(row.tenantId, order.id),
      contactId: order.contactId,
      source: "razorpay_webhook",
    });
    await note(row.id, null);
    return { status: 200, body: { success: true, data: { outcome: "synced", ...result } } };
  } catch (err) {
    if (dedupeKey) await (await getRedis()).del(dedupeKey).catch(() => undefined);
    const message = err instanceof Error ? err.message : "Processing failed.";
    await note(row.id, message);
    // Problems a retry can't fix (no Razorpay key, link not matching the
    // order) are acknowledged and shown on the page; anything else (Razorpay
    // or database hiccup) is retried by Razorpay.
    if (err instanceof ApiError && err.statusCode < 500) return { status: 200, body: { success: true, data: { outcome: "not_synced" } } };
    return { status: 500, body: { success: false, error: "Processing failed; Razorpay will retry." } };
  }
}
