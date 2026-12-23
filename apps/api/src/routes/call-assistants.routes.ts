// ============================================================================
// AI Call Assistants — voice-agent configuration. Gated by CALL_MANAGE.
// ============================================================================

import { auditAfter } from "../middleware/auditAfter";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { requireAuth, requireTenantScope, RequestWithAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import {
  ASSISTANT_STATUSES,
  ASSISTANT_TOOLS,
  VOICE_PROVIDERS,
  createAssistant,
  deleteAssistant,
  getAssistant,
  getStats,
  listAssistants,
  setStatus,
  updateAssistant,
} from "../services/callAssistant.service";
import {
  getVoicePreview,
  listVoiceModels,
  MAX_PREVIEW_AUDIO_BASE64,
  MAX_VOICE_MODEL_LENGTH,
  runVoicePreview,
  VOICE_PREVIEW_LANGUAGES,
} from "../services/callAssistantVoice.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.CALL_MANAGE));

const bodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().trim().max(120).nullable().optional(),
  greeting: z.string().trim().max(600).nullable().optional(),
  systemPrompt: z.string().trim().max(4000).nullable().optional(),
  model: z.string().trim().max(MAX_VOICE_MODEL_LENGTH).nullable().optional(),
  voiceProvider: z.enum(VOICE_PROVIDERS).optional(),
  voiceId: z.string().trim().max(120).nullable().optional(),
  tools: z.array(z.enum(ASSISTANT_TOOLS)).max(ASSISTANT_TOOLS.length).optional(),
  recordCalls: z.boolean().optional(),
  status: z.enum(ASSISTANT_STATUSES).optional(),
});
const updateBodySchema = bodySchema.partial();
const statusSchema = z.object({ status: z.enum(ASSISTANT_STATUSES) });
const voicePreviewBodySchema = z.object({
  audioBase64: z.string().min(1).max(MAX_PREVIEW_AUDIO_BASE64),
  reasoningProviderId: z.string().trim().min(1).max(120),
  language: z.enum(VOICE_PREVIEW_LANGUAGES),
}).strict();

function requirePrivateVoiceAccess(req: RequestWithAuth, res: Response, next: NextFunction) {
  res.set("Cache-Control", "no-store");
  if (req.actorUserId || req.impersonating) {
    return next(new ApiError(ErrorCodes.IMPERSONATION_BLOCKED, 403, "Voice model selection and preview are unavailable in support sessions."));
  }
  next();
}

router.get("/", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listAssistants(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/stats", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getStats(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/voice-models", requirePrivateVoiceAccess, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listVoiceModels(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/:id/voice-preview", requirePrivateVoiceAccess, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getVoicePreview(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/voice-preview", requirePrivateVoiceAccess, async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  if (!req.is("application/json")) {
    return next(new ApiError(ErrorCodes.BAD_REQUEST, 400, "Send a JSON voice preview request."));
  }
  const body = voicePreviewBodySchema.safeParse(req.body);
  if (!body.success) {
    return next(new ApiError(ErrorCodes.BAD_REQUEST, 400, "Provide the recorded audio, reasoning provider and preview language."));
  }

  const controller = new AbortController();
  const cancel = () => controller.abort();
  req.once("aborted", cancel);
  res.once("close", cancel);
  if (req.aborted || res.destroyed) cancel();
  try {
    const data = await runVoicePreview(req.tenantId!, req.params.id, body.data, controller.signal);
    if (!controller.signal.aborted) res.json({ success: true, data });
  } catch (err) {
    if (!controller.signal.aborted) next(err);
  } finally {
    req.off("aborted", cancel);
    res.off("close", cancel);
  }
});

router.get("/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getAssistant(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.post("/", auditAfter("CREATE", "CallAssistant"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({ success: true, data: await createAssistant(req.tenantId!, bodySchema.parse(req.body)) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", auditAfter("UPDATE", "CallAssistant"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await updateAssistant(req.tenantId!, req.params.id, updateBodySchema.parse(req.body)) });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/status", auditAfter("UPDATE", "CallAssistant"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { status } = statusSchema.parse(req.body);
    res.json({ success: true, data: await setStatus(req.tenantId!, req.params.id, status) });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", auditAfter("DELETE", "CallAssistant"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteAssistant(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
