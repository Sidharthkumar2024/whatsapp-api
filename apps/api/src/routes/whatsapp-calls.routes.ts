import { Router, type Response, type NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, type RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { acceptWhatsAppCall, currentCallActor, claimWhatsAppCall, endWhatsAppCall, heartbeatWhatsAppCall, listWhatsAppCallHistory, listWhatsAppCalls, preAcceptWhatsAppCall, readWhatsAppCall, whatsAppCallingEnabled, whatsAppCallHistoryQuerySchema } from "../services/whatsappCalling.service";
import { askCallPermission, getCallPermission, readOutgoingCall, startWhatsAppCall } from "../services/whatsappOutgoingCall.service";
import { assertFreshCallingNumberScope, getCallingPolicy, recheckCallingPolicy, saveCallingPolicy, setOwnCallRing, writeCallingPanelPresence } from "../services/whatsappCallingPolicy.service";
import { numberCallingSettings } from "../services/numberManagement.service";
import { requireAvailableChannel } from "../middleware/channelAvailability";

const router = Router();
router.use(requireAuth, requireTenantScope);
const availableChannel = requireAvailableChannel("WHATSAPP");
router.use((req, res, next) => /\/end\/?$/.test(req.path) ? next() : availableChannel(req, res, next));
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
router.get("/numbers/:id/status", requirePermission(Permissions.WABA_CONFIGURE), wrap(async (req, res) => {const actor=await assertFreshCallingNumberScope(req,req.params.id);return res.json({ success: true, data: await numberCallingSettings(actor.tenantId!, req.params.id) });}));
router.get("/numbers/:id/policy", requirePermission(Permissions.WABA_CONFIGURE), wrap(async (req,res) => res.json({success:true,data:await getCallingPolicy(req,req.params.id)})));
router.put("/numbers/:id/policy", requirePermission(Permissions.WABA_CONFIGURE), wrap(async (req,res) => { const body=z.object({version:z.number().int().min(0),config:z.unknown()}).strict().parse(req.body);return res.json({success:true,data:await saveCallingPolicy(req,req.params.id,body.version,body.config)}); }));
router.post("/numbers/:id/policy/recheck", requirePermission(Permissions.WABA_CONFIGURE), wrap(async (req,res) => { const body=z.object({retry:z.boolean().default(false)}).strict().parse(req.body);return res.json({success:true,data:await recheckCallingPolicy(req,req.params.id,body.retry)}); }));
router.use(requirePermission(Permissions.WHATSAPP_CALL_ANSWER, Permissions.CONVERSATION_READ, Permissions.CONVERSATION_REPLY));
router.post("/panel-presence", wrap(async (req,res) => {const body=z.object({panelId:z.string().uuid(),ready:z.boolean()}).strict().parse(req.body);return res.json({success:true,data:await writeCallingPanelPresence(req,body.panelId,body.ready)});}));
router.post("/numbers/:id/ring-preference", wrap(async (req,res) => {const body=z.object({enabled:z.boolean()}).strict().parse(req.body);return res.json({success:true,data:await setOwnCallRing(req,req.params.id,body.enabled)});}));
router.get("/", wrap(async (req, res) => res.json({ success: true, data: await listWhatsAppCalls(req) })));
router.get("/history", wrap(async (req, res) => res.json({ success: true, data: await listWhatsAppCallHistory(req, whatsAppCallHistoryQuerySchema.parse(req.query)) })));
// Calls the team starts from a chat (ADR-138).
router.get("/conversations/:conversationId/permission", wrap(async (req, res) => res.json({ success: true, data: await getCallPermission(req, req.params.conversationId) })));
router.post("/conversations/:conversationId/permission", wrap(async (req, res) => res.status(201).json({ success: true, data: await askCallPermission(req, req.params.conversationId) })));
router.post("/conversations/:conversationId/start", wrap(async (req, res) => {
  const body = z.object({ offer: z.string().max(64 * 1024) }).strict().parse(req.body);
  return res.status(201).json({ success: true, data: await startWhatsAppCall(req, req.params.conversationId, body.offer) });
}));
router.post("/:id/progress", wrap(async (req, res) => {
  const body = tokenBody.parse(req.body);
  return res.json({ success: true, data: await readOutgoingCall(req, req.params.id, body.claimToken) });
}));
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
