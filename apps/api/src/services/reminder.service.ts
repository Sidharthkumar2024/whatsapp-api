import { Worker } from "bullmq";
import { prisma, type AppointmentStatus, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { getQueueConnection, getReminderQueue, QueueNames, trackWorker } from "../lib/queue";
import { isValidTimezone } from "./businessHours.service";
import { localDateOf, zonedToUtc } from "./bookingSlots";
import { getTenantFeatures } from "./features.service";
import { claimDayBeforeAppointmentReminder, DAY_BEFORE_APPOINTMENT_MINUTES, releaseDayBeforeAppointmentReminder } from "./appointmentReminderClaim";
import { contactDateOccurrence } from "./flow/flowTimeTriggers.service";
import {
  eventVars, firstName, parseRuleConfig, renderParams, RULE_KINDS, windowDecision,
  type AlreadyPaid, type ReminderWindow, type RuleConfig, type RuleKind,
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
const DELIVERY_KEY_BATCH = 1000;
const TEST_NUMBER = /^\+?[1-9]\d{6,14}$/;
/** Events read per event rule per scan, oldest first (ADR-090). */
const EVENT_PAGE = 500;
const MAX_EVENTS_PER_RULE_SCAN = 2000;
/** Events are kept 45 days: rules look back at most 30 days plus lateness. */
const EVENT_RETENTION_MS = 45 * 86_400_000;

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
  if (next.testMode && !TEST_NUMBER.test(next.testNumber ?? "")) {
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

/** Pure (ADR-090): does the template have a quick-reply button with this text? */
export function hasQuickReplyButton(buttons: unknown, text: string): boolean {
  if (!Array.isArray(buttons)) return false;
  const want = text.trim().toLowerCase();
  return buttons.some((b) => {
    const button = b as { type?: unknown; text?: unknown };
    return String(button?.type ?? "").toUpperCase() === "QUICK_REPLY" && String(button?.text ?? "").trim().toLowerCase() === want;
  });
}

async function assertTemplate(tenantId: string, name: string, language: string, alreadyPaid?: AlreadyPaid) {
  const template = await prisma.whatsAppTemplate.findFirst({ where: { tenantId, name, language }, select: { status: true, buttons: true } });
  if (!template) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Template ${name} (${language}) was not found. Sync templates from Meta first.`);
  if (alreadyPaid && !hasQuickReplyButton(template.buttons, alreadyPaid.buttonText)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST, 400,
      `Template ${name} needs a quick-reply button that says "${alreadyPaid.buttonText}" for Already paid. Add it to the template, or turn Already paid off.`,
    );
  }
}

export async function createReminderRule(tenantId: string, input: ReminderRuleInput) {
  const config = validateRule(input);
  const languageCode = input.languageCode ?? "en";
  await assertTemplate(tenantId, input.templateName, languageCode, (config as { alreadyPaid?: AlreadyPaid }).alreadyPaid);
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
  const alreadyPaid = (config as { alreadyPaid?: AlreadyPaid }).alreadyPaid;
  if (input.templateName || input.languageCode || (input.config && alreadyPaid)) {
    await assertTemplate(tenantId, merged.templateName, merged.languageCode ?? "en", alreadyPaid);
  }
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
      by: ["ruleId", "status"], where: { tenantId, testMode: false, createdAt: { gte: since }, status: { in: ["SENT", "SKIPPED", "FAILED"] } }, _count: { _all: true },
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
  /** Old date and monthly keys could belong to a different contact. */
  legacyKey?: string;
  /** Shared by every scheduled reminder for the same due. */
  paymentDueKey?: string;
  dayBeforeAppointment?: { id: string; scheduledAt: Date; statuses: AppointmentStatus[] };
  shopifyCheckout?: ShopifyCheckout & { eventId: string; occurredAt: Date; offsetMinutes: number };
  requiresWhatsAppOptIn?: boolean;
  dueAt: Date;
  vars: Record<string, string | undefined>;
  /** Set when a stop event came after the starting event (ADR-090). */
  stopReason?: string;
}

type Rule = { id: string; tenantId: string; kind: string; config: unknown };

type ShopifyCheckout = {
  integrationId: string;
  checkoutToken: string;
  checkoutUrl: string;
  checkoutCreatedAt: string;
};

function deliveryKey(key: string, testMode: boolean): string {
  return `${testMode ? "test" : "live"}:${key}`;
}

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
          ...(offset === DAY_BEFORE_APPOINTMENT_MINUTES ? { dayBeforeAppointment: { id: a.id, scheduledAt: a.scheduledAt, statuses: c.statuses } } : {}),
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
          contactId: contact.id, key: `date:${contact.id}:${occurrence}:${offsetDays}`, legacyKey: `date:${occurrence}:${offsetDays}`, dueAt,
          paymentDueKey: `date:${c.field}:${occurrence}`,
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
    const month = today.slice(0, 7);
    for await (const contact of contactsWhere({ tenantId: rule.tenantId, optedOut: false, tags: { has: c.tag } })) {
      out.push({ contactId: contact.id, key: `month:${contact.id}:${month}`, legacyKey: `month:${month}`, dueAt,
        paymentDueKey: `month:${c.tag}:${month}`,
        vars: { name: contact.name, first_name: firstName(contact.name) } });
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
      const seenKey = `seen:${contact.id}`;
      const savedSeenKey = settings.testMode ? deliveryKey(seenKey, true) : seenKey;
      const history = await prisma.reminderDelivery.findMany({
        where: { tenantId: rule.tenantId, ruleId: rule.id, contactId: contact.id, testMode: settings.testMode },
        select: { occurrenceKey: true, createdAt: true },
      });
      let seen = history.find((h) => h.occurrenceKey === savedSeenKey);
      if (!seen) {
        seen = await prisma.reminderDelivery.create({
          data: { tenantId: rule.tenantId, ruleId: rule.id, contactId: contact.id, occurrenceKey: savedSeenKey, dueAt: now, status: "SEEN", testMode: settings.testMode },
          select: { occurrenceKey: true, createdAt: true },
        }).catch(() => undefined);
        if (!seen) continue;
      }
      const prefix = `tag:${contact.id}:`;
      const savedPrefix = deliveryKey(prefix, settings.testMode);
      const done = new Set(history.map(({ occurrenceKey }) => occurrenceKey.startsWith(savedPrefix)
        ? occurrenceKey.slice(savedPrefix.length)
        : occurrenceKey.startsWith(prefix) ? occurrenceKey.slice(prefix.length) : null)
        .filter((sequence) => sequence !== null)).size;
      if (done >= c.maxTimes) continue;
      const startDate = localDateOf(seen.createdAt, tz);
      const dueDate = new Date(`${startDate}T00:00:00Z`);
      dueDate.setUTCDate(dueDate.getUTCDate() + c.firstAfterDays + done * c.everyDays);
      const dueAt = zonedToUtc(dueDate.toISOString().slice(0, 10), c.time, tz);
      if (dueAt > now) continue;
      out.push({ contactId: contact.id, key: `tag:${contact.id}:${done}`, dueAt,
        paymentDueKey: `tag:${c.tag}:${seen.createdAt.toISOString()}`,
        vars: { name: contact.name, first_name: firstName(contact.name) } });
    }
  } else if (kind === "event") {
    out.push(...await eventCandidates(rule.tenantId, config as RuleConfig<"event">, now, late));
  }
  return out;
}

function shopifyCheckoutData(data: Prisma.JsonValue): ShopifyCheckout | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const { integration_id: integrationId, checkout_token: checkoutToken, checkout_url: checkoutUrl, checkout_created_at: checkoutCreatedAt } = data;
  if (typeof integrationId !== "string" || !integrationId || typeof checkoutToken !== "string" || !/^[0-9a-f]{64}$/.test(checkoutToken)
      || typeof checkoutUrl !== "string" || !checkoutUrl || typeof checkoutCreatedAt !== "string" || !Number.isFinite(Date.parse(checkoutCreatedAt))) {
    return null;
  }
  return { integrationId, checkoutToken, checkoutUrl, checkoutCreatedAt };
}

function matchesShopifyCheckout(data: Prisma.JsonValue, checkout: ShopifyCheckout): boolean {
  return Boolean(data && typeof data === "object" && !Array.isArray(data)
    && data.integration_id === checkout.integrationId && data.checkout_token === checkout.checkoutToken);
}

/** Event rules stop on later events for the contact. Shopify cart recovery
 * uses the store and checkout pair, since a shopper can have several carts. */
async function eventCandidates(tenantId: string, c: RuleConfig<"event">, now: Date, late: number): Promise<Candidate[]> {
  const out: Candidate[] = [];
  const maxOffset = Math.max(...c.offsetsMinutes) * 60_000;
  const minOffset = Math.min(...c.offsetsMinutes) * 60_000;
  const window = { gt: new Date(now.getTime() - maxOffset - late), lte: new Date(now.getTime() - minOffset) };
  let cursor: string | undefined;
  for (let read = 0; read < MAX_EVENTS_PER_RULE_SCAN; read += EVENT_PAGE) {
    const events = await prisma.reminderEvent.findMany({
      where: { tenantId, name: c.event, occurredAt: window },
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      take: EVENT_PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { id: true, contactId: true, occurredAt: true, data: true, source: true },
    });
    if (!events.length) break;
    const contactIds = [...new Set(events.map((e) => e.contactId))];
    const isShopifyCart = (source: string) => c.event === "cart_abandoned" && source === "SHOPIFY";
    const shopifyCheckouts = new Map(events.filter((event) => isShopifyCart(event.source))
      .map((event) => [event.id, shopifyCheckoutData(event.data)]));
    const genericContacts = [...new Set(events.filter((event) => !isShopifyCart(event.source)).map((event) => event.contactId))];
    const stopScopes: Prisma.ReminderEventWhereInput[] = [];
    if (genericContacts.length) stopScopes.push({ contactId: { in: genericContacts } });
    for (const checkout of shopifyCheckouts.values()) {
      if (!checkout) continue;
      stopScopes.push({ source: "SHOPIFY", AND: [
        { data: { path: ["integration_id"], equals: checkout.integrationId } },
        { data: { path: ["checkout_token"], equals: checkout.checkoutToken } },
      ] });
    }
    const [contacts, stops] = await Promise.all([
      prisma.contact.findMany({ where: { tenantId, id: { in: contactIds } }, select: { id: true, name: true } }),
      c.stopOnEvents.length && stopScopes.length
        ? prisma.reminderEvent.findMany({
          where: { tenantId, name: { in: c.stopOnEvents }, occurredAt: { gte: events[0].occurredAt }, OR: stopScopes },
          select: { contactId: true, name: true, occurredAt: true, source: true, data: true },
        })
        : Promise.resolve([]),
    ]);
    const names = new Map(contacts.map((x) => [x.id, x.name]));
    for (const e of events) {
      if (!names.has(e.contactId)) continue;
      const name = names.get(e.contactId) ?? null;
      const checkout = shopifyCheckouts.get(e.id);
      const stop = stops.find((s) => checkout
        ? s.source === "SHOPIFY" && s.occurredAt >= e.occurredAt && matchesShopifyCheckout(s.data, checkout)
        : s.contactId === e.contactId && s.occurredAt > e.occurredAt);
      const vars = eventVars(e.data);
      if (isShopifyCart(e.source)) {
        delete vars.integration_id;
        delete vars.checkout_token;
        delete vars.checkout_created_at;
        delete vars.checkout_url;
      }
      const stopReason = stop ? `Stopped by ${stop.name}` : checkout === null ? "Shopify checkout cannot be verified" : undefined;
      for (const offset of c.offsetsMinutes) {
        const dueAt = new Date(e.occurredAt.getTime() + offset * 60_000);
        if (dueAt > now) continue;
        out.push({
          contactId: e.contactId, key: `event:${e.id}:${offset}`, dueAt,
          paymentDueKey: `event:${e.id}`,
          ...(c.event === "woo_order_completed" ? { requiresWhatsAppOptIn: true } : {}),
          vars: { ...vars, name: name ?? undefined, first_name: firstName(name) },
          ...(checkout ? { shopifyCheckout: { ...checkout, eventId: e.id, occurredAt: e.occurredAt, offsetMinutes: offset } } : {}),
          ...(stopReason ? { stopReason } : {}),
        });
      }
    }
    if (events.length < EVENT_PAGE) break;
    cursor = events[events.length - 1].id;
  }
  return out;
}

type Sender = (args: {
  tenantId: string; contactId: string; templateName: string; languageCode: string; bodyParams: string[];
}) => Promise<{
  status: "SENT" | "SKIPPED" | "FAILED";
  reason?: string;
  receipt?: { providerMessageId: string; senderPhoneNumberId: string };
}>;

async function sendWithTemplateStep(args: Parameters<Sender>[0]): ReturnType<Sender> {
  const { nodeRegistry } = await import("./flow/nodes");
  const result = await nodeRegistry.SEND_TEMPLATE.run(
    { id: "auto-reminder", type: "SEND_TEMPLATE", config: { templateName: args.templateName, languageCode: args.languageCode, bodyParams: args.bodyParams } },
    { tenantId: args.tenantId, flowId: "auto-reminder", runId: "auto-reminder", contactId: args.contactId, conversationId: null, vars: {} },
  );
  const trail = (result.trail ?? {}) as { sent?: boolean; skipped?: string; error?: string };
  if (trail.sent) return { status: "SENT", receipt: result.sentTemplate };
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
  const testNumber = settings.testMode ? settings.testNumber : null;
  if (settings.testMode && (!testNumber || !TEST_NUMBER.test(testNumber))) return counts;
  const config = parseRuleConfig(rule.kind as RuleKind, rule.config) as { stopIfTag?: string; alreadyPaid?: AlreadyPaid };
  const candidates = await ruleCandidates(rule, settings, now);
  if (!candidates.length) return counts;
  const keys = [...new Set(candidates.flatMap((c) => [deliveryKey(c.key, settings.testMode), c.legacyKey ?? c.key]))];
  const existing = new Map<string, string | null>();
  for (let i = 0; i < keys.length; i += DELIVERY_KEY_BATCH) {
    const rows = await prisma.reminderDelivery.findMany({
      where: { tenantId: rule.tenantId, ruleId: rule.id, testMode: settings.testMode, occurrenceKey: { in: keys.slice(i, i + DELIVERY_KEY_BATCH) } },
      select: { occurrenceKey: true, contactId: true },
    });
    for (const row of rows) existing.set(row.occurrenceKey, row.contactId);
  }
  const midnight = zonedToUtc(localDateOf(now, settings.timezone), "00:00", settings.timezone);

  for (const candidate of candidates) {
    if (counts.sent >= MAX_SENDS_PER_RULE_SCAN) break;
    const occurrenceKey = deliveryKey(candidate.key, settings.testMode);
    const alreadyClaimed = candidate.legacyKey
      ? existing.get(candidate.legacyKey) === candidate.contactId
      : existing.has(candidate.key);
    if (existing.has(occurrenceKey) || alreadyClaimed) continue;
    let dueAt = candidate.dueAt;
    let decision = windowDecision(settings, dueAt, now);
    if (decision === "wait") { counts.waiting += 1; continue; }

    let reason: string | undefined;
    const contact = await prisma.contact.findFirst({ where: { id: candidate.contactId, tenantId: rule.tenantId }, select: { tags: true, optedOut: true, optedInAt: true, phoneNumber: true } });
    if (!contact) continue;
    if (contact.optedOut) reason = "Contact opted out";
    else if (candidate.requiresWhatsAppOptIn && !contact.optedInAt) reason = "Contact has not opted in to WhatsApp messages";
    else if (candidate.stopReason) reason = candidate.stopReason;
    else if (config.stopIfTag && contact.tags.includes(config.stopIfTag)) reason = `Contact is tagged ${config.stopIfTag}`;
    // Keep existing contact pause tags working for claims opened by older releases.
    else if (config.alreadyPaid && contact.tags.includes(config.alreadyPaid.claimTag)) reason = "Customer says it's already paid";

    if (!reason && !settings.testMode && candidate.paymentDueKey) {
      const claim = await prisma.reminderPaymentClaim.findFirst({
        where: {
          tenantId: rule.tenantId, ruleId: rule.id, contactId: candidate.contactId,
          paymentDueKey: candidate.paymentDueKey, status: { in: ["AWAITING_REFERENCE", "CLAIMED", "CONFIRMED"] },
        },
        select: { status: true },
        // A confirmed due takes precedence over historical open duplicates.
        orderBy: { status: "desc" },
      });
      if (claim?.status === "CONFIRMED") reason = "This payment was confirmed";
      else if (claim && decision === "send") {
        // Leave the delivery unclaimed so a rejected payment can resume it.
        counts.waiting += 1;
        continue;
      }
    }

    if (!reason && candidate.shopifyCheckout) {
      if (!contact.optedInAt) {
        reason = "Contact has not opted in to WhatsApp messages";
      } else {
        const { eventId, occurredAt, offsetMinutes, ...checkout } = candidate.shopifyCheckout;
        const { verifyShopifyCheckoutRecovery } = await import("./integrationEvents.service");
        const verified = await verifyShopifyCheckoutRecovery({ tenantId: rule.tenantId, ...checkout, expectedPhone: contact.phoneNumber });
        if (!verified) { counts.waiting += 1; continue; }
        dueAt = new Date(Math.max(dueAt.getTime(), verified.updatedAt.getTime() + offsetMinutes * 60_000));
        decision = windowDecision(settings, dueAt, now);
        if (decision === "wait") { counts.waiting += 1; continue; }
        const [snapshot, recipient] = await Promise.all([
          prisma.reminderEvent.findFirst({
            where: { id: eventId, tenantId: rule.tenantId, source: "SHOPIFY", contactId: candidate.contactId, occurredAt },
            select: { id: true },
          }),
          prisma.contact.findFirst({
            where: { id: candidate.contactId, tenantId: rule.tenantId, phoneNumber: contact.phoneNumber, optedOut: false, optedInAt: { not: null } },
            select: { id: true },
          }),
        ]);
        if (!snapshot || !recipient) { counts.waiting += 1; continue; }
        candidate.vars.checkout_url = verified.checkoutUrl;
      }
    }
    if (!reason && decision === "late") reason = "Too late after downtime or a pause";
    if (!reason && settings.maxPerContactPerDay > 0) {
      const today = await prisma.reminderDelivery.count({ where: { tenantId: rule.tenantId, contactId: candidate.contactId, testMode: settings.testMode, status: "SENT", createdAt: { gte: midnight } } });
      if (today >= settings.maxPerContactPerDay) reason = "Daily limit for this contact reached";
    }
    const status = reason ? "SKIPPED" : "SENDING";

    // Claim the occurrence first; the unique key makes a second worker give up quietly.
    const claimed = await prisma.reminderDelivery.createMany({
      data: [{
        tenantId: rule.tenantId, ruleId: rule.id, contactId: candidate.contactId, occurrenceKey,
        dueAt, status, reason, testMode: settings.testMode,
      }],
      skipDuplicates: true,
    });
    if (claimed.count === 0) continue;
    existing.set(occurrenceKey, candidate.contactId);
    const delivery = await prisma.reminderDelivery.findUnique({
      where: { tenantId: rule.tenantId, ruleId_occurrenceKey: { ruleId: rule.id, occurrenceKey } }, select: { id: true },
    });
    if (!delivery) continue;
    // Outcome webhooks: REMINDER_SENT / _FAILED / _SKIPPED, once per occurrence.
    const notify = (outcome: "SENT" | "FAILED" | "SKIPPED", why?: string | null) => {
      if (settings.testMode) return; // test sends go to the owner, not the customer
      void import("./webhook.service").then(({ emitWebhookEvent }) => emitWebhookEvent(rule.tenantId, `REMINDER_${outcome}`, {
        reminderId: delivery.id, ruleId: rule.id, kind: rule.kind, contactId: candidate.contactId,
        dueAt: dueAt.toISOString(), template: rule.templateName, ...(why ? { reason: why } : {}),
      })).catch(() => undefined);
    };
    if (status === "SKIPPED") { counts.skipped += 1; notify("SKIPPED", reason); continue; }

    try {
      const appointment = settings.testMode ? undefined : candidate.dayBeforeAppointment;
      const appointmentClaim = appointment ? await claimDayBeforeAppointmentReminder({ ...appointment, tenantId: rule.tenantId }) : null;
      if (appointment && !appointmentClaim) {
        const why = "24-hour appointment reminder already claimed or appointment changed";
        await prisma.reminderDelivery.update({ where: { id: delivery.id }, data: { status: "SKIPPED", reason: why } });
        counts.skipped += 1;
        notify("SKIPPED", why);
        continue;
      }
      const target = testNumber ? await testContactId(rule.tenantId, testNumber) : candidate.contactId;
      const result = await send({
        tenantId: rule.tenantId, contactId: target, templateName: rule.templateName, languageCode: rule.languageCode,
        bodyParams: renderParams(rule.bodyParams, candidate.vars),
      });
      // SKIPPED is a known pre-send decision. A FAILED provider request may
      // already have delivered, so keep the appointment claim for that case.
      if (result.status === "SKIPPED" && appointment && appointmentClaim) {
        await releaseDayBeforeAppointmentReminder(rule.tenantId, appointment.id, appointmentClaim);
      }
      const paymentReceipt = result.status === "SENT" && !settings.testMode && config.alreadyPaid && candidate.paymentDueKey && result.receipt
        ? { ...result.receipt, paymentDueKey: candidate.paymentDueKey, paymentButtonText: config.alreadyPaid.buttonText }
        : {};
      await prisma.reminderDelivery.update({
        where: { id: delivery.id, tenantId: rule.tenantId },
        data: { status: result.status, reason: result.reason ?? null, ...paymentReceipt },
      });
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
  // Old reminder events are no longer needed by any rule (ADR-090).
  await prisma.reminderEvent.deleteMany({ where: { occurredAt: { lt: new Date(now.getTime() - EVENT_RETENTION_MS) } } })
    .catch((err) => console.warn("[auto-reminders] event cleanup failed:", (err as Error).message));
  const rules = await prisma.reminderRule.findMany({
    where: {
      enabled: true,
      tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] },
    },
    select: { id: true, tenantId: true, kind: true, config: true, templateName: true, languageCode: true, bodyParams: true },
    take: 2000,
  });
  const settingsByTenant = new Map<string, ReminderSettingsView | null>();
  for (const rule of rules) {
    try {
      let settings = settingsByTenant.get(rule.tenantId);
      if (settings === undefined) {
        settings = (await getTenantFeatures(rule.tenantId)).flows ? await getReminderSettings(rule.tenantId) : null;
        settingsByTenant.set(rule.tenantId, settings);
      }
      if (!settings?.enabled) continue;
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
    const { suspendUnpaidPartnerCustomers } = await import("./partnerAccountLifecycle.service");
    await suspendUnpaidPartnerCustomers();
    const { expireDirectSubscriptions, dispatchSubscriptionLifecycleEmails } = await import("./subscriptionLifecycle.service");
    try {
      await expireDirectSubscriptions();
      await dispatchSubscriptionLifecycleEmails();
    } catch (error) {
      console.error("[subscription-lifecycle] maintenance failed", error instanceof Error ? error.name : "UnknownError");
    }
    try {
      const { reconcileOpenPlanCheckouts } = await import("./customerPlanCheckout.service");
      await reconcileOpenPlanCheckouts();
    } catch (error) {
      console.error("[customer-plan-checkout] maintenance failed", error instanceof Error ? error.name : "UnknownError");
    }
    // Partner custom domains: warn, sleep or wake by live paid customers.
    const { evaluatePartnerDomainSleep } = await import("./partnerDomainSleep.service");
    await evaluatePartnerDomainSleep();
  }, { connection: getQueueConnection(), concurrency: 1 });
  worker.on("failed", (job, err) => console.error(`[auto-reminders] job ${job?.id} failed:`, err?.message));
  worker.on("error", (err) => console.error("[auto-reminders] worker error:", err.message));
  trackWorker(worker);
}
