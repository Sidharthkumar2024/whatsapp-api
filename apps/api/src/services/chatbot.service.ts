import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { DEFAULT_RUN_LIMITS } from "./flow/engine";
import { flowDefinitionSchema, validateFlowDefinition, validateIncomingTrigger } from "./flow/flowValidation";
import { updateFlowDirectly } from "./flow/flowVersions.service";
import {
  buildKeywordBotNodes,
  keywordProblem,
  normalizeKeywords,
  replaceReplyText,
  summarizeBot,
  triggerForKeywords,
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

function readKeywords(raw: unknown): string[] {
  const keywords = normalizeKeywords(raw);
  const problem = keywordProblem(keywords);
  if (problem) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, problem);
  return keywords;
}

/** A bot must be complete before it can go live. */
function assertReadyToRun(flow: { nodes: string; edges: string | null; trigger: string; triggerKeywords: string[] }) {
  let parsed: ReturnType<typeof flowDefinitionSchema.safeParse> | null = null;
  try {
    parsed = flowDefinitionSchema.safeParse({ nodes: JSON.parse(flow.nodes), edges: flow.edges ? JSON.parse(flow.edges) : undefined });
  } catch { /* reported below */ }
  if (!parsed?.success) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Open this chatbot in the builder and fix its steps before turning it on.");
  validateFlowDefinition(parsed.data, true);
  validateIncomingTrigger(flow.trigger, flow.triggerKeywords, parsed.data.nodes);
}

export async function createKeywordBot(
  tenantId: string,
  input: CreateBotInput,
): Promise<BotSummary> {
  const graph = buildKeywordBotNodes(input.reply);
  const keywords = readKeywords(input.keywords);
  const row = await prisma.chatbotFlow.create({
    data: {
      tenantId,
      name: input.name.trim(),
      trigger: triggerForKeywords(keywords),
      triggerKeywords: keywords,
      runLimits: { ...DEFAULT_RUN_LIMITS },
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
  const keywords = input.keywords === undefined ? undefined : readKeywords(input.keywords);
  if (input.aiIntentEnabled !== undefined) data.aiIntentEnabled = input.aiIntentEnabled;
  if (input.fallbackMessage !== undefined) {
    data.fallbackMessage = input.fallbackMessage?.trim() || null;
  }
  const { updated } = await updateFlowDirectly({ tenantId, flowId: id }, userId, (flow) => {
    const next = { ...data };
    if (keywords) {
      next.triggerKeywords = keywords;
      next.trigger = triggerForKeywords(keywords, flow.trigger);
    }
    if (input.reply !== undefined) {
      const nodes = replaceReplyText(flow.nodes, input.reply);
      if (nodes === null) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This chatbot has more than one step. Change its messages in the builder.");
      next.nodes = nodes;
    }
    // Publishing turns a bot on and unpublishing turns it off; a bot that is on is always published.
    if (input.isPublished !== undefined) {
      next.isPublished = input.isPublished;
      if (!input.isPublished || !flow.isPublished) next.isActive = input.isPublished;
    }
    if (input.isActive !== undefined && input.isPublished !== false) {
      next.isActive = input.isActive;
      if (input.isActive) next.isPublished = true;
    }
    if (next.isActive === true && !flow.isActive) {
      assertReadyToRun({
        nodes: (next.nodes as string | undefined) ?? flow.nodes, edges: flow.edges,
        trigger: (next.trigger as string | undefined) ?? flow.trigger, triggerKeywords: keywords ?? flow.triggerKeywords,
      });
    }
    // A draft saved in the builder would overwrite these changes when it is published: keep both in step.
    if (flow.draft && typeof flow.draft === "object" && !Array.isArray(flow.draft)) {
      const draft = { ...(flow.draft as Record<string, unknown>) };
      if (keywords) { draft.triggerKeywords = keywords; draft.trigger = triggerForKeywords(keywords, String(draft.trigger ?? flow.trigger)); }
      if (data.fallbackMessage !== undefined) draft.fallbackMessage = data.fallbackMessage;
      if (data.aiIntentEnabled !== undefined) draft.aiIntentEnabled = data.aiIntentEnabled;
      if (input.reply !== undefined && typeof draft.nodes === "string") draft.nodes = replaceReplyText(draft.nodes, input.reply) ?? draft.nodes;
      next.draft = draft as Prisma.InputJsonObject;
    }
    return next;
  });
  return summarizeBot(updated);
}

export async function deleteBot(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.chatbotFlow.delete({ where: { id, tenantId } });
}
