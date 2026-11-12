import { Worker } from "bullmq";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getQueueConnection, getReminderQueue, QueueNames, trackWorker } from "../lib/queue";
import { isValidTimezone } from "./businessHours.service";
import { localDateOf, zonedToUtc } from "./bookingSlots";
import { contactDateOccurrence } from "./flow/flowTimeTriggers.service";
import {
  firstName, parseRuleConfig, renderParams, RULE_KINDS, windowDecision,
  type ReminderWindow, type RuleConfig, type RuleKind,
} from "./reminderRules";

/**
 * Auto reminders (Automation → Auto reminders).
 *
 * Every 5 minutes (worker mode) each enabled rule lists its due occurrences.
 * An occurrence is claimed by inserting a ReminderDelivery row with a unique
 * (ruleId, occurrenceKey) before anything is sent, so it happens at most once
 * even with several workers. Sends reuse the chatbot template step, which
 * checks opt-out, the sending number, throttling and wallet billing.
 */

const SCAN_INTERVAL_MS = 5 * 60 * 1000;
const MAX_SENDS_PER_RULE_SCAN = 300;
const CONTACT_PAGE = 1000;

export interface ReminderSettingsView extends ReminderWindow {
  enabled: boolean;
  maxPerContactPerDay: number;
  testMode: boolean;
  testNumber: string | null;
}

const DEFAULT_SETTINGS: ReminderSettingsView = {
  enabled: true, timezone: "Asia/Kolkata", sendFrom: "09:00", sendUntil: "21:00",
  maxPerContactPerDay: 2, skipIfLateMinutes: 360, testMode: false, testNumber: null,
};

export async function getReminderSettings(tenantId: string): Promise<ReminderSettingsView> {
  const row = await prisma.reminderSettings.findUnique({ where: { tenantId } });
  if (!row) return { ...DEFAULT_SETTINGS };
  const { enabled, timezone, sendFrom, sendUntil, maxPerContactPerDay, skipIfLateMinutes, testMode, testNumber } = row;
  return { enabled, timezone, sendFrom, sendUntil, maxPerContactPerDay, skipIfLateMinutes, testMode, testNumber };
}

export async function updateReminderSettings(tenantId: string, input: Partial<ReminderSettingsView>): Promise<ReminderSettingsView> {
  const next = { ...(await getReminderSettings(tenantId)), ...input };
  if (!isValidTimezone(next.timezone)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a valid time zone.");
  if (next.testMode && !/^\+?[1-9]\d{6,14}$/.test(next.testNumber ?? "")) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Test mode needs your WhatsApp number with country code.");
  }
  const data = {
    enabled: next.enabled, timezone: next.timezone, sendFrom: next.sendFrom, sendUntil: next.sendUntil,
    maxPerContactPerDay: next.maxPerContactPerDay, skipIfLateMinutes: next.skipIfLateMinutes,
    testMode: next.testMode, testNumber: next.testNumber || null,
  };
  await prisma.reminderSettings.upsert({ where: { tenantId }, update: data, create: { tenantId, ...data } });
  return getReminderSettings(tenantId);
}

export interface ReminderRuleInput {
  name: string;
  kind: RuleKind;
  recipe?: string | null;
  enabled?: boolean;
  config: unknown;
  templateName: string;
  languageCode?: string;
  bodyParams?: string[];
}

function validateRule(input: ReminderRuleInput) {
  if (!RULE_KINDS.includes(input.kind)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Unknown reminder type.");
  try {
    return parseRuleConfig(input.kind, input.config);
  } catch (err) {
    const issue = err instanceof Error && "issues" in err ? (err as { issues: Array<{ path: unknown[]; message: string }> }).issues[0] : null;
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, issue ? `${issue.path.join(".")}: ${issue.message}` : "Check the reminder settings.");
  }
}

