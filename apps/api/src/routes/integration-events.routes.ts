// ============================================================================
// Public e-commerce webhook receivers (Phase 3).
//
//   POST /webhooks/integrations/shopify/:integrationId
//   POST /webhooks/integrations/woocommerce/:integrationId
//   POST /webhooks/integrations/tracking/:integrationId
//
// No Bearer auth — the per-integration HMAC signature over the raw body
// is the authentication surface (same posture as the Meta and payment
// webhooks). The integration id in the path is an unguessable cuid the
// tenant copies from the Integrations page into their store's webhook
// config.
//
// Verified Shopify deliveries acknowledge success or a deliberate skip.
// Transient Shopify processing failures return 503 for provider retry.
// ============================================================================

import { Router, Request, Response } from "express";
import { shopifyDomain } from "../lib/shopifyDomain";
import { handleIncomingDelivery } from "../services/incomingWebhook.service";
import { handlePaymentLinkWebhook } from "../services/paymentLinkWebhook.service";
import { sendTemplateToPhone } from "../services/templateSend.service";
import { ApiError } from "@nexaflow/shared";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import { completeWooConnection } from "../services/integrationOAuth.service";
import { verifyCalendlySignature, wooKeysSchema } from "../services/oneClickConnect.service";
import {
  handleCalendlyEvent,
  handleShiprocketTrackingEvent,
  handleShopifyEvent,
  handleWooEvent,
  resolveIntegrationForEvent,
  verifyBase64Hmac,
  verifyWebhookToken,
} from "../services/integrationEvents.service";

const router = Router();

type RawBodyRequest = Request & { rawBody?: Buffer };

function signatureOk(args: {
  rawBody: Buffer | undefined;
  header: string | undefined;
  secret: string | null;
}): boolean {
  if (args.secret) {
    return verifyBase64Hmac({
      rawBody: args.rawBody,
      signatureHeader: args.header,
      secret: args.secret,
    });
  }
  // No secret configured on the integration: accept only outside
  // production so local/dev testing works without vault setup.
  return process.env.NODE_ENV !== "production";
}

// WooCommerce sends the approved store's keys here (ADR-132). The one-time
// user_id we made is the proof; it works once and for ten minutes.
router.post("/oauth/woocommerce", async (req: Request, res: Response) => {
  const keys = wooKeysSchema.safeParse(req.body);
  if (!keys.success) {
    res.status(400).json({ success: false, error: "The store sent incomplete details." });
    return;
  }
  try {
    const integration = await completeWooConnection({ state: keys.data.user_id, consumerKey: keys.data.consumer_key, consumerSecret: keys.data.consumer_secret });
    await logAudit({
      tenantId: integration.tenantId, userId: integration.createdByUserId!, action: "CREATE", resource: "IntegrationOAuthConnection",
      resourceId: integration.id, newValues: { provider: "WOOCOMMERCE", authMethod: "OAUTH" }, ...extractRequestMeta(req),
    });
    res.status(200).json({ success: true });
  } catch (error) {
    const status = error instanceof ApiError ? error.statusCode : 503;
    console.error("[integration-events] WooCommerce connection failed", error instanceof Error ? error.message : "UnknownError");
    res.status(status).json({ success: false, error: error instanceof ApiError ? error.message : "Unable to connect the store." });
  }
});

router.post("/calendly/:integrationId", async (req: Request, res: Response) => {
  try {
    const integration = await resolveIntegrationForEvent(req.params.integrationId, "CALENDLY");
    // 410 makes Calendly remove a subscription that nobody owns any more.
    if (!integration) return void res.status(410).json({ success: false, error: "Unknown integration." });
    if (!verifyCalendlySignature((req as RawBodyRequest).rawBody, req.get("calendly-webhook-signature"), integration.webhookSecret ?? "")) {
      return void res.status(401).json({ success: false, error: "Invalid signature." });
    }
    res.status(200).json({ success: true, data: await handleCalendlyEvent({ tenantId: integration.tenantId, integrationId: integration.id, body: req.body }) });
  } catch (err) {
    console.error("[integration-events] Calendly handler failed", err instanceof Error ? err.name : "UnknownError");
    res.status(503).json({ success: false, error: "Unable to process Calendly delivery." });
  }
});

router.post("/shopify/:integrationId", async (req: Request, res: Response) => {
  try {
    const integration = await resolveIntegrationForEvent(
      req.params.integrationId,
      "SHOPIFY",
    );
    if (!integration) {
      res.status(404).json({ success: false, error: "Unknown integration." });
      return;
    }
    if (
      !integration.webhookSecret ||
      !verifyBase64Hmac({
        rawBody: (req as RawBodyRequest).rawBody,
        signatureHeader: req.get("x-shopify-hmac-sha256"),
        secret: integration.webhookSecret,
      }) ||
      (integration.shopDomain && shopifyDomain(req.get("x-shopify-shop-domain")) !== integration.shopDomain)
    ) {
      res.status(401).json({ success: false, error: "Invalid signature." });
      return;
    }

    const topic = (req.headers["x-shopify-topic"] as string | undefined) ?? "";
    const result = await handleShopifyEvent({
      tenantId: integration.tenantId,
      integrationId: integration.id,
      secretId: integration.secretId,
      topic,
      payload: req.body ?? {},
    });
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    console.error("[integration-events] Shopify handler failed", err instanceof Error ? err.name : "UnknownError");
    res.status(503).json({ success: false, error: "Unable to process Shopify delivery." });
  }
});

