import { Router, type Response, type NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { acceptWhatsAppCall, currentCallActor, claimWhatsAppCall, endWhatsAppCall, heartbeatWhatsAppCall, listWhatsAppCalls, preAcceptWhatsAppCall, readWhatsAppCall, whatsAppCallingEnabled } from "../services/whatsappCalling.service";
import { numberCallingSettings } from "../services/numberManagement.service";

const router = Router();
router.use(requireAuth, requireTenantScope);
router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
const wrap = (fn: (req: RequestWithAuth, res: Response) => Promise<unknown>) => (req: RequestWithAuth, res: Response, next: NextFunction) => { void fn(req, res).catch(next); };
const tokenBody = z.object({ claimToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }).strict();
function iceServers(): Array<{ urls: string | string[]; username?: string; credential?: string }> {
  // No implicit third-party STUN/TURN. Configure and validate your own transport before activation.
  const schema = z.array(z.object({ urls: z.union([z.string(), z.array(z.string()).min(1).max(5)]), username: z.string().max(256).optional(), credential: z.string().max(512).optional() })).max(5);
  try { const result = schema.parse(JSON.parse(process.env.WHATSAPP_CALL_ICE_SERVERS_JSON || "[]"));
    return result.filter(s => (Array.isArray(s.urls) ? s.urls : [s.urls]).every(url => /^(stun|stuns|turn|turns):[^\s]+$/.test(url)));
  } catch { return []; }
}
router.get("/discovery", wrap(async (req, res) => {
  let allowed = false;
  try { if (whatsAppCallingEnabled()) { await currentCallActor(req); allowed = true; } } catch { /* no ring surface for support/custom-role denial */ }
  return res.json({ success: true, data: { enabled: allowed, ...(allowed ? { iceServers: iceServers() } : {}) } });
}));
router.use((_req, _res, next) => {
  if (!whatsAppCallingEnabled()) return next(new ApiError(ErrorCodes.NOT_FOUND, 404, "WhatsApp Calling is not enabled."));
  return next();
});
router.use((req: RequestWithAuth, _res, next) => { if (req.actorUserId || req.impersonating) return next(new ApiError(ErrorCodes.FORBIDDEN, 403, "Support sessions cannot access WhatsApp calls.")); return next(); });
router.get("/numbers/:id/status", requirePermission(Permissions.WABA_CONFIGURE), wrap(async (req, res) => res.json({ success: true, data: await numberCallingSettings(req.tenantId!, req.params.id) })));
router.use(requirePermission(Permissions.WHATSAPP_CALL_ANSWER, Permissions.CONVERSATION_READ, Permissions.CONVERSATION_REPLY));
router.get("/", wrap(async (req, res) => res.json({ success: true, data: await listWhatsAppCalls(req) })));
router.get("/:id", wrap(async (req, res) => res.json({ success: true, data: await readWhatsAppCall(req, req.params.id) })));
router.post("/:id/claim", wrap(async (req, res) => res.json({ success: true, data: await claimWhatsAppCall(req, req.params.id) })));
router.post("/:id/pre-accept", wrap(async (req, res) => {
  const body = tokenBody.extend({ answer: z.string().max(64 * 1024) }).parse(req.body);
  return res.json({ success: true, data: await preAcceptWhatsAppCall(req, req.params.id, body.claimToken, body.answer) });
}));
router.post("/:id/accept", wrap(async (req, res) => {
  const body = tokenBody.parse(req.body);
  return res.json({ success: true, data: await acceptWhatsAppCall(req, req.params.id, body.claimToken) });
}));
router.post("/:id/heartbeat", wrap(async (req, res) => {
  const body = tokenBody.parse(req.body);
  return res.json({ success: true, data: await heartbeatWhatsAppCall(req, req.params.id, body.claimToken) });
}));
router.post("/:id/end", wrap(async (req, res) => {
  const body = z.object({ claimToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional() }).strict().parse(req.body);
  return res.json({ success: true, data: await endWhatsAppCall(req, req.params.id, body.claimToken) });
}));
export default router;
