import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { CallDirection, CallStatus, VirtualNumberStatus } from "@nexaflow/db";
import { Permissions } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { auditAfter } from "../middleware/auditAfter";
import { extractRequestMeta, logAudit } from "../services/audit.service";
import {
  deleteCall,
  getCall,
  listCalls,
  logCall,
  regenerateSummary,
  updateCall,
} from "../services/calling.service";
import {
  addNumber,
  getNumber,
  listNumbers,
  releaseNumber,
  updateNumber,
} from "../services/virtualNumber.service";
import {
  createCallFlow,
  deleteCallFlow,
  getCallFlow,
  listCallFlows,
  updateCallFlow,
} from "../services/callFlow.service";
import {
  getMissedCallConfig,
  setMissedCallConfig,
  maybeSendMissedCallTextBack,
} from "../services/missedCallTextBack.service";
import {
  applyTwilioStatusCallback,
  cancelTwilioCall,
  configureTwilioNumber,
  handleTwilioInbound,
  handleTwilioIvr,
  placeTwilioCall,
  testTwilioNumber,
  twilioNumberSetupUrls,
} from "../services/telephony.service";

// Calling — call-log routes (Complete Planning PDF §2.21). Tenant-scoped,
// gated by CALL_MANAGE. Mutations audited.

const router = Router();
router.use(requireAuth, requireTenantScope, requirePermission(Permissions.CALL_MANAGE));

const listSchema = z.object({
  contactId: z.string().trim().max(64).optional(),
  direction: z.nativeEnum(CallDirection).optional(),
});

const logSchema = z.object({
  direction: z.nativeEnum(CallDirection),
  status: z.nativeEnum(CallStatus).optional(),
  fromNumber: z.string().trim().min(1).max(40),
  toNumber: z.string().trim().min(1).max(40),
  contactId: z.string().trim().max(64).optional(),
  durationSeconds: z.number().int().min(0).max(86400).optional(),
  recordingUrl: z.string().url().max(500).optional(),
  transcript: z.string().max(20000).optional(),
  startedAt: z.string().datetime().optional(),
});

const updateSchema = z
  .object({
    status: z.nativeEnum(CallStatus).optional(),
    transcript: z.string().max(20000).nullable().optional(),
    aiSummary: z.string().max(2000).nullable().optional(),
    recordingUrl: z.string().url().max(500).nullable().optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: "PATCH body must include a field." });

router.get("/calls", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const query = listSchema.parse(req.query);
    res.json({ success: true, data: await listCalls(req.tenantId!, query) });
  } catch (err) {
    next(err);
  }
});

router.post("/calls", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = logSchema.parse(req.body);
    const call = await logCall(req.tenantId!, { ...body, createdByUserId: req.userId });
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "CREATE",
      resource: "CallLog",
      resourceId: call.id,
      newValues: { direction: call.direction, status: call.status },
      ...extractRequestMeta(req),
    });
    // Missed-call → WhatsApp text-back (T-036). Fire-and-forget: a send
    // failure must not fail the call-log write.
    void maybeSendMissedCallTextBack({
      tenantId: req.tenantId!,
      callLogId: call.id,
      direction: call.direction,
      status: call.status,
      fromNumber: call.fromNumber,
    }).catch((err) =>
      console.error("[missed-call-text-back] send failed:", (err as Error).message),
    );
    res.status(201).json({ success: true, data: call });
  } catch (err) {
    next(err);
  }
});

const placeCallSchema = z.object({
  numberId: z.string().cuid(),
  toNumber: z.string().trim().min(7).max(40),
  agentNumber: z.string().trim().min(7).max(40),
  contactId: z.string().trim().max(64).optional(),
  idempotencyKey: z.string().trim().min(8).max(160),
});

router.post(
  "/calls/place",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const call = await placeTwilioCall({
        tenantId: req.tenantId!,
        userId: req.userId!,
        ...placeCallSchema.parse(req.body),
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "LiveCall",
        resourceId: call.id,
        newValues: {
          provider: call.provider,
          providerCallId: call.providerCallId,
          status: call.status,
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: call });
    } catch (err) {
      next(err);
    }
  },
);

// Missed-call → WhatsApp text-back config (T-036). Declared before the
// parameterized /calls/:id routes so "text-back-config" isn't captured as
// an :id.
const textBackConfigSchema = z
  .object({
    enabled: z.boolean().optional(),
    message: z.string().trim().min(1).max(1000).optional(),
    cooldownMinutes: z.number().int().min(0).max(1440).optional(),
  })
  .refine((b) => Object.keys(b).length > 0, {
    message: "PUT body must include a field.",
  });