router.post(
  "/woocommerce/:integrationId",
  async (req: Request, res: Response) => {
    try {
      const integration = await resolveIntegrationForEvent(
        req.params.integrationId,
        "WOOCOMMERCE",
      );
      if (!integration) {
        res.status(404).json({ success: false, error: "Unknown integration." });
        return;
      }
      if (
        !signatureOk({
          rawBody: (req as RawBodyRequest).rawBody,
          header: req.headers["x-wc-webhook-signature"] as string | undefined,
          secret: integration.webhookSecret,
        })
      ) {
        res.status(401).json({ success: false, error: "Invalid signature." });
        return;
      }

      const topic =
        (req.headers["x-wc-webhook-topic"] as string | undefined) ?? "";
      const result = await handleWooEvent({
        tenantId: integration.tenantId,
        integrationId: integration.id,
        secretId: integration.secretId,
        topic,
        payload: req.body ?? {},
        verified: Boolean(integration.webhookSecret),
      });
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      console.error("[integration-events] WooCommerce handler failed", err instanceof Error ? err.name : "UnknownError");
      res.status(503).json({ success: false, error: "Unable to process WooCommerce delivery." });
    }
  },
);

router.post(
  // Shiprocket's setup rejects provider keywords in callback URLs.
  ["/tracking/:integrationId", "/shiprocket/:integrationId"],
  async (req: Request, res: Response) => {
    try {
      const integration = await resolveIntegrationForEvent(
        req.params.integrationId,
        "SHIPROCKET",
      );
      if (!integration) {
        res.status(404).json({ success: false, error: "Unknown integration." });
        return;
      }

      const tokenHeader = req.headers["x-api-key"] as string | undefined;
      const tokenAccepted = integration.webhookSecret
        ? verifyWebhookToken({
            tokenHeader,
            secret: integration.webhookSecret,
          })
        : process.env.NODE_ENV !== "production";
      if (!tokenAccepted) {
        res.status(401).json({ success: false, error: "Invalid security token." });
        return;
      }

      const result = await handleShiprocketTrackingEvent({
        tenantId: integration.tenantId,
        integrationId: integration.id,
        payload: req.body ?? {},
        verified: Boolean(integration.webhookSecret),
        secretId: integration.secretId,
      });
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      console.error("[integration-events] shiprocket handler failed:", err);
      res
        .status(503)
        .json({ success: false, error: "Unable to process shipment delivery. Retry shortly." });
    }
  },
);

// Incoming webhook → WhatsApp template (ADR-082). The token is the
// authentication; it must come in a header, never the URL (logs keep URLs).
router.post("/incoming/:integrationId", async (req: Request, res: Response) => {
  try {
    if (typeof req.query.token === "string") {
      res.status(400).json({ success: false, error: { code: "TOKEN_IN_URL", message: "Send the token in the X-Webhook-Token header, not the URL." } });
      return;
    }
    const auth = req.get("authorization");
    const token = req.get("x-webhook-token") ?? (auth?.startsWith("Bearer ") ? auth.slice(7) : null);
    const result = await handleIncomingDelivery({
      integrationId: req.params.integrationId,
      token,
      idempotencyKey: req.get("idempotency-key") ?? null,
      payload: req.body ?? {},
      send: (input) => sendTemplateToPhone({ ...input, contactSource: "INCOMING_WEBHOOK" }),
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    console.error("[integration-events] incoming webhook failed", err instanceof Error ? err.message : err);
    res.status(503).json({ success: false, error: { code: "UNAVAILABLE", message: "Try again shortly." } });
  }
});

// The business's own Razorpay webhook for payment links (ADR-083). The
// signature over the raw body is the authentication.
router.post("/razorpay/:integrationId", async (req: Request, res: Response) => {
  try {
    const result = await handlePaymentLinkWebhook({
      integrationId: req.params.integrationId,
      rawBody: (req as RawBodyRequest).rawBody,
      signature: req.get("x-razorpay-signature") ?? undefined,
      eventId: req.get("x-razorpay-event-id") ?? undefined,
      payload: req.body ?? {},
    });
    res.status(result.status).json(result.body);
  } catch (err) {
    console.error("[integration-events] razorpay payment-link webhook failed", err instanceof Error ? err.message : err);
    res.status(500).json({ success: false, error: "Processing failed; Razorpay will retry." });
  }
});

export default router;