async function assertTemplate(tenantId: string, name: string, language: string) {
  const template = await prisma.whatsAppTemplate.findFirst({ where: { tenantId, name, language }, select: { status: true } });
  if (!template) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Template ${name} (${language}) was not found. Sync templates from Meta first.`);
}

export async function createReminderRule(tenantId: string, input: ReminderRuleInput) {
  const config = validateRule(input);
  const languageCode = input.languageCode ?? "en";
  await assertTemplate(tenantId, input.templateName, languageCode);
  return prisma.reminderRule.create({
    data: {
      tenantId, name: input.name.trim().slice(0, 80), kind: input.kind, recipe: input.recipe ?? null,
      enabled: input.enabled ?? true, config: config as Prisma.InputJsonValue,
      templateName: input.templateName, languageCode, bodyParams: (input.bodyParams ?? []).slice(0, 10),
    },
  });
}

export async function updateReminderRule(tenantId: string, id: string, input: Partial<ReminderRuleInput>) {
  const existing = await prisma.reminderRule.findFirst({ where: { id, tenantId } });
  if (!existing) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Reminder not found.");
  const merged: ReminderRuleInput = {
    name: input.name ?? existing.name, kind: (input.kind ?? existing.kind) as RuleKind, recipe: existing.recipe,
    enabled: input.enabled ?? existing.enabled, config: input.config ?? existing.config,
    templateName: input.templateName ?? existing.templateName, languageCode: input.languageCode ?? existing.languageCode,
    bodyParams: input.bodyParams ?? existing.bodyParams,
  };
  const config = validateRule(merged);
  if (input.templateName || input.languageCode) await assertTemplate(tenantId, merged.templateName, merged.languageCode ?? "en");
  return prisma.reminderRule.update({
    where: { id: existing.id },
    data: {
      name: merged.name.trim().slice(0, 80), kind: merged.kind, enabled: merged.enabled, config: config as Prisma.InputJsonValue,
      templateName: merged.templateName, languageCode: merged.languageCode, bodyParams: (merged.bodyParams ?? []).slice(0, 10),
    },
  });
}

export async function deleteReminderRule(tenantId: string, id: string): Promise<boolean> {
  return (await prisma.reminderRule.deleteMany({ where: { id, tenantId } })).count > 0;
}

export async function listReminderRules(tenantId: string) {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const [rules, counts] = await Promise.all([
    prisma.reminderRule.findMany({ where: { tenantId }, orderBy: { createdAt: "asc" } }),
    prisma.reminderDelivery.groupBy({
      by: ["ruleId", "status"], where: { tenantId, createdAt: { gte: since }, status: { in: ["SENT", "SKIPPED", "FAILED"] } }, _count: { _all: true },
    }),
  ]);
  return rules.map((rule) => {
    const forRule = counts.filter((c) => c.ruleId === rule.id);
    const count = (status: string) => forRule.find((c) => c.status === status)?._count._all ?? 0;
    return { ...rule, last30Days: { sent: count("SENT"), skipped: count("SKIPPED"), failed: count("FAILED") } };
  });
}

export async function listReminderLog(tenantId: string, input: { ruleId?: string; status?: string; limit?: number }) {
  return prisma.reminderDelivery.findMany({
    where: { tenantId, status: { not: "SEEN" }, ...(input.ruleId ? { ruleId: input.ruleId } : {}), ...(input.status ? { status: input.status } : {}) },
    orderBy: { createdAt: "desc" },
    take: Math.min(200, input.limit ?? 50),
    select: { id: true, ruleId: true, contactId: true, dueAt: true, status: true, reason: true, testMode: true, createdAt: true, rule: { select: { name: true } } },
  });
}

// ---------------------------------------------------------------------------
// Scanning
// ---------------------------------------------------------------------------

export interface Candidate {
  contactId: string;
  conversationId?: string | null;
  key: string;
  dueAt: Date;
  vars: Record<string, string | undefined>;
}

type Rule = { id: string; tenantId: string; kind: string; config: unknown };

function lateWindowMs(settings: ReminderSettingsView): number {
  return (settings.skipIfLateMinutes > 0 ? Math.max(settings.skipIfLateMinutes, 60) : 7 * 24 * 60) * 60_000;
}

function readField(customFields: string | null, field: string): unknown {
  if (!customFields) return undefined;
  try {
    return (JSON.parse(customFields) as Record<string, unknown>)?.[field];
  } catch {
    return undefined;
  }
}

function localParts(at: Date, timezone: string) {
  const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: timezone, ...o }).format(at);
  return { date: fmt({ weekday: "short", day: "numeric", month: "short" }), time: fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) };
}

async function* contactsWhere(where: Prisma.ContactWhereInput) {
  let cursor: string | undefined;
  for (let page = 0; page < 20; page++) {
    const batch = await prisma.contact.findMany({
      where, orderBy: { id: "asc" }, take: CONTACT_PAGE,
      select: { id: true, name: true, tags: true, customFields: true },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    if (!batch.length) return;
    yield* batch;
    if (batch.length < CONTACT_PAGE) return;
    cursor = batch[batch.length - 1].id;
  }
}

/** Due occurrences for one rule (not yet filtered against the log). */
export async function ruleCandidates(rule: Rule, settings: ReminderSettingsView, now: Date): Promise<Candidate[]> {
  const kind = rule.kind as RuleKind;
  const tz = settings.timezone;
  const late = lateWindowMs(settings);
  const out: Candidate[] = [];
  const config = parseRuleConfig(kind, rule.config);

  if (kind === "appointment") {
    const c = config as RuleConfig<"appointment">;
    for (const offset of c.offsetsMinutes) {
      const rows = await prisma.appointment.findMany({
        where: {
          tenantId: rule.tenantId, status: { in: c.statuses },
          scheduledAt: { gt: new Date(now.getTime() - offset * 60_000 - late), lte: new Date(now.getTime() - offset * 60_000) },
          contact: { tenantId: rule.tenantId },
        },
        select: { id: true, scheduledAt: true, contactId: true, contact: { select: { name: true } }, service: { select: { name: true } } },
        take: MAX_SENDS_PER_RULE_SCAN,
      });
      for (const a of rows) {
        const { date, time } = localParts(a.scheduledAt, tz);
        out.push({
          contactId: a.contactId, key: `appt:${a.id}:${offset}`, dueAt: new Date(a.scheduledAt.getTime() + offset * 60_000),
          vars: { name: a.contact.name, first_name: firstName(a.contact.name), date, time, service: a.service.name },
        });
      }
    }
  } else if (kind === "date_field") {
    const c = config as RuleConfig<"date_field">;
    const today = localDateOf(now, tz);
    const dueAt = zonedToUtc(today, c.time, tz);
    if (now < dueAt) return out;
    for await (const contact of contactsWhere({ tenantId: rule.tenantId, optedOut: false, customFields: { contains: `"${c.field}"` } })) {
      const value = readField(contact.customFields, c.field);
      for (const offsetDays of c.offsetsDays) {
        const occurrence = contactDateOccurrence(value, { field: c.field, offsetDays, time: c.time, repeat: c.repeat }, today);
        if (!occurrence) continue;
        const { date } = localParts(zonedToUtc(occurrence, "12:00", tz), tz);
        out.push({
          contactId: contact.id, key: `date:${occurrence}:${offsetDays}`, dueAt,
          vars: { name: contact.name, first_name: firstName(contact.name), date, time: c.time },
        });
      }
    }
  } else if (kind === "monthly_tag") {
    const c = config as RuleConfig<"monthly_tag">;
    const today = localDateOf(now, tz);
    if (Number(today.slice(8, 10)) !== c.dayOfMonth) return out;
    const dueAt = zonedToUtc(today, c.time, tz);
    if (now < dueAt) return out;
    for await (const contact of contactsWhere({ tenantId: rule.tenantId, optedOut: false, tags: { has: c.tag } })) {
      out.push({ contactId: contact.id, key: `month:${today.slice(0, 7)}`, dueAt, vars: { name: contact.name, first_name: firstName(contact.name) } });
    }
  } else if (kind === "no_reply") {
    const c = config as RuleConfig<"no_reply">;
    const maxHours = Math.max(...c.hours);
    const chats = await prisma.conversation.findMany({
      where: {
        tenantId: rule.tenantId, channel: "WHATSAPP",
        lastOutboundAt: { gt: new Date(now.getTime() - maxHours * 3_600_000 - late), lte: new Date(now.getTime() - Math.min(...c.hours) * 3_600_000) },
        contact: { tenantId: rule.tenantId, optedOut: false },
      },
      select: { id: true, contactId: true, lastInboundAt: true, lastOutboundAt: true, contact: { select: { name: true } } },
      take: MAX_SENDS_PER_RULE_SCAN,
    });
    for (const chat of chats) {
      if (!chat.lastOutboundAt || (chat.lastInboundAt && chat.lastInboundAt >= chat.lastOutboundAt)) continue;
      for (const hours of c.hours) {
        const dueAt = new Date(chat.lastOutboundAt.getTime() + hours * 3_600_000);
        if (dueAt > now) continue;
        // Keyed on the last inbound so one silence gets each follow-up once,
        // even though our own reminder moves lastOutboundAt forward.
        out.push({
          contactId: chat.contactId, conversationId: chat.id, key: `noreply:${chat.id}:${chat.lastInboundAt?.toISOString() ?? "none"}:${hours}`, dueAt,
          vars: { name: chat.contact.name, first_name: firstName(chat.contact.name) },
        });
      }
    }
  } else if (kind === "tag_repeat") {
    const c = config as RuleConfig<"tag_repeat">;
    for await (const contact of contactsWhere({ tenantId: rule.tenantId, optedOut: false, tags: { has: c.tag } })) {
      const seenKey = "seen";
      const history = await prisma.reminderDelivery.findMany({
        where: { ruleId: rule.id, contactId: contact.id }, select: { occurrenceKey: true, createdAt: true },
      });
      let seen = history.find((h) => h.occurrenceKey === `${seenKey}:${contact.id}`);
      if (!seen) {
        seen = await prisma.reminderDelivery.create({
          data: { tenantId: rule.tenantId, ruleId: rule.id, contactId: contact.id, occurrenceKey: `${seenKey}:${contact.id}`, dueAt: now, status: "SEEN" },
          select: { occurrenceKey: true, createdAt: true },
        }).catch(() => undefined);
        if (!seen) continue;
      }
      const done = history.filter((h) => h.occurrenceKey.startsWith(`tag:${contact.id}:`)).length;
      if (done >= c.maxTimes) continue;
      const startDate = localDateOf(seen.createdAt, tz);
      const dueDate = new Date(`${startDate}T00:00:00Z`);
      dueDate.setUTCDate(dueDate.getUTCDate() + c.firstAfterDays + done * c.everyDays);
      const dueAt = zonedToUtc(dueDate.toISOString().slice(0, 10), c.time, tz);
      if (dueAt > now) continue;
      out.push({ contactId: contact.id, key: `tag:${contact.id}:${done}`, dueAt, vars: { name: contact.name, first_name: firstName(contact.name) } });
    }
  }
  return out;
}

type Sender = (args: {
  tenantId: string; contactId: string; templateName: string; languageCode: string; bodyParams: string[];
}) => Promise<{ status: "SENT" | "SKIPPED" | "FAILED"; reason?: string }>;

async function sendWithTemplateStep(args: Parameters<Sender>[0]): ReturnType<Sender> {
  const { nodeRegistry } = await import("./flow/nodes");
  const result = await nodeRegistry.SEND_TEMPLATE.run(
    { id: "auto-reminder", type: "SEND_TEMPLATE", config: { templateName: args.templateName, languageCode: args.languageCode, bodyParams: args.bodyParams } },
    { tenantId: args.tenantId, flowId: "auto-reminder", runId: "auto-reminder", contactId: args.contactId, conversationId: null, vars: {} },
  );
  const trail = (result.trail ?? {}) as { sent?: boolean; skipped?: string; error?: string };
  if (trail.sent) return { status: "SENT" };
  if (trail.skipped) return { status: "SKIPPED", reason: trail.skipped };
  return { status: "FAILED", reason: trail.error ?? "Send failed" };
}

async function testContactId(tenantId: string, phone: string): Promise<string> {
  const phoneNumber = phone.startsWith("+") ? phone : `+${phone}`;
  const contact = await prisma.contact.upsert({
    where: { tenantId_phoneNumber: { tenantId, phoneNumber } },
    update: {},
    create: { tenantId, phoneNumber, name: "Reminder test", tags: ["reminder-test"], source: "MANUAL" },
    select: { id: true },
  });
  return contact.id;
}

/** Process one rule. Returns counts. Exported for tests (send is injectable). */
export async function runRule(
  rule: Rule & { templateName: string; languageCode: string; bodyParams: string[] },
  settings: ReminderSettingsView,
  now: Date,
  send: Sender = sendWithTemplateStep,
): Promise<{ sent: number; skipped: number; failed: number; waiting: number }> {
  const counts = { sent: 0, skipped: 0, failed: 0, waiting: 0 };
  const config = parseRuleConfig(rule.kind as RuleKind, rule.config) as { stopIfTag?: string };
  const candidates = await ruleCandidates(rule, settings, now);
  if (!candidates.length) return counts;
  const keys = candidates.map((c) => c.key);
  const existing = new Set((await prisma.reminderDelivery.findMany({
    where: { ruleId: rule.id, occurrenceKey: { in: keys } }, select: { occurrenceKey: true },
  })).map((d) => d.occurrenceKey));
  const midnight = zonedToUtc(localDateOf(now, settings.timezone), "00:00", settings.timezone);

  for (const candidate of candidates) {
    if (counts.sent >= MAX_SENDS_PER_RULE_SCAN) break;
    if (existing.has(candidate.key)) continue;
    const decision = windowDecision(settings, candidate.dueAt, now);
    if (decision === "wait") { counts.waiting += 1; continue; }

    let status: "SENDING" | "SKIPPED" = "SENDING";
    let reason: string | undefined;
    if (decision === "late") { status = "SKIPPED"; reason = "Too late after downtime or a pause"; }
    const contact = await prisma.contact.findFirst({ where: { id: candidate.contactId, tenantId: rule.tenantId }, select: { tags: true, optedOut: true } });
    if (!contact) continue;
    if (status === "SENDING" && contact.optedOut) { status = "SKIPPED"; reason = "Contact opted out"; }
    if (status === "SENDING" && config.stopIfTag && contact.tags.includes(config.stopIfTag)) { status = "SKIPPED"; reason = `Contact is tagged ${config.stopIfTag}`; }
    if (status === "SENDING" && settings.maxPerContactPerDay > 0) {
      const today = await prisma.reminderDelivery.count({ where: { tenantId: rule.tenantId, contactId: candidate.contactId, status: "SENT", createdAt: { gte: midnight } } });
      if (today >= settings.maxPerContactPerDay) { status = "SKIPPED"; reason = "Daily limit for this contact reached"; }
    }

    // Claim the occurrence first; the unique key makes a second worker give up quietly.
    const claimed = await prisma.reminderDelivery.createMany({
      data: [{
        tenantId: rule.tenantId, ruleId: rule.id, contactId: candidate.contactId, occurrenceKey: candidate.key,
        dueAt: candidate.dueAt, status, reason, testMode: settings.testMode,
      }],
      skipDuplicates: true,
    });
    if (claimed.count === 0) continue;
    const delivery = await prisma.reminderDelivery.findUnique({
      where: { ruleId_occurrenceKey: { ruleId: rule.id, occurrenceKey: candidate.key } }, select: { id: true },
    });
    if (!delivery) continue;
    // Outcome webhooks: REMINDER_SENT / _FAILED / _SKIPPED, once per occurrence.
    const notify = (outcome: "SENT" | "FAILED" | "SKIPPED", why?: string | null) => {
      if (settings.testMode) return; // test sends go to the owner, not the customer
      void import("./webhook.service").then(({ emitWebhookEvent }) => emitWebhookEvent(rule.tenantId, `REMINDER_${outcome}`, {
        reminderId: delivery.id, ruleId: rule.id, kind: rule.kind, contactId: candidate.contactId,
        dueAt: candidate.dueAt.toISOString(), template: rule.templateName, ...(why ? { reason: why } : {}),
      })).catch(() => undefined);
    };
    if (status === "SKIPPED") { counts.skipped += 1; notify("SKIPPED", reason); continue; }

    try {
      const target = settings.testMode && settings.testNumber ? await testContactId(rule.tenantId, settings.testNumber) : candidate.contactId;
      const result = await send({
        tenantId: rule.tenantId, contactId: target, templateName: rule.templateName, languageCode: rule.languageCode,
        bodyParams: renderParams(rule.bodyParams, candidate.vars),
      });
      await prisma.reminderDelivery.update({ where: { id: delivery.id }, data: { status: result.status, reason: result.reason ?? null } });
      notify(result.status, result.reason);
      if (result.status === "SENT") counts.sent += 1;
      else if (result.status === "SKIPPED") counts.skipped += 1;
      else counts.failed += 1;
    } catch (err) {
      await prisma.reminderDelivery.update({ where: { id: delivery.id }, data: { status: "FAILED", reason: (err as Error).message.slice(0, 200) } });
      notify("FAILED", (err as Error).message.slice(0, 200));
      counts.failed += 1;
    }
  }
  return counts;
}

export async function scanReminders(now = new Date()): Promise<void> {
  const rules = await prisma.reminderRule.findMany({
    where: { enabled: true }, select: { id: true, tenantId: true, kind: true, config: true, templateName: true, languageCode: true, bodyParams: true },
    take: 2000,
  });
  const settingsByTenant = new Map<string, ReminderSettingsView>();
  for (const rule of rules) {
    let settings = settingsByTenant.get(rule.tenantId);
    if (!settings) {
      settings = await getReminderSettings(rule.tenantId);
      settingsByTenant.set(rule.tenantId, settings);
    }
    if (!settings.enabled) continue;
    try {
      await runRule(rule, settings, now);
    } catch (err) {
      console.error(`[auto-reminders] rule ${rule.id} failed:`, (err as Error).message);
    }
  }
}

const SCAN_JOB_NAME = "auto-reminders-scan";
let worker: Worker | null = null;

export async function startReminderWorker(): Promise<void> {
  if (worker) return;
  try {
    await getReminderQueue().upsertJobScheduler(SCAN_JOB_NAME, { every: SCAN_INTERVAL_MS }, { name: SCAN_JOB_NAME, data: { kind: "scan" } });
  } catch (err) {
    console.warn("[auto-reminders] could not register scheduler (Redis unavailable?)", (err as Error).message);
    return;
  }
  worker = new Worker(QueueNames.AUTO_REMINDERS, async () => {
    await scanReminders();
    // Same 5-minute cadence: partner-sold trials past their end date expire.
    const { expirePartnerTrials } = await import("./partnerProgram.service");
    await expirePartnerTrials();
    // Partner custom domains: warn, sleep or wake by live paid customers.
    const { evaluatePartnerDomainSleep } = await import("./partnerDomainSleep.service");
    await evaluatePartnerDomainSleep();
  }, { connection: getQueueConnection(), concurrency: 1 });
  worker.on("failed", (job, err) => console.error(`[auto-reminders] job ${job?.id} failed:`, err?.message));
  worker.on("error", (err) => console.error("[auto-reminders] worker error:", err.message));
  trackWorker(worker);
}
