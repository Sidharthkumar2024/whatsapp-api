import { createHash } from "node:crypto";
import { prisma, type ChatbotFlow, type FlowRun, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";

const schedulePrefix = "scheduled_";
const scheduleIdPattern = /^scheduled_(\d{13})_[a-f0-9]{64}$/;
export const scheduledDateTrigger = "scheduled_date";
const initialSchedule = { id: { startsWith: schedulePrefix }, currentNodeId: null, trail: "[]" };
export const startedFlowRunFilter = { NOT: initialSchedule } satisfies Prisma.FlowRunWhereInput;

export function isSchedulableFlow(flow: Pick<ChatbotFlow, "trigger" | "isActive" | "isPublished"> | null): boolean {
  return flow?.trigger === scheduledDateTrigger && flow.isActive && flow.isPublished;
}

export function isInitialScheduledRun(run: Pick<FlowRun, "id" | "currentNodeId" | "trail">): boolean {
  return scheduleIdPattern.test(run.id) && run.currentNodeId === null && run.trail === "[]";
}

function eligibleConversationScope(tenantId: string): Prisma.ConversationWhereInput {
  return {
    tenantId, channel: "WHATSAPP", isActive: true,
    contact: { tenantId, optedOut: false },
    tenant: { status: "ACTIVE", wabaPhoneNumber: { not: null }, wabaAccessToken: { not: null } },
    AND: [
      { OR: [{ wabaNumberId: null }, { wabaNumber: { tenantId, isPrimary: true, status: "ACTIVE" } }] },
      // Not paused, or a timed pause that has ended.
      { OR: [{ chatbotPaused: false }, { chatbotPausedUntil: { lte: new Date() } }] },
    ],
  };
}

export function eligibleScheduledConversation(tenantId: string, conversationId: string, contactId?: string | null) {
  return prisma.conversation.findFirst({
    where: { ...eligibleConversationScope(tenantId), id: conversationId, ...(contactId && { contactId }) },
    select: { contactId: true },
  });
}

function viewSchedule(run: FlowRun) {
  const timestamp = scheduleIdPattern.exec(run.id)?.[1];
  return {
    id: run.id,
    conversationId: run.conversationId,
    scheduledAt: timestamp ? new Date(Number(timestamp)).toISOString() : null,
    status: isInitialScheduledRun(run) && run.status === "WAITING" ? "SCHEDULED" : run.status,
    error: run.error,
  };
}

async function requireFlow(tenantId: string, flowId: string) {
  const flow = await prisma.chatbotFlow.findFirst({
    where: { id: flowId, tenantId },
    select: { trigger: true, isActive: true, isPublished: true },
  });
  if (!flow) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Flow not found.");
  return flow;
}

export async function findScheduleConversations(tenantId: string, flowId: string, search?: string) {
  const flow = await requireFlow(tenantId, flowId);
  if (!isSchedulableFlow(flow)) return [];
  const conversations = await prisma.conversation.findMany({
    where: {
      ...eligibleConversationScope(tenantId),
      ...(search && { contact: { tenantId, optedOut: false, OR: [
        { name: { contains: search, mode: "insensitive" as const } }, { phoneNumber: { contains: search } },
      ] } }),
    },
    orderBy: [{ lastMessageAt: "desc" }, { id: "desc" }], take: 25,
    select: { id: true, lastMessageAt: true, contact: { select: { name: true, phoneNumber: true } },
      wabaNumber: { select: { label: true, displayPhoneNumber: true } } },
  });
  return conversations.map(({ wabaNumber, ...conversation }) => ({
    ...conversation,
    sender: wabaNumber ? wabaNumber.label || wabaNumber.displayPhoneNumber || "Primary number" : "Primary number",
  }));
}

export async function listFlowSchedules(tenantId: string, flowId: string, cursor?: string) {
  await requireFlow(tenantId, flowId);
  const rows = await prisma.flowRun.findMany({
    where: { tenantId, flowId, id: { startsWith: schedulePrefix, ...(cursor && { lt: cursor }) } },
    orderBy: { id: "desc" },
    take: 51,
  });
  const page = rows.slice(0, 50);
  const conversations = await prisma.conversation.findMany({
    where: { tenantId, contact: { tenantId }, id: { in: page.flatMap((run) => run.conversationId ? [run.conversationId] : []) } },
    select: { id: true, contact: { select: { name: true, phoneNumber: true } } },
  });
  const contacts = new Map(conversations.map(({ id, contact }) => [id, contact]));
  return {
    items: page.map((run) => ({ ...viewSchedule(run), contact: contacts.get(run.conversationId ?? "") ?? null })),
    nextCursor: rows.length > page.length ? page.at(-1)?.id ?? null : null,
  };
}

type ScheduleActor = { tenantId: string; flowId: string; userId: string; ipAddress?: string; userAgent?: string };

function auditSchedule(tx: Prisma.TransactionClient, actor: ScheduleActor, action: "CREATE" | "UPDATE", run: FlowRun) {
  return tx.auditLog.create({ data: {
    tenantId: actor.tenantId, userId: actor.userId, ipAddress: actor.ipAddress, userAgent: actor.userAgent,
    action, resource: "FlowSchedule", resourceId: run.id,
    newValues: JSON.stringify({ flowId: actor.flowId, ...viewSchedule(run) }),
  } });
}

export async function scheduleFlowRun(args: ScheduleActor & { conversationId: string; dateTime: string }) {
  const { tenantId, flowId, conversationId } = args;
  const flow = await requireFlow(tenantId, flowId);
  const resumeAt = new Date(args.dateTime);
  const timestamp = resumeAt.getTime();
  if (!Number.isFinite(timestamp) || timestamp < 1_000_000_000_000 || timestamp >= 10_000_000_000_000) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a valid schedule date and time.");
  }
  const hash = createHash("sha256").update(JSON.stringify([tenantId, flowId, conversationId, timestamp])).digest("hex");
  const id = `${schedulePrefix}${timestamp}_${hash}`;
  const scope = { id, tenantId, flowId };

  const existing = await prisma.flowRun.findFirst({ where: scope });
  if (existing) return viewSchedule(existing);
  if (timestamp <= Date.now()) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a future date and time.");
  if (!isSchedulableFlow(flow)) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Save the scheduled date trigger, publish the flow, and enable it first.");
  }
  const chat = await eligibleScheduledConversation(tenantId, conversationId);
  if (!chat) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "An eligible primary-number WhatsApp conversation was not found.");

  return prisma.$transaction(async (tx) => {
    const inserted = await tx.flowRun.createMany({
      data: { ...scope, conversationId, contactId: chat.contactId, status: "WAITING", resumeAt,
        context: JSON.stringify({ scheduledAt: resumeAt.toISOString() }) },
      skipDuplicates: true,
    });
    const run = await tx.flowRun.findFirstOrThrow({ where: scope });
    if (inserted.count) await auditSchedule(tx, args, "CREATE", run);
    return viewSchedule(run);
  });
}

export async function cancelFlowSchedule(args: ScheduleActor & { scheduleId: string }) {
  await requireFlow(args.tenantId, args.flowId);
  if (!scheduleIdPattern.test(args.scheduleId)) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Schedule not found.");
  const scope = { id: args.scheduleId, tenantId: args.tenantId, flowId: args.flowId };
  return prisma.$transaction(async (tx) => {
    const cancelled = await tx.flowRun.updateMany({
      where: { ...scope, status: "WAITING", currentNodeId: null, trail: "[]" },
      data: { status: "ABORTED", resumeAt: null, completedAt: new Date(), error: "Cancelled by operator." },
    });
    const run = await tx.flowRun.findFirst({ where: scope });
    if (!run) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Schedule not found.");
    if (!cancelled.count && (run.status !== "ABORTED" || !isInitialScheduledRun(run))) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "This schedule has already started.");
    }
    if (cancelled.count) await auditSchedule(tx, args, "UPDATE", run);
    return viewSchedule(run);
  });
}
