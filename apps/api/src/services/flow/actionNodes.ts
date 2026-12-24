import { paymentLinkHandler } from "./paymentLinkNode";
import { createHash } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { LeadStatus, UserRole } from "@nexaflow/shared";
import { getBusinessHours, isWithinBusinessHours } from "../businessHours.service";
import { findChatAssignee } from "../conversationAccess";
import { pickNextAgent } from "../routing.service";
import { createNotification, notifyTenantRoles } from "../notification.service";
import { interpolate } from "./interpolate";
import { orderLookupHandler } from "./orderLookupNode";
import { FlowRuntimeError, type FlowExecutionContext, type FlowNode, type NodeHandler, type NodeRunResult } from "./types";

/**
 * Logic, data, team and sales steps that act on NexaFlow records rather than
 * sending a WhatsApp message. Every query is scoped by the run's tenantId.
 *
 * Branching steps (AB_SPLIT, RANDOMIZER, BUSINESS_HOURS_CHECK) route through
 * `node.branches`, the same field reply-button branches use in the editor.
 */

const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
const MAX_NOTE_LENGTH = 2000;

function cfg<T>(node: FlowNode, key: string, fallback: T): T {
  const value = node.config?.[key];
  return (value === undefined || value === null ? fallback : value) as T;
}

function text(node: FlowNode, key: string, ctx: FlowExecutionContext): string {
  return interpolate(String(cfg(node, key, "")), ctx.vars).trim();
}

function parseCustomFields(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Write one custom field on a contact in this tenant. Returns false when the contact or key is invalid. */
export async function saveContactField(tenantId: string, contactId: string, key: string, value: string): Promise<boolean> {
  if (!VARIABLE_NAME.test(key)) return false;
  const contact = await prisma.contact.findFirst({
    where: { id: contactId, tenantId },
    select: { id: true, customFields: true },
  });
  if (!contact) return false;
  const fields = { ...parseCustomFields(contact.customFields), [key]: value };
  await prisma.contact.update({
    where: { id: contact.id, tenantId },
    data: { customFields: JSON.stringify(fields) },
  });
  return true;
}

// ---------------------------------------------------------------------------
// Weighted paths — shared by AB_SPLIT (sticky per contact) and RANDOMIZER.
// ---------------------------------------------------------------------------

export interface WeightedPath { id: string; label?: string; weight: number }

export function readPaths(node: FlowNode): WeightedPath[] {
  const raw = cfg<unknown[]>(node, "paths", []);
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const { id, label, weight } = item as Record<string, unknown>;
    const w = Number(weight);
    if (typeof id !== "string" || !id.trim() || !Number.isFinite(w) || w <= 0) return [];
    return [{ id: id.trim(), label: typeof label === "string" ? label : undefined, weight: w }];
  });
}

/** Pick a path for a point in [0, 1). Exported for tests. */
export function pickWeightedPath(paths: WeightedPath[], point: number): WeightedPath | null {
  const total = paths.reduce((sum, p) => sum + p.weight, 0);
  if (total <= 0) return null;
  let cursor = point * total;
  for (const path of paths) {
    if (cursor < path.weight) return path;
    cursor -= path.weight;
  }
  return paths[paths.length - 1] ?? null;
}

/** Deterministic point in [0, 1) so a contact always lands on the same A/B path. */
export function stickyPoint(flowId: string, nodeId: string, contactId: string): number {
  const digest = createHash("sha256").update(`${flowId}:${nodeId}:${contactId}`).digest();
  return digest.readUInt32BE(0) / 0x1_0000_0000;
}

function routeWeighted(node: FlowNode, point: number): NodeRunResult {
  const paths = readPaths(node);
  const chosen = pickWeightedPath(paths, point);
  if (!chosen) return { nextNodeId: node.next ?? null, trail: { skipped: "no paths configured" } };
  const target = node.branches?.[`path:${chosen.id}`] ?? null;
  return {
    nextNodeId: target,
    vars: { [`split_${node.id}`]: chosen.id },
    trail: { path: chosen.id },
  };
}

