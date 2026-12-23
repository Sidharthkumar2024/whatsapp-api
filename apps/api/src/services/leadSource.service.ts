// =====================================================================
// Lead sources (ADR-107): one private URL per portal, directory or form.
//
// Intake stores the lead and answers at once; the actions run afterwards.
// A lead is claimed once (RECEIVED → PROCESSING), so a repeated delivery or
// a second worker can never message the customer twice. A lead interrupted
// mid-way is marked, not replayed.
// Sending goes through sendTemplateToPhone, so opt-out, compliance, wallet
// and throttle checks apply and the wallet is debited after acceptance.
// =====================================================================
import crypto from "node:crypto";
import { Worker } from "bullmq";
import { z } from "zod";
import { Prisma, prisma, type LeadSource, type LeadSourceEvent } from "@nexaflow/db";
import { ApiError, ErrorCodes, TemplateStatus, UserRole } from "@nexaflow/shared";
import { getQueueConnection, getLeadSourceQueue, QueueNames, trackWorker } from "../lib/queue";
import { getRedis } from "../lib/redis";
import { decryptToken, encryptToken } from "../lib/tokenCrypto";
import { getEligibleRoutingCandidates } from "./agentWorkforce.service";
import { getTenantFeatures } from "./features.service";
import { dispatchFlowTriggers } from "./flow/flowTrigger.service";
import { startFlowRun } from "./flow/engine";
import { createNotification, notifyTenantRoles } from "./notification.service";
import { ensureDefaultPipeline } from "./pipeline.service";
import { sendToUser } from "./pushNotification.service";
import { sendTemplateToPhone } from "./templateSend.service";
import { emitWebhookEvent } from "./webhook.service";
import { findActiveWhatsAppConversation, activeWhatsAppConversationScope, withWhatsAppConversationTransaction } from "./whatsappConversation.service";
import { bodyOnlyTemplateHeaderError, variableNumbers } from "./whatsappTemplate.service";
import {
  LEAD_FIELDS, LEAD_SOURCE_KINDS, leadPhone, readLeadFields, responseTimes, sampleLead, templateParam, validLeadPath,
  type LeadField, type LeadFields, type LeadSourceKind,
} from "./leadSourceParse";

export const MAX_LEAD_SOURCES = 25;
const RAW_DAYS = 30;
const DAY = 86_400_000;
const PULL_EVERY_MS = 5 * 60_000;
const PULL_BACKOFF_MS = 15 * 60_000;

const paramField = z.enum(["name", "phone", "email", "project", "city", "budget", "message", "source"]);
const templateAction = z.object({ templateId: z.string().min(1).max(64), params: z.array(paramField).max(20).default([]) });
export const leadActionsSchema = z.object({
  tag: z.string().trim().min(1).max(60).nullable().default(null),
  template: templateAction.extend({ dailyLimit: z.number().int().min(1).max(10_000).default(200) }).nullable().default(null),
  agentIds: z.array(z.string().max(64)).max(100).default([]),
  dealStageId: z.string().max(64).nullable().default(null),
  flowId: z.string().max(64).nullable().default(null),
  notify: z.boolean().default(true),
  remindHours: z.number().int().min(1).max(168).nullable().default(null),
  agentAlert: templateAction.extend({ phones: z.array(z.string().max(30)).min(1).max(5) }).nullable().default(null),
});
export type LeadActions = z.infer<typeof leadActionsSchema>;

export const leadSourceInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  wabaNumberId: z.string().max(64).nullable().default(null),
  enabled: z.boolean().default(true),
  dedupeDays: z.number().int().min(0).max(90).default(7),
  consent: z.boolean().default(false),
  fieldPaths: z.partialRecord(z.enum(LEAD_FIELDS), z.string().trim().max(120)).default({}),
  actions: leadActionsSchema,
});
export type LeadSourceInput = z.infer<typeof leadSourceInputSchema>;

const bad = (message: string) => new ApiError(ErrorCodes.BAD_REQUEST, 400, message);
const hash = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
const newToken = () => crypto.randomBytes(24).toString("base64url");
const kindOf = (source: Pick<LeadSource, "kind">) => (source.kind in LEAD_SOURCE_KINDS ? source.kind : "OTHER") as LeadSourceKind;
const actionsOf = (source: Pick<LeadSource, "actions">) => leadActionsSchema.parse(source.actions ?? {});
const errorText = (error: unknown) => (error instanceof ApiError ? error.message : "Something went wrong. Check the setup and try again.").slice(0, 300);

