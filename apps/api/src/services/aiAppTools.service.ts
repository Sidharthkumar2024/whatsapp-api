import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { z } from "zod";
import type { AiAppCaller } from "./aiAppConnection.service";
import { logAudit } from "./audit.service";
import { listApprovedTextTemplates, prepareApprovedTextTemplate } from "./conversationTemplate.service";
import { sendTemplateToPhone } from "./templateSend.service";

/**
 * Tools an AI app may call (ADR-112). They never return chat messages, email
 * addresses or full phone numbers. Sending takes two calls: prepare shows the
 * exact text, send uses that prepared message once.
 */
export const AI_APP_DAILY_SENDS = 25;
const PREPARED_MS = 15 * 60_000;

export const maskedPhone = (phone: string) => `••••${phone.replace(/\D/g, "").slice(-4)}`;
const dayStart = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d; };
export const countSendsToday = (tenantId: string) => prisma.aiAppSend.count({ where: { tenantId, claimedAt: { gte: dayStart() } } });

const limit = z.number().int().min(1).max(25).default(10);
const id = z.string().trim().min(1).max(60);

interface Tool<T extends z.ZodType = z.ZodType> {
  title: string; description: string; input: T; sends?: boolean; changes?: boolean;
  run(args: z.output<T>, caller: AiAppCaller): Promise<unknown>;
}
const tool = <T extends z.ZodType>(definition: Tool<T>) => definition as unknown as Tool;

