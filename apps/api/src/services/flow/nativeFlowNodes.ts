import { randomUUID } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { nodeRegistry, renderReplyButtons, askQuestionText, askVariable } from "./nodes";
import { waitsForButtonReply } from "./buttonReply";
import { interpolate } from "./interpolate";
import { MAX_RETRIES } from "./askValidation";
import { runAgent } from "../aiAgentRunner.service";
import { handChatToTeam } from "../aiLimits.service";
import { nativeAiAccess } from "../aiAgentChannelBinding.service";
import { getTenantFeatures } from "../features.service";
import { assertNativeGraph } from "./nativeFlowCapabilities";
import { nativeFlowAiAllowed, sendNativeFlowMessage } from "./nativeFlowSend.service";
import { executeNativeFlowEffect } from "./nativeFlowEffects.service";
import { FlowRuntimeError, type FlowExecutionContext, type FlowNode, type NodeRunResult } from "./types";

function waitDeadline(node: FlowNode): Date | undefined {
  const seconds = Number(node.config.timeoutSeconds ?? 0);
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 2_592_000) throw new FlowRuntimeError("Question timeout is invalid.", node.id);
  return seconds ? new Date(Date.now() + seconds * 1000) : undefined;
}

async function nativeAgentNode(node: FlowNode, ctx: FlowExecutionContext): Promise<NodeRunResult> {
  if (!await nativeAiAccess(ctx.tenantId, ctx.native!.channel)) throw new FlowRuntimeError("AI agents are unavailable on this channel.", node.id);
  if (!await nativeFlowAiAllowed(ctx)) return { nextNodeId: null, status: "COMPLETED", trail: { handoff: "ai_limit" } };
  const agentId = String(node.config.agentId ?? "");
  const rows = await prisma.message.findMany({ where: { conversationId: ctx.conversationId!, conversation: { tenantId: ctx.tenantId },
    OR: [{ direction: "INBOUND" }, { direction: "OUTBOUND", status: { in: ["SENT", "DELIVERED", "READ"] } }] },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 12, select: { direction: true, content: true } });
  const result = await runAgent({ tenantId: ctx.tenantId, agentId, allowedTools: ["TRANSFER_TO_HUMAN"], context: { channel: ctx.native!.channel },
    conversation: rows.reverse().map(row => ({ role: row.direction === "INBOUND" ? "user" : "assistant", content: row.content })) });
  if (result.escalated || result.toolCalls.length || !result.reply?.trim() || result.reply.length > 1000 || /^\s*[\[{]/.test(result.reply)) {
    await handChatToTeam(ctx.tenantId, ctx.conversationId!, "agent_escalated", ctx.native!.channel);
    return { nextNodeId: null, status: "COMPLETED", trail: { handoff: result.reason } };
  }
  return { nextNodeId: node.next ?? null, vars: { [String(node.config.replyVar ?? "aiAgentReply")]: result.reply, __nativeAiGenerated: true,
    [String(node.config.reasonVar ?? "aiAgentReason")]: result.reason, aiAgentEscalated: false }, trail: { reason: result.reason, model: result.modelUsed, citations: result.citations.length } };
}

async function runNativeNode(node: FlowNode, ctx: FlowExecutionContext): Promise<NodeRunResult> {
  assertNativeGraph([node], ctx.native!.channel);
  if (node.type === "MESSAGE") {
    const text = interpolate(String(node.config.text ?? ""), ctx.vars);
    await sendNativeFlowMessage(ctx, { text, aiGenerated: ctx.vars.__nativeAiGenerated === true });
    return { nextNodeId: node.next ?? null, vars: { lastSentMessage: text, __nativeAiGenerated: false }, trail: { sent: true } };
  }
  if (node.type === "IMAGE") {
    const imageUrl = interpolate(String(node.config.mediaUrl ?? ""), ctx.vars).trim();
    await sendNativeFlowMessage(ctx, { text: "", imageUrl });
    return { nextNodeId: node.next ?? null, trail: { sent: true, media: "image" } };
  }
  if (node.type === "BUTTONS") {
    const { body, buttons } = renderReplyButtons(node, ctx.vars);
    const branching = waitsForButtonReply(node);
    const promptId = randomUUID();
    const choices = buttons.map((button, index) => ({ id: branching ? `nxb_${promptId}_${index + 1}` : button.id, title: button.title }));
    await sendNativeFlowMessage(ctx, { text: body, payload: { type: "quick_replies", choices } });
    return branching ? { nextNodeId: null, waitForReply: true, waitUntil: new Date(Date.now() + 86_400_000), trail: { sent: true, waiting: true,
      promptButtons: Object.fromEntries(choices.map((choice, index) => [choice.id, buttons[index]])) } } : { nextNodeId: node.next ?? null, trail: { sent: true } };
  }
  if (node.type === "ASK_QUESTION") {
    askVariable(node);
    const retries = Number(node.config.retries ?? 2);
    if (!Number.isInteger(retries) || retries < 0 || retries > MAX_RETRIES) throw new FlowRuntimeError("Question retries are invalid.", node.id);
    const retry = typeof ctx.vars.__nativeAskRetryText === "string" ? ctx.vars.__nativeAskRetryText : null;
    await sendNativeFlowMessage(ctx, { text: retry ?? askQuestionText(node, ctx.vars) });
    const deadline = retry && typeof ctx.vars.__nativeAskDeadline === "string" ? new Date(ctx.vars.__nativeAskDeadline) : retry ? undefined : waitDeadline(node);
    return { nextNodeId: null, waitForReply: true, waitUntil: deadline, vars: { ...(retry ? {} : { askAttempts: 0 }), __nativeAskRetryText: null, __nativeAskDeadline: null }, trail: { sent: true, waiting: true } };
  }
  if (node.type === "AI_AGENT") return nativeAgentNode(node, ctx);
  if (node.type === "WEBHOOK" && !(await getTenantFeatures(ctx.tenantId)).webhooks) throw new FlowRuntimeError("Webhooks are unavailable for this workspace.", node.id);
  if (node.type === "ADD_TAG") {
    const tag = interpolate(String(node.config.tag ?? ""), ctx.vars).trim();
    const contact = await prisma.contact.findFirst({ where: { id: ctx.contactId!, tenantId: ctx.tenantId }, select: { tags: true } });
    if (tag && contact && !contact.tags.includes(tag)) await prisma.contact.update({ where: { id: ctx.contactId!, tenantId: ctx.tenantId }, data: { tags: [...contact.tags, tag] } });
    return { nextNodeId: node.next ?? null, trail: { tagged: tag } };
  }
  const result = await nodeRegistry[node.type].run(node, ctx);
  if (node.type === "AGENT_TRANSFER") {
    await handChatToTeam(ctx.tenantId, ctx.conversationId!, "agent_escalated", ctx.native!.channel);
    return { ...result, nextNodeId: null, status: "COMPLETED" };
  }
  if (node.type === "SET_CHAT_STATUS" && node.config.status === "done") return { ...result, nextNodeId: null, status: "COMPLETED" };
  return result;
}

export function executeNativeNode(node: FlowNode, ctx: FlowExecutionContext, visit: number): Promise<NodeRunResult> {
  return executeNativeFlowEffect(node, ctx, visit, scoped => runNativeNode(node, scoped));
}
