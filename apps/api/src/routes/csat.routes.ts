// ============================================================================
// CSAT capture — public survey submit. A customer follows a survey link
// (carrying the unguessable conversation id) and submits a 1–5 rating. One
// response per conversation (upsert). No auth: the conversation id is the
// capability. The CSAT *report* lives under /api/v1/reports/csat.
// ============================================================================

import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { submitCsat } from "../services/csat.service";

const router = Router();

const submitSchema = z.object({
  conversationId: z.string().min(1).max(64),
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(2000).optional(),
});

router.post("/submit", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { conversationId, rating, comment } = submitSchema.parse(req.body ?? {});
    await submitCsat(conversationId, rating, comment ?? null);
    res.json({ success: true, data: { recorded: true } });
  } catch (err) {
    next(err);
  }
});

export default router;
