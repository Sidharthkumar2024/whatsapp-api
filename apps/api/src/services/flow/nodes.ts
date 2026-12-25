import { randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, LeadStatus, MessageDirection, MessageStatus, TemplateStatus } from "@nexaflow/shared";
import {
  sendWhatsAppText,
  sendWhatsAppTemplate,
  sendWhatsAppMedia,
  sendWhatsAppButtons,
  sendWhatsAppList,
  sendWhatsAppCtaUrl,
  sendWhatsAppCatalog,
  sendWhatsAppMpm,
  sendWhatsAppOrderDetails,
  sendWhatsAppLocation,
  sendWhatsAppSticker,
  sendWhatsAppContacts,
  sendWhatsAppLocationRequest,
} from "../whatsapp.service";
import type {
  WhatsAppMediaKind,
  InteractiveButton,
  InteractiveRow,
} from "../whatsapp/types";
import { emitWebhookEvent } from "../webhook.service";
import { canSendNow, recordSend } from "../sendThrottle.service";
import { assertCanAffordMessage, debitMessage } from "../billing.service";
import { resolveWhatsAppMessageBilling } from "../whatsapp/metaBilling";
import { resolveChatbotSender, type ChatbotSenderFailure } from "../chatbotSender.service";
import { pickNextAgent } from "../routing.service";
import { suggestReplies } from "../ai.service";
import {
  FlowNode,
  FlowExecutionContext,
  NodeHandler,
  NodeRunResult,
  FlowRuntimeError,
} from "./types";
import { aiFlowNodeHandlers, evaluateSwitch } from "./aiNodes";
import { parseFlowResponseJson, requestFlowUrl } from "./flowHttp";
import { sendFormMessage } from "../whatsappFormSend.service";
import { waitsForButtonReply } from "./buttonReply";
import { interpolate, interpolateJson, interpolateUrl } from "./interpolate";
import { ASK_STEP_TYPES, MAX_RETRIES, readAnswerRules } from "./askValidation";
export { ASK_STEP_TYPES };
import { actionFlowNodeHandlers, previewActionNode } from "./actionNodes";
import { isReplyWindowOpen } from "../../lib/whatsappReplyWindow";
import { parseVerifiedMetaBusinessId } from "../../lib/metaDirectBilling";
import { prepareApprovedTextTemplate } from "../conversationTemplate.service";
import { bodyOnlyTemplateHeaderError } from "../whatsappTemplate.service";
import { recordOutboundWhatsAppMessage } from "../whatsappConversation.service";
import { fieldsForCondition, loadConditionFields, matchesConditionGroups, type ConditionFields } from "./conditionGroups";

// ----------------------------------------------------------------------------
// Variable interpolation helper — replaces {{var.path}} in strings.
// ----------------------------------------------------------------------------

function getConfig<T>(node: FlowNode, key: string, fallback?: T): T {
  const v = node.config?.[key];
  return (v === undefined ? fallback : v) as T;
}

