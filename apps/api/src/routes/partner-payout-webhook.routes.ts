import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  applyPartnerPayoutCallback,
  verifyPartnerPayoutSignature,
} from "../services/partnerSettlement.service";

const router = Router();
type RawRequest = Request & { rawBody?: Buffer };

const callbackSchema = z.object({
  settlementId: z.string().cuid(),
  payoutRef: z.string().trim().min(1).max(200),
  status: z.enum(["PAID", "FAILED"]),
  paidAmount: z.number().int().nonnegative().optional(),
  error: z.string().trim().max(500).optional(),
});

router.post("/", async (req: RawRequest, res: Response) => {
  const rawBody = req.rawBody?.toString("utf8") ?? JSON.stringify(req.body ?? {});
  const valid = verifyPartnerPayoutSignature({
    timestamp: req.header("x-nexaflow-timestamp") ?? undefined,
    signature: req.header("x-nexaflow-signature") ?? undefined,
    rawBody,
  });
  if (!valid) {
    res.status(401).json({ success: false, error: "Invalid payout callback signature." });
    return;
  }
  try {
    const result = await applyPartnerPayoutCallback(callbackSchema.parse(req.body));
    res.json({ success: true, data: result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Payout callback failed.";
    res.status(400).json({ success: false, error: message });
  }
});

export default router;
