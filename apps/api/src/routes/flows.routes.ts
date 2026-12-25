import { DEFAULT_RUN_LIMITS } from "../services/flow/engine";
import { Router, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma, type ChatbotFlow } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions } from "@nexaflow/shared";
import { parseVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { listApprovedTextTemplates } from "../services/conversationTemplate.service";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { simulateFlow } from "../services/flow/simulator";
import { listNodeTypes } from "../services/flow/nodes";
import { generateFlowFromPrompt } from "../services/flow/flowGenerator.service";
import { FLOW_LANGUAGES, flowLanguageSchema, translateFlow } from "../services/flow/flowTranslate.service";
import { hasConfiguredAiClient } from "../services/ai.service";
import { requireFeature } from "../services/features.service";
import { summarizeFlowRuns } from "../services/flowAnalytics.service";
import { listNativeChannelOptions, NATIVE_AI_CHANNELS } from "../services/aiAgentChannelBinding.service";
import { nativeFlowCapabilities } from "../services/flow/nativeFlowCapabilities";
import { listNativeFlowBindings, replaceNativeFlowBindings } from "../services/flow/nativeFlowBinding.service";
import { createFlowSchema, flowDefinitionSchema, validateFlowDefinition, validateIncomingTrigger, validateLiveTrigger } from "../services/flow/flowValidation";
import {
  draftContent, flowContent, flowNotFound, publishFlow, recordRuntimeVersion, requireVersion,
  saveFlowDraft, updateFlowDirectly, versionSummaryFields, type FlowContent,
} from "../services/flow/flowVersions.service";
import {
  cancelFlowSchedule, findScheduleConversations, listFlowSchedules, scheduleFlowRun, startedFlowRunFilter,
} from "../services/flow/flowSchedule.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("flows"));

router.get("/channel-options", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await listNativeChannelOptions(req.tenantId!, "flows", { tenantId: req.tenantId!, userId: req.userId!, authSessionVersion: req.authSessionVersion, platformSessionId: req.platformSessionId, impersonating: req.impersonating || Boolean(req.actorUserId) }) }); } catch (error) { next(error); }
});
router.get("/channel-capabilities", requirePermission(Permissions.FLOW_PUBLISH), (_req, res) => res.json({ success: true, data: nativeFlowCapabilities() }));
router.get("/:id/channel-bindings", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try { res.json({ success: true, data: await listNativeFlowBindings(req.tenantId!, req.params.id, { tenantId: req.tenantId!, userId: req.userId!, authSessionVersion: req.authSessionVersion, platformSessionId: req.platformSessionId, impersonating: req.impersonating || Boolean(req.actorUserId) }) }); } catch (error) { next(error); }
});
const nativeBindingsSchema = z.object({ bindings: z.array(z.object({
  channel: z.enum(NATIVE_AI_CHANNELS), accountId: z.string().trim().min(1).max(128), enabled: z.boolean().default(false), priority: z.number().int().min(0).max(1000).default(100),
})).max(50), whatsappEnabled: z.boolean().optional(), expectedRevision: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict();
router.put("/:id/channel-bindings", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const body = nativeBindingsSchema.parse(req.body);
    const data = await replaceNativeFlowBindings(req.tenantId!, req.params.id, body.bindings, body.whatsappEnabled, body.expectedRevision, { tenantId: req.tenantId!, userId: req.userId!, authSessionVersion: req.authSessionVersion, platformSessionId: req.platformSessionId, impersonating: req.impersonating || Boolean(req.actorUserId) });
    await logAudit({ tenantId: req.tenantId!, userId: req.actorUserId ?? req.userId!, action: "UPDATE", resource: "NativeFlowBinding", resourceId: req.params.id,
      newValues: data, ...extractRequestMeta(req) });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});

const expectedRevisionSchema = z.number().int().nonnegative().optional();
// Updates must preserve omitted settings. Zod 4 otherwise applies create defaults through .partial().
const updateFlowSchema = createFlowSchema.extend({
  trigger: createFlowSchema.shape.trigger.removeDefault(),
  triggerKeywords: createFlowSchema.shape.triggerKeywords.removeDefault(),
  isActive: createFlowSchema.shape.isActive.removeDefault(),
  whatsappEnabled: createFlowSchema.shape.whatsappEnabled.removeDefault(),
  isPublished: createFlowSchema.shape.isPublished.removeDefault(),
  timeoutMinutes: createFlowSchema.shape.timeoutMinutes.removeDefault(),
}).partial().extend({ expectedRevision: expectedRevisionSchema });
const saveDraftSchema = updateFlowSchema.pick({
  definition: true, trigger: true, triggerKeywords: true, timeoutMinutes: true,
}).extend({ fallbackMessage: z.string().max(2000).nullable().optional(), expectedRevision: expectedRevisionSchema }).strict();
const publishSchema = z.object({
  note: z.string().trim().max(500).optional(),
  expectedRevision: expectedRevisionSchema,
});
const versionNumberSchema = z.coerce.number().int().min(1).max(2147483647);
const versionListSchema = z.object({ before: versionNumberSchema.optional() });
const scheduleFlowSchema = z.object({
  conversationId: z.string().trim().min(1).max(80),
  dateTime: z.string().datetime({ offset: true }),
});
const listSchedulesSchema = z.object({ cursor: z.string().max(100).optional() });
const findScheduleConversationsSchema = z.object({ q: z.string().trim().max(80).optional() });

const generateFlowSchema = z.object({
  prompt: z.string().trim().min(10).max(2000),
  useAi: z.boolean().default(true),
});

function readDefinition(content: Pick<FlowContent, "nodes" | "edges">) {
  try {
    return { nodes: JSON.parse(content.nodes), edges: content.edges ? JSON.parse(content.edges) : [] };
  } catch {
    return null;
  }
}

function flowDetail(flow: ChatbotFlow) {
  const draft = flow.draft == null ? null : draftContent(flow);
  return {
    ...flow,
    definition: readDefinition(flow),
    draft: draft && { ...draft, definition: readDefinition(draft) },
  };
}

function validateReleaseContent(content: FlowContent) {
  const definition = flowDefinitionSchema.safeParse(readDefinition(content));
  if (!definition.success) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Save a valid chatbot definition before publishing.");
  validateFlowDefinition(definition.data, true);
  validateIncomingTrigger(content.trigger, content.triggerKeywords, definition.data.nodes);
  validateLiveTrigger(content.trigger, content.triggerKeywords);
}

// GET /flows
router.get("/", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const items = await prisma.chatbotFlow.findMany({
      where: { tenantId: req.tenantId },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        name: true,
        description: true,
        isActive: true,
        whatsappEnabled: true,
        nativeBindings: { where: { enabled: true }, select: { channel: true } },
        isPublished: true,
        timeoutMinutes: true,
        runLimits: true,
        trigger: true,
        triggerKeywords: true,
        updatedAt: true,
        createdAt: true,
      },
    });
    // Interactions = number of FlowRuns per bot (no FK relation, so group).
    const counts = await prisma.flowRun.groupBy({
      by: ["flowId"],
      where: { tenantId: req.tenantId, ...startedFlowRunFilter },
      _count: { _all: true },
    });
    const interactions = new Map(counts.map((c) => [c.flowId, c._count._all]));
    res.json({
      success: true,
      data: items.map((f) => ({ ...f, interactions: interactions.get(f.id) ?? 0 })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /flows/node-types — registry for the UI
router.get("/node-types", async (_req, res, next) => {
  try {
    res.json({ success: true, data: listNodeTypes() });
  } catch (err) {
    next(err);
  }
});

router.get("/fallback-templates", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const tenantId = req.tenantId!;
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { metaBusinessId: true, wabaId: true, wabaPhoneNumber: true, wabaAccessToken: true },
    });
    const eligible = tenant?.wabaId && tenant.wabaPhoneNumber && tenant.wabaAccessToken && parseVerifiedMetaBusinessId(tenant.metaBusinessId);
    const templates = eligible ? await listApprovedTextTemplates(tenantId) : [];
    res.json({ success: true, data: templates.map(({ id, name, language, bodyText, bodyParamsCount }) => ({ id, name, language, bodyText, bodyParamsCount })) });
  } catch (error) {
    next(error);
  }
});