// Read a dot-path (e.g. "data.reply.text") out of a parsed JSON value.
// Returns undefined if any segment is missing. Exported for unit testing.
export function getPath(obj: unknown, path: string): unknown {
  if (!path) return obj;
  return path.split(".").reduce<unknown>((cur, key) => {
    if (cur && typeof cur === "object" && key in (cur as Record<string, unknown>)) {
      return (cur as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
}

// ----------------------------------------------------------------------------
// START — no-op, just routes to next
// ----------------------------------------------------------------------------

const startHandler: NodeHandler = {
  type: "START",
  label: "Start",
  async run(node) {
    return { nextNodeId: node.next ?? null };
  },
};

// ----------------------------------------------------------------------------
// END — terminates the flow
// ----------------------------------------------------------------------------

const endHandler: NodeHandler = {
  type: "END",
  label: "End",
  async run() {
    return { nextNodeId: null, status: "COMPLETED" };
  },
};

// ----------------------------------------------------------------------------
// MESSAGE — send a WhatsApp text to the contact
// ----------------------------------------------------------------------------

const messageHandler: NodeHandler = {
  type: "MESSAGE",
  label: "Send WhatsApp message",
  async run(node, ctx): Promise<NodeRunResult> {
    const template = node.config.text;
    if (typeof template !== "string" || !template.trim()) {
      throw new FlowRuntimeError("MESSAGE node missing 'text' config", node.id);
    }
    if (!ctx.contactId) throw new FlowRuntimeError("MESSAGE requires a contactId", node.id);
    const contact = await prisma.contact.findUnique({ where: { id: ctx.contactId, tenantId: ctx.tenantId } });
    if (!contact || contact.optedOut) {
      return { nextNodeId: node.next ?? null, trail: { skipped: "contact opted out or missing" } };
    }
    const vars = { ...contactMessageVariables(contact), ...ctx.vars };
    const text = interpolate(template, vars);
    if (!text.trim() || text.length > 4096) {
      throw new FlowRuntimeError("Rendered message must contain 1–4096 characters", node.id);
    }
    return sendContentNode(node, ctx, {
      nodeType: "MESSAGE",
      contact,
      logContent: text,
      vars: { lastSentMessage: text },
      trail: { chars: text.length },
      send: (sender) => sendWhatsAppText({ ...sender, body: text, ...(node.config.previewUrl === true ? { previewUrl: true } : {}) }),
    });
  },
};

function contactMessageVariables(contact: { name?: string; phoneNumber: string }) {
  const name = contact.name?.trim() ?? "";
  return { name, first_name: name.split(/\s+/)[0], phone: contact.phoneNumber };
}

type SendContact = { id: string; phoneNumber: string; optedOut: boolean; optedInAt?: Date | null };

export const windowFallbackNodeTypes = new Set([
  "MESSAGE", "IMAGE", "VIDEO", "AUDIO", "DOCUMENT", "STICKER", "LOCATION", "CONTACT_CARD",
  "BUTTONS", "LIST", "CTA_URL", "CATALOG", "PRODUCT_LIST",
]);

export function readFlowLocation(config: Record<string, unknown>) {
  function coordinate(value: unknown, maximum: number): number | null {
    if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
    const number = Number(value);
    return Number.isFinite(number) && Math.abs(number) <= maximum ? number : null;
  }
  const latitude = coordinate(config.latitude, 90);
  const longitude = coordinate(config.longitude, 180);
  return latitude === null || longitude === null ? null : { latitude, longitude };
}

async function hasClosedReplyWindow(node: FlowNode, ctx: FlowExecutionContext, contactId: string) {
  const conversation = await prisma.conversation.findFirst({
    where: {
      tenantId: ctx.tenantId, contactId, channel: "WHATSAPP",
      ...(ctx.conversationId ? { id: ctx.conversationId } : {
        isActive: true,
        OR: [{ wabaNumberId: null }, { wabaNumber: { tenantId: ctx.tenantId, status: "ACTIVE", isPrimary: true } }],
      }),
    },
    orderBy: [{ lastInboundAt: { sort: "desc", nulls: "last" } }, { id: "asc" }],
    select: { lastInboundAt: true },
  });
  // Legacy steps with no timestamp let the provider enforce the window. A new
  // explicit choice (including Stop) treats an unknown window as closed.
  return Boolean((conversation?.lastInboundAt || node.config.fallbackTemplateId !== undefined) &&
    !isReplyWindowOpen(conversation?.lastInboundAt));
}

async function sendMessageFallback(node: FlowNode, ctx: FlowExecutionContext, templateId: string, contact: SendContact): Promise<NodeRunResult> {
  if (!contact.optedInAt) return { nextNodeId: null, trail: { skipped: "No recorded WhatsApp opt-in for the fallback" } };
  const account = await prisma.tenant.findUnique({
    where: { id: ctx.tenantId },
    select: { wabaId: true, wabaPhoneNumber: true, metaBusinessId: true, wabaAccessToken: true },
  });
  const wabaId = account?.wabaId;
  if (!wabaId || !parseVerifiedMetaBusinessId(account.metaBusinessId)) {
    return { nextNodeId: null, trail: { skipped: "Fallback requires the verified primary WhatsApp number" } };
  }
  const values = Array.isArray(node.config.fallbackBodyParams) ? node.config.fallbackBodyParams : [];
  const prepared = await prepareApprovedTextTemplate({
    tenantId: ctx.tenantId, templateId, bodyParams: values.map((value) => interpolate(String(value), ctx.vars)),
  });
  const result = await sendContentNode(node, ctx, {
    nodeType: `${node.type} fallback`,
    contact,
    logContent: prepared.content,
    templateId,
    primaryOnly: true,
    vars: { lastTemplate: prepared.template.name },
    trail: { templateName: prepared.template.name },
    async send(sender) {
      if (sender.phoneNumberId !== account.wabaPhoneNumber || !sender.metaBillingDirect) {
        throw new FlowRuntimeError("Fallback requires the verified primary WhatsApp number", node.id);
      }
      await prepared.verify(wabaId, sender.accessToken);
      const [currentAccount, currentContact] = await Promise.all([
        prisma.tenant.findFirst({ where: { id: ctx.tenantId, wabaId, wabaPhoneNumber: sender.phoneNumberId, wabaAccessToken: account.wabaAccessToken, metaBusinessId: account.metaBusinessId }, select: { id: true } }),
        prisma.contact.findFirst({ where: { id: contact.id, tenantId: ctx.tenantId, phoneNumber: contact.phoneNumber, optedOut: false, optedInAt: { not: null } }, select: { id: true } }),
      ]);
      if (!currentAccount || !currentContact) throw new FlowRuntimeError("WhatsApp connection or consent changed during fallback verification", node.id);
      return sendWhatsAppTemplate({ ...sender, templateName: prepared.template.name, languageCode: prepared.template.language, bodyParams: prepared.bodyParams });
    },
  });
  return result.trail?.sent ? result : { ...result, nextNodeId: null };
}

// ----------------------------------------------------------------------------
// SEND_TEMPLATE — send an approved WhatsApp template
// ----------------------------------------------------------------------------

const sendTemplateHandler: NodeHandler = {
  type: "SEND_TEMPLATE",
  label: "Send WhatsApp template",
  async run(node, ctx): Promise<NodeRunResult> {
    const configuredName = getConfig<string>(node, "templateName", "");
    const configuredLanguage = getConfig<string>(node, "languageCode", "en");
    const starterTemplateId = getConfig<string>(node, "commerceStarterTemplateId", "");
    const keepStarterBinding = starterTemplateId && node.config.commerceStarterTemplateName === configuredName &&
      node.config.commerceStarterTemplateLanguage === configuredLanguage;
    if (!configuredName && !keepStarterBinding) {
      throw new FlowRuntimeError("SEND_TEMPLATE missing 'templateName'", node.id);
    }
    const rawParams = getConfig<string[]>(node, "bodyParams", []);
    const bodyParams = rawParams.map((p) => interpolate(String(p), ctx.vars));

    if (!ctx.contactId) {
      throw new FlowRuntimeError("SEND_TEMPLATE requires contactId", node.id);
    }

    const contact = await prisma.contact.findUnique({ where: { id: ctx.contactId, tenantId: ctx.tenantId } });
    if (!contact || contact.optedOut) {
      return {
        nextNodeId: node.next ?? null,
        trail: { skipped: "contact opted out or missing" },
      };
    }

    if (starterTemplateId && !contact.optedInAt) {
      return { nextNodeId: node.next ?? null, trail: { skipped: "No recorded WhatsApp opt-in for this commerce starter" } };
    }

    // Template names are scoped to the primary WhatsApp business account.
    const sender = await resolveChatbotSender({ ...ctx, contactId: ctx.contactId }, { primaryOnly: true });
    if ("reason" in sender) {
      return { nextNodeId: node.next ?? null, trail: { skipped: chatbotSenderSkip[sender.reason] } };
    }
    const approvedStarter = starterTemplateId ? await prisma.whatsAppTemplate.findFirst({
      where: {
        tenantId: ctx.tenantId, status: TemplateStatus.APPROVED,
        ...(keepStarterBinding ? { id: starterTemplateId } : { name: configuredName, language: configuredLanguage }),
      },
      select: { id: true, bodyText: true, name: true, language: true, headerType: true },
    }) : null;
    if (starterTemplateId && !approvedStarter) {
      return { nextNodeId: node.next ?? null, trail: { skipped: "Configure an approved WhatsApp template for this commerce starter" } };
    }
    const templateName = approvedStarter?.name ?? configuredName;
    const languageCode = approvedStarter?.language ?? configuredLanguage;
    const template = approvedStarter ?? await prisma.whatsAppTemplate.findFirst({
      where: { tenantId: ctx.tenantId, name: templateName, language: languageCode }, select: { id: true, bodyText: true, headerType: true },
    });
    const unsupportedHeader = bodyOnlyTemplateHeaderError(template?.headerType);
    if (unsupportedHeader) return { nextNodeId: node.next ?? null, trail: { error: unsupportedHeader } };
    const gate = await canSendNow(ctx.tenantId, { phoneNumberId: sender.phoneNumberId });
    if (!gate.allowed) {
      return { nextNodeId: node.next ?? null, trail: { skipped: `throttled: ${gate.reason}` } };
    }
    const billing = await resolveWhatsAppMessageBilling(ctx.tenantId, sender);

    try {
      await assertCanAffordMessage(ctx.tenantId, billing);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 402) {
        return { nextNodeId: node.next ?? null, trail: { skipped: `unfunded: ${err.message}` } };
      }
      throw err;
    }

    try {
      const metaMessageId = await sendWhatsAppTemplate({
        ...billing,
        ...sender,
        tenantId: ctx.tenantId,
        to: contact.phoneNumber.replace(/^\+/, ""),
        templateName,
        languageCode,
        bodyParams,
      });
      await recordSend(ctx.tenantId, { phoneNumberId: sender.phoneNumberId });
      await debitMessage(ctx.tenantId, metaMessageId, {
        ...billing,
        reason: `Flow SEND_TEMPLATE node ${node.id}`,
      });
      // Show it in the Inbox. The customer already has it, so a logging problem must not stop the bot.
      const sentBody = (template?.bodyText ?? `Template: ${templateName}`).replace(/\{\{\s*(\d+)\s*\}\}/g, (slot, index) => bodyParams[Number(index) - 1] ?? slot);
      await recordOutboundWhatsAppMessage({
        tenantId: ctx.tenantId, contactId: contact.id, phoneNumberId: sender.phoneNumberId,
        metaMessageId, content: sentBody, templateId: template?.id,
      }).catch((error) => console.error("[flow] template sent but not logged in the inbox:", error instanceof Error ? error.message : "Unknown error"));
      return {
        nextNodeId: node.next ?? null,
        vars: { lastTemplate: templateName },
        trail: { sent: true, templateName },
        sentTemplate: { providerMessageId: metaMessageId, senderPhoneNumberId: sender.phoneNumberId },
      };
    } catch (err) {
      if (err instanceof ApiError) {
        return { nextNodeId: node.next ?? null, trail: { error: err.message } };
      }
      throw err;
    }
  },
};

// ----------------------------------------------------------------------------
// CREATE_LEAD — creates a CRM lead for the run contact
// ----------------------------------------------------------------------------

const createLeadHandler: NodeHandler = {
  type: "CREATE_LEAD",
  label: "Create lead",
  async run(node, ctx): Promise<NodeRunResult> {
    if (!ctx.contactId) {
      throw new FlowRuntimeError("CREATE_LEAD requires contactId", node.id);
    }
    const titleTpl = getConfig<string>(node, "title", "Workflow lead");
    const title = interpolate(titleTpl, ctx.vars).trim() || "Workflow lead";

    const lead = await prisma.lead.create({
      data: {
        tenantId: ctx.tenantId,
        contactId: ctx.contactId,
        title,
        status: LeadStatus.NEW,
      },
    });

    void emitWebhookEvent(ctx.tenantId, "LEAD_CREATED", {
      leadId: lead.id,
      contactId: lead.contactId,
      title: lead.title,
      source: "workflow",
    });

    return {
      nextNodeId: node.next ?? null,
      vars: { leadId: lead.id, leadTitle: lead.title },
      trail: { leadId: lead.id },
    };
  },
};

// ----------------------------------------------------------------------------
// CONDITION — evaluates a simple JSON-logic style condition, returns a branch
// ----------------------------------------------------------------------------

interface ConditionRule {
  /** Variable path like "triggerText" or "vars.score" */
  path: string;
  op: "equals" | "contains" | "startsWith" | "gt" | "lt" | "exists";
  value?: string | number | boolean;
  /** Node id to go to when the rule matches. */
  goto: string;
}

function evaluateCondition(
  node: FlowNode,
  vars: Record<string, unknown>,
  triggerText: string | undefined,
  fields?: ConditionFields,
): NodeRunResult {
  if (node.config.conditions !== undefined) {
    const matched = matchesConditionGroups(node.config.conditions, fields ?? { ...fieldsForCondition({
      name: typeof vars.name === "string" ? vars.name : "Asha Patel",
      phoneNumber: typeof vars.phone === "string" ? vars.phone : "+919000000000",
      tags: Array.isArray(vars.tags) ? vars.tags.filter((tag): tag is string => typeof tag === "string") : [],
    }, triggerText), answers: vars,
      conversationStatus: typeof vars.conversationStatus === "string" ? vars.conversationStatus : "open",
      businessHours: typeof vars.businessHours === "string" ? vars.businessHours : "open",
      serviceWindow: typeof vars.serviceWindow === "string" ? vars.serviceWindow : "open",
      localTime: typeof vars.localTime === "string" ? vars.localTime : "10:00",
      weekday: typeof vars.weekday === "string" ? vars.weekday : "Monday",
      whatsappNumber: typeof vars.whatsappNumber === "string" ? vars.whatsappNumber : "+919000000001",
    });
    return { nextNodeId: node.branches?.[matched ? "yes" : "no"] ?? node.next ?? null, trail: { matched } };
  }
  const rules = getConfig<ConditionRule[]>(node, "rules", []);
  const fallback = getConfig<string | undefined>(node, "default", node.next);

  const lookup = (path: string): unknown => {
    const parts = path.split(".");
    let cur: unknown = { ...vars, triggerText };
    for (const p of parts) {
      if (cur && typeof cur === "object" && p in (cur as Record<string, unknown>)) {
        cur = (cur as Record<string, unknown>)[p];
      } else {
        return undefined;
      }
    }
    return cur;
  };

  for (const rule of rules) {
    const value = lookup(rule.path);
    const matches = (() => {
      switch (rule.op) {
        case "equals":
          return String(value).toLowerCase() === String(rule.value).toLowerCase();
        case "contains":
          return String(value ?? "")
            .toLowerCase()
            .includes(String(rule.value).toLowerCase());
        case "startsWith":
          return String(value ?? "")
            .toLowerCase()
            .startsWith(String(rule.value).toLowerCase());
        case "gt":
          return Number(value) > Number(rule.value);
        case "lt":
          return Number(value) < Number(rule.value);
        case "exists":
          return value !== undefined && value !== null && value !== "";
      }
    })();
    if (matches) {
      return { nextNodeId: rule.goto, trail: { matched: rule } };
    }
  }
  return { nextNodeId: fallback ?? null, trail: { matched: null } };
}

const conditionHandler: NodeHandler = {
  type: "CONDITION",
  label: "Branch on condition",
  async run(node, ctx) {
    const fields = node.config.conditions === undefined ? undefined : await loadConditionFields({
      tenantId: ctx.tenantId, contactId: ctx.contactId, conversationId: ctx.conversationId,
      message: ctx.triggerText, conditions: [node.config.conditions], answers: ctx.vars,
    });
    return evaluateCondition(node, ctx.vars, ctx.triggerText, fields);
  },
};

// ----------------------------------------------------------------------------
// DELAY — suspends the run until `resumeAt`
// ----------------------------------------------------------------------------

const delayHandler: NodeHandler = {
  type: "DELAY",
  label: "Wait",
  async run(node): Promise<NodeRunResult> {
    const seconds = getConfig<number>(node, "seconds", 60);
    const resumeAt = new Date(Date.now() + Math.max(1, seconds) * 1000);
    return {
      nextNodeId: node.next ?? null,
      waitUntil: resumeAt,
      trail: { delaySeconds: seconds, resumeAt: resumeAt.toISOString() },
    };
  },
};

// ----------------------------------------------------------------------------
// ADD_TAG — tags the current contact
// ----------------------------------------------------------------------------

const addTagHandler: NodeHandler = {
  type: "ADD_TAG",
  label: "Add tag to contact",
  async run(node, ctx): Promise<NodeRunResult> {
    const tag = getConfig<string>(node, "tag", "");
    if (!tag || !ctx.contactId) {
      return { nextNodeId: node.next ?? null, trail: { skipped: "missing tag or contact" } };
    }
    const c = await prisma.contact.findFirst({ where: { id: ctx.contactId, tenantId: ctx.tenantId } });
    if (!c) return { nextNodeId: node.next ?? null };
    if (c.tags.includes(tag)) {
      return { nextNodeId: node.next ?? null, trail: { tagAlreadyPresent: true } };
    }
    // Push, so a tag added at the same moment is not lost.
    await prisma.contact.updateMany({
      where: { id: c.id, tenantId: ctx.tenantId, NOT: { tags: { has: tag } } },
      data: { tags: { push: tag } },
    });
    void emitWebhookEvent(ctx.tenantId, "CONTACT_TAGGED", { contactId: c.id, phoneNumber: c.phoneNumber, name: c.name, addedTags: [tag], tags: [...c.tags, tag] });
    return { nextNodeId: node.next ?? null, trail: { tagged: tag } };
  },
};

// ----------------------------------------------------------------------------
// AGENT_TRANSFER — assigns conversation to a real agent (round-robin)
// ----------------------------------------------------------------------------

const agentTransferHandler: NodeHandler = {
  type: "AGENT_TRANSFER",
  label: "Transfer to human agent",
  async run(node, ctx): Promise<NodeRunResult> {
    if (!ctx.conversationId) {
      return { nextNodeId: node.next ?? null, trail: { skipped: "no conversation" } };
    }
    const agentId = await pickNextAgent(ctx.tenantId, { conversationId: ctx.conversationId });
    if (!agentId) {
      return { nextNodeId: node.next ?? null, trail: { skipped: "no eligible agent" } };
    }
    await prisma.conversation.update({
      where: { id: ctx.conversationId, tenantId: ctx.tenantId },
      data: {
        agentId,
        // The hand-over is the bot's last step: stay quiet for a day so the teammate and the bot don't both answer.
        ...(node.next ? {} : { chatbotPaused: true, chatbotPausedUntil: new Date(Date.now() + 24 * 3_600_000) }),
      },
    });
    return {
      nextNodeId: node.next ?? null,
      vars: { assignedAgentId: agentId },
      trail: { transferredTo: agentId },
    };
  },
};

// ----------------------------------------------------------------------------
// AI_RESPONSE — generates a reply suggestion and (optionally) sends it
// ----------------------------------------------------------------------------

const aiResponseHandler: NodeHandler = {
  type: "AI_RESPONSE",
  label: "Generate AI reply",
  async run(node, ctx): Promise<NodeRunResult> {
    if (!ctx.conversationId || !ctx.contactId) {
      return { nextNodeId: node.next ?? null, trail: { skipped: "no conversation context" } };
    }
    const autoSend = getConfig<boolean>(node, "autoSend", false);
    // Pull the LAST 30 messages, not the first 30. On long-lived
    // conversations the AI needs recent context to draft a relevant
    // reply; the original greeting is useless. desc + take, then
    // reverse before handing to the suggester.
    const conversation = await prisma.conversation.findFirst({
      where: { id: ctx.conversationId, tenantId: ctx.tenantId },
      include: {
        contact: { select: { name: true } },
        tenant: { select: { name: true } },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 30,
          select: { direction: true, content: true },
        },
      },
    });
    if (!conversation || conversation.messages.length === 0) {
      return { nextNodeId: node.next ?? null, trail: { skipped: "no messages" } };
    }
    const recentMessagesChronological = [...conversation.messages].reverse();
    try {
      const suggestions = await suggestReplies(ctx.tenantId, {
        conversationContext: recentMessagesChronological.map((m) => ({
          direction: m.direction as "INBOUND" | "OUTBOUND",
          content: m.content,
        })),
        contactName: conversation.contact.name,
        businessName: conversation.tenant.name,
      });
      const chosen = suggestions[0];
      if (!chosen) {
        return { nextNodeId: node.next ?? null, trail: { skipped: "no suggestion" } };
      }
      if (autoSend) {
        // Dispatch through the MESSAGE node logic by mutating config.
        // Cheaper than re-implementing: call messageHandler directly.
        const synthetic: FlowNode = {
          id: `${node.id}:autosend`,
          type: "MESSAGE",
          config: { text: chosen.text },
          next: node.next,
        };
        const result = await messageHandler.run(synthetic, ctx);
        return {
          ...result,
          vars: { aiSuggestion: chosen.text },
          trail: { ...(result.trail ?? {}), aiAutoSent: true },
        };
      }
      return {
        nextNodeId: node.next ?? null,
        vars: { aiSuggestion: chosen.text, aiSuggestions: suggestions },
        trail: { suggested: chosen.tone },
      };
    } catch (err) {
      // Likely missing ANTHROPIC_API_KEY — graceful degrade.
      return {
        nextNodeId: node.next ?? null,
        trail: { aiError: (err as Error).message },
      };
    }
  },
};

// ----------------------------------------------------------------------------
// WEBHOOK — POSTs the run context to an external URL, captures response in vars
// ----------------------------------------------------------------------------

interface WebhookConfig {
  url: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: Record<string, unknown> | string;
  timeoutMs?: number;
  /** Path to map the JSON response into. Default "webhookResponse". */
  responseVar?: string;
  /** Copy fields from the JSON response into variables, e.g. {path: "data.status", var: "orderStatus"}. */
  responseMappings?: Array<{ path?: string; var?: string }>;
}

const MAPPED_VAR = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;

/** Pick mapped response fields. Exported for tests. */
export function mapResponseFields(parsed: unknown, mappings: WebhookConfig["responseMappings"]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const mapping of Array.isArray(mappings) ? mappings.slice(0, 20) : []) {
    const name = String(mapping?.var ?? "").trim();
    const path = String(mapping?.path ?? "").trim();
    if (!MAPPED_VAR.test(name) || !path) continue;
    const value = getPath(parsed, path);
    out[name] = value === undefined ? "" : value;
  }
  return out;
}

const isJson = (contentType: string) => /[/+]json\b/i.test(contentType);

/** Headers and body shared by the two steps that call an outside address. */
function outsideRequest(cfg: { headers?: unknown; body?: unknown }, method: string, ctx: FlowExecutionContext) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  for (const [name, value] of Object.entries((cfg.headers ?? {}) as Record<string, unknown>)) {
    if (!name.trim() || typeof value !== "string") continue;
    if (name.trim().toLowerCase() === "content-type") delete headers["Content-Type"];
    headers[name.trim()] = interpolate(value, ctx.vars);
  }
  if (method === "GET" || method === "DELETE") return { headers, body: undefined };
  const { body } = cfg;
  if (typeof body === "string" && body.trim()) {
    return { headers, body: /^\s*[[{]/.test(body) ? interpolateJson(body, ctx.vars) : interpolate(body, ctx.vars) };
  }
  if (body && typeof body === "object") return { headers, body: interpolateJson(JSON.stringify(body), ctx.vars) };
  return { headers, body: JSON.stringify({ vars: ctx.vars, contactId: ctx.contactId }) };
}

const webhookHandler: NodeHandler = {
  type: "WEBHOOK",
  label: "Call external webhook",
  async run(node, ctx): Promise<NodeRunResult> {
    const cfg = (node.config ?? {}) as unknown as WebhookConfig;
    if (!cfg.url) {
      throw new FlowRuntimeError("WEBHOOK node missing 'url' config", node.id);
    }
    const method = cfg.method ?? "POST";
    const timeout = Math.min(cfg.timeoutMs ?? 5000, 15000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const url = interpolateUrl(cfg.url, ctx.vars);
      const res = await requestFlowUrl(url, {
        method,
        ...outsideRequest(cfg, method, ctx),
        signal: controller.signal,
      });
      const parsed = isJson(res.contentType) ? parseFlowResponseJson(res.body) : res.body;
      const varKey = cfg.responseVar ?? "webhookResponse";
      const ok = res.status >= 200 && res.status < 300;
      // Success/error outputs are optional; flows without them keep following `next`.
      const target = ok ? node.branches?.success ?? node.next : node.branches?.error ?? node.next;
      return {
        nextNodeId: target ?? null,
        vars: { [varKey]: parsed, webhookStatus: res.status, ...(ok ? mapResponseFields(parsed, cfg.responseMappings) : {}) },
        trail: { status: res.status, url, outcome: ok ? "success" : "error" },
      };
    } catch (err) {
      return {
        nextNodeId: node.branches?.error ?? node.next ?? null,
        vars: { webhookError: (err as Error).message },
        trail: { error: (err as Error).message, outcome: "error" },
      };
    } finally {
      clearTimeout(timer);
    }
  },
};

// ----------------------------------------------------------------------------
// Outbound content nodes (media + interactive) share one send pipeline:
// opt-out / WABA / throttle / wallet / send / debit / conversation-log. The
// caller supplies the type-specific provider `send`; everything else is common.
// ----------------------------------------------------------------------------

const chatbotSenderSkip: Record<ChatbotSenderFailure, string> = {
  conversation_unavailable: "WhatsApp conversation unavailable",
  number_unavailable: "WhatsApp number unavailable",
  no_waba: "WABA not configured",
  primary_required: "This step requires the primary WhatsApp number",
  token_decrypt_failed: "WABA access token failed to decrypt",
};

async function sendContentNode(
  node: FlowNode,
  ctx: FlowExecutionContext,
  opts: {
    nodeType: string;
    contact?: SendContact;
    /** Text stored on the logged outbound Message row. */
    logContent: string;
    templateId?: string;
    /** Vars merged into the run context on success. */
    vars?: Record<string, unknown>;
    requireMatchingConversation?: boolean;
    primaryOnly?: boolean;
    /** Extra trail metadata on success. */
    trail?: Record<string, unknown>;
    /** Type-specific provider send; resolves to the provider message id. */
    send: (creds: {
      tenantId: string;
      phoneNumberId: string;
      accessToken: string;
      metaBillingDirect: boolean;
      to: string;
    }) => Promise<string>;
  },
): Promise<NodeRunResult> {
  if (!ctx.contactId) {
    throw new FlowRuntimeError(`${opts.nodeType} requires a contactId`, node.id);
  }
  const contact = opts.contact ?? await prisma.contact.findUnique({ where: { id: ctx.contactId, tenantId: ctx.tenantId } });
  if (!contact || contact.optedOut) {
    return { nextNodeId: node.next ?? null, trail: { skipped: "contact opted out or missing" } };
  }

  if (!opts.templateId && windowFallbackNodeTypes.has(node.type) && await hasClosedReplyWindow(node, ctx, contact.id)) {
    const fallback = node.config.fallbackTemplateId;
    if (typeof fallback !== "string" || !fallback) {
      return { nextNodeId: null, trail: { skipped: "WhatsApp reply window closed" } };
    }
    return sendMessageFallback(node, { ...ctx, vars: { ...contactMessageVariables(contact), ...ctx.vars } }, fallback, contact);
  }

  if (opts.requireMatchingConversation && !ctx.conversationId) {
    return { nextNodeId: null, trail: { skipped: "Reply buttons require an existing WhatsApp conversation" } };
  }
  const sender = await resolveChatbotSender({ ...ctx, contactId: ctx.contactId }, {
    primaryOnly: opts.primaryOnly,
  });
  if ("reason" in sender) {
    return {
      nextNodeId: opts.requireMatchingConversation ? null : node.next ?? null,
      trail: { skipped: chatbotSenderSkip[sender.reason] },
    };
  }

  const gate = await canSendNow(ctx.tenantId, { phoneNumberId: sender.phoneNumberId });
  if (!gate.allowed) {
    return { nextNodeId: node.next ?? null, trail: { skipped: `throttled: ${gate.reason}` } };
  }
  const billing = await resolveWhatsAppMessageBilling(ctx.tenantId, sender);

  try {
    await assertCanAffordMessage(ctx.tenantId, billing);
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 402) {
      return { nextNodeId: node.next ?? null, trail: { skipped: `unfunded: ${err.message}` } };
    }
    throw err;
  }

  try {
    const metaMessageId = await opts.send({
      ...billing,
      ...sender,
      tenantId: ctx.tenantId,
      to: contact.phoneNumber.replace(/^\+/, ""),
    });
    await recordSend(ctx.tenantId, { phoneNumberId: sender.phoneNumberId });
    await debitMessage(ctx.tenantId, metaMessageId, {
      ...billing,
      reason: `Flow ${opts.nodeType} node ${node.id}`,
    });

    let conversationId = ctx.conversationId;
    if (conversationId) {
      await prisma.message.create({
        data: {
          conversationId,
          direction: MessageDirection.OUTBOUND,
          status: MessageStatus.SENT,
          content: opts.logContent,
          templateId: opts.templateId,
          metaMessageId,
          aiGenerated: false,
        },
      });
    } else {
      // Resolve the same number and thread that the inbound reply will use.
      const message = await recordOutboundWhatsAppMessage({
        tenantId: ctx.tenantId,
        contactId: contact.id,
        phoneNumberId: sender.phoneNumberId,
        content: opts.logContent,
        templateId: opts.templateId,
        metaMessageId,
      });
      conversationId = message.conversationId;
    }

    return {
      nextNodeId: node.next ?? null,
      vars: opts.vars,
      replyConversationId: conversationId,
      trail: { sent: true, ...(opts.trail ?? {}) },
    };
  } catch (err) {
    if (err instanceof ApiError) {
      return { nextNodeId: node.next ?? null, trail: { error: err.message, code: err.code } };
    }
    throw err;
  }
}

// ----------------------------------------------------------------------------
// IMAGE / VIDEO / DOCUMENT — send a link-based WhatsApp media message.
// ----------------------------------------------------------------------------

function makeMediaHandler(
  type: string,
  mediaType: WhatsAppMediaKind,
  label: string,
): NodeHandler {
  return {
    type,
    label,
    async run(node, ctx): Promise<NodeRunResult> {
      const link = interpolate(getConfig<string>(node, "mediaUrl", ""), ctx.vars).trim();
      if (!link) {
        throw new FlowRuntimeError(`${type} node missing 'mediaUrl' config`, node.id);
      }
      const caption =
        interpolate(getConfig<string>(node, "caption", ""), ctx.vars).trim() || undefined;
      const filename =
        mediaType === "document"
          ? getConfig<string>(node, "filename", "").trim() || undefined
          : undefined;
      return sendContentNode(node, ctx, {
        nodeType: type,
        logContent: caption ?? `[${mediaType}] ${link}`,
        vars: { lastMediaUrl: link },
        trail: { mediaType },
        send: (sender) =>
          sendWhatsAppMedia({
            ...sender,
            mediaType,
            link,
            caption,
            filename,
          }),
      });
    },
  };
}

const imageHandler = makeMediaHandler("IMAGE", "image", "Send image");
const videoHandler = makeMediaHandler("VIDEO", "video", "Send video");
const documentHandler = makeMediaHandler("DOCUMENT", "document", "Send document");
const audioHandler = makeMediaHandler("AUDIO", "audio", "Send audio");

// STICKER — a WebP sticker by public URL.
const stickerHandler: NodeHandler = {
  type: "STICKER",
  label: "Send sticker",
  async run(node, ctx): Promise<NodeRunResult> {
    const link = interpolate(getConfig<string>(node, "mediaUrl", ""), ctx.vars).trim();
    if (!link) throw new FlowRuntimeError("STICKER node missing 'mediaUrl' config", node.id);
    return sendContentNode(node, ctx, {
      nodeType: "STICKER",
      logContent: "[sticker]",
      trail: { sticker: true },
      send: (sender) => sendWhatsAppSticker({ ...sender, link }),
    });
  },
};

// LOCATION — a map pin with an optional name and address.
const locationHandler: NodeHandler = {
  type: "LOCATION",
  label: "Send location",
  async run(node, ctx): Promise<NodeRunResult> {
    const location = readFlowLocation(node.config);
    if (!location) {
      throw new FlowRuntimeError("LOCATION node needs a valid latitude and longitude", node.id);
    }
    const { latitude, longitude } = location;
    const name = interpolate(getConfig<string>(node, "name", ""), ctx.vars).trim() || undefined;
    const address = interpolate(getConfig<string>(node, "address", ""), ctx.vars).trim() || undefined;
    return sendContentNode(node, ctx, {
      nodeType: "LOCATION",
      logContent: `[location] ${name ?? `${latitude},${longitude}`}`,
      trail: { location: true },
      send: (sender) => sendWhatsAppLocation({ ...sender, latitude, longitude, name, address }),
    });
  },
};

// CONTACT_CARD — share up to five phone contacts.
const contactCardHandler: NodeHandler = {
  type: "CONTACT_CARD",
  label: "Send contact card",
  async run(node, ctx): Promise<NodeRunResult> {
    const raw = getConfig<unknown[]>(node, "contacts", []);
    const contacts = (Array.isArray(raw) ? raw : []).slice(0, 5).flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const c = item as Record<string, unknown>;
      const name = interpolate(String(c.name ?? ""), ctx.vars).trim();
      const phone = interpolate(String(c.phone ?? ""), ctx.vars).replace(/[^\d+]/g, "");
      if (!name || phone.replace(/\D/g, "").length < 6) return [];
      const email = interpolate(String(c.email ?? ""), ctx.vars).trim() || undefined;
      const organization = interpolate(String(c.organization ?? ""), ctx.vars).trim() || undefined;
      return [{ name, phone, email, organization }];
    });
    if (contacts.length === 0) {
      throw new FlowRuntimeError("CONTACT_CARD needs at least one contact with a name and phone", node.id);
    }
    return sendContentNode(node, ctx, {
      nodeType: "CONTACT_CARD",
      logContent: `[contact] ${contacts.map((c) => c.name).join(", ")}`,
      trail: { contacts: contacts.length },
      send: (sender) => sendWhatsAppContacts({ ...sender, contacts }),
    });
  },
};

