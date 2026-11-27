import { z } from "zod";

/**
 * Auto reminder rule kinds, recipes and pure scheduling decisions. No I/O.
 *
 * Kinds:
 * - appointment: minutes before (-) or after (+) an appointment's start.
 * - date_field:  days before/after a date in a contact field, at a local time, once or yearly.
 * - monthly_tag: every month on a day, to contacts with a tag.
 * - no_reply:    hours after our last message when the customer has not replied.
 * - tag_repeat:  while a contact has a tag: first after N days, then every M days, up to K times.
 * - event:       minutes after a named event (e.g. cart_abandoned), unless a stop
 *                event (e.g. order_placed) came after it (ADR-090).
 * Any kind may set stopIfTag: contacts with that tag are skipped (e.g. "paid").
 * Payment kinds may add an "Already paid" quick-reply button (ADR-090).
 */

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM");
const FIELD = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,40}$/, "Use letters, digits or underscores");
const TAG = z.string().trim().min(1).max(40);
const stopIfTag = TAG.optional();
/** Event names: lower case letters, digits and underscores. */
export const EVENT_NAME = /^[a-z][a-z0-9_]{0,39}$/;
const EVENT = z.string().regex(EVENT_NAME, "Use lower-case letters, digits and underscores");

/**
 * "Already paid" (ADR-090): the template has a quick-reply button with this
 * text. A tap pauses the linked payment reminders and asks for a reference.
 * The claimTag setting keeps pause tags from older claims working.
 */
export const alreadyPaidSchema = z.object({
  buttonText: z.string().trim().min(1).max(25),
  claimTag: TAG.default("payment_claimed"),
  askText: z.string().trim().min(1).max(500),
  thanksText: z.string().trim().min(1).max(500),
});
export type AlreadyPaid = z.infer<typeof alreadyPaidSchema>;
const alreadyPaid = alreadyPaidSchema.optional();

export const DEFAULT_ALREADY_PAID: AlreadyPaid = {
  buttonText: "Already paid",
  claimTag: "payment_claimed",
  askText: "Thanks! Please reply with your payment reference (UTR or transaction ID) so we can match your payment.",
  thanksText: "Got it, thank you. We'll check and confirm shortly.",
};

export const ruleConfigSchemas = {
  appointment: z.object({
    offsetsMinutes: z.array(z.number().int().min(-60 * 24 * 30).max(60 * 24 * 30)).min(1).max(5),
    statuses: z.array(z.enum(["PENDING", "CONFIRMED", "COMPLETED"])).min(1).default(["PENDING", "CONFIRMED"]),
    stopIfTag,
  }),
  date_field: z.object({
    field: FIELD,
    offsetsDays: z.array(z.number().int().min(-365).max(365)).min(1).max(10),
    time: HHMM,
    repeat: z.enum(["once", "yearly"]),
    stopIfTag,
    alreadyPaid,
  }),
  monthly_tag: z.object({ tag: TAG, dayOfMonth: z.number().int().min(1).max(28), time: HHMM, stopIfTag, alreadyPaid }),
  no_reply: z.object({ hours: z.array(z.number().int().min(1).max(720)).min(1).max(5), stopIfTag }),
  tag_repeat: z.object({
    tag: TAG,
    firstAfterDays: z.number().int().min(0).max(60),
    everyDays: z.number().int().min(1).max(60),
    maxTimes: z.number().int().min(1).max(20),
    time: HHMM,
    alreadyPaid,
  }),
  event: z.object({
    event: EVENT,
    /** Minutes after the event; up to 30 days. */
    offsetsMinutes: z.array(z.number().int().min(1).max(60 * 24 * 30)).min(1).max(5),
    /** A later event with one of these names stops the reminder for that contact. */
    stopOnEvents: z.array(EVENT).max(5).default([]),
    stopIfTag,
    alreadyPaid,
  }),
} as const;

export type RuleKind = keyof typeof ruleConfigSchemas;
export const RULE_KINDS = Object.keys(ruleConfigSchemas) as RuleKind[];
export type RuleConfig<K extends RuleKind = RuleKind> = z.infer<(typeof ruleConfigSchemas)[K]>;

export function parseRuleConfig<K extends RuleKind>(kind: K, raw: unknown): RuleConfig<K> {
  const schema = ruleConfigSchemas[kind];
  if (!schema) throw new Error(`Unknown reminder kind ${kind}`);
  return schema.parse(raw) as RuleConfig<K>;
}

export interface Recipe {
  id: string;
  name: string;
  description: string;
  kind: RuleKind;
  config: Record<string, unknown>;
  /** Suggested body variables for the template. */
  bodyParams: string[];
}