// ---------------------------------------------------------------- settings

async function usableTemplate(tenantId: string, templateId: string, params: number) {
  const template = await prisma.whatsAppTemplate.findFirst({
    where: { id: templateId, tenantId },
    select: { name: true, language: true, status: true, bodyText: true, headerType: true, templateType: true, category: true },
  });
  if (!template || template.status !== TemplateStatus.APPROVED) throw bad("Choose a template approved by Meta.");
  if (template.templateType === "LIMITED_TIME_OFFER") throw bad("Limited-time offers can only be sent from broadcasts.");
  const header = bodyOnlyTemplateHeaderError(template.headerType);
  if (header) throw bad(header);
  const needed = variableNumbers(template.bodyText).length;
  if (needed !== params) throw bad(`"${template.name}" has ${needed} variable${needed === 1 ? "" : "s"}; choose a lead field for each.`);
  return template;
}

const consentError = "This template is Marketing. Turn on “Leads agreed to WhatsApp messages” only if the form asks for it, or choose a Utility template.";

async function validate(tenantId: string, input: LeadSourceInput) {
  const { actions } = input;
  const wrong = Object.values(input.fieldPaths).find((path) => path && !validLeadPath(path));
  if (wrong) throw bad(`"${wrong}" isn't a valid field path. Use dots, e.g. customer.mobile.`);
  if (input.wabaNumberId && !await prisma.wabaNumber.count({ where: { id: input.wabaNumberId, tenantId, status: "ACTIVE" } })) throw bad("Choose one of your active WhatsApp numbers.");
  if (actions.template) {
    const template = await usableTemplate(tenantId, actions.template.templateId, actions.template.params.length);
    if (template.category === "MARKETING" && !input.consent) throw bad(consentError);
  }
  if (actions.agentAlert) {
    await usableTemplate(tenantId, actions.agentAlert.templateId, actions.agentAlert.params.length);
    if (actions.agentAlert.phones.some((phone) => !leadPhone(phone))) throw bad("Enter the team WhatsApp numbers with country code.");
  }
  if (actions.agentIds.length) {
    const count = await prisma.user.count({ where: { id: { in: actions.agentIds }, tenantId, status: "ACTIVE", role: { in: [UserRole.AGENT, UserRole.TEAM_LEAD] } } });
    if (count !== new Set(actions.agentIds).size) throw bad("One of the chosen agents is no longer available.");
  }
  if (actions.dealStageId && !await prisma.pipelineStage.count({ where: { id: actions.dealStageId, tenantId, kind: "OPEN" } })) throw bad("Choose an open pipeline stage.");
  if (actions.flowId && !await prisma.chatbotFlow.count({ where: { id: actions.flowId, tenantId, isActive: true, whatsappEnabled: true } })) throw bad("Choose a published WhatsApp chatbot.");
}

function view(source: LeadSource) {
  return {
    id: source.id, kind: source.kind, name: source.name, wabaNumberId: source.wabaNumberId, enabled: source.enabled,
    fieldPaths: source.fieldPaths as Partial<Record<LeadField, string>>, actions: actionsOf(source), dedupeDays: source.dedupeDays,
    consent: source.consent, lastLeadAt: source.lastLeadAt, createdAt: source.createdAt,
    pull: { keyHint: source.pullKeyHint, status: source.pullStatus, nextAt: source.pullNextAt, lastAt: source.pullCursorAt },
  };
}

async function own(tenantId: string, id: string) {
  const source = await prisma.leadSource.findFirst({ where: { id, tenantId } });
  if (!source) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Lead source not found.");
  return source;
}