// ----------------------------------------------------------------------------
// BUTTONS — interactive reply buttons (1–3). LIST — single-choice menu (1–10).
// WhatsApp enforces tight length caps, so ids/titles are clamped defensively.
// ----------------------------------------------------------------------------

export function renderReplyButtons(node: FlowNode, vars: Record<string, unknown>) {
  const body = interpolate(getConfig<string>(node, "body", ""), vars).trim();
  if (!body) throw new FlowRuntimeError("BUTTONS node missing 'body' config", node.id);
  const raw = getConfig<Array<{ id?: string; title?: string }>>(node, "buttons", []);
  const buttons: InteractiveButton[] = (Array.isArray(raw) ? raw : [])
    .map((button, index) => ({
      id: (typeof button?.id === "string" && button.id ? button.id : `btn_${index + 1}`).slice(0, 256),
      title: interpolate(String(button?.title ?? ""), vars).trim().slice(0, 20),
    }))
    .filter((button) => button.title)
    .slice(0, 3);
  if (buttons.length === 0) {
    throw new FlowRuntimeError("BUTTONS node needs at least one button with a title", node.id);
  }
  return { body, buttons };
}

/**
 * Give each choice a one-time id and wait for the tap, so buttons and lists
 * can open a separate path per choice. Without waiting, ids stay as saved.
 */
