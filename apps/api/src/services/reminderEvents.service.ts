// =====================================================================
// Reminder events (ADR-090): named moments such as cart_abandoned or
// order_placed that start or stop "event" reminders.
//
// Sources: Shopify checkouts and orders, WooCommerce orders, and the public
// API (POST /api/public/v1/reminders/events). A repeat with the same
// external id is ignored, so retries and checkout updates never double up.
// Store events are only kept when an enabled rule uses that event name.
// =====================================================================
import { Prisma, prisma } from "@nexaflow/db";
import { EVENT_NAME, parseRuleConfig, type RuleConfig } from "./reminderRules";

export interface EventUsage { starts: number; stops: number }

/** Pure: how many enabled event rules start on, or stop at, this event name. */
export function eventUsage(rules: Array<{ config: unknown }>, name: string): EventUsage {
  let starts = 0;
  let stops = 0;
  for (const rule of rules) {
    let config: RuleConfig<"event">;
    try {
      config = parseRuleConfig("event", rule.config);
    } catch {
      continue;
    }
    if (config.event === name) starts += 1;
    if (config.stopOnEvents.includes(name)) stops += 1;
  }
  return { starts, stops };
}

export async function eventRuleUsage(tenantId: string, name: string): Promise<EventUsage> {
  const rules = await prisma.reminderRule.findMany({ where: { tenantId, enabled: true, kind: "event" }, select: { config: true }, take: 200 });
  return eventUsage(rules, name);
}

export interface RecordedEvent extends EventUsage {
  id: string | null;
  duplicate: boolean;
  /** True when skipped because no rule uses the event (store events only). */
  unused?: boolean;
}

export async function recordReminderEvent(args: {
  tenantId: string;
  contactId: string;
  name: string;
  externalId?: string | null;
  occurredAt?: Date;
  data?: Record<string, string | number | boolean | null | undefined>;
  source: "SHOPIFY" | "WOOCOMMERCE" | "API";
  /** Store events: keep only when a rule uses the name. */
  onlyIfUsed?: boolean;
}): Promise<RecordedEvent> {
  if (!EVENT_NAME.test(args.name)) throw new Error(`Bad event name ${args.name}`);
  const usage = await eventRuleUsage(args.tenantId, args.name);
  if (args.onlyIfUsed && !usage.starts && !usage.stops) return { id: null, duplicate: false, unused: true, ...usage };

  const data = Object.fromEntries(Object.entries(args.data ?? {}).filter(([, v]) => v !== null && v !== undefined));
  const externalId = args.externalId?.slice(0, 160) ?? null;
  const created = await prisma.reminderEvent.createMany({
    data: [{
      tenantId: args.tenantId, contactId: args.contactId, name: args.name, externalId,
      occurredAt: args.occurredAt ?? new Date(), data: data as Prisma.InputJsonValue, source: args.source,
    }],
    skipDuplicates: true,
  });
  if (!created.count) {
    const existing = externalId
      ? await prisma.reminderEvent.findFirst({ where: { tenantId: args.tenantId, name: args.name, externalId }, select: { id: true } })
      : null;
    return { id: existing?.id ?? null, duplicate: true, ...usage };
  }
  const row = externalId
    ? await prisma.reminderEvent.findFirst({ where: { tenantId: args.tenantId, name: args.name, externalId }, select: { id: true } })
    : await prisma.reminderEvent.findFirst({
      where: { tenantId: args.tenantId, contactId: args.contactId, name: args.name }, orderBy: { createdAt: "desc" }, select: { id: true },
    });
  return { id: row?.id ?? null, duplicate: false, ...usage };
}

/** Best effort for store webhooks: never throws into the store event path. */
export async function recordStoreEvent(args: Omit<Parameters<typeof recordReminderEvent>[0], "onlyIfUsed">): Promise<void> {
  try {
    await recordReminderEvent({ ...args, onlyIfUsed: true });
  } catch (err) {
    console.warn("[reminder-events] store event not recorded:", (err as Error).message);
  }
}