export async function listLeadSources(tenantId: string) {
  return (await prisma.leadSource.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" } })).map(view);
}

export async function createLeadSource(tenantId: string, userId: string, input: { kind: LeadSourceKind; name: string; wabaNumberId?: string | null }) {
  if (input.wabaNumberId && !await prisma.wabaNumber.count({ where: { id: input.wabaNumberId, tenantId, status: "ACTIVE" } })) throw bad("Choose one of your active WhatsApp numbers.");
  const token = newToken();
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`lead-sources:${tenantId}`}, 0))`;
    if (await tx.leadSource.count({ where: { tenantId } }) >= MAX_LEAD_SOURCES) throw bad(`You can have up to ${MAX_LEAD_SOURCES} lead sources.`);
    const actions = leadActionsSchema.parse({ tag: LEAD_SOURCE_KINDS[input.kind] });
    return view(await tx.leadSource.create({
      data: { tenantId, kind: input.kind, name: input.name, wabaNumberId: input.wabaNumberId ?? null, tokenHash: hash(token), tokenEnc: encryptToken(token), actions, createdByUserId: userId },
    }));
  });
}

export async function updateLeadSource(tenantId: string, id: string, input: LeadSourceInput) {
  await own(tenantId, id);
  await validate(tenantId, input);
  const fieldPaths = Object.fromEntries(Object.entries(input.fieldPaths).filter(([, path]) => path));
  await prisma.leadSource.updateMany({
    where: { id, tenantId },
    data: { name: input.name, wabaNumberId: input.wabaNumberId, enabled: input.enabled, dedupeDays: input.dedupeDays, consent: input.consent, fieldPaths, actions: input.actions },
  });
  return view(await own(tenantId, id));
}

export async function revealLeadSourceUrl(tenantId: string, id: string, apiBase: string) {
  return { url: `${apiBase}/webhooks/leads/${decryptToken((await own(tenantId, id)).tokenEnc)}` };
}

/** New URL; the old one stops working immediately. */
export async function rotateLeadSourceUrl(tenantId: string, id: string, apiBase: string) {
  await own(tenantId, id);
  const token = newToken();
  await prisma.leadSource.updateMany({ where: { id, tenantId }, data: { tokenHash: hash(token), tokenEnc: encryptToken(token) } });
  return { url: `${apiBase}/webhooks/leads/${token}` };
}

export async function deleteLeadSource(tenantId: string, id: string) {
  await own(tenantId, id);
  await prisma.leadSource.deleteMany({ where: { id, tenantId } });
}

// ---------------------------------------------------------------- intake

export type Intake = { eventId: string | null; status: string };

/** Store one lead. Duplicates and unusable leads are logged but run nothing. */
export async function storeLead(source: LeadSource, payload: unknown, options: { isTest?: boolean } = {}): Promise<Intake> {
  const fields = readLeadFields(kindOf(source), payload, source.fieldPaths as Partial<Record<LeadField, string>>);
  const phone = leadPhone(fields.phone);
  const isTest = Boolean(options.isTest);
  const base = {
    tenantId: source.tenantId, sourceId: source.id, isTest, phone, name: fields.name?.slice(0, 120) ?? null, email: fields.email?.slice(0, 200) ?? null,
    externalId: fields.externalId?.slice(0, 200) ?? null, fields: fields as Prisma.InputJsonValue, raw: (payload ?? {}) as Prisma.InputJsonValue,
  };
  return prisma.$transaction(async (tx) => {
    // One lead at a time per source, so two copies arriving together are seen.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`lead-source:${source.id}`}, 0))`;
    if (base.externalId && await tx.leadSourceEvent.count({ where: { sourceId: source.id, externalId: base.externalId } })) return { eventId: null, status: "DUPLICATE" };
    const repeat = !isTest && phone && source.dedupeDays > 0 && await tx.leadSourceEvent.count({
      where: { sourceId: source.id, phone, isTest: false, status: { notIn: ["DUPLICATE", "UNUSABLE"] }, createdAt: { gte: new Date(Date.now() - source.dedupeDays * DAY) } },
    });
    const status = !phone ? "UNUSABLE" : repeat ? "DUPLICATE" : "RECEIVED";
    const detail = !phone ? "No usable mobile number in this lead." : repeat ? `Same phone within ${source.dedupeDays} days.` : null;
    const event = await tx.leadSourceEvent.create({ data: { ...base, status, detail }, select: { id: true } });
    if (!isTest) await tx.leadSource.update({ where: { id: source.id }, data: { lastLeadAt: new Date() } });
    return { eventId: event.id, status };
  });
}

/** The enabled source behind a URL token, or null. */
export async function findLeadSourceByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
  const source = await prisma.leadSource.findUnique({ where: { tokenHash: hash(token) } });
  if (!source?.enabled) return null;
  const tenant = await prisma.tenant.findUnique({ where: { id: source.tenantId }, select: { status: true } });
  return tenant?.status === "ACTIVE" && (await getTenantFeatures(source.tenantId)).integrations ? source : null;
}