// POST /flows/generate — turn plain English into an inactive draft flow
router.post(
  "/generate",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = generateFlowSchema.parse(req.body);
      const draft = await generateFlowFromPrompt({
        tenantId: req.tenantId!,
        prompt: body.prompt,
        useAi: body.useAi,
      });
      validateFlowDefinition(draft.definition);

      const created = await prisma.chatbotFlow.create({
        data: {
          tenantId: req.tenantId!,
          name: draft.name,
          description: draft.description,
          isActive: false,
          trigger: draft.trigger,
          triggerKeywords: draft.triggerKeywords,
          nodes: JSON.stringify(draft.definition.nodes),
          edges: draft.definition.edges ? JSON.stringify(draft.definition.edges) : null,
        },
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "ChatbotFlow",
        resourceId: created.id,
        newValues: {
          name: created.name,
          generatedFromPlainEnglish: true,
          aiUsed: draft.aiUsed,
        },
        ...extractRequestMeta(req),
      });

      res.status(201).json({
        success: true,
        data: {
          ...created,
          definition: draft.definition,
          aiUsed: draft.aiUsed,
          aiFallbackReason: draft.aiFallbackReason,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /flows/:id/translate — a translated copy, always an unpublished draft (ADR-134).
router.post("/:id/translate", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const { language } = z.object({ language: flowLanguageSchema }).strict().parse(req.body);
    const source = await prisma.chatbotFlow.findFirst({ where: { id: req.params.id, tenantId: req.tenantId! } });
    if (!source) throw flowNotFound();
    if (!hasConfiguredAiClient()) throw new ApiError(ErrorCodes.CONFLICT, 409, "AI translation is not set up on this platform yet.");
    const content = draftContent(source);
    const result = await translateFlow(req.tenantId!, language, {
      nodes: JSON.parse(content.nodes), fallbackMessage: content.fallbackMessage ?? null, trigger: content.trigger, triggerKeywords: content.triggerKeywords,
    });
    validateFlowDefinition({ nodes: result.nodes, edges: content.edges ? JSON.parse(content.edges) : undefined });
    const label = ` (${FLOW_LANGUAGES[language].split(" (")[0]})`;
    const created = await prisma.chatbotFlow.create({ data: {
      tenantId: req.tenantId!, name: `${source.name.slice(0, 120 - label.length)}${label}`, description: source.description,
      isActive: false, isPublished: false, whatsappEnabled: source.whatsappEnabled, timeoutMinutes: content.timeoutMinutes,
      fallbackMessage: result.fallbackMessage, runLimits: source.runLimits ?? { ...DEFAULT_RUN_LIMITS },
      trigger: content.trigger, triggerKeywords: result.triggerKeywords, nodes: JSON.stringify(result.nodes), edges: content.edges,
    } });
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "ChatbotFlow", resourceId: created.id,
      newValues: { name: created.name, translatedFrom: source.id, language }, ...extractRequestMeta(req),
    });
    res.status(201).json({ success: true, data: { id: created.id, name: created.name, translated: result.translated, untranslated: result.untranslated, review: result.review } });
  } catch (err) { next(err); }
});

