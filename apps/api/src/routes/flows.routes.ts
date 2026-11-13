import { DEFAULT_RUN_LIMITS, MAX_CHATBOT_JUMPS, MAX_NODES_PER_RUN } from "../services/flow/engine";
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
import { buttonBranch, TYPED_REPLY_BRANCH, waitsForButtonReply } from "../services/flow/buttonReply";
import { listNodeTypes, nodeRegistry, readFlowLocation, windowFallbackNodeTypes } from "../services/flow/nodes";
import { generateFlowFromPrompt } from "../services/flow/flowGenerator.service";
import { requireFeature } from "../services/features.service";
import { summarizeFlowRuns } from "../services/flowAnalytics.service";
import { incomingTriggerNamePattern } from "../services/flow/incomingWebhook.service";
import { validateTimeTrigger } from "../services/flow/flowTimeTriggers.service";
import { triggerOptionsOf, validateGroupedConditions, validateTriggerOptions } from "../services/flow/conditionGroups";
import {
  draftContent, flowContent, flowNotFound, publishFlow, recordRuntimeVersion, requireVersion,
  saveFlowDraft, updateFlowDirectly, versionSummaryFields, type FlowContent,
} from "../services/flow/flowVersions.service";
import {
  cancelFlowSchedule, findScheduleConversations, listFlowSchedules, scheduledDateTrigger, scheduleFlowRun, startedFlowRunFilter,
} from "../services/flow/flowSchedule.service";

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("flows"));

const flowNodeSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.string().min(1).max(40),
  isEntry: z.boolean().optional(),
  config: z.record(z.unknown()).default({}),
  next: z.string().optional(),
  branches: z.record(z.string()).optional(),
});

const flowDefinitionSchema = z.object({
  nodes: z.array(flowNodeSchema).min(1).max(200),
  edges: z
    .array(
      z.object({
        from: z.string(),
        to: z.string(),
        label: z.string().optional(),
      }),
    )
    .optional(),
});

const createFlowSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
  trigger: z
    .enum([
      "keyword",
      "message_received",
      "ad_referral",
      "first_message",
      "outside_business_hours",
      "unmatched_message",
      "manual",
      "lead_created",
      "lead_stage_changed",
      "tag_added",
      "form_submitted",
      "opt_in",
      "order_created",
      "order_status_changed",
      "payment_confirmed",
      "shopify_order_created",
      "shopify_order_paid",
      "shopify_order_fulfilled",
      "shopify_payment_failed",
      "woo_order_created",
      "woo_order_completed",
      "incoming_webhook",
      scheduledDateTrigger,
      "appointment_booked",
      "contact_date",
      "no_reply",
      "payment_failed",
    ])
    .default("keyword"),
  triggerKeywords: z.array(z.string().min(1).max(40)).max(20).default([]),
  definition: flowDefinitionSchema,
  isActive: z.boolean().default(false),
  isPublished: z.boolean().default(false),
  timeoutMinutes: z.number().int().min(1).max(1440).default(5),
  fallbackMessage: z.string().max(2000).optional(),
  // Loop limits (ADR-085). A live setting, not part of drafts/versions.
  runLimits: z.object({
    maxSteps: z.number().int().min(1).max(MAX_NODES_PER_RUN),
    maxStepVisits: z.number().int().min(1).max(20).nullable(),
    maxJumps: z.number().int().min(0).max(MAX_CHATBOT_JUMPS),
  }).optional(),
});

const expectedRevisionSchema = z.number().int().nonnegative().optional();
const updateFlowSchema = createFlowSchema.partial().extend({ expectedRevision: expectedRevisionSchema });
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

function validateIncomingTrigger(trigger: string, keywords: string[], nodes?: z.infer<typeof flowDefinitionSchema>["nodes"]) {
  validateTimeTrigger(trigger, keywords);
  if (nodes) validateTriggerOptions(triggerOptionsOf(nodes), trigger, keywords);
  if (trigger === "incoming_webhook" &&
      (keywords.length !== 1 || !incomingTriggerNamePattern.test(keywords[0]))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Use one webhook name with up to 40 letters, numbers, dashes or underscores.");
  }
}

const generateFlowSchema = z.object({
  prompt: z.string().trim().min(10).max(2000),
  useAi: z.boolean().default(true),
});

function validateConfiguredRoutes(
  nodes: z.infer<typeof flowDefinitionSchema>["nodes"],
  ids = new Set(nodes.map((node) => node.id)),
): void {
  for (const node of nodes) {
    const checkTarget = (field: string, target: unknown) => {
      if (target == null || target === "") return;
      if (typeof target !== "string") {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Node "${node.id}" config.${field} must be a node ID.`);
      }
      if (!ids.has(target)) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Node "${node.id}" config.${field} references unknown id "${target}".`);
      }
    };

    if (node.type === "WAIT_FOR_REPLY" && typeof node.config.timeoutNodeId === "string") {
      checkTarget("timeoutNodeId", node.config.timeoutNodeId);
    }
    if (node.type === "CONDITION") {
      checkTarget("default", node.config.default);
      if (Array.isArray(node.config.rules)) {
        node.config.rules.forEach((rule: unknown, index) => {
          if (rule && typeof rule === "object" && "goto" in rule) {
            checkTarget(`rules[${index}].goto`, rule.goto);
          }
        });
      }
    }
  }
}