export async function sendTestLead(tenantId: string, id: string, phone: string | null) {
  const source = await own(tenantId, id);
  const payload = sampleLead(kindOf(source), phone ?? "98100 00000");
  const fields = readLeadFields(kindOf(source), payload, source.fieldPaths as Partial<Record<LeadField, string>>);
  if (!phone) return { preview: true as const, fields };
  if (!leadPhone(phone)) throw bad("Enter a mobile number with country code.");
  const { eventId } = await storeLead(source, payload, { isTest: true });
  if (eventId) await processLead(eventId);
  return { preview: false as const, fields, lead: eventId ? await prisma.leadSourceEvent.findFirst({ where: { id: eventId, tenantId } }) : null };
}

// ---------------------------------------------------------------- actions

type StepResult = { step: string; ok: boolean; detail: string };

async function openChat(source: LeadSource, contactId: string) {
  const number = await prisma.wabaNumber.findFirst({
    where: { tenantId: source.tenantId, status: "ACTIVE", ...(source.wabaNumberId ? { id: source.wabaNumberId } : { isPrimary: true }) },
    select: { id: true, isPrimary: true },
  });
  if (source.wabaNumberId && !number) throw bad("The WhatsApp number for this source is no longer active.");
  const scope = activeWhatsAppConversationScope(source.tenantId, contactId);
  return withWhatsAppConversationTransaction(async (tx) =>
    await findActiveWhatsAppConversation(tx, scope, number?.id ?? null, number?.isPrimary ?? true) ??
    tx.conversation.create({ data: { ...scope, wabaNumberId: number?.id ?? null, lastMessageAt: new Date() }, select: { id: true, agentId: true } }));
}

async function saveContact(source: LeadSource, event: LeadSourceEvent) {
  const phone = event.phone!;
  const name = event.name?.trim() || phone;
  const where = { tenantId_phoneNumber: { tenantId: source.tenantId, phoneNumber: phone } };
  const contact = await prisma.contact.upsert({
    where, update: {},
    create: { tenantId: source.tenantId, phoneNumber: phone, name, email: event.email, tags: [], source: source.kind === "WEBSITE_FORM" ? "WEBSITE_FORM" : "LEAD_PORTAL" },
  });
  // Fill gaps only: never overwrite what the team already saved.
  if ((contact.name === phone && name !== phone) || (!contact.email && event.email)) {
    await prisma.contact.updateMany({ where: { id: contact.id, tenantId: source.tenantId }, data: { ...(contact.name === phone ? { name } : {}), ...(!contact.email && event.email ? { email: event.email } : {}) } });
  }
  // Consent never clears an earlier opt-out.
  if (source.consent) await prisma.contact.updateMany({ where: { id: contact.id, tenantId: source.tenantId, optedOut: false, optedInAt: null }, data: { optedInAt: new Date(), optInSource: "website_form" } });
  return contact;
}

async function pickAgent(source: LeadSource, agentIds: string[]) {
  const eligible = (await getEligibleRoutingCandidates(source.tenantId, null, { numberId: source.wabaNumberId })).filter(({ id }) => agentIds.includes(id));
  if (!eligible.length) return null;
  const turn = await (await getRedis()).incr(`lead-source:${source.id}:turn`).catch(() => 1);
  return eligible[(turn - 1) % eligible.length].id;
}