router.get(
  "/text-back-config",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({ success: true, data: await getMissedCallConfig(req.tenantId!) });
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  "/text-back-config",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = textBackConfigSchema.parse(req.body);
      const config = await setMissedCallConfig(req.tenantId!, body);
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "MissedCallTextBack",
        resourceId: req.tenantId!,
        newValues: { enabled: config.enabled, cooldownMinutes: config.cooldownMinutes },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: config });
    } catch (err) {
      next(err);
    }
  },
);

router.get("/calls/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getCall(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.patch("/calls/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateSchema.parse(req.body);
    const call = await updateCall(req.tenantId!, req.params.id, body);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "CallLog",
      resourceId: call.id,
      newValues: { fieldsUpdated: Object.keys(body) },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: call });
  } catch (err) {
    next(err);
  }
});

router.post("/calls/:id/summary", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const call = await regenerateSummary(req.tenantId!, req.params.id);
    res.json({ success: true, data: call });
  } catch (err) {
    next(err);
  }
});

router.post(
  "/calls/:id/cancel",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const call = await cancelTwilioCall({
        tenantId: req.tenantId!,
        callLogId: req.params.id,
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "LiveCall",
        resourceId: call.id,
        newValues: { status: call.status, action: "cancel" },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: call });
    } catch (err) {
      next(err);
    }
  },
);

router.delete("/calls/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteCall(req.tenantId!, req.params.id);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "DELETE",
      resource: "CallLog",
      resourceId: req.params.id,
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

// --- Virtual number registry (Phase 11) -----------------------------------

const numberListSchema = z.object({ status: z.nativeEnum(VirtualNumberStatus).optional() });

const capabilityArray = z.array(z.enum(["voice", "sms", "whatsapp"])).max(3);

const addNumberSchema = z.object({
  phoneNumber: z.string().trim().min(5).max(40),
  label: z.string().trim().max(120).optional(),
  countryCode: z.string().trim().max(8).optional(),
  provider: z.string().trim().max(40).optional(),
  capabilities: capabilityArray.optional(),
  secretId: z.string().cuid().nullable().optional(),
});

const updateNumberSchema = z
  .object({
    label: z.string().trim().max(120).nullable().optional(),
    countryCode: z.string().trim().max(8).nullable().optional(),
    provider: z.string().trim().max(40).nullable().optional(),
    capabilities: capabilityArray.optional(),
    secretId: z.string().cuid().nullable().optional(),
    status: z.nativeEnum(VirtualNumberStatus).optional(),
  })
  .refine((b) => Object.keys(b).length > 0, { message: "PATCH body must include a field." });

router.get("/numbers", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const { status } = numberListSchema.parse(req.query);
    res.json({ success: true, data: await listNumbers(req.tenantId!, status) });
  } catch (err) {
    next(err);
  }
});

router.post("/numbers", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = addNumberSchema.parse(req.body);
    const number = await addNumber(req.tenantId!, { ...body, createdByUserId: req.userId });
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "CREATE",
      resource: "VirtualNumber",
      resourceId: number.id,
      newValues: { phoneNumber: number.phoneNumber },
      ...extractRequestMeta(req),
    });
    res.status(201).json({ success: true, data: number });
  } catch (err) {
    next(err);
  }
});

const twilioConfigureSchema = z.object({
  phoneNumber: z.string().trim().min(7).max(40),
  label: z.string().trim().max(120).optional(),
  accountSid: z.string().trim().min(10).max(80),
  authToken: z.string().trim().min(8).max(500),
});

router.post(
  "/providers/twilio/configure",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const number = await configureTwilioNumber({
        tenantId: req.tenantId!,
        userId: req.userId!,
        ...twilioConfigureSchema.parse(req.body),
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "TelephonyProvider",
        resourceId: number.id,
        newValues: {
          provider: "TWILIO",
          phoneNumber: number.phoneNumber,
          credentialsStored: true,
        },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: number });
    } catch (err) {
      next(err);
    }
  },
);

router.get("/numbers/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getNumber(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.patch("/numbers/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateNumberSchema.parse(req.body);
    const number = await updateNumber(req.tenantId!, req.params.id, body);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "VirtualNumber",
      resourceId: number.id,
      newValues: { fieldsUpdated: Object.keys(body) },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: number });
  } catch (err) {
    next(err);
  }
});