function validateFlowDefinition(def: z.infer<typeof flowDefinitionSchema>, readyToRun = false): void {
  validateTriggerOptions(triggerOptionsOf(def.nodes));
  const ids = new Set(def.nodes.map((n) => n.id));
  if (ids.size !== def.nodes.length) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Node ids must be unique within a flow.");
  }
  const hasEntry =
    def.nodes.some((n) => n.isEntry) || def.nodes.some((n) => n.type === "START");
  if (!hasEntry) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Flow must have one START node or a node marked isEntry.",
    );
  }
  for (const node of def.nodes) {
    if (!Object.prototype.hasOwnProperty.call(nodeRegistry, node.type)) {
      throw new ApiError(
        ErrorCodes.BAD_REQUEST,
        400,
        `Unknown node type "${node.type}" on node "${node.id}".`,
      );
    }
    if (node.next && !ids.has(node.next)) {
      throw new ApiError(
        ErrorCodes.BAD_REQUEST,
        400,
        `Node "${node.id}" .next references unknown id "${node.next}".`,
      );
    }
    if (node.type === "CONDITION" && node.config.conditions !== undefined) {
      validateGroupedConditions(node.config.conditions, `step "${node.id}"`);
      if (Object.keys(node.branches ?? {}).some((key) => key !== "yes" && key !== "no")) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Use Yes and No outputs on "${node.id}".`);
      }
    }
    if (windowFallbackNodeTypes.has(node.type)) {
      const { text, previewUrl, fallbackTemplateId, fallbackBodyParams } = node.config;
      const invalidText = node.type === "MESSAGE" && (
        (readyToRun && (typeof text !== "string" || !text.trim())) ||
        (typeof text === "string" && text.length > 4096) ||
        (previewUrl !== undefined && typeof previewUrl !== "boolean")
      );
      if (invalidText ||
          (fallbackTemplateId != null && (typeof fallbackTemplateId !== "string" || !/^[a-zA-Z0-9_-]{1,80}$/.test(fallbackTemplateId))) ||
          (fallbackBodyParams !== undefined && (!Array.isArray(fallbackBodyParams) || fallbackBodyParams.length > 20 ||
            fallbackBodyParams.some((value) => typeof value !== "string" || value.length > 1000)))) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Check the message and template settings on "${node.id}".`);
      }
      if (readyToRun && ["IMAGE", "VIDEO", "AUDIO", "DOCUMENT", "STICKER"].includes(node.type) &&
          (typeof node.config.mediaUrl !== "string" || !node.config.mediaUrl.trim())) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Add a file or media URL to "${node.id}".`);
      }
      if (readyToRun && node.type === "LOCATION" && !readFlowLocation(node.config)) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Enter a valid latitude and longitude on "${node.id}".`);
      }
    }
    if (waitsForButtonReply(node)) {
      const buttons = node.config.buttons;
      const buttonIds = Array.isArray(buttons) ? buttons.map((button) => button?.id) : [];
      if (node.next || buttonIds.length < 1 || buttonIds.length > 3 ||
          buttonIds.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) ||
          new Set(buttonIds).size !== buttonIds.length) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Reply buttons on "${node.id}" need one to three unique button IDs and separate reply branches.`);
      }
      const outputs = new Set([TYPED_REPLY_BRANCH, ...buttonIds.map(buttonBranch)]);
      if (Object.keys(node.branches ?? {}).some((key) => !outputs.has(key))) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Reply buttons on "${node.id}" contain an unknown branch.`);
      }
      if (readyToRun && (typeof node.config.body !== "string" || !node.config.body.trim() ||
          !Array.isArray(buttons) || buttons.some((button) => typeof button?.title !== "string" ||
            !button.title.trim() || button.title.trim().length > 20))) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Add a message and a title of 1–20 characters to every reply button on "${node.id}".`);
      }
    }
    if (node.branches) {
      for (const [k, target] of Object.entries(node.branches)) {
        if (!ids.has(target)) {
          throw new ApiError(
            ErrorCodes.BAD_REQUEST,
            400,
            `Node "${node.id}" branch "${k}" → unknown id "${target}".`,
          );
        }
      }
    }
  }
  validateConfiguredRoutes(def.nodes, ids);
}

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
              if (existingDefinition.data.nodes.some(waitsForButtonReply)) {
                validateFlowDefinition(existingDefinition.data, true);
              } else {
                validateConfiguredRoutes(existingDefinition.data.nodes);
              }
            }
          }
          const savedDefinition = flowDefinitionSchema.safeParse(readDefinition(flow));
          validateIncomingTrigger(body.trigger ?? flow.trigger, body.triggerKeywords ?? flow.triggerKeywords, body.definition?.nodes ?? (savedDefinition.success ? savedDefinition.data.nodes : undefined));
          return {
            name: body.name,
            description: body.description,
            isActive: body.isActive,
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
      validateIncomingTrigger(draft.trigger, draft.triggerKeywords, definition.success ? definition.data.nodes : undefined);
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
      await prisma.chatbotFlow.delete({ where: { id: existing.id } });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// POST /flows/:id/test-run — preview the current draft or saved flow
const testRunSchema = z.object({
  triggerText: z.string().max(2000).optional(),
  vars: z.record(z.unknown()).optional(),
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