// GET /flows/:id
router.get(
  "/:id",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const flow = await prisma.chatbotFlow.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!flow) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Flow not found.");
      }
      res.json({ success: true, data: flowDetail(flow) });
    } catch (err) {
      next(err);
    }
  },
);

// POST /flows
router.post(
  "/",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createFlowSchema.parse(req.body);
      validateIncomingTrigger(body.trigger, body.triggerKeywords, body.definition.nodes);
      validateFlowDefinition(body.definition, body.isActive || body.isPublished);
      const created = await prisma.$transaction(async (tx) => {
        const flow = await tx.chatbotFlow.create({ data: {
          tenantId: req.tenantId!,
          name: body.name,
          description: body.description,
          isActive: body.isActive,
          whatsappEnabled: body.whatsappEnabled,
          isPublished: body.isPublished,
          timeoutMinutes: body.timeoutMinutes,
          fallbackMessage: body.fallbackMessage,
          runLimits: body.runLimits ?? { ...DEFAULT_RUN_LIMITS },
          trigger: body.trigger,
          triggerKeywords: body.triggerKeywords,
          nodes: JSON.stringify(body.definition.nodes),
          edges: body.definition.edges
            ? JSON.stringify(body.definition.edges)
            : null,
        } });
        return flow.isActive || flow.isPublished
          ? recordRuntimeVersion(tx, flow, flow.isPublished ? "PUBLISH" : "BASELINE", { userId: req.actorUserId ?? req.userId })
          : flow;
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "ChatbotFlow",
        resourceId: created.id,
        newValues: { name: created.name, isActive: created.isActive },
        ...extractRequestMeta(req),
      });
      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

// PATCH /flows/:id
router.patch(
  "/:id",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateFlowSchema.parse(req.body);
      const { existing, updated } = await updateFlowDirectly(
        { tenantId: req.tenantId!, flowId: req.params.id, expectedRevision: body.expectedRevision },
        req.actorUserId ?? req.userId,
        (flow) => {
          if (body.definition) {
            validateFlowDefinition(body.definition, (body.isActive ?? flow.isActive) || (body.isPublished ?? flow.isPublished));
          } else if ((body.isActive && !flow.isActive) || (body.isPublished && !flow.isPublished)) {
            const existingDefinition = flowDefinitionSchema.safeParse(readDefinition(flow));
            if (existingDefinition.success) {
              // The switch must be as strict as Publish: an unfinished bot would fail on its first customer.
              validateFlowDefinition(existingDefinition.data, true);
            }
          }
          const savedDefinition = flowDefinitionSchema.safeParse(readDefinition(flow));
          validateIncomingTrigger(body.trigger ?? flow.trigger, body.triggerKeywords ?? flow.triggerKeywords, body.definition?.nodes ?? (savedDefinition.success ? savedDefinition.data.nodes : undefined));
          return {
            name: body.name,
            description: body.description,
            isActive: body.isActive,
            whatsappEnabled: body.whatsappEnabled,
            isPublished: body.isPublished,
            timeoutMinutes: body.timeoutMinutes,
            fallbackMessage: body.fallbackMessage,
            runLimits: body.runLimits,
            trigger: body.trigger,
            triggerKeywords: body.triggerKeywords,
            nodes: body.definition ? JSON.stringify(body.definition.nodes) : undefined,
            edges: body.definition ? body.definition.edges ? JSON.stringify(body.definition.edges) : null : undefined,
          };
        },
      );
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "ChatbotFlow",
        resourceId: updated.id,
        oldValues: { isActive: existing.isActive },
        newValues: body,
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.patch("/:id/draft", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const body = saveDraftSchema.parse(req.body);
    if (body.definition) validateFlowDefinition(body.definition);
    const updated = await saveFlowDraft({ tenantId: req.tenantId!, flowId: req.params.id, expectedRevision: body.expectedRevision }, (flow) => {
      const previous = draftContent(flow);
      const draft = {
        ...previous,
        ...(body.definition ? {
          nodes: JSON.stringify(body.definition.nodes),
          edges: body.definition.edges ? JSON.stringify(body.definition.edges) : null,
        } : {}),
        trigger: body.trigger ?? previous.trigger,
        triggerKeywords: body.triggerKeywords ?? previous.triggerKeywords,
        timeoutMinutes: body.timeoutMinutes ?? previous.timeoutMinutes,
        fallbackMessage: body.fallbackMessage === undefined ? previous.fallbackMessage : body.fallbackMessage,
      };
      const definition = flowDefinitionSchema.safeParse(readDefinition(draft));
      validateIncomingTrigger(draft.trigger, draft.triggerKeywords, definition.success ? definition.data.nodes : undefined, true);
      return draft;
    });
    await logAudit({
      tenantId: req.tenantId!, userId: req.actorUserId ?? req.userId!, action: "UPDATE", resource: "ChatbotFlow", resourceId: updated.id,
      newValues: { savedDraft: true, editRevision: updated.editRevision }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: flowDetail(updated) });
  } catch (err) { next(err); }
});

