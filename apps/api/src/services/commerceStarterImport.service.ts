import { createHash } from "node:crypto";
import { prisma, Prisma } from "@nexaflow/db";
import {
  ApiError, ErrorCodes, Permissions, TemplateStatus, getCommerceStarterCatalog,
  type CommerceStarter, type CommerceStarterProvider,
} from "@nexaflow/shared";
import { z } from "zod";
import { DEFAULT_RUN_LIMITS } from "./flow/engine";
import { createFlowSchema, validateFlowDefinition, validateIncomingTrigger } from "./flow/flowValidation";
import { assertTemplateContentPolicy, variableNumbers } from "./whatsappTemplate.service";
import { createForm, FORM_QUESTION_TYPES, normalizeQuestions, validateForm } from "./whatsappForm.service";
import type { AuditInput } from "./audit.service";

export const commerceStarterPermissions = {
  template: Permissions.TEMPLATE_SUBMIT,
  chatbot: Permissions.FLOW_PUBLISH,
  form: Permissions.TEAM_MANAGE,
};

export function selectCommerceStarters(provider: CommerceStarterProvider, ids?: string[]): CommerceStarter[] {
  const catalog = getCommerceStarterCatalog(provider);
  if (!ids) return catalog;
  const selected = new Set(ids);
  const matching = catalog.filter(item => selected.has(item.id));
  if (!matching.length || matching.length !== selected.size) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Select valid automation starters from this integration.");
  }
  return matching;
}

const textTemplate = z.object({
  name: z.string().min(1).max(512).regex(/^[a-z0-9_]+$/),
  language: z.string().min(2).max(10),
  category: z.enum(["UTILITY", "MARKETING"]),
  bodyText: z.string().min(1).max(1024),
  footerText: z.string().max(60).optional(),
  samples: z.object({ body: z.array(z.string().trim().min(1)).max(20) }).optional(),
});

const formDraft = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(300).optional(),
  questions: z.array(z.object({
    type: z.enum(FORM_QUESTION_TYPES),
    label: z.string().trim().min(1).max(160),
    required: z.boolean(),
    options: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  })).min(1).max(50),
});

// A workspace gets one stable resource for each catalog item. Ordinary CUIDs and
// user-editable names stay independent, and deleted drafts can be imported again.
function importedResourceId(tenantId: string, itemId: string) {
  const digest = createHash("sha256").update(JSON.stringify(["commerce-starter", tenantId, itemId])).digest("hex");
  return `c${digest.slice(0, 24)}`;
}

async function saveTemplate(tx: Prisma.TransactionClient, tenantId: string, id: string, item: Extract<CommerceStarter, { kind: "template" }>) {
  if (await tx.whatsAppTemplate.findFirst({ where: { tenantId, id }, select: { id: true } })) return false;
  const draft = textTemplate.parse(item.draft);
  assertTemplateContentPolicy({ ...draft, headerType: "NONE" });
  if (variableNumbers(draft.bodyText).length !== (draft.samples?.body.length ?? 0)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Every template variable needs a sample value.");
  }
  const existingName = await tx.whatsAppTemplate.findFirst({ where: { tenantId, name: draft.name, language: draft.language }, select: { id: true } });
  const name = existingName ? `${draft.name.slice(0, 487)}_${id.slice(1)}` : draft.name;
  if (existingName && await tx.whatsAppTemplate.findFirst({ where: { tenantId, name, language: draft.language }, select: { id: true } })) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `A template already uses the starter name ${name}.`);
  }
  await tx.whatsAppTemplate.create({ data: {
    ...draft, tenantId, id, name, templateType: "CUSTOM", headerType: "NONE", status: TemplateStatus.DRAFT, variants: [],
  } });
  return true;
}

async function saveChatbot(tx: Prisma.TransactionClient, tenantId: string, id: string, item: Extract<CommerceStarter, { kind: "chatbot" }>) {
  if (await tx.chatbotFlow.findFirst({ where: { tenantId, id }, select: { id: true } })) return false;
  const draft = createFlowSchema.parse({ ...item.draft, definition: { nodes: item.draft.nodes } });
  validateIncomingTrigger(draft.trigger, draft.triggerKeywords, draft.definition.nodes);
  validateFlowDefinition(draft.definition);
  const templates = getCommerceStarterCatalog(item.provider).filter(starter => starter.kind === "template");
  for (const node of draft.definition.nodes) {
    if (node.type !== "SEND_TEMPLATE") continue;
    const starter = templates.find(template => template.draft.name === node.config.templateName && template.draft.language === node.config.languageCode);
    if (!starter) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The chatbot starter refers to an unknown template.");
    const templateId = importedResourceId(tenantId, starter.id);
    const template = await tx.whatsAppTemplate.findFirst({ where: { tenantId, id: templateId }, select: { name: true } });
    const templateName = template?.name ?? "";
    node.config = {
      ...node.config, templateName, commerceStarterTemplateName: templateName,
      commerceStarterTemplateLanguage: starter.draft.language, commerceStarterTemplateId: templateId,
    };
  }
  await tx.chatbotFlow.create({ data: {
    tenantId, id, name: draft.name, description: draft.description, trigger: draft.trigger,
    triggerKeywords: draft.triggerKeywords, nodes: JSON.stringify(draft.definition.nodes),
    isActive: false, isPublished: false, timeoutMinutes: draft.timeoutMinutes, runLimits: { ...DEFAULT_RUN_LIMITS },
  } });
  return true;
}

async function saveForm(tx: Prisma.TransactionClient, tenantId: string, id: string, item: Extract<CommerceStarter, { kind: "form" }>) {
  if (await tx.whatsAppForm.findFirst({ where: { tenantId, id }, select: { id: true } })) return false;
  const draft = formDraft.parse(item.draft);
  const questions = normalizeQuestions(draft.questions);
  const errors = validateForm(draft.name, questions);
  if (errors.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, errors[0]);
  await createForm(tenantId, { ...draft, questions }, { db: tx, id });
  return true;
}

export async function importCommerceStarters(input: {
  tenantId: string;
  provider: CommerceStarterProvider;
  starters: CommerceStarter[];
  actor: Pick<AuditInput, "userId" | "ipAddress" | "userAgent">;
}) {
  const { tenantId, provider, starters, actor } = input;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        const items = [];
        for (const starter of starters) {
          const resourceId = importedResourceId(tenantId, starter.id);
          let created: boolean;
          switch (starter.kind) {
            case "template": created = await saveTemplate(tx, tenantId, resourceId, starter); break;
            case "chatbot": created = await saveChatbot(tx, tenantId, resourceId, starter); break;
            case "form": created = await saveForm(tx, tenantId, resourceId, starter); break;
          }
          items.push({ id: starter.id, kind: starter.kind, resourceId, created });
        }
        const created = items.filter(item => item.created);
        if (created.length) {
          await tx.auditLog.create({ data: {
            tenantId, ...actor, action: "CREATE", resource: "CommerceAutomationStarterPack", resourceId: provider,
            newValues: JSON.stringify({ items: created }),
          } });
        }
        return { items };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      // An overlapping import may have created the same IDs. Re-run against committed rows.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !["P2002", "P2034"].includes(error.code)) throw error;
    }
  }
  throw new ApiError(ErrorCodes.CONFLICT, 409, "These drafts were updated concurrently. Try importing again.");
}
