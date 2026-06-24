import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { validateActions, type MacroAction } from "./macro.service";

// =====================================================================
// Automation rules (Settings → Automation). When eventType fires and every
// condition matches, run the actions. validateConditions / validateEventType
// are pure + tested; actions reuse the Macro vocabulary (validateActions).
// Evaluating rules against live events is a later slice.
// =====================================================================

export const AUTOMATION_EVENTS = [
  "CONVERSATION_CREATED",
  "CONVERSATION_UPDATED",
  "MESSAGE_CREATED",
  "CONVERSATION_OPENED",
  "CONVERSATION_RESOLVED",
] as const;
export type AutomationEvent = (typeof AUTOMATION_EVENTS)[number];

export const CONDITION_OPERATORS = [
  "EQUALS",
  "NOT_EQUALS",
  "CONTAINS",
  "NOT_CONTAINS",
  "IS_PRESENT",
  "IS_NOT_PRESENT",
  "GREATER_THAN",
  "LESS_THAN",
] as const;
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

const VALUELESS_OPERATORS: ConditionOperator[] = ["IS_PRESENT", "IS_NOT_PRESENT"];
const MAX_CONDITIONS = 25;

export interface RuleCondition {
  field: string;
  operator: ConditionOperator;
  value: string;
}

/** Pure: validate + normalize the condition list. Empty is allowed (matches all). */
export function validateConditions(raw: unknown): RuleCondition[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "conditions must be an array.");
  }
  const out: RuleCondition[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const field = String((item as { field?: unknown }).field ?? "").trim();
    const operator = String((item as { operator?: unknown }).operator ?? "").toUpperCase();
    if (!field) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Each condition needs a field.");
    }
    if (!CONDITION_OPERATORS.includes(operator as ConditionOperator)) {
      throw new ApiError(
        ErrorCodes.BAD_REQUEST,
        400,
        `Invalid operator "${operator}". Allowed: ${CONDITION_OPERATORS.join(", ")}.`,
      );
    }
    const op = operator as ConditionOperator;
    const rawValue = (item as { value?: unknown }).value;
    const value = VALUELESS_OPERATORS.includes(op)
      ? ""
      : typeof rawValue === "string"
        ? rawValue.trim().slice(0, 500)
        : "";
    out.push({ field, operator: op, value });
    if (out.length >= MAX_CONDITIONS) break;
  }
  return out;
}

export function validateEventType(value: unknown): AutomationEvent {
  const v = String(value ?? "").toUpperCase();
  if (!AUTOMATION_EVENTS.includes(v as AutomationEvent)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      `Invalid eventType. Allowed: ${AUTOMATION_EVENTS.join(", ")}.`,
    );
  }
  return v as AutomationEvent;
}

export interface AutomationRulePublic {
  id: string;
  name: string;
  description: string | null;
  eventType: AutomationEvent;
  conditions: RuleCondition[];
  actions: MacroAction[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

interface RuleRow {
  id: string;
  name: string;
  description: string | null;
  eventType: string;
  conditions: unknown;
  actions: unknown;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export function toPublic(row: RuleRow): AutomationRulePublic {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    eventType: row.eventType as AutomationEvent,
    conditions: Array.isArray(row.conditions) ? (row.conditions as RuleCondition[]) : [],
    actions: Array.isArray(row.actions) ? (row.actions as MacroAction[]) : [],
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export interface RuleInput {
  name: string;
  description?: string | null;
  eventType: unknown;
  conditions?: unknown;
  actions: unknown;
  active?: boolean;
}

export async function createRule(tenantId: string, input: RuleInput): Promise<AutomationRulePublic> {
  const name = input.name.trim();
  const eventType = validateEventType(input.eventType);
  const conditions = validateConditions(input.conditions);
  const actions = validateActions(input.actions);
  const dup = await prisma.automationRule.findUnique({ where: { tenantId_name: { tenantId, name } } });
  if (dup) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, `A rule named "${name}" already exists.`);
  }
  const row = await prisma.automationRule.create({
    data: {
      tenantId,
      name,
      description: input.description?.trim() || null,
      eventType,
      conditions: conditions as unknown as Prisma.InputJsonValue,
      actions: actions as unknown as Prisma.InputJsonValue,
      active: input.active ?? true,
    },
  });
  return toPublic(row);
}

export async function listRules(tenantId: string): Promise<AutomationRulePublic[]> {
  const rows = await prisma.automationRule.findMany({
    where: { tenantId },
    orderBy: [{ eventType: "asc" }, { name: "asc" }],
  });
  return rows.map(toPublic);
}

async function findScoped(tenantId: string, id: string): Promise<RuleRow> {
  const row = await prisma.automationRule.findFirst({ where: { id, tenantId } });
  if (!row) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Automation rule not found.");
  }
  return row;
}

export async function getRule(tenantId: string, id: string): Promise<AutomationRulePublic> {
  return toPublic(await findScoped(tenantId, id));
}

export interface UpdateRuleInput {
  name?: string;
  description?: string | null;
  eventType?: unknown;
  conditions?: unknown;
  actions?: unknown;
  active?: boolean;
}

export async function updateRule(
  tenantId: string,
  id: string,
  input: UpdateRuleInput,
): Promise<AutomationRulePublic> {
  const existing = await findScoped(tenantId, id);
  const data: Prisma.AutomationRuleUpdateInput = {};
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.eventType !== undefined) data.eventType = validateEventType(input.eventType);
  if (input.conditions !== undefined) {
    data.conditions = validateConditions(input.conditions) as unknown as Prisma.InputJsonValue;
  }
  if (input.actions !== undefined) {
    data.actions = validateActions(input.actions) as unknown as Prisma.InputJsonValue;
  }
  if (input.active !== undefined) data.active = input.active;
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (name !== existing.name) {
      const dup = await prisma.automationRule.findUnique({
        where: { tenantId_name: { tenantId, name } },
      });
      if (dup && dup.id !== id) {
        throw new ApiError(ErrorCodes.CONFLICT, 409, `A rule named "${name}" already exists.`);
      }
      data.name = name;
    }
  }
  const row = await prisma.automationRule.update({ where: { id }, data });
  return toPublic(row);
}

export async function deleteRule(tenantId: string, id: string): Promise<void> {
  await findScoped(tenantId, id);
  await prisma.automationRule.delete({ where: { id } });
}
