import { Router, Request, Response } from "express";
import {
  parseFacebookWebhook,
  processFacebookEvents,
} from "../services/facebook.service";
import { handleCommentEvents, parseFacebookComments } from "../services/commentAutomation.service";
import { verifyMetaSignature } from "../services/whatsappWebhook.service";
import { getMetaAppCredentials } from "../services/platformSettings.service";

// Facebook Messenger webhook (T-042). Public — Meta calls it. Inbound Page
// DMs are mirrored into the unified inbox (channel FACEBOOK) via
// facebook.service; Page comments go to Comment to DM (ADR-095). No user
// auth: POSTs must carry Meta's X-Hub-Signature-256.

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

/** ADR-095: reject anything Meta didn't sign (same rule as the WhatsApp webhook). */
async function signedByMeta(req: Request): Promise<boolean> {
  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  const signature = req.headers["x-hub-signature-256"] as string | undefined;
  const secret = (await getMetaAppCredentials()).appSecret ?? undefined;
  return verifyMetaSignature(rawBody, signature, { secret });
}

router.post("/webhook", async (req: Request, res: Response) => {
  if (!(await signedByMeta(req))) {
    res.sendStatus(403);
    return;
  }
  // Ack immediately (Meta retries on non-200); process best-effort after.
  res.sendStatus(200);
  try {
    const events = parseFacebookWebhook(req.body);
    if (events.length > 0) await processFacebookEvents(events);
    // ADR-095: Page comments (feed) → Comment to DM.
    const comments = parseFacebookComments(req.body);
    if (comments.length > 0) await handleCommentEvents(comments);
  } catch {
    // Meta already got its 200.
  }
});

export default router;