/** Take one of the source's sends for the last 24 hours, or return false. */
async function claimTemplateSend(source: LeadSource, eventId: string, limit: number) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`lead-source-send:${source.id}`}, 0))`;
    if (await tx.leadSourceEvent.count({ where: { sourceId: source.id, templateSentAt: { gte: new Date(Date.now() - DAY) } } }) >= limit) return false;
    await tx.leadSourceEvent.update({ where: { id: eventId }, data: { templateSentAt: new Date() } });
    return true;
  });
}

function leadNote(source: LeadSource, fields: LeadFields) {
  const lines = (["project", "city", "budget", "message"] as const).flatMap((key) => fields[key] ? [`${key[0].toUpperCase()}${key.slice(1)}: ${fields[key]}`] : []);
  return [`New lead from ${source.name}`, ...lines].join("\n").slice(0, 2000);
}

/** Run the chosen actions for one stored lead, exactly once. */
export async function processLead(eventId: string): Promise<void> {
  const claimed = await prisma.leadSourceEvent.updateMany({ where: { id: eventId, status: "RECEIVED" }, data: { status: "PROCESSING", startedAt: new Date() } });
  if (claimed.count !== 1) return;
  const event = await prisma.leadSourceEvent.findUniqueOrThrow({ where: { id: eventId }, include: { source: true } });
  const { source } = event;
  const tenantId = source.tenantId;
  const results: StepResult[] = [];
  const state: { contactId?: string; conversationId?: string; agentId?: string | null } = {};
  const step = async (name: string, run: () => Promise<string>) => {
    try { results.push({ step: name, ok: true, detail: await run() }); }
    catch (error) {
      if (!(error instanceof ApiError)) console.error(`[lead-source] ${name} failed`, error instanceof Error ? error.message : error);
      results.push({ step: name, ok: false, detail: errorText(error) });
    }
  };

  try {
    const actions = actionsOf(source);
    const fields = event.fields as LeadFields;
    const params = (names: string[]) => names.map((name) => templateParam(name === "source" ? source.name : name === "phone" ? event.phone! : fields[name as LeadField], name));
    const label = event.name ?? event.phone!;

    await step("contact", async () => { state.contactId = (await saveContact(source, event)).id; return "Contact saved"; });
    if (state.contactId) {
      const contactId = state.contactId;
      await step("chat", async () => {
        const chat = await openChat(source, contactId);
        state.conversationId = chat.id; state.agentId = chat.agentId;
        await prisma.conversationNote.create({ data: { tenantId, conversationId: chat.id, authorId: null, body: leadNote(source, fields) } });
        return "Lead details added to the chat";
      });
      if (actions.agentIds.length && state.conversationId) await step("agent", async () => {
        if (state.agentId) return "Chat already has an agent";
        const agentId = await pickAgent(source, actions.agentIds);
        if (!agentId) throw bad("None of the chosen agents is available now.");
        const { count } = await prisma.conversation.updateMany({ where: { id: state.conversationId, tenantId, agentId: null }, data: { agentId } });
        if (!count) return "Chat already has an agent";
        state.agentId = agentId;
        return "Agent assigned";
      });
      if (actions.template) await step("template", async () => {
        const template = await usableTemplate(tenantId, actions.template!.templateId, actions.template!.params.length);
        if (template.category === "MARKETING" && !source.consent) throw bad(consentError);
        if (!await claimTemplateSend(source, event.id, actions.template!.dailyLimit)) throw bad("The 24-hour message limit for this source was reached.");
        try {
          await sendTemplateToPhone({ tenantId, phoneNumber: event.phone!, templateName: template.name, languageCode: template.language, bodyParams: params(actions.template!.params), wabaNumberId: source.wabaNumberId, reason: `Lead source: ${source.name}`.slice(0, 200) });
        } catch (error) {
          await prisma.leadSourceEvent.update({ where: { id: event.id }, data: { templateSentAt: null } });
          throw error;
        }
        return "WhatsApp message sent";
      });
      // After the welcome message, so a chatbot started by the tag follows it.
      if (actions.tag) await step("tag", async () => {
        const tag = actions.tag!;
        const { count } = await prisma.contact.updateMany({ where: { id: contactId, tenantId, NOT: { tags: { has: tag } } }, data: { tags: { push: tag } } });
        if (count) await dispatchFlowTriggers({ tenantId, trigger: "tag_added", contactId, tag });
        return count ? `Tagged “${tag}”` : `Already tagged “${tag}”`;
      });
      if (actions.dealStageId) await step("deal", async () => {
        await ensureDefaultPipeline(tenantId);
        const stage = await prisma.pipelineStage.findFirst({ where: { id: actions.dealStageId!, tenantId, kind: "OPEN" } });
        if (!stage) throw bad("The chosen pipeline stage no longer exists.");
        if (await prisma.lead.count({ where: { tenantId, contactId, pipelineId: stage.pipelineId, stage: { kind: "OPEN" } } })) return "Contact already has an open deal";
        const lead = await prisma.lead.create({
          data: { tenantId, contactId, title: `${label} — ${fields.project ?? source.name}`.slice(0, 200), description: fields.message ?? null, status: stage.status, pipelineId: stage.pipelineId, stageId: stage.id, stageEnteredAt: new Date(), assigneeId: state.agentId ?? null },
        });
        void emitWebhookEvent(tenantId, "LEAD_CREATED", { leadId: lead.id, contactId, title: lead.title, value: lead.value });
        void dispatchFlowTriggers({ tenantId, trigger: "lead_created", contactId, initialVars: { leadId: lead.id, leadTitle: lead.title } });
        return "Deal added";
      });
      if (actions.flowId) await step("chatbot", async () => {
        if (!await prisma.chatbotFlow.count({ where: { id: actions.flowId!, tenantId, isActive: true, whatsappEnabled: true } })) throw bad("The chosen chatbot is not published.");
        await startFlowRun({ tenantId, flowId: actions.flowId!, contactId, conversationId: state.conversationId, initialVars: { leadSource: source.name, ...fields } });
        return "Chatbot started";
      });
    }
    if (actions.notify) await step("notify", async () => {
      const note = { type: "SYSTEM", title: `New lead: ${label}`.slice(0, 120), body: source.name, linkUrl: state.conversationId ? `/inbox?conversation=${state.conversationId}` : "/lead-sources" };
      if (state.agentId) {
        await createNotification({ tenantId, userId: state.agentId, ...note });
        await sendToUser(state.agentId, { title: note.title, body: note.body, data: state.conversationId ? { type: "message", conversationId: state.conversationId } : undefined }).catch(() => undefined);
        return "Agent notified";
      }
      await notifyTenantRoles({ tenantId, roles: [UserRole.BUSINESS_ADMIN], ...note });
      return "Admins notified";
    });
    if (actions.agentAlert) await step("alert", async () => {
      const template = await usableTemplate(tenantId, actions.agentAlert!.templateId, actions.agentAlert!.params.length);
      let sent = 0;
      let failure: unknown;
      for (const phone of new Set(actions.agentAlert!.phones.map((value) => leadPhone(value)!))) {
        try {
          await sendTemplateToPhone({ tenantId, phoneNumber: phone, templateName: template.name, languageCode: template.language, bodyParams: params(actions.agentAlert!.params), wabaNumberId: source.wabaNumberId, contactName: "Team alert", reason: `Lead alert: ${source.name}`.slice(0, 200) });
          sent += 1;
        } catch (error) { failure = error; }
      }
      if (failure) throw bad(`${sent} team alert${sent === 1 ? "" : "s"} sent. ${errorText(failure)}`);
      return `${sent} team alert${sent === 1 ? "" : "s"} sent`;
    });
    await finish(actions.remindHours && state.conversationId ? new Date(Date.now() + actions.remindHours * 3_600_000) : null);
  } catch (error) {
    console.error("[lead-source] lead failed", error instanceof Error ? error.message : error);
    results.push({ step: "setup", ok: false, detail: "The lead could not be processed. Check this source's settings." });
    await finish(null);
  }

  async function finish(remindAt: Date | null) {
    const failed = results.filter((result) => !result.ok);
    await prisma.leadSourceEvent.update({
      where: { id: event.id },
      data: { status: failed.length ? "PARTIAL" : "DONE", results, detail: failed[0]?.detail ?? null, contactId: state.contactId ?? null, conversationId: state.conversationId ?? null, agentId: state.agentId ?? null, remindAt },
    });
  }
}

// ---------------------------------------------------------------- reports

export async function listLeads(tenantId: string, filter: { sourceId?: string; problems?: boolean; days: number }) {
  return prisma.leadSourceEvent.findMany({
    where: {
      tenantId, sourceId: filter.sourceId, createdAt: { gte: new Date(Date.now() - filter.days * DAY) },
      ...(filter.problems ? { status: { in: ["PARTIAL", "DUPLICATE", "UNUSABLE"] } } : {}),
    },
    orderBy: { createdAt: "desc" }, take: 100, include: { source: { select: { name: true, kind: true } } },
  });
}

/** Midnight in India, where every supported portal reports its day. */
export function indiaDayStart(now = new Date()) {
  const offset = 5.5 * 3_600_000;
  return new Date(Math.floor((now.getTime() + offset) / DAY) * DAY - offset);
}

export async function leadSourceSummary(tenantId: string) {
  const month = new Date(Date.now() - 30 * DAY);
  const week = new Date(Date.now() - 7 * DAY);
  const [counts, answered] = await Promise.all([
    prisma.$queryRaw<Array<{ sourceId: string; today: number; week: number; month: number; duplicates: number; unusable: number }>>`
      SELECT "sourceId",
        COUNT(*) FILTER (WHERE status NOT IN ('DUPLICATE','UNUSABLE') AND "createdAt" >= ${indiaDayStart()})::int AS today,
        COUNT(*) FILTER (WHERE status NOT IN ('DUPLICATE','UNUSABLE') AND "createdAt" >= ${week})::int AS week,
        COUNT(*) FILTER (WHERE status NOT IN ('DUPLICATE','UNUSABLE'))::int AS month,
        COUNT(*) FILTER (WHERE status = 'DUPLICATE')::int AS duplicates,
        COUNT(*) FILTER (WHERE status = 'UNUSABLE')::int AS unusable
      FROM "LeadSourceEvent" WHERE "tenantId" = ${tenantId} AND NOT "isTest" AND "createdAt" >= ${month} GROUP BY "sourceId"`,
    prisma.$queryRaw<Array<{ seconds: number | null }>>`
      SELECT EXTRACT(EPOCH FROM (
        SELECT MIN(m."createdAt") FROM "Message" m JOIN "Conversation" c ON c.id = m."conversationId"
        WHERE c."tenantId" = ${tenantId} AND c."contactId" = e."contactId" AND m.direction = 'OUTBOUND' AND m."createdAt" >= e."createdAt"
      ) - e."createdAt")::float8 AS seconds
      FROM "LeadSourceEvent" e WHERE e."tenantId" = ${tenantId} AND NOT e."isTest" AND e."contactId" IS NOT NULL AND e."createdAt" >= ${month}`,
  ]);
  const seconds = answered.flatMap((row) => row.seconds === null ? [] : [Number(row.seconds)]);
  return { sources: counts, response: { ...responseTimes(seconds), waiting: answered.length - seconds.length } };
}

// ---------------------------------------------------------------- IndiaMART fetch

export async function setIndiaMartKey(tenantId: string, id: string, key: string | null) {
  const source = await own(tenantId, id);
  if (source.kind !== "INDIAMART") throw bad("Only IndiaMART sources use a CRM key.");
  await prisma.leadSource.updateMany({
    where: { id, tenantId },
    data: key
      ? { pullKeyEnc: encryptToken(key), pullKeyHint: key.slice(-4), pullStatus: "WAITING", pullCursorAt: null, pullNextAt: new Date() }
      : { pullKeyEnc: null, pullKeyHint: null, pullStatus: null, pullCursorAt: null, pullNextAt: null },
  });
  return view(await own(tenantId, id));
}

const INDIAMART_API = "https://mapi.indiamart.com/wservce/crm/crmListing/v2/";

/** IndiaMART reads and reports times in India time: 23-Dec-2026 14:05:00. */
export function indiaMartTime(date: Date) {
  const local = new Date(date.getTime() + 5.5 * 3_600_000);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][local.getUTCMonth()];
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(local.getUTCDate())}-${month}-${local.getUTCFullYear()} ${two(local.getUTCHours())}:${two(local.getUTCMinutes())}:${two(local.getUTCSeconds())}`;
}

