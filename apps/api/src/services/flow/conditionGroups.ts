import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { RE2 } from "re2-wasm";
import { z } from "zod";
import type { FlowNode } from "./types";
import { prisma } from "@nexaflow/db";
import { getBusinessHours, isWithinBusinessHours } from "../businessHours.service";
import { isReplyWindowOpen } from "../../lib/whatsappReplyWindow";

const mode = z.enum(["all", "any"]);
const matchMode = z.enum(["exact", "contains", "startsWith", "regex"]);
const ruleSchema = z.object({
  field: z.enum(["message", "contactName", "contactPhone", "contactTag", "answer", "conversationStatus", "businessHours", "serviceWindow", "localTime", "weekday", "whatsappNumber"]),
  operator: z.enum(["equals", "notEquals", "contains", "startsWith", "exists", "regex"]),
  value: z.string().max(200).optional(),
  path: z.string().max(100).regex(/^[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*){0,7}$/).optional(),
}).refine(({ operator, value }) => operator === "exists" || !!value?.trim(), "Enter a value for each condition.")
  .refine(({ field, path }) => field !== "answer" || !!path, "Choose a saved answer or variable.");

export const conditionGroupsSchema = z.object({
  mode,
  groups: z.array(z.object({ mode, rules: z.array(ruleSchema).min(1).max(8) })).max(5),
});

const triggerOptionsSchema = z.object({ keywordMatch: matchMode.optional(), conditions: conditionGroupsSchema.optional() });

export const groupedInboundTriggers = new Set([
  "keyword", "message_received", "ad_referral", "first_message", "outside_business_hours", "unmatched_message",
]);

export interface ConditionFields {
  message?: string;
  contactName?: string;
  contactPhone?: string;
  contactTag?: string[];
  conversationStatus?: string;
  businessHours?: string;
  serviceWindow?: string;
  localTime?: string;
  weekday?: string;
  whatsappNumber?: string;
  answers?: Record<string, unknown>;
}

const regexCache = new Map<string, RE2>();
function regex(pattern: string): RE2 {
  const cached = regexCache.get(pattern);
  if (cached) return cached;
  const compiled = new RE2(pattern, "iu");
  if (regexCache.size >= 100) regexCache.delete(regexCache.keys().next().value!);
  regexCache.set(pattern, compiled);
  return compiled;
}

function safeTest(pattern: string, text: string): boolean {
  try {
    return regex(pattern).test(text);
  } catch {
    return false;
  }
}