const abSplitHandler: NodeHandler = {
  type: "AB_SPLIT",
  label: "A/B split (same path per contact)",
  async run(node, ctx) {
    const point = ctx.contactId ? stickyPoint(ctx.flowId, node.id, ctx.contactId) : Math.random();
    return routeWeighted(node, point);
  },
};

const randomizerHandler: NodeHandler = {
  type: "RANDOMIZER",
  label: "Randomizer (weighted)",
  async run(node) {
    return routeWeighted(node, Math.random());
  },
};

// ---------------------------------------------------------------------------
// Flow control
// ---------------------------------------------------------------------------

const goToStepHandler: NodeHandler = {
  type: "GO_TO_STEP",
  label: "Go to step",
  async run(node) {
    const target = String(cfg(node, "targetNodeId", "")).trim();
    if (!target) throw new FlowRuntimeError("GO_TO_STEP needs a target step", node.id);
    if (target === node.id) throw new FlowRuntimeError("GO_TO_STEP cannot target itself", node.id);
    // The engine's per-run step budget stops loops built with this step.
    return { nextNodeId: target, trail: { goTo: target } };
  },
};

const businessHoursCheckHandler: NodeHandler = {
  type: "BUSINESS_HOURS_CHECK",
  label: "Business hours check",
  async run(node, ctx) {
    const hours = await getBusinessHours(ctx.tenantId);
    // Hours switched off means the workspace counts as always open.
    const open = !hours.enabled || isWithinBusinessHours(hours, new Date());
    const key = open ? "open" : "closed";
    return {
      nextNodeId: node.branches?.[key] ?? null,
      vars: { businessHoursOpen: open },
      trail: { businessHours: key },
    };
  },
};

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

const setVariableHandler: NodeHandler = {
  type: "SET_VARIABLE",
  label: "Save variable",
  async run(node, ctx) {
    const name = String(cfg(node, "name", "")).trim();
    if (!VARIABLE_NAME.test(name)) {
      throw new FlowRuntimeError("SET_VARIABLE needs a name of letters, digits or underscores", node.id);
    }
    const value = text(node, "value", ctx);
    const saveToContact = cfg<unknown>(node, "saveToContact", false) === true;
    if (saveToContact && ctx.contactId) await saveContactField(ctx.tenantId, ctx.contactId, name, value);
    return { nextNodeId: node.next ?? null, vars: { [name]: value }, trail: { saved: name, onContact: saveToContact } };
  },
};

const removeTagHandler: NodeHandler = {
  type: "REMOVE_TAG",
  label: "Remove tag from contact",
  async run(node, ctx) {
    const tag = text(node, "tag", ctx);
    if (!tag || !ctx.contactId) return { nextNodeId: node.next ?? null, trail: { skipped: "missing tag or contact" } };
    const contact = await prisma.contact.findFirst({
      where: { id: ctx.contactId, tenantId: ctx.tenantId },
      select: { id: true, tags: true },
    });
    if (!contact || !contact.tags.includes(tag)) {
      return { nextNodeId: node.next ?? null, trail: { tagAbsent: true } };
    }
    await prisma.contact.update({
      where: { id: contact.id, tenantId: ctx.tenantId },
      data: { tags: contact.tags.filter((t) => t !== tag) },
    });
    return { nextNodeId: node.next ?? null, trail: { removedTag: tag } };
  },
};

