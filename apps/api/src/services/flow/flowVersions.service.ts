import { prisma, Prisma, type ChatbotFlow } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { assertNativeGraph } from "./nativeFlowCapabilities";
import type { NativeAiChannel } from "../aiAgentChannelBinding.service";
import type { FlowNode } from "./types";

const contentSchema = z.object({
  nodes: z.string(),
  edges: z.string().nullable(),
  trigger: z.string(),
  triggerKeywords: z.array(z.string()),
  timeoutMinutes: z.number(),
  fallbackMessage: z.string().nullable(),
  aiIntentEnabled: z.boolean(),
  aiIntentModels: z.string().nullable(),
});

export type FlowContent = z.infer<typeof contentSchema>;
type FlowScope = { tenantId: string; flowId: string; expectedRevision?: number };
type VersionKind = "BASELINE" | "PUBLISH" | "UPDATE" | "ROLLBACK";

async function validateBoundNativeContent(tx: Prisma.TransactionClient, tenantId: string, flowId: string, content: FlowContent) {
  const bindings = await tx.nativeFlowBinding.findMany({ where: { tenantId, flowId, enabled: true }, select: { channel: true } });
  for (const binding of bindings) assertNativeGraph(JSON.parse(content.nodes) as FlowNode[], binding.channel as NativeAiChannel, content.trigger);
}

export const versionSummaryFields = {
  version: true, kind: true, note: true, authorName: true, sourceVersion: true, createdAt: true,
} as const;

export function flowContent(flow: FlowContent): FlowContent {
  const { nodes, edges, trigger, triggerKeywords, timeoutMinutes, fallbackMessage, aiIntentEnabled, aiIntentModels } = flow;
  return { nodes, edges, trigger, triggerKeywords, timeoutMinutes, fallbackMessage, aiIntentEnabled, aiIntentModels };
}

export function draftContent(flow: ChatbotFlow): FlowContent {
  return flow.draft == null ? flowContent(flow) : contentSchema.parse(flow.draft);
}

export function flowNotFound() {
  return new ApiError(ErrorCodes.NOT_FOUND, 404, "Flow not found.");
}

export function findFlowVersion(tenantId: string, flowId: string, version: number) {
  return prisma.chatbotFlowVersion.findUnique({ where: { tenantId_flowId_version: { tenantId, flowId, version } } });
}

export async function requireVersion(tenantId: string, flowId: string, version: number) {
  const result = await findFlowVersion(tenantId, flowId, version);
  if (!result) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Flow version not found.");
  return result;
}

async function lockFlow(tx: Prisma.TransactionClient, { tenantId, flowId, expectedRevision }: FlowScope) {
  const where = { id: flowId, tenantId };
  // Updating the row first serializes version allocation and both editor and legacy writes.
  const claimed = await tx.chatbotFlow.updateMany({
    where: { ...where, editRevision: expectedRevision },
    data: { editRevision: { increment: 1 } },
  });
  const flow = await tx.chatbotFlow.findFirst({ where });
  if (!flow) throw flowNotFound();
  if (!claimed.count) throw new ApiError(ErrorCodes.CONFLICT, 409, "The chatbot changed in another session. Reload before saving.");
  return flow;
}

export async function recordRuntimeVersion(
  tx: Prisma.TransactionClient,
  flow: ChatbotFlow,
  kind: VersionKind,
  options: { userId?: string; note?: string; sourceVersion?: number } = {},
) {
  const version = (flow.runtimeVersion ?? 0) + 1;
  const author = options.userId ? await tx.user.findFirst({
    where: { id: options.userId, tenantId: flow.tenantId }, select: { name: true },
  }) : null;
  await tx.chatbotFlowVersion.create({ data: {
    ...flowContent(flow),
    tenantId: flow.tenantId,
    flowId: flow.id,
    version,
    kind,
    note: options.note,
    authorName: author?.name,
    sourceVersion: options.sourceVersion,
  } });
  return tx.chatbotFlow.update({ where: { id: flow.id, tenantId: flow.tenantId }, data: { runtimeVersion: version } });
}

/** Keep older API callers' direct saves live while preserving an immutable history. */
export async function updateFlowDirectly(
  scope: FlowScope,
  userId: string | undefined,
  buildUpdate: (flow: ChatbotFlow) => Prisma.ChatbotFlowUpdateInput,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await lockFlow(tx, scope);
    const where = { id: scope.flowId, tenantId: scope.tenantId };
    const updated = await tx.chatbotFlow.update({ where, data: buildUpdate(existing) });
    await validateBoundNativeContent(tx, scope.tenantId, scope.flowId, flowContent(updated));
    const publishes = updated.isPublished && !existing.isPublished;
    const tracksHistory = updated.isPublished || updated.isActive || updated.runtimeVersion != null;
    const contentChanged = JSON.stringify(flowContent(existing)) !== JSON.stringify(flowContent(updated));
    const shouldRecord = publishes || (tracksHistory && (updated.runtimeVersion == null || contentChanged));
    const result = shouldRecord ? await recordRuntimeVersion(tx, updated, publishes ? "PUBLISH" : "UPDATE", { userId }) : updated;
    return { existing, updated: result };
  });
}

export function saveFlowDraft(scope: FlowScope, buildDraft: (flow: ChatbotFlow) => FlowContent) {
  return prisma.$transaction(async (tx) => {
    const flow = await lockFlow(tx, scope);
    const draft = buildDraft(flow);
    return tx.chatbotFlow.update({ where: { id: flow.id, tenantId: flow.tenantId }, data: { draft } });
  });
}

export function publishFlow(
  scope: FlowScope,
  options: { userId?: string; note?: string; sourceVersion?: number },
  validate: (content: FlowContent) => void,
) {
  return prisma.$transaction(async (tx) => {
    const flow = await lockFlow(tx, scope);
    const source = options.sourceVersion == null ? null : await tx.chatbotFlowVersion.findUnique({
      where: { tenantId_flowId_version: { tenantId: scope.tenantId, flowId: scope.flowId, version: options.sourceVersion } },
    });
    if (options.sourceVersion != null && !source) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Flow version not found.");
    }
    const content = source ? flowContent(source) : draftContent(flow);
    validate(content);
    await validateBoundNativeContent(tx, scope.tenantId, scope.flowId, content);
    const updated = await tx.chatbotFlow.update({
      where: { id: flow.id, tenantId: flow.tenantId },
      data: { ...content, draft: Prisma.DbNull, isPublished: true, isActive: source || flow.isPublished ? flow.isActive : true },
    });
    return recordRuntimeVersion(tx, updated, source ? "ROLLBACK" : "PUBLISH", options);
  });
}

/** A legacy direct launch of a versionless bot needs a stable runtime definition too. */
export function ensureFlowRuntimeVersion(tenantId: string, flowId: string) {
  return prisma.$transaction(async (tx) => {
    const flow = await lockFlow(tx, { tenantId, flowId });
    return flow.runtimeVersion == null ? recordRuntimeVersion(tx, flow, "BASELINE") : flow;
  });
}