function choicePrompt<T extends { id: string; title: string }>(node: FlowNode, options: T[]) {
  const branching = waitsForButtonReply(node);
  const promptId = randomUUID();
  const choices = branching ? options.map((option, index) => ({ ...option, id: `nxb_${promptId}_${index + 1}` })) : options;
  const finish = (result: NodeRunResult): NodeRunResult => {
    // Reply branches require a successful prompt send. A rejected send cannot
    // complete the menu or wait for a reply to choices the contact never got.
    if (branching && typeof result.trail?.error === "string") {
      return { ...result, nextNodeId: null, status: "FAILED" };
    }
    if (!branching || result.trail?.sent !== true || result.trail.templateName) return result;
    return {
      ...result,
      nextNodeId: null,
      waitForReply: true,
      waitUntil: new Date(Date.now() + 24 * 60 * 60 * 1000),
      trail: {
        ...result.trail,
        waiting: true,
        promptButtons: Object.fromEntries(choices.map((choice, index) => [choice.id, { id: options[index].id, title: options[index].title }])),
      },
    };
  };
  return { branching, choices, finish };
}

const buttonsHandler: NodeHandler = {
  type: "BUTTONS",
  label: "Send reply buttons",
  async run(node, ctx): Promise<NodeRunResult> {
    const { body, buttons } = renderReplyButtons(node, ctx.vars);
    const { branching, choices, finish } = choicePrompt(node, buttons);
    const header = interpolate(getConfig<string>(node, "header", ""), ctx.vars).trim().slice(0, 60) || undefined;
    const footer = interpolate(getConfig<string>(node, "footer", ""), ctx.vars).trim().slice(0, 60) || undefined;
    const result = await sendContentNode(node, ctx, {
      nodeType: "BUTTONS",
      logContent: body,
      requireMatchingConversation: branching,
      trail: { buttons: buttons.length },
      send: (sender) =>
        sendWhatsAppButtons({
          ...sender,
          body,
          buttons: choices,
          header,
          footer,
        }),
    });
    return finish(result);
  },
};

