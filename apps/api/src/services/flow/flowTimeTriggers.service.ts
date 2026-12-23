import { Worker } from "bullmq";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getQueueConnection, getFlowTimeTriggerQueue, QueueNames, trackWorker } from "../../lib/queue";
import { getBusinessHours, zonedDate, getZonedDayMinute } from "../businessHours.service";
import { isConversationChatbotPaused } from "../chatbotPause.service";
import { parseDate } from "./askValidation";
import { startFlowRun } from "./engine";

/**
 * Time-based chatbot triggers, checked every few minutes:
 *
 * - contact_date: run N days before/after a date stored in a contact field
 *   (e.g. birthday, renewal_date), at a set local time, once or every year.
 *   triggerKeywords = [field, offsetDays, "HH:MM", "once" | "yearly"].
 * - no_reply: run when the customer has not replied for H hours after our last
 *   message. One run per silence: a new customer message is needed before the
 *   same bot can nudge that chat again. triggerKeywords = [hours].
 *
 * Settings live in ChatbotFlow.triggerKeywords (like incoming_webhook), so no
 * schema change. Both scans are idempotent: a run records its occurrence and
 * the scan skips contacts or chats that already have one.
 */

export const CONTACT_DATE_TRIGGER = "contact_date";
export const NO_REPLY_TRIGGER = "no_reply";

const FIELD = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SCAN_INTERVAL_MS = 5 * 60 * 1000;
const MAX_FLOWS_PER_SCAN = 500;
const MAX_STARTS_PER_FLOW = 200;
const CONTACT_PAGE = 1000;
const CHAT_PAGE = 200;

export interface ContactDateConfig {
  field: string;
  offsetDays: number;
  time: string;
  repeat: "once" | "yearly";
}

export function parseContactDateConfig(keywords: string[]): ContactDateConfig | null {
  const [field, offset, time, repeat] = keywords;
  const offsetDays = Number(offset);
  if (!field || !FIELD.test(field)) return null;
  if (!Number.isInteger(offsetDays) || offsetDays < -365 || offsetDays > 365) return null;
  if (!time || !HHMM.test(time)) return null;
  if (repeat !== "once" && repeat !== "yearly") return null;
  return { field, offsetDays, time, repeat };
}

export function parseNoReplyHours(keywords: string[]): number | null {
  const hours = Number(keywords[0]);
  return Number.isInteger(hours) && hours >= 1 && hours <= 720 ? hours : null;
}

/** Throws a 400 for bad settings on save; other triggers are left alone. */
export function validateTimeTrigger(trigger: string, keywords: string[]): void {
  if (trigger === CONTACT_DATE_TRIGGER && !parseContactDateConfig(keywords)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400,
      "Contact date needs a field name, days before (-) or after (+) between -365 and 365, a time HH:MM, and once or yearly.");
  }
  if (trigger === NO_REPLY_TRIGGER && parseNoReplyHours(keywords) === null) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "No reply needs a whole number of hours from 1 to 720.");
  }
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Which stored date value fires today? With offset -1 the bot runs the day
 * before the date, so today matches a date of today + 1. Returns the
 * occurrence key (the date it fired for) or null. Exported for tests.
 */
export function contactDateOccurrence(value: unknown, config: ContactDateConfig, today: string): string | null {
  if (typeof value !== "string") return null;
  const date = parseDate(value.trim());
  if (!date) return null;
  const target = addDays(today, -config.offsetDays);
  if (config.repeat === "once") return date === target ? date : null;
  // Yearly: compare month and day; Feb 29 falls on Feb 28 in other years.
  const [, tm, td] = target.split("-");
  const [, m, day] = date.split("-");
  let d = day;
  const targetYear = Number(target.slice(0, 4));
  const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  if (m === "02" && d === "29" && !leap(targetYear)) d = "28";
  return m === tm && d === td ? `${target.slice(0, 4)}-${m}-${d}` : null;
}

function readField(customFields: string | null, field: string): unknown {
  if (!customFields) return undefined;
  try {
    const parsed = JSON.parse(customFields) as Record<string, unknown>;
    return parsed && typeof parsed === "object" ? parsed[field] : undefined;
  } catch {
    return undefined;
  }
}

async function alreadyRan(flowId: string, where: Record<string, unknown>): Promise<boolean> {
  const existing = await prisma.flowRun.findFirst({ where: { flowId, ...where }, select: { id: true } });
  return Boolean(existing);
}

