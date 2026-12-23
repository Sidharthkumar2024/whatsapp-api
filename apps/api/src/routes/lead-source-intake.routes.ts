// Public lead intake (ADR-107): GET or POST /webhooks/leads/:token.
// The unguessable token in the URL is the credential; portals cannot send
// headers. Unknown and switched-off URLs get the same answer.
import { raw, Router, type Request, type Response } from "express";
import { findLeadSourceByToken, processLead, storeLead } from "../services/leadSource.service";
import { parseLeadXml } from "../services/leadSourceParse";

const router = Router();
const LIMIT = 256 * 1024;

async function payloadOf(req: Request): Promise<unknown> {
  if (req.method === "GET") return req.query;
  let body: unknown = req.body;
  if (Buffer.isBuffer(body)) {
    const type = req.get("content-type") ?? "";
    if (/^multipart\/form-data/i.test(type)) {
      const form = await new globalThis.Response(new Uint8Array(body), { headers: { "Content-Type": type } }).formData();
      body = Object.fromEntries([...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    } else {
      const text = body.toString("utf8").trim();
      if (text.startsWith("<")) body = parseLeadXml(text);
      else { try { body = JSON.parse(text); } catch { body = Object.fromEntries(new URLSearchParams(text)); } }
    }
  }
  const empty = !body || typeof body !== "object" || Object.keys(body).length === 0;
  return empty ? req.query : body;
}

async function receive(req: Request, res: Response) {
  try {
    const source = await findLeadSourceByToken(req.params.token);
    if (!source) { res.status(404).json({ success: false, error: "This lead URL is not active." }); return; }
    if (Number(req.get("content-length") ?? 0) > LIMIT) { res.status(413).json({ success: false, error: "The lead is too large." }); return; }
    let payload: unknown;
    try { payload = await payloadOf(req); } catch { res.status(400).json({ success: false, error: "The lead could not be read." }); return; }
    // Opening the URL in a browser is a quick check that it works.
    if (Object.keys(payload as object).length === 0) { res.status(200).json({ success: true, status: "ready" }); return; }
    const saved = await storeLead(source, payload);
    res.status(200).json({ success: true, status: saved.status.toLowerCase() });
    if (saved.status === "RECEIVED" && saved.eventId) {
      void processLead(saved.eventId).catch((error) => console.error("[lead-source] processing failed", error instanceof Error ? error.name : "error"));
    }
  } catch (error) {
    console.error("[lead-source] intake failed", error instanceof Error ? error.name : "error");
    if (!res.headersSent) res.status(503).json({ success: false, error: "Try again shortly." });
  }
}

router.get("/:token", receive);
router.post("/:token", raw({ type: (req) => !/json|x-www-form-urlencoded/i.test(req.headers["content-type"] ?? ""), limit: LIMIT }), receive);

export default router;