export function renderListMenu(node: FlowNode, vars: Record<string, unknown>) {
  const body = interpolate(getConfig<string>(node, "body", ""), vars).trim();
  if (!body) throw new FlowRuntimeError("LIST node missing 'body' config", node.id);
  const buttonLabel = interpolate(getConfig<string>(node, "buttonLabel", "Menu"), vars).trim().slice(0, 20) || "Menu";
  const raw = getConfig<Array<{ id?: string; title?: string; description?: string }>>(node, "rows", []);
  const rows: InteractiveRow[] = (Array.isArray(raw) ? raw : [])
    .map((row, index) => ({
      id: (typeof row?.id === "string" && row.id ? row.id : `row_${index + 1}`).slice(0, 200),
      title: interpolate(String(row?.title ?? ""), vars).trim().slice(0, 24),
      description: row?.description ? interpolate(String(row.description), vars).trim().slice(0, 72) || undefined : undefined,
    }))
    .filter((row) => row.title)
    .slice(0, 10);
  if (rows.length === 0) throw new FlowRuntimeError("LIST node needs at least one row with a title", node.id);
  return { body, buttonLabel, rows };
}

const listHandler: NodeHandler = {
  type: "LIST",
  label: "Send list menu",
  async run(node, ctx): Promise<NodeRunResult> {
    const { body, buttonLabel, rows } = renderListMenu(node, ctx.vars);
    const { branching, choices, finish } = choicePrompt(node, rows);
    const header = interpolate(getConfig<string>(node, "header", ""), ctx.vars).trim().slice(0, 60) || undefined;
    const footer = interpolate(getConfig<string>(node, "footer", ""), ctx.vars).trim().slice(0, 60) || undefined;
    const sectionTitle =
      interpolate(getConfig<string>(node, "sectionTitle", ""), ctx.vars).trim().slice(0, 24) || undefined;
    const result = await sendContentNode(node, ctx, {
      nodeType: "LIST",
      logContent: body,
      requireMatchingConversation: branching,
      trail: { rows: rows.length },
      send: (sender) =>
        sendWhatsAppList({
          ...sender,
          body,
          buttonLabel,
          rows: choices,
          header,
          footer,
          sectionTitle,
        }),
    });
    return finish(result);
  },
};

// CTA_URL — interactive message with a single button that opens a URL.
const ctaUrlHandler: NodeHandler = {
  type: "CTA_URL",
  label: "Send URL button",
  async run(node, ctx): Promise<NodeRunResult> {
    const body = interpolate(getConfig<string>(node, "body", ""), ctx.vars).trim();
    if (!body) {
      throw new FlowRuntimeError("CTA_URL node missing 'body' config", node.id);
    }
    const displayText =
      interpolate(getConfig<string>(node, "displayText", "Open"), ctx.vars).trim().slice(0, 20) ||
      "Open";
    const url = interpolate(getConfig<string>(node, "url", ""), ctx.vars).trim();
    if (!url) {
      throw new FlowRuntimeError("CTA_URL node missing 'url' config", node.id);
    }
    const header = interpolate(getConfig<string>(node, "header", ""), ctx.vars).trim().slice(0, 60) || undefined;
    const footer = interpolate(getConfig<string>(node, "footer", ""), ctx.vars).trim().slice(0, 60) || undefined;
    return sendContentNode(node, ctx, {
      nodeType: "CTA_URL",
      logContent: `${body} (${displayText} → ${url})`,
      trail: { url },
      send: (sender) =>
        sendWhatsAppCtaUrl({
          ...sender,
          body,
          displayText,
          url,
          header,
          footer,
        }),
    });
  },
};