router.post("/:id/publish", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const { expectedRevision, note } = publishSchema.parse(req.body);
    const userId = req.actorUserId ?? req.userId!;
    const updated = await publishFlow({ tenantId: req.tenantId!, flowId: req.params.id, expectedRevision }, { userId, note }, validateReleaseContent);
    await logAudit({
      tenantId: req.tenantId!, userId, action: "UPDATE", resource: "ChatbotFlow", resourceId: updated.id,
      newValues: { publishedVersion: updated.runtimeVersion, note }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: flowDetail(updated) });
  } catch (err) { next(err); }
});

router.get("/:id/versions", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const { before } = versionListSchema.parse(req.query);
    const where = { tenantId: req.tenantId!, flowId: req.params.id };
    const flow = await prisma.chatbotFlow.findFirst({ where: { tenantId: where.tenantId, id: where.flowId }, select: { id: true } });
    if (!flow) throw flowNotFound();
    const rows = await prisma.chatbotFlowVersion.findMany({
      where: { ...where, version: before === undefined ? undefined : { lt: before } },
      select: versionSummaryFields,
      orderBy: { version: "desc" },
      take: 26,
    });
    const items = rows.slice(0, 25);
    res.json({ success: true, data: { items, before: rows.length > 25 ? items[24].version : null } });
  } catch (err) { next(err); }
});

