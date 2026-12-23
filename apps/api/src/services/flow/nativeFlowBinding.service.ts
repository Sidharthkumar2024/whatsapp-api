import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getNativeAccountFingerprint, nativeAiAccess, type NativeAiChannel } from "../aiAgentChannelBinding.service";
import { assertNativeGraph } from "./nativeFlowCapabilities";
import type { FlowNode } from "./types";
import { telegramEditorAccess, assertTelegramEditorCurrent, assertTelegramEditorMutation } from "../telegramNativeAccess.service";
import { auditTelegram } from "../telegramAudit.service";
import type { TelegramScope } from "../telegramAccess.service";
import { createHash } from "node:crypto";

export type NativeFlowBindingInput = { channel: NativeAiChannel; accountId: string; enabled: boolean; priority: number };
export const safeNativeFlowBinding = { id: true, channel: true, accountId: true, enabled: true, priority: true } as const;

export function nativeBindingRevision(flowId: string, whatsappEnabled: boolean, bindings: NativeFlowBindingInput[]) {
  const rows = bindings.map(({ channel, accountId, enabled, priority }) => ({ channel, accountId, enabled, priority }))
    .sort((a, b) => `${a.channel}:${a.accountId}`.localeCompare(`${b.channel}:${b.accountId}`));
  return createHash("sha256").update(JSON.stringify({ flowId, whatsappEnabled, rows })).digest("hex");
}

export async function nativeFlowAccess(tenantId: string, channel: NativeAiChannel) {
  return nativeAiAccess(tenantId, channel, "flows");
}

export async function listNativeFlowBindings(tenantId: string, flowId: string, editorScope?: TelegramScope) {
  const telegramAccess = await telegramEditorAccess(editorScope, "reply");
  const flow = await requireFlow(tenantId, flowId);
  const bindings = await prisma.nativeFlowBinding.findMany({ where: { tenantId, flowId }, select: safeNativeFlowBinding, orderBy: [{ priority: "asc" }, { channel: "asc" }, { accountId: "asc" }] });
  await assertTelegramEditorCurrent(telegramAccess);
  return { whatsappEnabled: flow.whatsappEnabled, bindings: telegramAccess.allowed ? bindings : bindings.filter(binding => binding.channel !== "TELEGRAM"), revision: nativeBindingRevision(flowId, flow.whatsappEnabled, bindings as NativeFlowBindingInput[]) };
}

async function requireFlow(tenantId: string, flowId: string) {
  const flow = await prisma.chatbotFlow.findFirst({ where: { id: flowId, tenantId } });
  if (!flow) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Chatbot not found.");
  return flow;
}

export async function validateNativeFlowBindings(tenantId: string, flowId: string, content?: { nodes: string; trigger: string }) {
  const enabled = await prisma.nativeFlowBinding.findMany({ where: { tenantId, flowId, enabled: true }, select: { channel: true } });
  const flow = content ?? await requireFlow(tenantId, flowId);
  for (const binding of enabled) assertNativeGraph(JSON.parse(flow.nodes) as FlowNode[], binding.channel as NativeAiChannel, flow.trigger);
}

export async function replaceNativeFlowBindings(tenantId: string, flowId: string, inputs: NativeFlowBindingInput[], whatsappEnabled?: boolean, expectedRevision?: string, editorScope?: TelegramScope) {
  const telegramAccess = await telegramEditorAccess(editorScope, "reply");
  assertTelegramEditorMutation(telegramAccess, inputs);
  const flow = await requireFlow(tenantId, flowId);
  const keys = new Set(inputs.map(input => `${input.channel}:${input.accountId}`));
  if (keys.size !== inputs.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "List each channel account once.");
  const saved = await prisma.nativeFlowBinding.findMany({ where: { tenantId, flowId }, select: safeNativeFlowBinding });
  for (const input of inputs) {
    if (!input.enabled && saved.some(old => old.channel === input.channel && old.accountId === input.accountId)) continue;
    if (!await nativeFlowAccess(tenantId, input.channel) || !await getNativeAccountFingerprint(tenantId, input.channel, input.accountId)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Connect an available account in this workspace.");
    if (input.enabled) {
      if (!flow.isActive || !flow.isPublished || flow.runtimeVersion == null) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Publish and activate the chatbot before enabling native channels.");
      assertNativeGraph(JSON.parse(flow.nodes) as FlowNode[], input.channel, flow.trigger);
    }
  }
  await prisma.$transaction(async tx => {
    await assertTelegramEditorCurrent(telegramAccess, tx);
    await tx.$queryRaw`SELECT "id" FROM "ChatbotFlow" WHERE "id"=${flowId} AND "tenantId"=${tenantId} FOR UPDATE`;
    const current = await tx.chatbotFlow.findFirst({ where: { id: flowId, tenantId } });
    if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Chatbot not found.");
    const currentBindings = await tx.nativeFlowBinding.findMany({ where: { tenantId, flowId }, select: safeNativeFlowBinding });
    if (expectedRevision !== undefined) {
      if (nativeBindingRevision(flowId, current.whatsappEnabled, currentBindings as NativeFlowBindingInput[]) !== expectedRevision) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, "Reply channels changed in another editor. Refresh before saving.");
      }
    }
    if (whatsappEnabled !== undefined) await tx.chatbotFlow.update({ where: { id: flowId, tenantId }, data: { whatsappEnabled } });
    for (const input of inputs.filter(input => input.enabled)) {
      if (!current.isPublished || !current.isActive || !await getNativeAccountFingerprint(tenantId, input.channel, input.accountId, tx)) throw new ApiError(ErrorCodes.CONFLICT, 409, "The chatbot or connection changed. Reload before saving.");
      assertNativeGraph(JSON.parse(current.nodes) as FlowNode[], input.channel, current.trigger);
    }
    for (const input of inputs) await tx.nativeFlowBinding.upsert({
      where: { tenantId_flowId_channel_accountId: { tenantId, flowId, channel: input.channel, accountId: input.accountId } },
      create: { tenantId, flowId, ...input }, update: { enabled: input.enabled, priority: input.priority, updatedAt: new Date() },
    });
    await tx.nativeFlowBinding.deleteMany({ where: { tenantId, flowId, ...(!telegramAccess.allowed ? { channel: { not: "TELEGRAM" as const } } : {}), ...(inputs.length ? { NOT: { OR: inputs.map(({ channel, accountId }) => ({ channel, accountId })) } } : {}) } });
    await assertTelegramEditorCurrent(telegramAccess, tx);
    if (editorScope && telegramAccess.allowed && (inputs.some(input => input.channel === "TELEGRAM") || currentBindings.some(binding => binding.channel === "TELEGRAM"))) await auditTelegram(tx, editorScope, "flow_reply_bindings_update", flowId);
  });
  return listNativeFlowBindings(tenantId, flowId, editorScope);
}