router.post("/numbers/:id/release", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const number = await releaseNumber(req.tenantId!, req.params.id);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "UPDATE",
      resource: "VirtualNumber",
      resourceId: number.id,
      newValues: { released: true },
      ...extractRequestMeta(req),
    });
    res.json({ success: true, data: number });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/numbers/:id/provider-setup",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      await getNumber(req.tenantId!, req.params.id);
      res.json({
        success: true,
        data: await twilioNumberSetupUrls(req.params.id),
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/numbers/:id/test",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      res.json({
        success: true,
        data: await testTwilioNumber(req.tenantId!, req.params.id),
      });
    } catch (err) {
      next(err);
    }
  },
);

// ---- Call flows / IVR ------------------------------------------------------

const callNodeSchema = z.object({
  id: z.string().min(1).max(64),
  type: z.string().min(1).max(40),
  isEntry: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  next: z.string().max(64).optional(),
  options: z.array(z.object({ digit: z.string().max(4), to: z.string().max(64) })).optional(),
});
const createFlowSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(300).nullable().optional(),
  assistantId: z.string().cuid().nullable().optional(),
  nodes: z.array(callNodeSchema).max(100).optional(),
});
const updateFlowSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  isActive: z.boolean().optional(),
  assistantId: z.string().cuid().nullable().optional(),
  nodes: z.array(callNodeSchema).max(100).optional(),
});

router.get("/flows", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await listCallFlows(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.get("/flows/:id", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getCallFlow(req.tenantId!, req.params.id) });
  } catch (err) {
    next(err);
  }
});

router.post("/flows", async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = createFlowSchema.parse(req.body);
    const flow = await createCallFlow(req.tenantId!, body);
    await logAudit({
      tenantId: req.tenantId!,
      userId: req.userId!,
      action: "CREATE",
      resource: "CallFlow",
      resourceId: flow.id,
      newValues: { name: flow.name },
      ...extractRequestMeta(req),
    });
    res.status(201).json({ success: true, data: flow });
  } catch (err) {
    next(err);
  }
});

router.patch("/flows/:id", auditAfter("UPDATE", "CallFlow"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = updateFlowSchema.parse(req.body);
    res.json({ success: true, data: await updateCallFlow(req.tenantId!, req.params.id, body) });
  } catch (err) {
    next(err);
  }
});

router.delete("/flows/:id", auditAfter("DELETE", "CallFlow"), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    await deleteCallFlow(req.tenantId!, req.params.id);
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// Public Twilio webhooks. High-entropy HMAC tokens bind every URL to one
// number/call; provider SIDs are also matched before mutations.
export const telephonyWebhookRouter = Router();

telephonyWebhookRouter.post(
  "/twilio/status/:callLogId",
  async (req, res, next) => {
    try {
      await applyTwilioStatusCallback({
        callLogId: req.params.callLogId,
        token: typeof req.query.token === "string" ? req.query.token : undefined,
        callSid: typeof req.body?.CallSid === "string" ? req.body.CallSid : undefined,
        callStatus:
          typeof req.body?.CallStatus === "string" ? req.body.CallStatus : undefined,
        callDuration:
          typeof req.body?.CallDuration === "string"
            ? req.body.CallDuration
            : undefined,
        recordingUrl:
          typeof req.body?.RecordingUrl === "string"
            ? req.body.RecordingUrl
            : undefined,
      });
      res.sendStatus(204);
    } catch (err) {
      next(err);
    }
  },
);

telephonyWebhookRouter.post(
  "/twilio/inbound/:numberId",
  async (req, res, next) => {
    try {
      const body = z
        .object({
          CallSid: z.string().min(1).max(100),
          From: z.string().min(1).max(40),
          To: z.string().min(1).max(40),
        })
        .parse(req.body);
      const xml = await handleTwilioInbound({
        numberId: req.params.numberId,
        token: typeof req.query.token === "string" ? req.query.token : undefined,
        callSid: body.CallSid,
        from: body.From,
        to: body.To,
      });
      res.type("text/xml").send(xml);
    } catch (err) {
      next(err);
    }
  },
);

telephonyWebhookRouter.post(
  "/twilio/ivr/:callLogId/:flowId/:nodeId",
  async (req, res, next) => {
    try {
      const xml = await handleTwilioIvr({
        callLogId: req.params.callLogId,
        flowId: req.params.flowId,
        nodeId: req.params.nodeId,
        token: typeof req.query.token === "string" ? req.query.token : undefined,
        digit: typeof req.body?.Digits === "string" ? req.body.Digits : undefined,
      });
      res.type("text/xml").send(xml);
    } catch (err) {
      next(err);
    }
  },
);

export default router;