export const AI_APP_TOOLS: Record<string, Tool> = {
  get_account_overview: tool({
    title: "Account overview", description: "Contact counts, open chats, WhatsApp numbers and wallet balance for this business.",
    input: z.object({}).strict(),
    async run(_args, { tenantId }) {
      const [contacts, optedOut, openChats, numbers, wallet, sendsToday] = await Promise.all([
        prisma.contact.count({ where: { tenantId } }),
        prisma.contact.count({ where: { tenantId, optedOut: true } }),
        prisma.conversation.count({ where: { tenantId, isActive: true } }),
        prisma.wabaNumber.findMany({ where: { tenantId }, select: { label: true, status: true, isPrimary: true }, take: 20 }),
        prisma.wallet.findFirst({ where: { tenantId, type: "WHATSAPP_USAGE" }, select: { balanceCredits: true, status: true } }),
        countSendsToday(tenantId),
      ]);
      return { contacts, optedOut, openChats, whatsappNumbers: numbers,
        walletCredits: wallet?.balanceCredits ?? null, walletStatus: wallet?.status ?? null,
        messagesLeftForAiAppsToday: Math.max(0, AI_APP_DAILY_SENDS - sendsToday) };
    },
  }),
  list_campaigns: tool({
    title: "Campaign results", description: "Recent broadcasts with sent, delivered, read, clicked and failed counts.",
    input: z.object({ limit, search: z.string().trim().max(80).optional() }).strict(),
    async run({ limit: take, search }, { tenantId }) {
      return prisma.campaign.findMany({
        where: { tenantId, ...(search ? { name: { contains: search, mode: "insensitive" } } : {}) },
        select: { id: true, name: true, status: true, createdAt: true, scheduledFor: true, totalContacts: true, sentCount: true, deliveredCount: true, readCount: true, clickCount: true, failedCount: true },
        orderBy: { createdAt: "desc" }, take,
      });
    },
  }),
  list_chatbots: tool({
    title: "Chatbots", description: "Chatbots and how many times each one ran and failed in the last 7 days.",
    input: z.object({ limit }).strict(),
    async run({ limit: take }, { tenantId }) {
      const bots = await prisma.chatbotFlow.findMany({
        where: { tenantId }, select: { id: true, name: true, trigger: true, isActive: true, isPublished: true }, orderBy: { updatedAt: "desc" }, take,
      });
      const runs = await prisma.flowRun.groupBy({
        by: ["flowId", "status"], where: { tenantId, flowId: { in: bots.map((b) => b.id) }, startedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } }, _count: { _all: true },
      });
      return bots.map((bot) => {
        const own = runs.filter((r) => r.flowId === bot.id);
        return { ...bot, runs7d: own.reduce((n, r) => n + r._count._all, 0), failed7d: own.find((r) => r.status === "FAILED")?._count._all ?? 0 };
      });
    },
  }),
  search_contacts: tool({
    title: "Find contacts", description: "Find contacts by name or tag. Phone numbers are shown as the last 4 digits only.",
    input: z.object({ search: z.string().trim().min(2).max(80).optional(), tag: z.string().trim().min(1).max(60).optional(), limit }).strict(),
    async run({ search, tag, limit: take }, { tenantId }) {
      const rows = await prisma.contact.findMany({
        where: { tenantId, ...(search ? { name: { contains: search, mode: "insensitive" } } : {}), ...(tag ? { tags: { has: tag } } : {}) },
        select: { id: true, name: true, phoneNumber: true, tags: true, optedOut: true, lifecycleStage: true, lastInteractionAt: true },
        orderBy: { updatedAt: "desc" }, take,
      });
      // A contact saved without a name carries the phone number as its name.
      return rows.map(({ phoneNumber, name, ...rest }) => ({ ...rest, name: name.replace(/\+?\d[\d\s-]{6,}\d/g, maskedPhone), phone: maskedPhone(phoneNumber) }));
    },
  }),
  list_templates: tool({
    title: "Approved templates", description: "Approved WhatsApp text templates that can be sent, with the number of values each one needs.",
    input: z.object({}).strict(),
    async run(_args, { tenantId }) {
      return (await listApprovedTextTemplates(tenantId)).slice(0, 100).map(({ buttons, ...rest }) => ({ ...rest, buttons: buttons.map((b) => b.text) }));
    },
  }),
  prepare_message: tool({
    title: "Prepare a message", sends: true, changes: true,
    description: "Prepare one approved template for one contact and get the exact text. Nothing is sent. Show the text and recipient to the user and ask before calling send_prepared_message.",
    input: z.object({ contactId: id, templateId: id, values: z.array(z.string().min(1).max(1000)).max(20).default([]) }).strict(),
    async run({ contactId, templateId, values }, caller) {
      const contact = await prisma.contact.findFirst({ where: { id: contactId, tenantId: caller.tenantId }, select: { id: true, name: true, phoneNumber: true, optedOut: true } });
      if (!contact) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
      if (contact.optedOut) throw new ApiError(ErrorCodes.OPTED_OUT, 403, "This contact has opted out of messages.");
      const { bodyParams, content } = await prepareApprovedTextTemplate({ tenantId: caller.tenantId, templateId, bodyParams: values });
      const prepared = await prisma.aiAppSend.create({
        data: { tenantId: caller.tenantId, connectionId: caller.connectionId, contactId, templateId, bodyParams, expiresAt: new Date(Date.now() + PREPARED_MS) },
      });
      return { preparedId: prepared.id, to: { name: contact.name.replace(/\+?\d[\d\s-]{6,}\d/g, maskedPhone), phone: maskedPhone(contact.phoneNumber) }, text: content,
        expiresAt: prepared.expiresAt, next: "Ask the user to confirm this exact text and recipient before sending." };
    },
  }),
  send_prepared_message: tool({
    title: "Send the prepared message", sends: true, changes: true,
    description: "Send a message made by prepare_message. Call only after the user has seen the text and said yes. It costs money and cannot be undone.",
    input: z.object({ preparedId: id }).strict(),
    async run({ preparedId }, caller) {
      const claimed = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ai-app-send:${caller.tenantId}`}))`;
        const used = await tx.aiAppSend.count({ where: { tenantId: caller.tenantId, claimedAt: { gte: dayStart() } } });
        if (used >= AI_APP_DAILY_SENDS) throw new ApiError(ErrorCodes.QUOTA_EXCEEDED, 429, `AI apps can send ${AI_APP_DAILY_SENDS} messages a day for this account. Try again tomorrow or send it from the app.`);
        const claim = await tx.aiAppSend.updateMany({
          where: { id: preparedId, tenantId: caller.tenantId, connectionId: caller.connectionId, status: "PREPARED", expiresAt: { gt: new Date() } },
          data: { status: "SENDING", claimedAt: new Date() },
        });
        if (claim.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "This prepared message was already used or has expired. Prepare it again.");
        return tx.aiAppSend.findFirstOrThrow({ where: { id: preparedId, tenantId: caller.tenantId } });
      });
      const scope = { id: claimed.id, tenantId: caller.tenantId };
      try {
        const contact = await prisma.contact.findFirst({ where: { id: claimed.contactId, tenantId: caller.tenantId }, select: { phoneNumber: true } });
        if (!contact) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
        const { template, bodyParams } = await prepareApprovedTextTemplate({ tenantId: caller.tenantId, templateId: claimed.templateId, bodyParams: claimed.bodyParams });
        const sent = await sendTemplateToPhone({
          tenantId: caller.tenantId, phoneNumber: contact.phoneNumber, templateName: template.name, languageCode: template.language,
          bodyParams, actorUserId: caller.userId, reason: `AI app message (${caller.appName})`,
        });
        await prisma.aiAppSend.updateMany({ where: scope, data: { status: "SENT", messageId: sent.messageId } });
        await logAudit({ tenantId: caller.tenantId, userId: caller.userId, action: "CREATE", resource: "ai_app_message", resourceId: sent.messageId,
          newValues: { app: caller.appName, connectionId: caller.connectionId, contactId: claimed.contactId, template: template.name } });
        return { sent: true, messageId: sent.messageId };
      } catch (error) {
        await prisma.aiAppSend.updateMany({ where: { ...scope, status: "SENDING" }, data: { status: "FAILED" } });
        throw error;
      }
    },
  }),
};

export function toolList(caller: AiAppCaller) {
  return Object.entries(AI_APP_TOOLS).filter(([, t]) => !t.sends || caller.canSend).map(([name, t]) => {
    const { $schema: _schema, ...inputSchema } = z.toJSONSchema(t.input, { io: "input" }) as Record<string, unknown>;
    return { name, title: t.title, description: t.description, inputSchema,
      annotations: { title: t.title, readOnlyHint: !t.changes, destructiveHint: name === "send_prepared_message", idempotentHint: !t.changes, openWorldHint: name === "send_prepared_message" } };
  });
}

export async function callTool(name: string, args: unknown, caller: AiAppCaller) {
  const t = Object.prototype.hasOwnProperty.call(AI_APP_TOOLS, name) ? AI_APP_TOOLS[name] : undefined;
  if (!t || (t.sends && !caller.canSend)) return null;
  const reply = (value: unknown, isError = false) => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value) }], ...(isError ? { isError } : {}) });
  const parsed = t.input.safeParse(args ?? {});
  if (!parsed.success) return reply(parsed.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "), true);
  try {
    return reply(await t.run(parsed.data, caller));
  } catch (error) {
    if (error instanceof ApiError) return reply(error.message, true);
    console.error("[ai-apps] tool failed", name, error instanceof Error ? error.message : "Unknown error");
    return reply("This didn't work. Nothing was confirmed; check in the app before trying again.", true);
  }
}