// CATALOG — send the full product catalog (Meta catalog_message) with a
// thumbnail product.
const catalogHandler: NodeHandler = {
  type: "CATALOG",
  label: "Send product catalog",
  async run(node, ctx): Promise<NodeRunResult> {
    const body = interpolate(getConfig<string>(node, "body", ""), ctx.vars).trim();
    if (!body) {
      throw new FlowRuntimeError("CATALOG node missing 'body' config", node.id);
    }
    const thumbnailProductId = getConfig<string>(node, "thumbnailProductId", "").trim();
    if (!thumbnailProductId) {
      throw new FlowRuntimeError(
        "CATALOG node missing 'thumbnailProductId' config",
        node.id,
      );
    }
    const footer = interpolate(getConfig<string>(node, "footer", ""), ctx.vars).trim().slice(0, 60) || undefined;
    return sendContentNode(node, ctx, {
      nodeType: "CATALOG",
      logContent: body,
      trail: { catalog: true },
      send: (sender) =>
        sendWhatsAppCatalog({
          ...sender,
          body,
          thumbnailProductId,
          footer,
        }),
    });
  },
};

// PRODUCT_LIST — the WhatsApp Commerce Bot. Sends an interactive
// Multi-Product Message built from the tenant's commerce catalog so the
// customer browses products and adds to cart in-chat. Config: catalogId
// (a CommerceCatalog with a linked metaCatalogId), body/header/footer.
// Products are the IN_STOCK CatalogProducts of that catalog (capped at
// 30 — Meta's MPM limit).
const productListHandler: NodeHandler = {
  type: "PRODUCT_LIST",
  label: "Send product list (commerce bot)",
  async run(node, ctx): Promise<NodeRunResult> {
    const catalogRowId = getConfig<string>(node, "catalogId", "").trim();
    if (!catalogRowId) {
      throw new FlowRuntimeError("PRODUCT_LIST node missing 'catalogId' config", node.id);
    }
    const headerText =
      interpolate(getConfig<string>(node, "header", "Shop with us"), ctx.vars).trim() ||
      "Shop with us";
    const body =
      interpolate(getConfig<string>(node, "body", "Browse our products and add to cart:"), ctx.vars).trim() ||
      "Browse our products and add to cart:";
    const footer =
      interpolate(getConfig<string>(node, "footer", ""), ctx.vars).trim().slice(0, 60) || undefined;
    const sectionTitle =
      interpolate(getConfig<string>(node, "sectionTitle", "Products"), ctx.vars).trim() ||
      "Products";

    // Resolve the catalog + its Meta catalog id (required for MPM).
    const catalog = await prisma.commerceCatalog.findFirst({
      where: { id: catalogRowId, tenantId: ctx.tenantId },
      select: { metaCatalogId: true },
    });
    if (!catalog?.metaCatalogId) {
      return {
        nextNodeId: node.next ?? null,
        trail: { skipped: "catalog not found or not synced to Meta (no metaCatalogId)" },
      };
    }

    const products = await prisma.catalogProduct.findMany({
      where: { tenantId: ctx.tenantId, catalogId: catalogRowId, availability: "IN_STOCK" },
      select: { retailerId: true },
      take: 30, // Meta MPM caps at 30 items across sections
    });
    if (products.length === 0) {
      return { nextNodeId: node.next ?? null, trail: { skipped: "no in-stock products" } };
    }

    return sendContentNode(node, ctx, {
      nodeType: "PRODUCT_LIST",
      logContent: `[Product list: ${products.length} items]`,
      trail: { productList: true, count: products.length },
      send: (sender) =>
        sendWhatsAppMpm({
          ...sender,
          headerText,
          body,
          footer,
          catalogId: catalog.metaCatalogId!,
          sections: [
            {
              title: sectionTitle,
              productRetailerIds: products.map((p) => p.retailerId),
            },
          ],
        }),
    });
  },
};

// API_CONTROLLED_MESSAGE — call an external API and send its returned text as
// a WhatsApp message. The API response is the message content (optionally
// drilled into via responsePath). Outbound fetch is SSRF-guarded + time-boxed.
const apiControlledMessageHandler: NodeHandler = {
  type: "API_CONTROLLED_MESSAGE",
  label: "API-controlled message",
  async run(node, ctx): Promise<NodeRunResult> {
    const rawUrl = getConfig<string>(node, "url", "");
    if (!rawUrl) {
      throw new FlowRuntimeError("API_CONTROLLED_MESSAGE node missing 'url' config", node.id);
    }
    const url = interpolateUrl(rawUrl, ctx.vars);
    const method = (getConfig<string>(node, "method", "GET") || "GET").toUpperCase();
    const responsePath = getConfig<string>(node, "responsePath", "").trim();
    const timeout = Math.min(getConfig<number>(node, "timeoutMs", 5000) || 5000, 15000);

    let messageText = "";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await requestFlowUrl(url, {
        method,
        ...outsideRequest(node.config ?? {}, method, ctx),
        signal: controller.signal,
      });
      // An error page is for the business, never a message to the customer.
      if (res.status < 200 || res.status >= 300) {
        return { nextNodeId: node.next ?? null, trail: { error: `API answered ${res.status}; nothing was sent`, status: res.status } };
      }
      if (isJson(res.contentType)) {
        const picked = getPath(parseFlowResponseJson(res.body), responsePath);
        messageText =
          typeof picked === "string"
            ? picked
            : picked == null
              ? ""
              : JSON.stringify(picked);
      } else {
        messageText = res.body ?? "";
      }
    } catch (err) {
      return {
        nextNodeId: node.next ?? null,
        trail: { error: `api fetch failed: ${(err as Error).message}` },
      };
    } finally {
      clearTimeout(timer);
    }

    messageText = messageText.trim().slice(0, 4096);
    if (!messageText) {
      return { nextNodeId: node.next ?? null, trail: { skipped: "API returned empty message" } };
    }

    return sendContentNode(node, ctx, {
      nodeType: "API_CONTROLLED_MESSAGE",
      logContent: messageText,
      vars: { apiMessage: messageText },
      trail: { apiControlled: true },
      send: (sender) => sendWhatsAppText({ ...sender, body: messageText }),
    });
  },
};

// PAYMENT — WhatsApp Pay order_details request (line items + a payment
// configuration set up in Business Manager). Requires a payments-enabled WABA.
const paymentHandler: NodeHandler = {
  type: "PAYMENT",
  label: "Send payment request",
  async run(node, ctx): Promise<NodeRunResult> {
    const body = interpolate(getConfig<string>(node, "body", ""), ctx.vars).trim();
    if (!body) {
      throw new FlowRuntimeError("PAYMENT node missing 'body' config", node.id);
    }
    const paymentConfiguration = getConfig<string>(node, "paymentConfiguration", "").trim();
    if (!paymentConfiguration) {
      throw new FlowRuntimeError(
        "PAYMENT node missing 'paymentConfiguration' config",
        node.id,
      );
    }
    const currency =
      (getConfig<string>(node, "currency", "INR").trim() || "INR").toUpperCase();
    const referenceId =
      getConfig<string>(node, "referenceId", "").trim() || `order_${Date.now().toString(36)}`;
    const rawItems = getConfig<Array<{ name?: string; amount?: unknown; quantity?: unknown }>>(
      node,
      "items",
      [],
    );
    const items = rawItems
      .map((it) => ({
        name: interpolate(String(it.name ?? ""), ctx.vars).trim(),
        amount: Number(it.amount) || 0,
        quantity: Math.max(1, Math.floor(Number(it.quantity) || 1)),
      }))
      .filter((it) => it.name && it.amount > 0);
    if (items.length === 0) {
      throw new FlowRuntimeError(
        "PAYMENT node needs at least one item with a name and amount",
        node.id,
      );
    }
    const footer = interpolate(getConfig<string>(node, "footer", ""), ctx.vars).trim().slice(0, 60) || undefined;
    return sendContentNode(node, ctx, {
      nodeType: "PAYMENT",
      logContent: body,
      trail: { payment: true, items: items.length },
      send: (sender) =>
        sendWhatsAppOrderDetails({
          ...sender,
          body,
          footer,
          referenceId,
          currency,
          paymentConfiguration,
          items,
        }),
    });
  },
};

// ASK_QUESTION — send a question, wait for the reply, validate it and save it.
// Replies are checked in flowWait.service (resumeWaitingFlowRuns). Outputs:
// branches.answered (or next), branches.gave_up after the retries, and
// branches.timeout when the wait expires.
const ASK_MAX_TIMEOUT_SECONDS = 30 * 86400;