const updateContactHandler: NodeHandler = {
  type: "UPDATE_CONTACT",
  label: "Update contact",
  async run(node, ctx) {
    if (!ctx.contactId) return { nextNodeId: node.next ?? null, trail: { skipped: "no contact" } };
    const contact = await prisma.contact.findFirst({
      where: { id: ctx.contactId, tenantId: ctx.tenantId },
      select: { id: true, customFields: true },
    });
    if (!contact) return { nextNodeId: node.next ?? null, trail: { skipped: "contact missing" } };

    const data: { name?: string; email?: string | null; customFields?: string } = {};
    const name = text(node, "name", ctx);
    if (name) data.name = name.slice(0, 120);
    const email = text(node, "email", ctx);
    if (email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return { nextNodeId: node.next ?? null, trail: { skipped: "invalid email" } };
      }
      data.email = email.slice(0, 254);
    }
    const rawFields = cfg<Record<string, unknown>>(node, "fields", {});
    const updates = Object.entries(rawFields && typeof rawFields === "object" ? rawFields : {})
      .filter(([key]) => VARIABLE_NAME.test(key))
      .map(([key, value]) => [key, interpolate(String(value ?? ""), ctx.vars)] as const);
    if (updates.length) {
      data.customFields = JSON.stringify({ ...parseCustomFields(contact.customFields), ...Object.fromEntries(updates) });
    }
    if (Object.keys(data).length === 0) return { nextNodeId: node.next ?? null, trail: { skipped: "nothing to update" } };
    await prisma.contact.update({ where: { id: contact.id, tenantId: ctx.tenantId }, data });
    return { nextNodeId: node.next ?? null, trail: { updated: Object.keys(data) } };
  },
};

// ---------------------------------------------------------------------------
// Team
// ---------------------------------------------------------------------------

const assignHandler: NodeHandler = {
  type: "ASSIGN",
  label: "Assign chat",
  async run(node, ctx) {
    if (!ctx.conversationId) return { nextNodeId: node.next ?? null, trail: { skipped: "no conversation" } };
    const mode = String(cfg(node, "mode", "next_available"));
    let agentId: string | null = null;
    let teamId: string | null = null;

    if (mode === "agent") {
      const requested = String(cfg(node, "agentId", "")).trim();
      const agent = requested && await findChatAssignee(ctx.tenantId, requested, ctx.conversationId);
      if (!agent) return { nextNodeId: node.next ?? null, trail: { skipped: "agent not found in this workspace" } };
      agentId = agent.id;
    } else if (mode === "team") {
      const requested = String(cfg(node, "teamId", "")).trim();
      const team = requested && await prisma.team.findFirst({
        where: { id: requested, tenantId: ctx.tenantId },
        select: { id: true },
      });
      if (!team) return { nextNodeId: node.next ?? null, trail: { skipped: "team not found in this workspace" } };
      teamId = team.id;
      agentId = await pickNextAgent(ctx.tenantId, { teamId, conversationId: ctx.conversationId });
    } else {
      agentId = await pickNextAgent(ctx.tenantId, { conversationId: ctx.conversationId });
    }

    if (!agentId && !teamId) return { nextNodeId: node.next ?? null, trail: { skipped: "no eligible agent" } };
    await prisma.conversation.update({
      where: { id: ctx.conversationId, tenantId: ctx.tenantId },
      data: { ...(agentId ? { agentId } : {}), ...(teamId ? { teamId } : {}) },
    });
    return {
      nextNodeId: node.next ?? null,
      vars: { assignedAgentId: agentId, assignedTeamId: teamId },
      trail: { assignedTo: agentId, team: teamId },
    };
  },
};

const addNoteHandler: NodeHandler = {
  type: "ADD_NOTE",
  label: "Add internal note",
  async run(node, ctx) {
    const body = text(node, "text", ctx).slice(0, MAX_NOTE_LENGTH);
    if (!body || !ctx.conversationId) return { nextNodeId: node.next ?? null, trail: { skipped: "missing note or conversation" } };
    const conversation = await prisma.conversation.findFirst({
      where: { id: ctx.conversationId, tenantId: ctx.tenantId },
      select: { id: true },
    });
    if (!conversation) return { nextNodeId: node.next ?? null, trail: { skipped: "conversation missing" } };
    await prisma.conversationNote.create({
      data: { tenantId: ctx.tenantId, conversationId: conversation.id, authorId: null, body },
    });
    return { nextNodeId: node.next ?? null, trail: { noted: true } };
  },
};

