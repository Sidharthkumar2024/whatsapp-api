// GET /api/v1/public/whatsapp-rates — the WhatsApp rate card behind the
// public cost calculator (ADR-089). No sign-in; cached for a minute.
import { Router, Request, Response, NextFunction } from "express";
import { getPublicRateCard } from "../services/publicRates.service";

const router = Router();

router.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.set("Cache-Control", "public, max-age=60");
    res.json({ success: true, data: await getPublicRateCard() });
  } catch (err) {
    next(err);
  }
});

export default router;