/** Starting points; every value can be changed after creating the rule. */
export const RECIPES: Recipe[] = [
  { id: "appointment", name: "Appointment reminder", kind: "appointment",
    description: "24 hours and 2 hours before each pending or confirmed appointment.",
    config: { offsetsMinutes: [-1440, -120], statuses: ["PENDING", "CONFIRMED"] }, bodyParams: ["{{name}}", "{{service}}", "{{date}} {{time}}"] },
  { id: "payment_due", name: "Payment due", kind: "date_field",
    description: "3 days before the due date, on the day, then every 3 days up to 9 days late. Customers can tap Already paid and send a reference for that due date.",
    config: { field: "due_date", offsetsDays: [-3, 0, 3, 6, 9], time: "10:00", repeat: "once", stopIfTag: "paid", alreadyPaid: DEFAULT_ALREADY_PAID }, bodyParams: ["{{name}}", "{{date}}"] },
  { id: "emi", name: "EMI reminder", kind: "date_field",
    description: "2 days before the EMI date, on the day, and 2 days after. Customers can tap Already paid for that EMI. Update the date each month by import or API.",
    config: { field: "emi_date", offsetsDays: [-2, 0, 2], time: "10:00", repeat: "once", stopIfTag: "paid", alreadyPaid: DEFAULT_ALREADY_PAID }, bodyParams: ["{{name}}", "{{date}}"] },
  { id: "renewal", name: "Renewal reminder", kind: "date_field",
    description: "Insurance, subscription or AMC renewal: 30, 7 and 1 day before the renewal date.",
    config: { field: "renewal_date", offsetsDays: [-30, -7, -1], time: "10:00", repeat: "once", stopIfTag: "renewed" }, bodyParams: ["{{name}}", "{{date}}"] },
  { id: "birthday", name: "Birthday wishes", kind: "date_field",
    description: "Every year on the contact's birthday at 10 am.",
    config: { field: "birthday", offsetsDays: [0], time: "10:00", repeat: "yearly" }, bodyParams: ["{{first_name}}"] },
  { id: "anniversary", name: "Anniversary wishes", kind: "date_field",
    description: "Every year on the anniversary date at 10 am.",
    config: { field: "anniversary", offsetsDays: [0], time: "10:00", repeat: "yearly" }, bodyParams: ["{{first_name}}"] },
  { id: "monthly_fee", name: "Fee / class reminder", kind: "monthly_tag",
    description: "Every month on the 5th to everyone tagged students.",
    config: { tag: "students", dayOfMonth: 5, time: "10:00", stopIfTag: "paid" }, bodyParams: ["{{name}}"] },
  { id: "no_reply", name: "No-reply follow-up", kind: "no_reply",
    description: "24 and 72 hours after your team's message if the customer has not replied.",
    config: { hours: [24, 72] }, bodyParams: ["{{first_name}}"] },
  { id: "after_visit", name: "After-visit feedback", kind: "appointment",
    description: "2 hours after an appointment is marked completed, asks for a quick rating.",
    config: { offsetsMinutes: [120], statuses: ["COMPLETED"] }, bodyParams: ["{{first_name}}", "{{service}}"] },
  { id: "abandoned_cart", name: "Abandoned cart", kind: "event",
    description: "1 hour after a checkout is left without an order, and again after a day. Stops as soon as the order is placed. Shopify sends these events itself; other stores can post them to the API.",
    config: { event: "cart_abandoned", offsetsMinutes: [60, 1440], stopOnEvents: ["order_placed"] }, bodyParams: ["{{first_name}}", "{{checkout_url}}"] },
  { id: "woo_order_review", name: "WooCommerce review request", kind: "event",
    description: "Request a review one day after WooCommerce marks an order completed. Set a longer delay if your store completes orders before delivery.",
    config: { event: "woo_order_completed", offsetsMinutes: [1440], stopOnEvents: [] }, bodyParams: ["{{first_name}}", "{{order_name}}"] },
  { id: "documents", name: "Document pending", kind: "tag_repeat",
    description: "While a contact is tagged docs_pending: the next day, then every 2 days, up to 5 times.",
    config: { tag: "docs_pending", firstAfterDays: 1, everyDays: 2, maxTimes: 5, time: "11:00" }, bodyParams: ["{{first_name}}"] },
];

export interface ReminderWindow {
  timezone: string;
  sendFrom: string;
  sendUntil: string;
  skipIfLateMinutes: number;
}

function localMinutes(timezone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/**
 * What to do with an occurrence that is due: send now, wait for the sending
 * window, or skip because it is too late. Exported for tests.
 */
export function windowDecision(win: ReminderWindow, dueAt: Date, now: Date): "send" | "wait" | "late" {
  if (now < dueAt) return "wait";
  if (win.skipIfLateMinutes > 0 && now.getTime() - dueAt.getTime() > win.skipIfLateMinutes * 60_000) return "late";
  const minute = localMinutes(win.timezone, now);
  const from = toMinutes(win.sendFrom);
  const until = toMinutes(win.sendUntil);
  const inside = from <= until ? minute >= from && minute < until : minute >= from || minute < until;
  return inside ? "send" : "wait";
}

/** Fill {{name}}, {{first_name}}, {{date}}, {{time}}, {{service}}; template values cannot be blank or multi-line. */
export function renderParams(params: string[], vars: Record<string, string | undefined>): string[] {
  return params.map((param) => {
    const value = param.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => vars[key] ?? "").replace(/[\r\n\t]+/g, " ").trim();
    return value || "-";
  });
}

export function firstName(name: string | null | undefined): string {
  return (name ?? "").trim().split(/\s+/)[0] || "there";
}

/**
 * Pure (ADR-090): template variables from an event's data — {{checkout_url}},
 * {{cart_total}} and so on. Keys are lower-cased; values are one line.
 */
export function eventVars(data: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!data || typeof data !== "object" || Array.isArray(data)) return out;
  for (const [rawKey, value] of Object.entries(data as Record<string, unknown>).slice(0, 20)) {
    const key = rawKey.toLowerCase().replace(/[^a-z0-9_]/g, "_").slice(0, 40);
    if (!key || ["name", "first_name"].includes(key)) continue;
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") continue;
    const text = String(value).replace(/[\r\n\t]+/g, " ").trim().slice(0, 300);
    if (text) out[key] = text;
  }
  return out;
}

/** Pure (ADR-090): does an inbound message match this rule's "Already paid" button? */
export function matchesAlreadyPaid(config: { alreadyPaid?: AlreadyPaid } | null | undefined, texts: Array<string | null | undefined>): boolean {
  const button = config?.alreadyPaid?.buttonText.trim().toLowerCase();
  return !!button && texts.some((t) => typeof t === "string" && t.trim().toLowerCase() === button);
}