export async function pullIndiaMart(sourceId: string, now = new Date()): Promise<number> {
  // Claim the slot first: IndiaMART allows one call every five minutes per key.
  const claimed = await prisma.leadSource.updateMany({ where: { id: sourceId, enabled: true, pullKeyEnc: { not: null }, pullNextAt: { lte: now } }, data: { pullNextAt: new Date(now.getTime() + PULL_EVERY_MS + 5_000) } });
  if (claimed.count !== 1) return 0;
  const source = await prisma.leadSource.findUniqueOrThrow({ where: { id: sourceId } });
  const from = source.pullCursorAt ? new Date(source.pullCursorAt.getTime() - 10 * 60_000) : new Date(now.getTime() - DAY);
  const to = new Date(Math.min(now.getTime(), from.getTime() + 7 * DAY));
  const where = { id: sourceId, pullKeyEnc: source.pullKeyEnc }; // a replaced key keeps its own status
  const query = new URLSearchParams({ glusr_crm_key: decryptToken(source.pullKeyEnc!), start_time: indiaMartTime(from), end_time: indiaMartTime(to) });
  const response = await fetch(`${INDIAMART_API}?${query}`, { redirect: "error", signal: AbortSignal.timeout(20_000) }).catch(() => null);
  const body = (await response?.json().catch(() => null)) as { CODE?: number | string; RESPONSE?: unknown } | null | undefined;
  const code = Number(body?.CODE ?? response?.status ?? 0);
  if (code !== 200 && code !== 204) {
    const status = code === 401 ? "KEY_REJECTED" : code === 429 ? "SLOWED" : "UNAVAILABLE";
    await prisma.leadSource.updateMany({ where, data: { pullStatus: status, pullNextAt: status === "KEY_REJECTED" ? null : new Date(now.getTime() + PULL_BACKOFF_MS) } });
    if (status === "KEY_REJECTED") await notifyTenantRoles({ tenantId: source.tenantId, roles: [UserRole.BUSINESS_ADMIN], type: "SYSTEM", title: "IndiaMART key not accepted", body: `Paste a new CRM key for ${source.name}.`, linkUrl: "/lead-sources" }).catch(() => 0);
    return 0;
  }
  let added = 0;
  for (const lead of code === 200 && Array.isArray(body?.RESPONSE) ? body.RESPONSE : []) {
    const saved = await storeLead(source, { RESPONSE: lead });
    if (saved.status !== "RECEIVED" || !saved.eventId) continue;
    added += 1;
    await processLead(saved.eventId);
  }
  await prisma.leadSource.updateMany({ where, data: { pullStatus: "OK", pullCursorAt: to } });
  return added;
}