function askTimeout(node: FlowNode): Date | undefined {
  const seconds = Number(getConfig<unknown>(node, "timeoutSeconds", 0)) || 0;
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > ASK_MAX_TIMEOUT_SECONDS) {
    throw new FlowRuntimeError("Reply timeout must be between 0 and 2592000 seconds.", node.id);
  }
  return seconds > 0 ? new Date(Date.now() + seconds * 1000) : undefined;
}

export function askVariable(node: FlowNode): string {
  const name = getConfig<string>(node, "saveAs", "").trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(name)) {
    throw new FlowRuntimeError("Ask steps need a variable name to save the answer in", node.id);
  }
  return name;
}

/** The text sent for an ASK_QUESTION, including numbered choices. Exported for the retry path. */
export function askQuestionText(node: FlowNode, vars: Record<string, unknown>): string {
  const question = interpolate(getConfig<string>(node, "question", ""), vars).trim();
  const rules = readAnswerRules(node.config ?? {});
  if (rules.kind !== "choice" || !rules.options?.length) return question;
  return `${question}\n\n${rules.options.map((option, i) => `${i + 1}. ${option}`).join("\n")}`;
}

const askQuestionHandler: NodeHandler = {
  type: "ASK_QUESTION",
  label: "Ask question",
  async run(node, ctx): Promise<NodeRunResult> {
    askVariable(node);
    const retries = Number(getConfig<unknown>(node, "retries", 2));
    if (!Number.isInteger(retries) || retries < 0 || retries > MAX_RETRIES) {
      throw new FlowRuntimeError(`Retries must be between 0 and ${MAX_RETRIES}`, node.id);
    }
    const text = askQuestionText(node, ctx.vars);
    if (!text) throw new FlowRuntimeError("ASK_QUESTION node missing 'question' config", node.id);
    const waitUntil = askTimeout(node);
    const sent = await sendContentNode(node, ctx, {
      nodeType: "ASK_QUESTION",
      logContent: text,
      trail: { asked: true },
      send: (sender) => sendWhatsAppText({ ...sender, body: text }),
    });
    if (!sent.trail?.sent) return { ...sent, status: "FAILED" };
    return { ...sent, waitForReply: true, waitUntil, vars: { askAttempts: 0 }, trail: { ...sent.trail, waiting: true } };
  },
};

const askLocationHandler: NodeHandler = {
  type: "ASK_LOCATION",
  label: "Ask for location",
  async run(node, ctx): Promise<NodeRunResult> {
    askVariable(node);
    const body = interpolate(getConfig<string>(node, "question", ""), ctx.vars).trim() || "Please share your location.";
    const waitUntil = askTimeout(node);
    const sent = await sendContentNode(node, ctx, {
      nodeType: "ASK_LOCATION",
      logContent: body,
      trail: { asked: true },
      send: (sender) => sendWhatsAppLocationRequest({ ...sender, body }),
    });
    if (!sent.trail?.sent) return { ...sent, status: "FAILED" };
    return { ...sent, waitForReply: true, waitUntil, vars: { askAttempts: 0 }, trail: { ...sent.trail, waiting: true } };
  },
};

// BOOK_APPOINTMENT — offer free times as a list, hold the picked time, confirm
// with buttons, then book under the booking lock. Replies are handled in
// bookingResume.ts. Outputs: booked (or next), no_time, gave_up, timeout.
export interface BookingOffer { startsAt: string; label: string }

