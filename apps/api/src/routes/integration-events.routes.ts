// ============================================================================
// Public e-commerce webhook receivers (Phase 3).
//
//   POST /webhooks/integrations/shopify/:integrationId
//   POST /webhooks/integrations/woocommerce/:integrationId
//   POST /webhooks/integrations/shiprocket/:integrationId
//
// No Bearer auth — the per-integration HMAC signature over the raw body
// is the authentication surface (same posture as the Meta and payment
// webhooks). The integration id in the path is an unguessable cuid the
// tenant copies from the Integrations page into their store's webhook
// config.
//
// Responses are always 200 for verified deliveries (stores treat non-2xx
// as retry-forever); signature failures return 401 so the store surfaces
// the misconfiguration to the operator.
// ============================================================================

import { Router, Request, Response } from "express";
import {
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
      !signatureOk({
        rawBody: (req as RawBodyRequest).rawBody,
        header: req.headers["x-shopify-hmac-sha256"] as string | undefined,
        secret: integration.webhookSecret,
      })
    ) {
      res.status(401).json({ success: false, error: "Invalid signature." });
      return;
    }

    const topic = (req.headers["x-shopify-topic"] as string | undefined) ?? "";
    const result = await handleShopifyEvent({
      tenantId: integration.tenantId,
      integrationId: integration.id,
      topic,
      payload: req.body ?? {},
    });
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    // Store webhooks retry on 5xx; a handler bug shouldn't cause a
    // week-long retry storm. Log + acknowledge.
    console.error("[integration-events] shopify handler failed:", err);
    res.status(200).json({ success: true, data: { outcome: "handler_error" } });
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
        topic,
        payload: req.body ?? {},
      });
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      console.error("[integration-events] woocommerce handler failed:", err);
      res
        .status(200)
        .json({ success: true, data: { outcome: "handler_error" } });
    }
  },
);

router.post(
  "/shiprocket/:integrationId",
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
      });
      res.status(200).json({ success: true, data: result });
    } catch (err) {
      console.error("[integration-events] shiprocket handler failed:", err);
      res
        .status(200)
        .json({ success: true, data: { outcome: "handler_error" } });
    }
  },
);

export default router;