router.get("/:id/versions/:version", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const version = await requireVersion(req.tenantId!, req.params.id, versionNumberSchema.parse(req.params.version));
    const content = flowContent(version);
    res.json({ success: true, data: { ...content, definition: readDefinition(content) } });
  } catch (err) { next(err); }
});

router.post("/:id/versions/:version/load", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const { expectedRevision } = publishSchema.parse(req.body);
    const scope = { tenantId: req.tenantId!, flowId: req.params.id, expectedRevision };
    const version = await requireVersion(scope.tenantId, scope.flowId, versionNumberSchema.parse(req.params.version));
    const updated = await saveFlowDraft(scope, () => flowContent(version));
    await logAudit({
      tenantId: scope.tenantId, userId: req.actorUserId ?? req.userId!, action: "UPDATE", resource: "ChatbotFlow", resourceId: updated.id,
      newValues: { loadedDraftFromVersion: version.version }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: flowDetail(updated) });
  } catch (err) { next(err); }
});

router.post("/:id/versions/:version/rollback", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const { expectedRevision, note } = publishSchema.parse(req.body);
    const userId = req.actorUserId ?? req.userId!;
    const sourceVersion = versionNumberSchema.parse(req.params.version);
    const updated = await publishFlow({ tenantId: req.tenantId!, flowId: req.params.id, expectedRevision },
      { userId, note, sourceVersion }, validateReleaseContent);
    await logAudit({
      tenantId: req.tenantId!, userId, action: "UPDATE", resource: "ChatbotFlow", resourceId: updated.id,
      newValues: { publishedVersion: updated.runtimeVersion, rolledBackFromVersion: sourceVersion, note }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: flowDetail(updated) });
  } catch (err) { next(err); }
});

// DELETE /flows/:id
router.delete(
  "/:id",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const existing = await prisma.chatbotFlow.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!existing) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Flow not found.");
      }
      await prisma.chatbotFlow.delete({ where: { id: existing.id, tenantId: req.tenantId! } });
      await logAudit({
        tenantId: req.tenantId!, userId: req.actorUserId ?? req.userId!, action: "DELETE", resource: "ChatbotFlow", resourceId: existing.id,
        oldValues: { name: existing.name, isActive: existing.isActive }, ...extractRequestMeta(req),
      });
      res.json({ success: true, data: null });
    } catch (err) {
      next(err);
    }
  },
);

