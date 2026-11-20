// ============================================================================
// POST /api/v1/webhooks/stripe (Claude FINAL §4, slice 13)
//
// Only deliveries with a valid HMAC can reach payment processing or its
// audit log.
// ============================================================================

import { Router, Request, Response } from "express";
import { verifyStripeWebhookSignature } from "../lib/stripe";
import {
  handleStripeEvent,
  type StripeEvent,
} from "../services/stripeWebhook.service";
import { prisma } from "@nexaflow/db";

const router = Router();

type RawBodyRequest = Request & { rawBody?: Buffer };

router.post("/", async (req: Request, res: Response) => {
  const raw = (req as RawBodyRequest).rawBody;
  const rawBody = raw?.toString("utf-8");

  if (rawBody === undefined || !verifyStripeWebhookSignature({
    rawBody,
    signatureHeader: req.get("stripe-signature"),
  })) {
    res.status(401).json({ success: false, error: "Invalid signature." });
    return;
  }

  let payload: StripeEvent;
  try {
    payload = JSON.parse(rawBody) as StripeEvent;
  } catch {
    await prisma.paymentWebhookLog.create({
      data: {
        gateway: "STRIPE",
        eventId: `malformed_${Date.now()}`,
        eventType: "malformed",
        signatureStatus: "VALID",
        rawPayload: rawBody.slice(0, 4000),
        processingError: "Body is not valid JSON",
      },
    });
    res.status(200).json({ success: true, data: { outcome: "malformed_json" } });
    return;
  }

  try {
    const result = await handleStripeEvent({
      rawBody,
      payload,
    });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.warn("[stripe-webhook] processing failed", error instanceof Error ? error.name : "UnknownError");
    res.status(503).json({ success: false, error: "Payment webhook processing failed. Try again." });
  }
});

export default router;