function checkPatterns(patterns: string[], label: string) {
  if (patterns.some((pattern) => !pattern.trim() || !safeTestPattern(pattern))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Use a valid regular expression in ${label}. Lookaround and backreferences are unavailable.`);
  }
}

function safeTestPattern(pattern: string): boolean {
  try { regex(pattern); return true; } catch { return false; }
}

function checkGroupPatterns(conditions: z.infer<typeof conditionGroupsSchema>, label: string) {
  checkPatterns(conditions.groups.flatMap((group) => group.rules.flatMap((rule) => rule.operator === "regex" ? [rule.value!] : [])), label);
}

/** A draft may hold a condition that is still being filled in; only its size is checked. Publishing checks the rest. */
const draftConditionsSchema = z.object({
  mode,
  groups: z.array(z.object({ mode, rules: z.array(z.object({ value: z.string().max(200).optional(), path: z.string().max(100).optional() }).passthrough()).max(8) })).max(5),
});

export function validateGroupedConditions(value: unknown, label: string, draft = false) {
  if (draft && draftConditionsSchema.safeParse(value).success) return;
  const result = conditionGroupsSchema.safeParse(value);
  if (!result.success) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `Complete all condition rows in ${label}. Use at most five groups with eight conditions each.`);
  checkGroupPatterns(result.data, label);
}

export function validateTriggerOptions(raw: unknown, trigger?: string, keywords?: string[], draft = false) {
  if (raw === undefined) return;
  if (draft && triggerOptionsSchema.extend({ conditions: draftConditionsSchema.optional() }).safeParse(raw).success) return;
  const result = triggerOptionsSchema.safeParse(raw);
  if (!result.success) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Check the start trigger's keyword mode and condition groups.");
  if (trigger && !groupedInboundTriggers.has(trigger) && result.data.conditions?.groups.length) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Condition groups are available for inbound message triggers.");
  }
  if (result.data.conditions?.groups.some((group) => group.rules.some((rule) => rule.field === "answer"))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Saved answers are available in a Condition step after the flow starts.");
  }
  if (result.data.conditions) checkGroupPatterns(result.data.conditions, "the trigger conditions");
  if (trigger === "keyword" && result.data.keywordMatch === "regex" && keywords) checkPatterns(keywords, "the trigger keywords");
}

export function triggerOptionsOf(nodes: Pick<FlowNode, "type" | "isEntry" | "config">[]): unknown {
  const start = nodes.find((node) => node.type === "START" && node.isEntry) ?? nodes.find((node) => node.type === "START");
  return start?.config?.triggerOptions;
}

export function storedTriggerOptions(nodes: string | undefined) {
  if (!nodes) return undefined;
  try {
    const options = triggerOptionsSchema.safeParse(triggerOptionsOf(JSON.parse(nodes)));
    return options.success ? options.data : undefined;
  } catch {
    return undefined;
  }
}

export function fieldsForCondition(contact: { name: string; phoneNumber: string; tags: string[] } | null, message?: string): ConditionFields {
  return { message, contactName: contact?.name, contactPhone: contact?.phoneNumber, contactTag: contact?.tags };
}

export async function loadConditionFields({ tenantId, contactId, conversationId, message, conditions, at = new Date(), answers }: {
  tenantId: string;
  contactId?: string | null;
  conversationId?: string | null;
  message?: string;
  conditions: unknown[];
  at?: Date;
  answers?: Record<string, unknown>;
}): Promise<ConditionFields> {
  const requested = new Set(conditions.flatMap((value) => {
    const parsed = conditionGroupsSchema.safeParse(value);
    return parsed.success ? parsed.data.groups.flatMap((group) => group.rules.map((rule) => rule.field)) : [];
  }));
  const needsContact = requested.has("contactName") || requested.has("contactPhone") || requested.has("contactTag");
  const needsConversation = requested.has("conversationStatus") || requested.has("serviceWindow") || requested.has("whatsappNumber");
  const needsHours = requested.has("businessHours") || requested.has("localTime") || requested.has("weekday");
  const [contact, conversation, hours, primary] = await Promise.all([
    needsContact && contactId ? prisma.contact.findFirst({ where: { id: contactId, tenantId }, select: { name: true, phoneNumber: true, tags: true } }) : null,
    needsConversation && conversationId && contactId ? prisma.conversation.findFirst({
      where: { id: conversationId, contactId, tenantId, channel: "WHATSAPP" },
      select: { isActive: true, pendingSince: true, lastInboundAt: true, wabaNumberId: true, wabaNumber: { select: { tenantId: true, phoneNumberId: true, displayPhoneNumber: true } } },
    }) : null,
    needsHours ? getBusinessHours(tenantId) : null,
    requested.has("whatsappNumber") ? prisma.tenant.findUnique({ where: { id: tenantId }, select: { wabaPhoneNumber: true, wabaDisplayPhoneNumber: true } }) : null,
  ]);
  const fields: ConditionFields = { ...fieldsForCondition(contact, message), answers };
  if (conversation) {
    fields.conversationStatus = !conversation.isActive ? "done" : conversation.pendingSince ? "pending" : "open";
    fields.serviceWindow = isReplyWindowOpen(conversation.lastInboundAt, at.getTime()) ? "open" : "closed";
    if (conversation.wabaNumber?.tenantId === tenantId) {
      fields.whatsappNumber = conversation.wabaNumber.displayPhoneNumber ?? conversation.wabaNumber.phoneNumberId;
    } else if (!conversation.wabaNumberId) {
      fields.whatsappNumber = primary?.wabaDisplayPhoneNumber ?? primary?.wabaPhoneNumber ?? undefined;
    }
  }
  if (hours) {
    fields.businessHours = isWithinBusinessHours(hours, at) ? "open" : "closed";
    const timezone = hours.timezone;
    try {
      fields.localTime = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
      fields.weekday = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "long" }).format(at);
    } catch {
      // A legacy invalid timezone has no reliable local time or weekday.
    }
  }
  return fields;
}

function answerAt(answers: ConditionFields["answers"], path: string): string | undefined {
  let value: unknown = answers;
  for (const part of path.split(".")) {
    value = value && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, part)
      ? (value as Record<string, unknown>)[part] : undefined;
  }
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : undefined;
}

export function matchesConditionGroups(value: unknown, fields: ConditionFields): boolean {
  const result = conditionGroupsSchema.safeParse(value);
  if (!result.success) return false;
  const { mode: groupMode, groups } = result.data;
  if (groups.length === 0) return true;
  return groups[groupMode === "all" ? "every" : "some"]((group) => group.rules[group.mode === "all" ? "every" : "some"]((rule) => {
    const value = rule.field === "answer" ? answerAt(fields.answers, rule.path!) : fields[rule.field];
    const values = [value ?? []].flat();
    const normalize = (text: string) => (rule.field === "whatsappNumber" || rule.field === "contactPhone") && /\d/.test(text)
      ? text.replace(/\D/g, "") : text.toLowerCase();
    const expected = normalize(rule.value ?? "");
    if (rule.operator === "notEquals") return value !== undefined && values.every((value) => normalize(value) !== expected);
    return values.some((value) => {
      const text = normalize(value);
      switch (rule.operator) {
        case "exists": return Boolean(value.trim());
        case "equals": return text === expected;
        case "contains": return text.includes(expected);
        case "startsWith": return text.startsWith(expected);
        case "regex": return safeTest(rule.value!, value);
        default: return false;
      }
    });
  }));
}

const wordCharacter = /[\p{L}\p{M}\p{N}_]/u;

/** The keyword anywhere in the message as a whole word: "price" matches "What is the price?", not "priceless". */
function containsWholeWord(text: string, keyword: string): boolean {
  const first = [...keyword][0];
  const last = [...keyword].at(-1)!;
  for (let at = text.indexOf(keyword); at !== -1; at = text.indexOf(keyword, at + 1)) {
    const before = [...text.slice(Math.max(0, at - 2), at)].at(-1);
    const after = [...text.slice(at + keyword.length, at + keyword.length + 2)][0];
    if (!(before && wordCharacter.test(first) && wordCharacter.test(before)) &&
        !(after && wordCharacter.test(last) && wordCharacter.test(after))) return true;
  }
  return false;
}

export function matchesTriggerKeyword(message: string, keyword: string, mode?: z.infer<typeof matchMode>) {
  const value = keyword.trim();
  if (!value) return false;
  const text = message.trim().toLowerCase();
  const lower = value.toLowerCase();
  switch (mode) {
    case "exact": return text === lower;
    case "contains": return text.includes(lower);
    case "startsWith": return text.startsWith(lower);
    case "regex": return safeTest(value, message);
    default: return containsWholeWord(text, lower);
  }
}
