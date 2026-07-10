import { Router, Request, Response } from "express";
import {
  parseFacebookWebhook,
  processFacebookEvents,
} from "../services/facebook.service";

// Facebook Messenger webhook (T-042). Public — Meta calls it. Inbound Page
// DMs are mirrored into the unified inbox (channel FACEBOOK) via
// facebook.service. No auth; verification is the hub.challenge handshake.

const router = Router();

router.get("/webhook", async (req: Request, res: Response) => {
  const { getMetaWebhookVerifyToken } = await import(
    "../services/platformSettings.service"
  );
  const verifyToken =
    process.env.FB_VERIFY_TOKEN || (await getMetaWebhookVerifyToken());
  if (
    req.query["hub.mode"] === "subscribe" &&
    req.query["hub.verify_token"] === verifyToken
  ) {
    res.status(200).send(String(req.query["hub.challenge"] ?? ""));
    return;
  }
  res.sendStatus(403);
});

router.post("/webhook", async (req: Request, res: Response) => {
  // Ack immediately (Meta retries on non-200); process best-effort after.
  res.sendStatus(200);
  try {
    const events = parseFacebookWebhook(req.body);
    if (events.length > 0) await processFacebookEvents(events);
  } catch {
    // Meta already got its 200.
  }
});

export default router;
