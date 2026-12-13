import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { updateFlowDirectly } from "./flow/flowVersions.service";
import {
  buildKeywordBotNodes,
  normalizeKeywords,
  summarizeBot,
  type BotSummary,
  type ChatbotFlowRow,
} from "./chatbotCore";

// =====================================================================
// Chatbot service — the simple keyword/AI auto-reply manager over ChatbotFlow.
// Distinct from flows.routes (the advanced visual builder) and whatsapp-forms
// (Meta native Flows). Simple bots store a START → MESSAGE → END graph; opening
// one in the visual builder (/flows/:id/edit) still works since it's the same row.
// =====================================================================

const SELECT = {
  id: true,
  name: true,
  isActive: true,
  isPublished: true,
  whatsappEnabled: true,
  nativeBindings: { where: { enabled: true }, select: { channel: true } },
  trigger: true,
  triggerKeywords: true,
  aiIntentEnabled: true,
  fallbackMessage: true,
  nodes: true,
  updatedAt: true,
} as const;

export interface CreateBotInput {
  name: string;
  keywords?: unknown;
  reply: string;
  aiIntentEnabled?: boolean;
  fallbackMessage?: string | null;
}

export interface UpdateBotInput {
  name?: string;
  keywords?: unknown;
  reply?: string;
  isActive?: boolean;
  isPublished?: boolean;
  aiIntentEnabled?: boolean;
  fallbackMessage?: string | null;
}

export async function listBots(tenantId: string): Promise<BotSummary[]> {
  const rows = await prisma.chatbotFlow.findMany({
    where: { tenantId },
    orderBy: { updatedAt: "desc" },
    select: SELECT,
  });
  return rows.map((r) => summarizeBot(r as ChatbotFlowRow));
}

async function findScoped(tenantId: string, id: string) {
  const row = await prisma.chatbotFlow.findFirst({ where: { id, tenantId }, select: SELECT });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Chatbot not found.");
  return row;
}

export async function getBot(tenantId: string, id: string): Promise<BotSummary> {
  return summarizeBot((await findScoped(tenantId, id)) as ChatbotFlowRow);
}

export async function createKeywordBot(
  tenantId: string,
  input: CreateBotInput,
): Promise<BotSummary> {
  const graph = buildKeywordBotNodes(input.reply);
  const row = await prisma.chatbotFlow.create({
    data: {
      tenantId,
      name: input.name.trim(),
      trigger: "keyword",
      triggerKeywords: normalizeKeywords(input.keywords),
      nodes: JSON.stringify(graph.nodes),
      edges: JSON.stringify(graph.edges),
      aiIntentEnabled: input.aiIntentEnabled ?? false,
      fallbackMessage: input.fallbackMessage?.trim() || null,
      isActive: false,
      isPublished: false,
    },
    select: SELECT,
  });
  return summarizeBot(row as ChatbotFlowRow);
}

export async function updateBot(
  tenantId: string,
  id: string,
  input: UpdateBotInput,
  userId?: string,
): Promise<BotSummary> {
  const data: Prisma.ChatbotFlowUpdateInput = {};
  if (input.name !== undefined) data.name = input.name.trim();
  if (input.keywords !== undefined) data.triggerKeywords = normalizeKeywords(input.keywords);
  if (input.isActive !== undefined) data.isActive = input.isActive;
  if (input.isPublished !== undefined) data.isPublished = input.isPublished;
  if (input.aiIntentEnabled !== undefined) data.aiIntentEnabled = input.aiIntentEnabled;
  if (input.fallbackMessage !== undefined) {
    data.fallbackMessage = input.fallbackMessage?.trim() || null;
  }
  if (input.reply !== undefined) {
    const graph = buildKeywordBotNodes(input.reply);
    data.nodes = JSON.stringify(graph.nodes);
    data.edges = JSON.stringify(graph.edges);
  }
  const { updated } = await updateFlowDirectly({ tenantId, flowId: id }, userId, () => data);
  return summarizeBot(updated);
}

export async function deleteBot(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.chatbotFlow.delete({ where: { id } });
}
