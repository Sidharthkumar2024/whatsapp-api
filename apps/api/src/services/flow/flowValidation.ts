import { MAX_KEYWORDS, MAX_KEYWORD_LENGTH } from "../chatbotCore";
import { paymentAmountMinor } from "./paymentLinkNode";
import { z } from "zod";
import { ApiError, ErrorCodes, WA_LIMITS, interactiveStepProblem } from "@nexaflow/shared";
import { MAX_CHATBOT_JUMPS, MAX_NODES_PER_RUN } from "./engine";
import { buttonBranch, TYPED_REPLY_BRANCH, waitsForButtonReply } from "./buttonReply";
import { nodeRegistry, readFlowLocation, windowFallbackNodeTypes } from "./nodes";
import { incomingTriggerNamePattern } from "./incomingWebhook.service";
import { validateTimeTrigger } from "./flowTimeTriggers.service";
import { triggerOptionsOf, validateGroupedConditions, validateTriggerOptions } from "./conditionGroups";
import { scheduledDateTrigger } from "./flowSchedule.service";

const flowNodeSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.string().min(1).max(40),
  isEntry: z.boolean().optional(),
  config: z.record(z.string(), z.unknown()).default({}),
  next: z.string().optional(),
  branches: z.record(z.string(), z.string()).optional(),
});

export const flowDefinitionSchema = z.object({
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

/** Every event that can start a chatbot. Templates use the same list. */
export const flowTriggerSchema = z.enum([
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
  "woo_order_cancelled",
  "shopify_order_cancelled",
  "cod_order_created",
  "calendly_booked",
  "calendly_cancelled",
  "shiprocket_shipment_status",
  "incoming_webhook",
  scheduledDateTrigger,
  "appointment_booked",
  "contact_date",
  "no_reply",
  "payment_failed",
]);

export const createFlowSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(2000).optional(),
  trigger: flowTriggerSchema.default("keyword"),
  triggerKeywords: z.array(z.string().min(1).max(MAX_KEYWORD_LENGTH)).max(MAX_KEYWORDS).default([]),
  definition: flowDefinitionSchema,
  isActive: z.boolean().default(false),
  whatsappEnabled: z.boolean().default(true),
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

export function validateIncomingTrigger(trigger: string, keywords: string[], nodes?: z.infer<typeof flowDefinitionSchema>["nodes"], draft = false) {
  validateTimeTrigger(trigger, keywords);
  if (nodes) validateTriggerOptions(triggerOptionsOf(nodes), trigger, keywords, draft);
  if (trigger === "incoming_webhook" &&
      (keywords.length !== 1 || !incomingTriggerNamePattern.test(keywords[0]))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Use one webhook name with up to 40 letters, numbers, dashes or underscores.");
  }
}

/** A live keyword bot without a word to listen for would never start. */
export function validateLiveTrigger(trigger: string, keywords: string[]) {
  if (trigger === "keyword" && !keywords.some((word) => word.trim())) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Add at least one keyword, such as hi or hello, or choose another trigger.");
  }
}

export function validateConfiguredRoutes(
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

export function validateFlowDefinition(def: z.infer<typeof flowDefinitionSchema>, readyToRun = false): void {
  validateTriggerOptions(triggerOptionsOf(def.nodes), undefined, undefined, !readyToRun);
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
      validateGroupedConditions(node.config.conditions, `step "${node.id}"`, !readyToRun);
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
    if (readyToRun && node.type === "GO_TO_STEP") {
      const target = typeof node.config.targetNodeId === "string" ? node.config.targetNodeId.trim() : "";
      if (!target || target === node.id || !ids.has(target)) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Choose the step to go to on "${node.id}".`);
      }
    }
    if (readyToRun && (node.type === "WEBHOOK" || node.type === "API_CONTROLLED_MESSAGE") &&
        !(typeof node.config.url === "string" && /^https?:\/\/[^\s/?#]+/i.test(node.config.url.trim()))) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Add the full https address on "${node.id}".`);
    }
    if (readyToRun && node.type === "PAYMENT_LINK") {
      const { amount, description } = node.config;
      const variable = typeof amount === "string" && amount.includes("{{");
      if ((!variable && paymentAmountMinor(amount, {}) === null) || typeof description !== "string" || !description.trim()) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Enter an amount and what the payment is for on "${node.id}".`);
      }
    }
    if (readyToRun) {
      const problem = interactiveStepProblem(node.type, node.config);
      if (problem) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `${problem} Step: "${node.id}".`);
    }
    if (waitsForButtonReply(node)) {
      const list = node.type === "LIST";
      const limit = list ? WA_LIMITS.list.rowsTotal : WA_LIMITS.buttons.buttons;
      const name = list ? "List choices" : "Reply buttons";
      const options = list ? node.config.rows : node.config.buttons;
      const optionIds = Array.isArray(options) ? options.map((option) => option?.id) : [];
      if (node.next || optionIds.length < 1 || optionIds.length > limit ||
          optionIds.some((id) => typeof id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) ||
          new Set(optionIds).size !== optionIds.length) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `${name} on "${node.id}" need one to ${list ? "ten" : "three"} unique IDs and separate reply branches.`);
      }
      const outputs = new Set([TYPED_REPLY_BRANCH, ...optionIds.map(buttonBranch)]);
      if (Object.keys(node.branches ?? {}).some((key) => !outputs.has(key))) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `${name} on "${node.id}" contain an unknown branch.`);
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
