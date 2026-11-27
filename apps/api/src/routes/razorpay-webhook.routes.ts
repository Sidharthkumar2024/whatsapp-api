// ============================================================================
// POST /api/v1/webhooks/razorpay (Claude FINAL §4, slice 3)
//
// Public — no Bearer token. The HMAC signature in
// X-Razorpay-Signature is the authentication surface, verified
// against the raw request body (captured by express.json's verify
// hook in index.ts).
//
// Only verified deliveries can reach payment processing or its audit log.
// ============================================================================

import { Router, Request, Response } from "express";
import { verifyRazorpayWebhookSignature } from "../lib/razorpay";
import {
  handleRazorpayEvent,
  type RazorpayEvent,
} from "../services/razorpayWebhook.service";
import { prisma } from "@nexaflow/db";
import { handlePaidCustomerPlanLink } from "../services/customerPlanCheckout.service";

const router = Router();

/**
 * Raw body is required for HMAC. express.json's `verify` hook in
 * index.ts already stashes it on req.rawBody (used by the WhatsApp
 * webhook too).
 */
type RawBodyRequest = Request & { rawBody?: Buffer };

router.post("/", async (req: Request, res: Response) => {
  const raw = (req as RawBodyRequest).rawBody;
  const rawBody = raw?.toString("utf-8");

  if (rawBody === undefined || !verifyRazorpayWebhookSignature({
    rawBody,
    signatureHeader: req.get("x-razorpay-signature"),
  })) {
    res.status(401).json({ success: false, error: "Invalid signature." });
    return;
  }

  let payload: RazorpayEvent;
  try {
    payload = JSON.parse(rawBody) as RazorpayEvent;
  } catch {
    // Malformed JSON — log and acknowledge so Razorpay stops retrying.
    await prisma.paymentWebhookLog.create({
      data: {
        gateway: "RAZORPAY",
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

  if (payload.event === "payment_link.paid") {
    const link = payload.payload?.payment_link?.entity;
    if (typeof link?.reference_id === "string" && typeof link.id === "string") {
      try {
        if (await handlePaidCustomerPlanLink(link.reference_id, link.id)) {
          res.json({ success: true, data: { outcome: "plan_checkout_verified" } });
          return;
        }
      } catch (error) {
        console.warn("[customer-plan-checkout] webhook verification failed", error instanceof Error ? error.name : "UnknownError");
        res.status(503).json({ success: false });
        return;
      }
    }
  }

  try {
    const result = await handleRazorpayEvent({
      rawBody,
      payload,
    });
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    console.warn("[razorpay-webhook] processing failed", error instanceof Error ? error.name : "UnknownError");
    res.status(503).json({ success: false, error: "Payment webhook processing failed. Try again." });
  }
});

export default router;
