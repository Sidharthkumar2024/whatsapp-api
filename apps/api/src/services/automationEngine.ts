import type { RuleCondition } from "./automationRule.service";
import type { MacroAction } from "./macro.service";

// =====================================================================
// Automation engine (pure). Evaluates a rule's conditions against an event
// context and maps its actions onto a conversation update. No I/O — every
// function here is deterministic and unit-tested. The runner service feeds it
// rules + conversation state and persists the result.
// =====================================================================

export type AutomationContext = Record<string, unknown>;

function asString(v: unknown): string {
  if (v == null) return "";
  if (Array.isArray(v)) return v.join(",");
  return String(v);
}

function isPresent(v: unknown): boolean {
  if (v == null) return false;
  if (typeof v === "string") return v.trim() !== "";
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

/** Pure: does a single condition hold against the context? */
export function evaluateCondition(cond: RuleCondition, ctx: AutomationContext): boolean {
  const raw = ctx[cond.field];
  const target = (cond.value ?? "").toLowerCase();
  switch (cond.operator) {
    case "IS_PRESENT":
      return isPresent(raw);
    case "IS_NOT_PRESENT":
      return !isPresent(raw);
    case "EQUALS":
      return asString(raw).toLowerCase() === target;
    case "NOT_EQUALS":
      return asString(raw).toLowerCase() !== target;
    case "CONTAINS":
      return Array.isArray(raw)
        ? raw.map((x) => asString(x).toLowerCase()).includes(target)
        : asString(raw).toLowerCase().includes(target);
    case "NOT_CONTAINS":
      return Array.isArray(raw)
        ? !raw.map((x) => asString(x).toLowerCase()).includes(target)
        : !asString(raw).toLowerCase().includes(target);
    case "GREATER_THAN": {
      const a = Number(raw);
      const b = Number(cond.value);
      return Number.isFinite(a) && Number.isFinite(b) && a > b;
    }
    case "LESS_THAN": {
      const a = Number(raw);
      const b = Number(cond.value);
      return Number.isFinite(a) && Number.isFinite(b) && a < b;
    }
    default:
      return false;
  }
}

/** Pure: a rule matches when every condition holds (empty conditions ⇒ always). */
export function ruleMatches(conditions: RuleCondition[], ctx: AutomationContext): boolean {
  return conditions.every((c) => evaluateCondition(c, ctx));
}

export interface ConversationState {
  labels: string[];
  agentId: string | null;
  teamId: string | null;
  isActive: boolean;
}

export interface ConversationUpdateData {
  labels?: string[];
  agentId?: string;
  teamId?: string;
  isActive?: boolean;
}

export interface ComputedUpdate {
  data: ConversationUpdateData;
  applied: MacroAction[];
  /** SEND_MESSAGE actions — dispatched via I/O by the runner, not part of `data`. */
  messaging: MacroAction[];
  /** ADD_PRIVATE_NOTE actions — persisted as internal conversation notes by the runner. */
  notes: MacroAction[];
  /** SNOOZE actions — runner stamps Conversation.snoozedUntil from the hours value. */
  snooze: MacroAction[];
  /** CREATE_TASK actions: the runner makes a team task; value is the work type id. */
  tasks: MacroAction[];
  skipped: MacroAction[];
}

/**
 * Pure: fold a list of actions onto the current conversation state. Returns the
 * Prisma update payload (`data`), the field-update actions that were applied,
 * the SEND_MESSAGE actions to dispatch (`messaging`), the ADD_PRIVATE_NOTE
 * actions to persist (`notes`), and the SNOOZE actions (`snooze`). Unknown
 * action types fall through to `skipped`.
 */
export function computeConversationUpdate(
  state: ConversationState,
  actions: MacroAction[],
): ComputedUpdate {
  let labels = [...state.labels];
  let labelsTouched = false;
  const data: ConversationUpdateData = {};
  const applied: MacroAction[] = [];
  const messaging: MacroAction[] = [];
  const notes: MacroAction[] = [];
  const snooze: MacroAction[] = [];
  const tasks: MacroAction[] = [];
  const skipped: MacroAction[] = [];

  for (const a of actions) {
    switch (a.type) {
      case "ASSIGN_AGENT":
        if (a.value) {
          data.agentId = a.value;
          applied.push(a);
        } else skipped.push(a);
        break;
      case "ASSIGN_TEAM":
        if (a.value) {
          data.teamId = a.value;
          applied.push(a);
        } else skipped.push(a);
        break;
      case "ADD_LABEL":
        if (a.value) {
          if (!labels.includes(a.value)) {
            labels.push(a.value);
            labelsTouched = true;
          }
          applied.push(a);
        } else skipped.push(a);
        break;
      case "REMOVE_LABEL":
        if (a.value) {
          if (labels.includes(a.value)) {
            labels = labels.filter((l) => l !== a.value);
            labelsTouched = true;
          }
          applied.push(a);
        } else skipped.push(a);
        break;
      case "RESOLVE":
        data.isActive = false;
        applied.push(a);
        break;
      case "REOPEN":
        data.isActive = true;
        applied.push(a);
        break;
      case "SEND_MESSAGE":
        // Dispatched via the shared send pipeline by the runner (I/O).
        if (a.value) messaging.push(a);
        else skipped.push(a);
        break;
      case "ADD_PRIVATE_NOTE":
        // Persisted as an internal conversation note by the runner (I/O).
        if (a.value) notes.push(a);
        else skipped.push(a);
        break;
      case "SNOOZE":
        // Runner stamps snoozedUntil from the hours value (I/O, impure).
        if (a.value) snooze.push(a);
        else skipped.push(a);
        break;
      case "CREATE_TASK":
        if (a.value) tasks.push(a);
        else skipped.push(a);
        break;
      default:
        skipped.push(a);
    }
  }

  if (labelsTouched) data.labels = labels;
  return { data, applied, messaging, notes, snooze, tasks, skipped };
}