// POST /flows/:id/test-run — preview the current draft or saved flow
const testRunSchema = z.object({
  triggerText: z.string().max(2000).optional(),
  vars: z.record(z.string(), z.unknown()).optional(),
  definition: flowDefinitionSchema.optional(),
  replies: z.array(z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("button"), nodeId: z.string().min(1).max(80), buttonId: z.string().min(1).max(200) }),
    z.object({ kind: z.literal("text"), nodeId: z.string().min(1).max(80), text: z.string().trim().min(1).max(2000) }),
  ])).max(50).optional(),
});

router.post(
  "/:id/test-run",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = testRunSchema.parse(req.body);
      const flow = await prisma.chatbotFlow.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!flow) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Flow not found.");
      const { definition, triggerText, vars, replies } = body;
      if (definition) validateFlowDefinition(definition);
      const previewFlow = definition ? {
        nodes: JSON.stringify(definition.nodes),
        edges: definition.edges ? JSON.stringify(definition.edges) : null,
      } : draftContent(flow);
      res.json({ success: true, data: simulateFlow(previewFlow, { triggerText, vars, replies }) });
    } catch (err) {
      next(err);
    }
  },
);

router.get("/:id/schedule-conversations", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const { q } = findScheduleConversationsSchema.parse(req.query);
    res.json({ success: true, data: await findScheduleConversations(req.tenantId!, req.params.id, q) });
  } catch (err) {
    next(err);
  }
});

router.get("/:id/schedules", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const { cursor } = listSchedulesSchema.parse(req.query);
    res.json({ success: true, data: await listFlowSchedules(req.tenantId!, req.params.id, cursor) });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/schedules", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const body = scheduleFlowSchema.parse(req.body);
    const schedule = await scheduleFlowRun({ ...body, tenantId: req.tenantId!, flowId: req.params.id,
      userId: req.actorUserId ?? req.userId!, ...extractRequestMeta(req) });
    res.json({ success: true, data: schedule });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id/schedules/:scheduleId", requirePermission(Permissions.FLOW_PUBLISH), async (req: RequestWithAuth, res, next) => {
  try {
    const schedule = await cancelFlowSchedule({ tenantId: req.tenantId!, flowId: req.params.id,
      scheduleId: req.params.scheduleId, userId: req.actorUserId ?? req.userId!, ...extractRequestMeta(req) });
    res.json({ success: true, data: schedule });
  } catch (err) {
    next(err);
  }
});

// GET /flows/:id/runs — list recent runs of this flow
router.get(
  "/:id/runs",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const runs = await prisma.flowRun.findMany({
        where: { tenantId: req.tenantId, flowId: req.params.id, ...startedFlowRunFilter },
        orderBy: { startedAt: "desc" },
        take: 25,
      });
      res.json({ success: true, data: runs });
    } catch (err) {
      next(err);
    }
  },
);

// GET /flows/:id/analytics — session analytics summary + recent sessions
router.get(
  "/:id/analytics",
  requirePermission(Permissions.FLOW_PUBLISH),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const flow = await prisma.chatbotFlow.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
        select: { id: true, name: true },
      });
      if (!flow) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Flow not found.");
      }
      const runs = await prisma.flowRun.findMany({
        where: { tenantId: req.tenantId, flowId: flow.id, ...startedFlowRunFilter },
        orderBy: { startedAt: "desc" },
        take: 1000,
        select: {
          id: true,
          status: true,
          contactId: true,
          startedAt: true,
          completedAt: true,
          trail: true,
        },
      });
      const summary = summarizeFlowRuns(runs);
      const sessions = runs.slice(0, 50).map((r) => {
        let steps = 0;
        try {
          steps = (JSON.parse(r.trail) as unknown[]).length;
        } catch {
          steps = 0;
        }
        return {
          id: r.id,
          contactId: r.contactId,
          startedAt: r.startedAt,
          status: r.status,
          steps,
          durationSec: r.completedAt
            ? Math.max(
                0,
                Math.round((r.completedAt.getTime() - r.startedAt.getTime()) / 1000),
              )
            : null,
        };
      });
      res.json({ success: true, data: { flow, summary, sessions } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