// ---------------------------------------------------------------- sweep

/** Pick up leads the API could not finish, send reminders, fetch, and purge raw data. */
export async function sweepLeadSources(now = new Date()) {
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const waiting = await prisma.leadSourceEvent.findMany({ where: { status: "RECEIVED", createdAt: { lte: ago(30_000) } }, orderBy: { createdAt: "asc" }, take: 100, select: { id: true } });
  for (const { id } of waiting) await processLead(id);
  // Interrupted part-way: a replay could message the customer twice.
  await prisma.leadSourceEvent.updateMany({ where: { status: "PROCESSING", startedAt: { lte: ago(10 * 60_000) } }, data: { status: "PARTIAL", detail: "Stopped part-way. Check the chat before following up." } });

  const due = await prisma.leadSourceEvent.findMany({ where: { remindAt: { lte: now } }, take: 100, include: { source: { select: { name: true } } } });
  for (const lead of due) {
    const { count } = await prisma.leadSourceEvent.updateMany({ where: { id: lead.id, remindAt: lead.remindAt }, data: { remindAt: null } });
    if (!count || !lead.conversationId) continue;
    const replied = await prisma.message.count({ where: { conversation: { id: lead.conversationId, tenantId: lead.tenantId }, direction: "OUTBOUND", inboxHumanReply: true, createdAt: { gte: lead.createdAt } } });
    if (replied) continue;
    const note = { tenantId: lead.tenantId, type: "SYSTEM", title: `No reply yet: ${lead.name ?? lead.phone}`.slice(0, 120), body: lead.source.name, linkUrl: `/inbox?conversation=${lead.conversationId}` };
    if (lead.agentId) await createNotification({ ...note, userId: lead.agentId });
    else await notifyTenantRoles({ ...note, roles: [UserRole.BUSINESS_ADMIN] });
  }

  const pulls = await prisma.leadSource.findMany({ where: { enabled: true, pullNextAt: { lte: now } }, orderBy: { pullNextAt: "asc" }, take: 25, select: { id: true } });
  for (const { id } of pulls) await pullIndiaMart(id, now).catch((error) => console.error("[lead-source] IndiaMART fetch failed", error instanceof Error ? error.name : "error"));

  await prisma.leadSourceEvent.updateMany({ where: { createdAt: { lte: ago(RAW_DAYS * DAY) }, raw: { not: Prisma.DbNull } }, data: { raw: Prisma.DbNull } });
  return { processed: waiting.length, reminded: due.length, pulled: pulls.length };
}

let worker: Worker | null = null;

export async function startLeadSourceWorker(): Promise<void> {
  if (worker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
    await getLeadSourceQueue().upsertJobScheduler("lead-source-sweep", { every: 60_000 }, { name: "lead-source-sweep", data: { kind: "sweep" } });
  } catch (error) {
    console.warn("[lead-source] not started:", (error as Error).message);
    return;
  }
  worker = new Worker(QueueNames.LEAD_SOURCES, async () => { await sweepLeadSources(); }, { connection: getQueueConnection(), concurrency: 1 });
  worker.on("failed", (job, error) => console.error(`[lead-source] job ${job?.id} failed:`, error?.message));
  worker.on("error", (error) => console.error("[lead-source] worker error:", error.message));
  trackWorker(worker);
}

export function stopLeadSourceWorker(): void {
  if (worker) { void worker.close(); worker = null; }
}
