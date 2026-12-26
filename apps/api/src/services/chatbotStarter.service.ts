import { MAX_KEYWORDS, MAX_KEYWORD_LENGTH } from "./chatbotCore";
import { randomUUID } from "node:crypto";
import { prisma, type FlowTemplate } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import { logAudit, type AuditInput } from "./audit.service";
import { flowDefinitionSchema, validateFlowDefinition, validateIncomingTrigger } from "./flow/flowValidation";

const starterPrefix = "admin-chatbot-";
const starterScope = { slug: { startsWith: starterPrefix } };

const starterFields = z.object({
  name: z.string().trim().min(1).max(120),
  industry: z.string().trim().regex(/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/).max(50),
  description: z.string().trim().max(500),
  message: z.string().trim().min(1).max(4096),
  trigger: z.enum(["manual", "keyword", "first_message"]),
  triggerKeywords: z.array(z.string().trim().min(1).max(MAX_KEYWORD_LENGTH)).max(MAX_KEYWORDS),
}).strict();

function checkKeywords(value: z.infer<typeof starterFields>, ctx: z.RefinementCtx) {
  const validCount = value.trigger === "keyword" ? value.triggerKeywords.length > 0 : value.triggerKeywords.length === 0;
  const unique = new Set(value.triggerKeywords.map((word) => word.toLowerCase())).size === value.triggerKeywords.length;
  if (!validCount || !unique) {
    ctx.addIssue({ code: "custom", path: ["triggerKeywords"], message: "Add unique keywords for a keyword trigger only." });
  }
}

export const createChatbotStarterSchema = starterFields.superRefine(checkKeywords);
export const chatbotStarterRevisionSchema = z.object({ expectedUpdatedAt: z.iso.datetime() }).strict();
export const updateChatbotStarterSchema = starterFields.extend(chatbotStarterRevisionSchema.shape).superRefine(checkKeywords);

type StarterInput = z.infer<typeof createChatbotStarterSchema>;
type StarterAudit = Pick<AuditInput, "userId" | "ipAddress" | "userAgent">;

function templateContent(value: StarterInput) {
  const { name, industry, description, message, trigger, triggerKeywords } = value;
  const definition = flowDefinitionSchema.parse({
    nodes: [
      { id: "start", type: "START", isEntry: true, next: "reply" },
      { id: "reply", type: "MESSAGE", config: { text: message }, next: "end" },
      { id: "end", type: "END" },
    ],
  });
  validateFlowDefinition(definition, true);
  validateIncomingTrigger(trigger, triggerKeywords, definition.nodes);
  return { name, industry, description, definition: JSON.stringify({ ...definition, starterTrigger: { trigger, triggerKeywords } }) };
}

const savedDefinition = flowDefinitionSchema.extend({ starterTrigger: starterFields.pick({ trigger: true, triggerKeywords: true }) });

function editableStarter(row: FlowTemplate) {
  const { nodes, starterTrigger } = savedDefinition.parse(JSON.parse(row.definition));
  return createChatbotStarterSchema.parse({
    name: row.name, industry: row.industry, description: row.description ?? "",
    message: nodes.find(({ id, type }) => id === "reply" && type === "MESSAGE")?.config.text,
    ...starterTrigger,
  });
}

function serialize(row: FlowTemplate) {
  return { ...editableStarter(row), id: row.id, published: row.isPublic, updatedAt: row.updatedAt.toISOString() };
}

export async function listChatbotStarters() {
  const rows = await prisma.flowTemplate.findMany({ where: starterScope, orderBy: [{ updatedAt: "desc" }, { id: "asc" }] });
  return rows.map(serialize);
}

export async function createChatbotStarter(input: StarterInput, audit: StarterAudit) {
  const content = templateContent(input);
  return prisma.$transaction(async (tx) => {
    const row = await tx.flowTemplate.create({ data: { ...content, slug: `${starterPrefix}${randomUUID()}`, isPublic: false } });
    await logAudit({ ...audit, tenantId: null, action: "CREATE", resource: "ChatbotStarter", resourceId: row.id,
      newValues: { name: row.name, industry: row.industry, published: false } }, tx);
    return serialize(row);
  });
}

export async function saveChatbotStarter(options: {
  id: string;
  expectedUpdatedAt: string;
  mode: "edit" | "publish";
  input?: StarterInput;
  audit: StarterAudit;
}) {
  const { id, expectedUpdatedAt, mode, input, audit } = options;
  return prisma.$transaction(async (tx) => {
    const row = await tx.flowTemplate.findFirst({ where: { id, ...starterScope } });
    if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Shared chatbot starter not found.");
    if (mode === "publish" && row.isPublic) return serialize(row);
    if (row.isPublic || row.updatedAt.toISOString() !== expectedUpdatedAt) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This starter has changed. Reload the catalog before trying again.");
    }
    const content = templateContent(input ?? editableStarter(row));
    const isPublic = mode === "publish";
    const changed = await tx.flowTemplate.updateMany({
      where: { id, ...starterScope, isPublic: false, updatedAt: row.updatedAt },
      data: { ...content, isPublic },
    });
    if (changed.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "This starter has changed. Reload the catalog before trying again.");
    const saved = await tx.flowTemplate.findUniqueOrThrow({ where: { id } });
    await logAudit({ ...audit, tenantId: null, action: "UPDATE", resource: "ChatbotStarter", resourceId: id,
      newValues: { name: saved.name, industry: saved.industry, published: saved.isPublic } }, tx);
    return serialize(saved);
  });
}
