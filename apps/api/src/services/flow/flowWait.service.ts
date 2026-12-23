import { prisma } from "@nexaflow/db";
import { executeFlowRun, executeFlowRunSafely } from "./engine";
import { findFlowVersion } from "./flowVersions.service";
import { isPromptButtonId, readWaitingButtonPrompt, routeButtonReply, waitsForButtonReply, type ButtonReply } from "./buttonReply";
import type { FlowNode } from "./types";
import { resumeAskRun, type InboundLocation } from "./askResume";
import { ASK_STEP_TYPES, REPLY_STEP_TYPES } from "./askValidation";
import { resumeBookingRun } from "./bookingResume";

const WAIT_NODE_TYPE = "WAIT_FOR_REPLY";

/**
 * Resume a button prompt, a question or a WAIT_FOR_REPLY step. True means the
 * message answered a waiting bot, so it must not start other automations.
 */
export async function resumeWaitingFlowRuns(args: {
  tenantId: string;
  conversationId: string;
  contactId: string;
  inboundText: string;
  reply?: ButtonReply;
  inboundAt?: Date;
  /** Present when the customer shared a location pin. */
  location?: InboundLocation;
}): Promise<boolean> {
  const receivedAt = new Date();
  const reply = args.reply;
  const isPromptTap = reply?.kind === "button" && isPromptButtonId(reply.buttonId);
  let consumed = Boolean(isPromptTap);
  try {
    const scope = {
      tenantId: args.tenantId,
      conversationId: args.conversationId,
      contactId: args.contactId,
      status: "WAITING" as const,
      currentNodeId: { not: null },
    };
    const select = { id: true, currentNodeId: true, flowId: true, flowVersion: true, context: true, resumeAt: true, trail: true } as const;
    const possiblePrompts = isPromptTap || reply?.kind === "text" ? await prisma.flowRun.findMany({
      where: {
        ...scope,
        resumeAt: { gt: receivedAt },
        trail: { contains: isPromptTap ? `"${reply.buttonId}":{` : '"promptButtons":{' },
      },
      select,
      orderBy: [{ resumeAt: "desc" }, { id: "desc" }],
      take: isPromptTap ? 1 : 25,
    }) : [];
    const prompts = possiblePrompts.flatMap((run) => {
      const prompt = readWaitingButtonPrompt(run.trail);
      return prompt && prompt.nodeId === run.currentNodeId ? [{ run, prompt }] : [];
    }).sort((a, b) => b.prompt.at.localeCompare(a.prompt.at));
    const selected = isPromptTap
      ? prompts.find(({ prompt }) => Object.prototype.hasOwnProperty.call(prompt.buttons, reply.buttonId))
      : reply?.kind === "text"
        ? prompts.find(({ prompt }) => !args.inboundAt || Math.floor(Date.parse(prompt.at) / 1000) <= Math.floor(args.inboundAt.getTime() / 1000))
        : undefined;

    if (selected && reply) {
      consumed = true;
      const { run, prompt } = selected;
      const flow = run.flowVersion != null && await findFlowVersion(args.tenantId, run.flowId, run.flowVersion);
      const node = flow && (JSON.parse(flow.nodes) as FlowNode[]).find(({ id }) => id === prompt.nodeId);
      if (!node || !waitsForButtonReply(node)) return true;
      const button = reply.kind === "button" ? prompt.buttons[reply.buttonId] : undefined;
      const selection = button ? { kind: "button", buttonId: button.id } as const : reply;
      const { nextNodeId, vars } = routeButtonReply(node, selection, button?.title);
      const trail = JSON.parse(run.trail) as unknown[];
      trail.push({ nodeId: node.id, type: node.type, at: receivedAt.toISOString(), result: { reply: selection.kind, buttonId: button?.id } });
      const claim = await prisma.flowRun.updateMany({
        where: {
          id: run.id, tenantId: args.tenantId, status: "WAITING",
          currentNodeId: run.currentNodeId, resumeAt: run.resumeAt, trail: run.trail,
        },
        data: {
          status: nextNodeId ? "RUNNING" : "COMPLETED",
          currentNodeId: nextNodeId,
          resumeAt: null,
          context: JSON.stringify({ ...JSON.parse(run.context), ...vars }),
          trail: JSON.stringify(trail),
          ...(nextNodeId ? {} : { completedAt: receivedAt }),
        },
      });
      if (claim.count && nextNodeId) await executeFlowRun(run.id);
      return true;
    }

    // A late or foreign tap cannot become a typed reply or trigger another bot.
    if (isPromptTap) return true;

    const legacyRuns = await prisma.flowRun.findMany({
      where: { ...scope, OR: [{ resumeAt: null }, { resumeAt: { gt: receivedAt } }] },
      select,
      take: 5,
    });
    for (const run of legacyRuns) {
      const flow = run.flowVersion != null ? await findFlowVersion(args.tenantId, run.flowId, run.flowVersion) : await prisma.chatbotFlow.findFirst({
        where: { id: run.flowId, tenantId: args.tenantId },
        select: { nodes: true },
      });
      if (!flow || !run.currentNodeId) continue;

      let nodes: FlowNode[];
      try {
        nodes = JSON.parse(flow.nodes) as FlowNode[];
      } catch {
        continue;
      }
      const waitNode = nodes.find((n) => n.id === run.currentNodeId);
      if (!waitNode || (waitNode.type !== WAIT_NODE_TYPE && !REPLY_STEP_TYPES.has(waitNode.type))) continue;

      let waitingStep: { nodeId?: string; result?: { waiting?: boolean } } | undefined;
      try { waitingStep = JSON.parse(run.trail).at(-1); } catch { continue; }
      if (waitingStep?.nodeId !== run.currentNodeId || waitingStep.result?.waiting !== true) continue;

      if (waitNode.type === "BOOK_APPOINTMENT") {
        if (!args.inboundText) continue;
        // A reply to the booking step belongs to it; it does not start other bots.
        const handled = await resumeBookingRun({
          tenantId: args.tenantId,
          contactId: args.contactId,
          conversationId: args.conversationId,
          run: { ...run, flowId: run.flowId },
          node: waitNode,
          text: args.inboundText,
          receivedAt,
          execute: (id) => executeFlowRun(id),
        });
        if (handled) return true;
        continue;
      }
      if (ASK_STEP_TYPES.has(waitNode.type)) {
        // A reply to a question belongs to that question; it does not start other bots.
        const handled = await resumeAskRun({
          tenantId: args.tenantId,
          contactId: args.contactId,
          conversationId: args.conversationId,
          run: { ...run, flowId: run.flowId },
          node: waitNode,
          text: args.inboundText,
          location: args.location,
          receivedAt,
          execute: (id) => executeFlowRun(id),
        });
        if (handled) return true;
        continue;
      }
      if (args.location && !args.inboundText) continue;

      let vars: Record<string, unknown> = {};
      try {
        vars = JSON.parse(run.context) as Record<string, unknown>;
      } catch {
        vars = {};
      }
      vars.triggerText = args.inboundText;
      vars.lastReplyText = args.inboundText;
      vars.waitingForReply = false;
      vars.waitOutcome = "reply";

      const claim = await prisma.flowRun.updateMany({
        where: { id: run.id, tenantId: args.tenantId, status: "WAITING", currentNodeId: run.currentNodeId, resumeAt: run.resumeAt },
        data: {
          status: waitNode.next ? "RUNNING" : "COMPLETED",
          currentNodeId: waitNode.next ?? null,
          resumeAt: null,
          context: JSON.stringify(vars),
          ...(waitNode.next ? {} : { completedAt: receivedAt }),
        },
      });
      if (claim.count === 0) continue;
      // The reply answered this step, so it must not start another bot or the AI agent too.
      consumed = true;
      if (waitNode.next) void executeFlowRunSafely(run.id, args.tenantId);
    }
  } catch (err) {
    console.error("[flow-wait:resume]", err);
  }
  return consumed;
}
