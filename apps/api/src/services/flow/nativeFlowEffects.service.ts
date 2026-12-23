import { prisma, Prisma } from "@nexaflow/db";
import { handChatToTeam } from "../aiLimits.service";
import { nativeFlowContextAvailable } from "./nativeFlowGuard.service";
import { FlowRuntimeError, type FlowExecutionContext, type FlowNode, type NodeRunResult } from "./types";

function savedResult(raw: unknown): NodeRunResult {
  const result = raw as NodeRunResult & { waitUntil?: Date | string };
  return { ...result, ...(typeof result.waitUntil === "string" ? { waitUntil: new Date(result.waitUntil) } : {}) };
}

/** Stable run/node/visit receipt protects sends, model spend and action mutations. */
export async function executeNativeFlowEffect(node: FlowNode, ctx: FlowExecutionContext, visit: number, execute: (ctx: FlowExecutionContext) => Promise<NodeRunResult>): Promise<NodeRunResult> {
  if (!await nativeFlowContextAvailable(ctx)) throw new FlowRuntimeError("Native chat, session or settings changed; automatic execution stopped.", node.id);
  let receipt;
  try {
    receipt = await prisma.flowNodeExecution.create({ data: { tenantId: ctx.tenantId, runId: ctx.runId, nodeId: node.id, visit } });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
    const prior = await prisma.flowNodeExecution.findUnique({ where: { tenantId_runId_nodeId_visit: { tenantId: ctx.tenantId, runId: ctx.runId, nodeId: node.id, visit } } });
    if (prior?.status === "COMPLETE" && prior.result) return savedResult(prior.result);
    throw new FlowRuntimeError("The previous node outcome is unconfirmed. Human review is required before restarting.", node.id);
  }
  try {
    const result = await execute({ ...ctx, native: { ...ctx.native!, receiptId: receipt.id } });
    const json = JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue;
    await prisma.flowNodeExecution.update({ where: { id: receipt.id, tenantId: ctx.tenantId }, data: { status: "COMPLETE", result: json } });
    return result;
  } catch (error) {
    await prisma.flowNodeExecution.updateMany({ where: { id: receipt.id, tenantId: ctx.tenantId, status: "RUNNING" }, data: { status: "UNKNOWN" } });
    const current = await prisma.flowNodeExecution.findFirst({ where: { id: receipt.id, tenantId: ctx.tenantId }, select: { outboundMessageId: true } });
    if (current?.outboundMessageId) await prisma.message.updateMany({ where: { id: current.outboundMessageId, conversation: { tenantId: ctx.tenantId }, status: "PENDING" },
      data: { status: "FAILED", failureReason: "Automatic delivery could not be confirmed. Check the native conversation before restarting the flow." } });
    if (ctx.conversationId) await handChatToTeam(ctx.tenantId, ctx.conversationId, "agent_failed", ctx.native!.channel);
    throw error;
  }
}