const notifyAgentHandler: NodeHandler = {
  type: "NOTIFY_AGENT",
  label: "Notify team",
  async run(node, ctx) {
    const title = text(node, "title", ctx).slice(0, 140) || "Chatbot needs attention";
    const body = text(node, "body", ctx).slice(0, 1000) || null;
    const linkUrl = ctx.conversationId ? `/inbox?conversation=${encodeURIComponent(ctx.conversationId)}` : null;
    const conversation = ctx.conversationId
      ? await prisma.conversation.findFirst({
          where: { id: ctx.conversationId, tenantId: ctx.tenantId },
          select: { agentId: true },
        })
      : null;
    if (conversation?.agentId) {
      await createNotification({ tenantId: ctx.tenantId, userId: conversation.agentId, type: "CHATBOT_ALERT", title, body, linkUrl });
      return { nextNodeId: node.next ?? null, trail: { notified: 1 } };
    }
    const count = await notifyTenantRoles({
      tenantId: ctx.tenantId,
      roles: [UserRole.BUSINESS_ADMIN, UserRole.TEAM_LEAD],
      type: "CHATBOT_ALERT",
      title,
      body,
      linkUrl,
    });
    return { nextNodeId: node.next ?? null, trail: { notified: count } };
  },
};

const setChatStatusHandler: NodeHandler = {
  type: "SET_CHAT_STATUS",
  label: "Set chat status",
  async run(node, ctx) {
    if (!ctx.conversationId) return { nextNodeId: node.next ?? null, trail: { skipped: "no conversation" } };
    const status = String(cfg(node, "status", "open"));
    if (status !== "open" && status !== "done") throw new FlowRuntimeError("SET_CHAT_STATUS must be open or done", node.id);
    await prisma.conversation.update({
      where: { id: ctx.conversationId, tenantId: ctx.tenantId },
      data: { isActive: status === "open" },
    });
    return { nextNodeId: node.next ?? null, trail: { chatStatus: status } };
  },
};

// ---------------------------------------------------------------------------
// Sales
// ---------------------------------------------------------------------------

const LEAD_STATUSES = new Set<string>(Object.values(LeadStatus));

const moveDealStageHandler: NodeHandler = {
  type: "MOVE_DEAL_STAGE",
  label: "Move deal stage",
  async run(node, ctx) {
    const status = String(cfg(node, "status", ""));
    if (!LEAD_STATUSES.has(status)) throw new FlowRuntimeError("MOVE_DEAL_STAGE needs a valid stage", node.id);
    if (!ctx.contactId) return { nextNodeId: node.next ?? null, trail: { skipped: "no contact" } };
    const varLeadId = typeof ctx.vars.leadId === "string" ? ctx.vars.leadId : null;
    const lead = await prisma.lead.findFirst({
      where: {
        tenantId: ctx.tenantId,
        contactId: ctx.contactId,
        ...(varLeadId ? { id: varLeadId } : { status: { notIn: [LeadStatus.CLOSED_WON, LeadStatus.CLOSED_LOST] } }),
      },
      orderBy: { updatedAt: "desc" },
      select: { id: true, status: true, contactId: true, tenantId: true },
    });
    if (!lead) return { nextNodeId: node.next ?? null, trail: { skipped: "no open deal for this contact" } };
    if (lead.status === status) return { nextNodeId: node.next ?? null, trail: { unchanged: true } };
    const updated = await prisma.lead.update({
      where: { id: lead.id, tenantId: ctx.tenantId },
      data: { status: status as LeadStatus },
      select: { id: true, status: true, contactId: true, tenantId: true },
    });
    // Lazy import: flowTrigger.service imports the engine, which imports this module.
    const { dispatchLeadStageChange } = await import("./flowTrigger.service");
    dispatchLeadStageChange(updated, lead.status);
    // Keep the pipeline board in step with the chatbot's status change.
    const { syncStageFromStatus } = await import("../pipeline.service");
    await syncStageFromStatus(updated.tenantId, updated.id, updated.status).catch(() => undefined);
    return { nextNodeId: node.next ?? null, vars: { leadId: updated.id, leadStatus: updated.status }, trail: { from: lead.status, to: status } };
  },
};