export async function scanContactDateTriggers(now = new Date()): Promise<number> {
  const flows = await prisma.chatbotFlow.findMany({
    where: { isActive: true, trigger: CONTACT_DATE_TRIGGER },
    select: { id: true, tenantId: true, triggerKeywords: true },
    take: MAX_FLOWS_PER_SCAN,
  });
  let started = 0;
  for (const flow of flows) {
    const config = parseContactDateConfig(flow.triggerKeywords);
    if (!config) continue;
    const hours = await getBusinessHours(flow.tenantId);
    const timezone = hours.timezone || "UTC";
    const today = zonedDate(timezone, now);
    const clock = getZonedDayMinute(timezone, now);
    if (!today || !clock) continue;
    const [h, m] = config.time.split(":").map(Number);
    if (clock.minutes < h * 60 + m) continue; // not time yet today

    let cursor: string | undefined;
    let startedForFlow = 0;
    while (startedForFlow < MAX_STARTS_PER_FLOW) {
      const contacts = await prisma.contact.findMany({
        where: { tenantId: flow.tenantId, channel: "WHATSAPP", optedOut: false, customFields: { contains: `"${config.field}"` } },
        select: { id: true, customFields: true },
        orderBy: { id: "asc" },
        take: CONTACT_PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (contacts.length === 0) break;
      cursor = contacts[contacts.length - 1].id;
      for (const contact of contacts) {
        if (startedForFlow >= MAX_STARTS_PER_FLOW) break;
        const value = readField(contact.customFields, config.field);
        const occurrence = contactDateOccurrence(value, config, today);
        if (!occurrence) continue;
        const marker = `"__dateTrigger":"${occurrence}"`;
        if (await alreadyRan(flow.id, { tenantId: flow.tenantId, contactId: contact.id, context: { contains: marker } })) continue;
        try {
          await startFlowRun({
            tenantId: flow.tenantId,
            flowId: flow.id,
            contactId: contact.id,
            initialVars: { __dateTrigger: occurrence, dateField: config.field, dateValue: String(value) },
          });
          startedForFlow += 1;
          started += 1;
        } catch (err) {
          console.error("[flow-time-trigger:contact-date]", err);
        }
      }
      if (contacts.length < CONTACT_PAGE) break;
    }
  }
  return started;
}

export async function scanNoReplyTriggers(now = new Date()): Promise<number> {
  const flows = await prisma.chatbotFlow.findMany({
    where: { isActive: true, trigger: NO_REPLY_TRIGGER },
    select: { id: true, tenantId: true, triggerKeywords: true },
    take: MAX_FLOWS_PER_SCAN,
  });
  let started = 0;
  for (const flow of flows) {
    const hours = parseNoReplyHours(flow.triggerKeywords);
    if (!hours) continue;
    const dueBefore = new Date(now.getTime() - hours * 3_600_000);
    // Only silences that became due in the last day; older chats are not nudged.
    const dueAfter = new Date(dueBefore.getTime() - 24 * 3_600_000);
    // Page through every silent chat: ones already nudged must not hide the rest.
    let cursor: string | undefined;
    let startedForFlow = 0;
    while (startedForFlow < MAX_STARTS_PER_FLOW) {
      const conversations = await prisma.conversation.findMany({
        where: {
          tenantId: flow.tenantId,
          channel: "WHATSAPP",
          isActive: true,
          lastOutboundAt: { lte: dueBefore, gt: dueAfter },
          contact: { tenantId: flow.tenantId, optedOut: false },
        },
        select: { id: true, contactId: true, lastInboundAt: true, lastOutboundAt: true },
        orderBy: { id: "asc" },
        take: CHAT_PAGE,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      if (conversations.length === 0) break;
      cursor = conversations[conversations.length - 1].id;
      for (const chat of conversations) {
        if (startedForFlow >= MAX_STARTS_PER_FLOW) break;
        if (!chat.lastOutboundAt) continue;
        // Our message must be the last one; a later customer message is a reply.
        if (chat.lastInboundAt && chat.lastInboundAt >= chat.lastOutboundAt) continue;
        // One nudge per silence: skip if this bot already ran since the customer last wrote.
        if (await alreadyRan(flow.id, {
          tenantId: flow.tenantId, conversationId: chat.id,
          ...(chat.lastInboundAt ? { startedAt: { gt: chat.lastInboundAt } } : {}),
        })) continue;
        if (await isConversationChatbotPaused({ tenantId: flow.tenantId, conversationId: chat.id })) continue;
        try {
          await startFlowRun({
            tenantId: flow.tenantId,
            flowId: flow.id,
            contactId: chat.contactId,
            conversationId: chat.id,
            initialVars: { noReplyHours: hours, lastOutboundAt: chat.lastOutboundAt.toISOString() },
          });
          startedForFlow += 1;
          started += 1;
        } catch (err) {
          console.error("[flow-time-trigger:no-reply]", err);
        }
      }
      if (conversations.length < CHAT_PAGE) break;
    }
  }
  return started;
}

const SCAN_JOB_NAME = "flow-time-trigger-scan";
let worker: Worker | null = null;

export async function startFlowTimeTriggerWorker(): Promise<void> {
  if (worker) return;
  const queue = getFlowTimeTriggerQueue();
  try {
    await queue.upsertJobScheduler(SCAN_JOB_NAME, { every: SCAN_INTERVAL_MS }, { name: SCAN_JOB_NAME, data: { kind: "scan" } });
  } catch (err) {
    console.warn("[flow-time-trigger] could not register scheduler (Redis unavailable?)", (err as Error).message);
    return;
  }
  worker = new Worker(
    QueueNames.FLOW_TIME_TRIGGERS,
    async () => {
      await scanContactDateTriggers();
      await scanNoReplyTriggers();
    },
    { connection: getQueueConnection(), concurrency: 1 },
  );
  worker.on("failed", (job, err) => console.error(`[flow-time-trigger] job ${job?.id} failed:`, err?.message));
  worker.on("error", (err) => console.error("[flow-time-trigger] worker error:", err.message));
  trackWorker(worker);
}
