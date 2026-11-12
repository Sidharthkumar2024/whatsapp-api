// GET /api/v1/public/portal-status?host=<custom domain>
// Lets the sign-in and sign-up pages on a partner's custom domain show the
// partner's brand, and the "service paused" page when the domain is asleep.
// Only public brand fields are returned. Rate limited where mounted.
import { Router, Request, Response, NextFunction } from "express";
import { portalStatusForHost } from "../services/partnerDomainSleep.service";

const router = Router();

router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const host = typeof req.query.host === "string" ? req.query.host : req.get("x-forwarded-host") ?? req.get("host");
    res.set("Cache-Control", "public, max-age=60");
    res.json({ success: true, data: await portalStatusForHost(host) });
  } catch (err) {
    next(err);
  }
});

export default router;