// Save WhatsApp number (ADR-085): the customer's number into a variable
// (default whatsapp_number), optionally also on the contact.
const saveWhatsAppNumberHandler: NodeHandler = {
  type: "SAVE_WHATSAPP_NUMBER",
  label: "Save WhatsApp number",
  async run(node, ctx) {
    const name = String(cfg(node, "name", "whatsapp_number")).trim() || "whatsapp_number";
    if (!VARIABLE_NAME.test(name)) throw new FlowRuntimeError("Save WhatsApp number needs a variable name of letters, digits or underscores", node.id);
    if (!ctx.contactId) return { nextNodeId: node.next ?? null, trail: { skipped: "no contact" } };
    const contact = await prisma.contact.findFirst({ where: { id: ctx.contactId, tenantId: ctx.tenantId }, select: { phoneNumber: true } });
    const phone = contact?.phoneNumber && /^\+?\d{7,15}$/.test(contact.phoneNumber) ? contact.phoneNumber : null;
    if (!phone) return { nextNodeId: node.next ?? null, trail: { skipped: "no WhatsApp number" } };
    const saveToContact = cfg<unknown>(node, "saveToContact", false) === true;
    if (saveToContact) await saveContactField(ctx.tenantId, ctx.contactId, name, phone);
    return { nextNodeId: node.next ?? null, vars: { [name]: phone }, trail: { saved: name, onContact: saveToContact } };
  },
};

const SHEET_CELLS_MAX = 26;

// Google Sheets: add row (ADR-085). Appends one row to a sheet connected
// with Google sign-in; exits "success" or "error" (falls back to next).
const sheetsAddRowHandler: NodeHandler = {
  type: "SHEETS_ADD_ROW",
  label: "Google Sheets: add row",
  async run(node, ctx) {
    const integrationId = String(cfg(node, "integrationId", "")).trim();
    const tab = String(cfg(node, "tab", "")).trim().slice(0, 100) || null;
    const raw = cfg<unknown>(node, "values", []);
    const templates = Array.isArray(raw) ? raw.slice(0, SHEET_CELLS_MAX).map((v) => String(v ?? "")) : [];
    const success = node.branches?.success ?? node.next ?? null;
    const failure = node.branches?.error ?? node.next ?? null;
    if (!integrationId || templates.length === 0) {
      return { nextNodeId: failure, trail: { outcome: "error", reason: "Choose a sheet and at least one value." } };
    }
    const cells = templates.map((t) => interpolate(t, ctx.vars).slice(0, 5000));
    try {
      const { appendSheetRowOAuth } = await import("../googleWorkspaceSync.service");
      await appendSheetRowOAuth(ctx.tenantId, integrationId, tab, cells);
      return { nextNodeId: success, trail: { outcome: "success", cells: cells.length } };
    } catch (err) {
      return { nextNodeId: failure, trail: { outcome: "error", reason: err instanceof Error ? err.message.slice(0, 200) : "Sheet not updated" } };
    }
  },
};