export function bookingSlotLabel(localDate: string, localTime: string): string {
  const day = new Date(`${localDate}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return `${day}, ${localTime}`.slice(0, 24);
}

/** Send up to 10 free times as a WhatsApp list. Exported for the reply handler. */
export async function sendBookingTimes(node: FlowNode, ctx: FlowExecutionContext, offers: BookingOffer[], intro?: string): Promise<NodeRunResult> {
  const body = (intro ?? interpolate(getConfig<string>(node, "question", ""), ctx.vars).trim()) || "Choose a time that suits you.";
  const rows: InteractiveRow[] = offers.slice(0, 10).map((o) => ({ id: `book:${o.startsAt}`, title: o.label }));
  return sendContentNode(node, ctx, {
    nodeType: "BOOK_APPOINTMENT",
    logContent: body,
    trail: { offered: rows.length },
    send: (sender) => sendWhatsAppList({ ...sender, body, buttonLabel: "See times", rows, sectionTitle: "Free times" }),
  });
}

/** Ask the customer to confirm the held time. */
export async function sendBookingConfirm(node: FlowNode, ctx: FlowExecutionContext, label: string, holdMinutes: number): Promise<NodeRunResult> {
  const body = `${label} is held for you for ${holdMinutes} minutes. Shall I book it?`;
  return sendContentNode(node, ctx, {
    nodeType: "BOOK_APPOINTMENT",
    logContent: body,
    trail: { confirming: true },
    send: (sender) => sendWhatsAppButtons({ ...sender, body, buttons: [{ id: "book:confirm", title: "Confirm" }, { id: "book:change", title: "Other time" }] }),
  });
}

const bookAppointmentHandler: NodeHandler = {
  type: "BOOK_APPOINTMENT",
  label: "Book appointment",
  async run(node, ctx): Promise<NodeRunResult> {
    if (!ctx.contactId) return { nextNodeId: node.branches?.no_time ?? null, trail: { skipped: "no contact" } };
    const { listFreeSlots } = await import("../booking.service");
    const days = Math.min(30, Math.max(1, Number(getConfig<unknown>(node, "days", 7)) || 7));
    const serviceId = getConfig<string>(node, "serviceId", "").trim() || null;
    // ADR-091: an optional fixed person. If they no longer take bookings (or
    // don't do this service), offer anyone free instead.
    const wanted = getConfig<string>(node, "staffUserId", "").trim() || null;
    let found = await listFreeSlots(ctx.tenantId, { serviceId, days, ...(wanted ? { staffUserId: wanted } : {}) });
    const staffFallback = !!wanted && !found.staff.some((s) => s.userId === wanted);
    if (staffFallback) found = await listFreeSlots(ctx.tenantId, { serviceId, days });
    const { settings, slots } = found;
    const staffUserId = wanted && !staffFallback ? wanted : null;
    if (!settings.configured) throw new FlowRuntimeError("Save appointment availability before using Book appointment.", node.id);
    if (!serviceId && !settings.defaultServiceId) throw new FlowRuntimeError("Choose a service on the step or a default service in Availability.", node.id);
    if (!settings.selfBookingEnabled || slots.length === 0) {
      return { nextNodeId: node.branches?.no_time ?? null, vars: { bookingOutcome: "no_time" }, trail: { noTime: true, ...(staffFallback ? { staffFallback: true } : {}) } };
    }
    const offers = slots.slice(0, 10).map((s) => ({ startsAt: s.startsAt, label: bookingSlotLabel(s.localDate, s.localTime) }));
    const sent = await sendBookingTimes(node, ctx, offers);
    if (!sent.trail?.sent) return { ...sent, status: "FAILED" };
    const minutes = Number(getConfig<unknown>(node, "timeoutMinutes", 60)) || 0;
    return {
      ...sent,
      nextNodeId: node.next ?? null,
      waitForReply: true,
      waitUntil: minutes > 0 ? new Date(Date.now() + Math.min(minutes, 1440) * 60_000) : undefined,
      vars: { __booking: { stage: "choose", offers, serviceId, attempts: 0, ...(staffUserId ? { staffUserId } : {}) } },
      trail: { ...sent.trail, waiting: true, ...(staffFallback ? { staffFallback: true } : {}) },
    };
  },
};

// LINK_BOT — hand off the conversation to another bot (flow). The node just
// emits the target id; the engine completes this run and starts the target
// flow for the same contact (with a depth guard against handoff cycles).
const linkBotHandler: NodeHandler = {
  type: "LINK_BOT",
  label: "Link to another bot",
  async run(node): Promise<NodeRunResult> {
    const flowId = getConfig<string>(node, "flowId", "").trim();
    if (!flowId) {
      throw new FlowRuntimeError("LINK_BOT node missing 'flowId' config", node.id);
    }
    return {
      nextNodeId: null,
      status: "COMPLETED",
      linkToFlowId: flowId,
      trail: { linkToFlowId: flowId },
    };
  },
};

// SEND_FORM — send a published WhatsApp Form (Meta Flow) to the contact.
// Uses the dedicated form-send pipeline (it mints the flow_token + response
// row). When `waitForSubmission` is set, the run parks WAITING on this node and
// is resumed by resumeFormWaitingRun once the customer submits. Soft-skips (like
// the other content nodes) on missing contact / opt-out / unpublished form /
// unfunded / throttled so a bad config never crashes the whole run.
const sendFormHandler: NodeHandler = {
  type: "SEND_FORM",
  label: "Send WhatsApp form",
  async run(node, ctx): Promise<NodeRunResult> {
    const formId = getConfig<string>(node, "formId", "").trim();
    if (!formId) {
      throw new FlowRuntimeError("SEND_FORM node missing 'formId' config", node.id);
    }
    if (!ctx.contactId) {
      return { nextNodeId: node.next ?? null, trail: { skipped: "no contactId" } };
    }
    const waitForSubmission = Boolean(getConfig<boolean>(node, "waitForSubmission", false));
    const body = interpolate(getConfig<string>(node, "body", ""), ctx.vars).trim() || undefined;
    const ctaLabel =
      interpolate(getConfig<string>(node, "ctaLabel", ""), ctx.vars).trim() || undefined;

    try {
      const { flowToken } = await sendFormMessage({
        tenantId: ctx.tenantId,
        formId,
        conversationId: ctx.conversationId ?? undefined,
        contactId: ctx.contactId,
        bodyText: body,
        ctaLabel,
        flowRunId: waitForSubmission ? ctx.runId : undefined,
        reason: `Flow SEND_FORM node ${node.id}`,
      });
      if (waitForSubmission) {
        return {
          waitForReply: true,
          nextNodeId: node.next ?? null,
          vars: { awaitingFormToken: flowToken, waitingForReply: true },
          trail: { sent: true, waiting: true },
        };
      }
      return { nextNodeId: node.next ?? null, trail: { sent: true } };
    } catch (err) {
      // A bad config (draft form, no WABA, opted-out contact, unfunded) must
      // not crash the run — record it on the trail and continue.
      if (err instanceof ApiError) {
        return { nextNodeId: node.next ?? null, trail: { skipped: err.message } };
      }
      throw err;
    }
  },
};

// ----------------------------------------------------------------------------
// Registry
// ----------------------------------------------------------------------------

export const nodeRegistry: Record<string, NodeHandler> = {
  START: startHandler,
  END: endHandler,
  MESSAGE: messageHandler,
  IMAGE: imageHandler,
  VIDEO: videoHandler,
  DOCUMENT: documentHandler,
  AUDIO: audioHandler,
  STICKER: stickerHandler,
  LOCATION: locationHandler,
  CONTACT_CARD: contactCardHandler,
  ASK_QUESTION: askQuestionHandler,
  ASK_LOCATION: askLocationHandler,
  BOOK_APPOINTMENT: bookAppointmentHandler,
  BUTTONS: buttonsHandler,
  LIST: listHandler,
  CTA_URL: ctaUrlHandler,
  CATALOG: catalogHandler,
  PRODUCT_LIST: productListHandler,
  PAYMENT: paymentHandler,
  LINK_BOT: linkBotHandler,
  API_CONTROLLED_MESSAGE: apiControlledMessageHandler,
  SEND_TEMPLATE: sendTemplateHandler,
  CREATE_LEAD: createLeadHandler,
  CONDITION: conditionHandler,
  DELAY: delayHandler,
  ADD_TAG: addTagHandler,
  AGENT_TRANSFER: agentTransferHandler,
  AI_RESPONSE: aiResponseHandler,
  WEBHOOK: webhookHandler,
  SEND_FORM: sendFormHandler,
  ...aiFlowNodeHandlers,
  ...actionFlowNodeHandlers,
};

/** Palette groups shown in the chatbot builder. Unlisted types fall under "Other". */
const NODE_CATEGORIES: Record<string, string> = {
  BUTTONS: "Ask", LIST: "Ask", ASK_QUESTION: "Ask", ASK_LOCATION: "Ask", SEND_FORM: "Ask", WAIT_FOR_REPLY: "Ask",
  MESSAGE: "Messages", CTA_URL: "Messages", SEND_TEMPLATE: "Messages", API_CONTROLLED_MESSAGE: "Messages",
  IMAGE: "Media", VIDEO: "Media", AUDIO: "Media", DOCUMENT: "Media", STICKER: "Media", LOCATION: "Media", CONTACT_CARD: "Media",
  START: "Logic", END: "Logic", CONDITION: "Logic", SWITCH: "Logic", FILTER: "Logic", DELAY: "Logic",
  LINK_BOT: "Logic", GO_TO_STEP: "Logic", AB_SPLIT: "Logic", RANDOMIZER: "Logic", BUSINESS_HOURS_CHECK: "Logic",
  CATALOG: "Sell", PRODUCT_LIST: "Sell", PAYMENT: "Sell", PAYMENT_LINK: "Sell", LOOKUP_ORDER: "Sell",
  BOOK_APPOINTMENT: "Sell", CREATE_LEAD: "Sell", MOVE_DEAL_STAGE: "Sell",
  AGENT_TRANSFER: "Team", ASSIGN: "Team", ADD_NOTE: "Team", NOTIFY_AGENT: "Team", SET_CHAT_STATUS: "Team",
  AI_ROUTE_BEST_AGENT: "Team",
  SET_VARIABLE: "Data", ADD_TAG: "Data", REMOVE_TAG: "Data", UPDATE_CONTACT: "Data", WEBHOOK: "Data",
  SAVE_WHATSAPP_NUMBER: "Data", SHEETS_ADD_ROW: "Data",
};

export function listNodeTypes(): Array<{ type: string; label: string; category: string }> {
  return Object.values(nodeRegistry).map((h) => ({
    type: h.type,
    label: h.label,
    category: NODE_CATEGORIES[h.type] ?? (h.type.startsWith("AI_") ? "AI" : "Other"),
  }));
}

/** Preview only nodes whose behavior can be determined without live data. */
export function previewFlowNode(node: FlowNode, vars: Record<string, unknown>, triggerText?: string): {
  nextNodeId: string | null;
  detail?: string;
  paused?: boolean;
  vars?: Record<string, unknown>;
} {
  const nextNodeId = node.next ?? null;
  const action = previewActionNode(node, vars);
  if (action) return action;
  switch (node.type) {
    case "START":
      return { nextNodeId };
    case "END":
      return { nextNodeId: null };
    case "CONDITION": {
      const result = evaluateCondition(node, vars, triggerText);
      return {
        nextNodeId: result.nextNodeId,
        detail: result.trail?.matched ? "A rule matched the sample input." : "No rule matched. Followed the default branch.",
      };
    }
    case "SWITCH": {
      const { nextNodeId: target, trail } = evaluateSwitch(node, vars, triggerText);
      return { nextNodeId: target, detail: `${trail.field} evaluated to ${JSON.stringify(trail.key)}.` };
    }
    case "MESSAGE": {
      const message = getConfig<string>(node, "text", "");
      if (!message) throw new FlowRuntimeError("Message text is missing", node.id);
      return { nextNodeId, detail: interpolate(message, { ...contactMessageVariables({ name: "Asha Patel", phoneNumber: "+919000000000" }), ...vars }) };
    }
    case "CTA_URL": {
      const body = interpolate(getConfig<string>(node, "body", ""), vars).trim();
      const url = interpolate(getConfig<string>(node, "url", ""), vars).trim();
      if (!body || !url) throw new FlowRuntimeError("The link button needs message text and a URL.", node.id);
      const label = interpolate(getConfig<string>(node, "displayText", "Open"), vars).trim().slice(0, 20) || "Open";
      return { nextNodeId, detail: `${body}\n[${label}]` };
    }
    case "CATALOG":
    case "PRODUCT_LIST": {
      const catalog = node.type === "CATALOG";
      const setting = catalog ? "thumbnailProductId" : "catalogId";
      if (!getConfig<string>(node, setting, "").trim()) {
        throw new FlowRuntimeError(catalog ? "Choose a catalog thumbnail product." : "Choose a product catalog.", node.id);
      }
      const body = interpolate(getConfig<string>(node, "body", catalog ? "" : "Browse our products and add to cart:"), vars).trim();
      if (!body && catalog) throw new FlowRuntimeError("Enter a message for the product catalog.", node.id);
      return { nextNodeId, detail: `${body || "Browse our products and add to cart:"}\n[${catalog ? "Product catalog" : "Product list"}]` };
    }
    case "SEND_TEMPLATE": {
      const template = getConfig<string>(node, "templateName", "");
      if (!template) throw new FlowRuntimeError("Template name is missing", node.id);
      return { nextNodeId, detail: `Would send template ${interpolate(template, vars)}` };
    }
    case "ADD_TAG": {
      const tag = getConfig<string>(node, "tag", "");
      return { nextNodeId, detail: tag ? `Would add tag ${tag}` : "No tag configured." };
    }
    case "DELAY":
      return { nextNodeId, detail: `Would wait ${Math.max(1, getConfig<number>(node, "seconds", 60))} seconds.` };
    case "ASK_QUESTION":
      return { nextNodeId, paused: true, detail: `Asks: ${askQuestionText(node, vars)}` };
    case "ASK_LOCATION":
      return { nextNodeId, paused: true, detail: "Asks the customer to share their location." };
    case "BOOK_APPOINTMENT":
      return { nextNodeId, paused: true, detail: "Offers free appointment times, holds the chosen one and asks the customer to confirm." };
    case "WAIT_FOR_REPLY": {
      const seconds = getConfig<number>(node, "timeoutSeconds", 0);
      return { nextNodeId, paused: true, detail: seconds > 0
        ? `A live run waits up to ${seconds} seconds, then follows the no-reply setting.`
        : "A live run waits for a reply here." };
    }
    case "WEBHOOK":
      return { nextNodeId, paused: true, detail: "A live run calls the configured webhook here. Its response may change the next steps." };
    default:
      return { nextNodeId, paused: true, detail: "This step needs live data or an action outside the simulator." };
  }
}
