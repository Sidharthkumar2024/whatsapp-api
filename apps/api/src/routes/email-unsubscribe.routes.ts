import { Router, urlencoded } from "express";
import { escapeEmailHtml } from "@nexaflow/shared";
import { readEmailUnsubscribe, unsubscribeEmail } from "../services/emailUnsubscribe.service";

export const publicEmailUnsubscribeRouter = Router();
publicEmailUnsubscribeRouter.use(urlencoded({ extended: false, limit: "8kb" }));
publicEmailUnsubscribeRouter.use((_req, res, next) => {
  res.set({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" });
  next();
});
const page = (heading: string, body: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Email preferences</title><body style="font:16px system-ui;background:#f8fafc;color:#111827;margin:0;padding:24px"><main style="max-width:520px;margin:10vh auto;padding:28px;background:white;border:1px solid #d1d5db;border-radius:16px"><h1>${heading}</h1>${body}</main></body></html>`;
publicEmailUnsubscribeRouter.get("/", async (req, res) => {
  const token = typeof req.query.token === "string" ? req.query.token : "";
  try {
    const contact = await readEmailUnsubscribe(token);
    res.type("html").send(contact.emailOptedOut ? page("Already unsubscribed", "<p>You will not receive further marketing emails for this address.</p>") : page("Unsubscribe from marketing emails", `<p>Confirm to stop marketing emails for this address. Your other messaging preferences stay the same.</p><form method="post"><input type="hidden" name="token" value="${escapeEmailHtml(token)}"><button style="padding:12px 18px;background:#111827;color:white;border:0;border-radius:8px" type="submit">Unsubscribe from email</button></form>`));
  } catch { res.status(400).type("html").send(page("Link unavailable", "<p>This unsubscribe link is invalid, expired or no longer matches the email address.</p>")); }
});
publicEmailUnsubscribeRouter.post("/", async (req, res) => {
  const token = typeof req.body?.token === "string" ? req.body.token : typeof req.query.token === "string" ? req.query.token : "";
  try { await unsubscribeEmail(token); res.type("html").send(page("Unsubscribed", "<p>You will not receive further marketing emails for this address.</p>")); }
  catch { res.status(400).type("html").send(page("Link unavailable", "<p>This unsubscribe link is invalid, expired or no longer matches the email address.</p>")); }
});