export const actionFlowNodeHandlers: Record<string, NodeHandler> = {
  SAVE_WHATSAPP_NUMBER: saveWhatsAppNumberHandler,
  SHEETS_ADD_ROW: sheetsAddRowHandler,
  GO_TO_STEP: goToStepHandler,
  AB_SPLIT: abSplitHandler,
  RANDOMIZER: randomizerHandler,
  BUSINESS_HOURS_CHECK: businessHoursCheckHandler,
  SET_VARIABLE: setVariableHandler,
  REMOVE_TAG: removeTagHandler,
  UPDATE_CONTACT: updateContactHandler,
  ASSIGN: assignHandler,
  ADD_NOTE: addNoteHandler,
  NOTIFY_AGENT: notifyAgentHandler,
  SET_CHAT_STATUS: setChatStatusHandler,
  MOVE_DEAL_STAGE: moveDealStageHandler,
  LOOKUP_ORDER: orderLookupHandler,
  PAYMENT_LINK: paymentLinkHandler,
};

/** Simulator preview for the steps above; null when the type is not one of them. */
export function previewActionNode(
  node: FlowNode,
  vars: Record<string, unknown>,
): { nextNodeId: string | null; detail?: string; paused?: boolean; vars?: Record<string, unknown> } | null {
  switch (node.type) {
    case "PAYMENT_LINK":
      return { nextNodeId: node.branches?.paid ?? node.next ?? null, paused: true, detail: "Sends a Razorpay payment link and waits. A paid order follows Paid." };
    case "LOOKUP_ORDER":
      return { nextNodeId: null, paused: true, detail: "A live run looks up an order linked to this WhatsApp contact." };
    case "GO_TO_STEP": {
      const target = String(cfg(node, "targetNodeId", "")).trim();
      if (!target) throw new FlowRuntimeError("Go to step has no target", node.id);
      return { nextNodeId: target, detail: `Jumps to step ${target}.` };
    }
    case "AB_SPLIT":
    case "RANDOMIZER": {
      const paths = readPaths(node);
      const first = paths[0];
      if (!first) return { nextNodeId: node.next ?? null, detail: "No paths configured." };
      return {
        nextNodeId: node.branches?.[`path:${first.id}`] ?? null,
        detail: `Live runs split ${paths.map((p) => `${p.label || p.id} ${p.weight}`).join(" / ")}. The preview follows ${first.label || first.id}.`,
      };
    }
    case "BUSINESS_HOURS_CHECK":
      return { nextNodeId: node.branches?.open ?? null, detail: "Live runs check your business hours. The preview follows the open path." };
    case "SET_VARIABLE": {
      const name = String(cfg(node, "name", "")).trim();
      if (!VARIABLE_NAME.test(name)) throw new FlowRuntimeError("Variable name is missing or invalid", node.id);
      const value = interpolate(String(cfg(node, "value", "")), vars);
      return { nextNodeId: node.next ?? null, detail: `Sets {{${name}}} to "${value}".`, vars: { [name]: value } };
    }
    case "REMOVE_TAG":
      return { nextNodeId: node.next ?? null, detail: `Would remove tag ${String(cfg(node, "tag", "")) || "(none)"}.` };
    case "ADD_NOTE":
      return { nextNodeId: node.next ?? null, detail: `Would add note: ${interpolate(String(cfg(node, "text", "")), vars)}` };
    case "SET_CHAT_STATUS":
      return { nextNodeId: node.next ?? null, detail: `Would mark the chat ${String(cfg(node, "status", "open"))}.` };
    case "SAVE_WHATSAPP_NUMBER": {
      const name = String(cfg(node, "name", "whatsapp_number")).trim() || "whatsapp_number";
      return { nextNodeId: node.next ?? null, detail: `Would save the customer's WhatsApp number in {{${name}}}.` };
    }
    case "SHEETS_ADD_ROW":
      return { nextNodeId: node.branches?.success ?? node.next ?? null, paused: true, detail: "Would add a row to your Google sheet. The preview follows the success path." };
    case "UPDATE_CONTACT":
    case "ASSIGN":
    case "NOTIFY_AGENT":
    case "MOVE_DEAL_STAGE":
      return { nextNodeId: node.next ?? null, paused: true, detail: "This step changes live workspace data." };
    default:
      return null;
  }
}
