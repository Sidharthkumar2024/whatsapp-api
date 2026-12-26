import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { AutomationEvent, RuleCondition } from "./automationRule.service";
import type { MacroAction } from "./macro.service";
import {
  computeConversationUpdate,
  ruleMatches,
  type AutomationContext,
  type ConversationState,
} from "./automationEngine";
import { createTaskFromRule } from "./agentTask.service";
import { findChatAssignee } from "./conversationAccess";
import { sendConversationReply } from "./conversationSend.service";
import { emitToConversation } from "../lib/realtime";

// =====================================================================
// Automation runner. Loads a tenant's active rules, matches them against a
// conversation event via the pure engine, and applies the resulting actions.
// `testRule` powers the dry-run endpoint; `runAutomationRules` is the entry
// point used by the live inbound event trigger.
// =====================================================================

interface ConversationRow {
  id: string;
  labels: string[];
  agentId: string | null;
  teamId: string | null;
  isActive: boolean;
  contactId: string;
}

const CONVERSATION_SELECT = {
  id: true,
  labels: true,
  agentId: true,
  teamId: true,
  isActive: true,
  contactId: true,
} as const;

type ConversationScope = Pick<Prisma.ConversationWhereInput, "agentId" | "AND">;

async function loadConversation(tenantId: string, conversationId: string, scope: ConversationScope = {}): Promise<ConversationRow> {
  const convo = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId, ...scope },
    select: CONVERSATION_SELECT,
  });
  if (!convo) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Conversation not found.");
  }
  return convo;
}

function buildContext(convo: ConversationRow, overrides?: AutomationContext): AutomationContext {
  return {
    labels: convo.labels,
    agentId: convo.agentId,
    teamId: convo.teamId,
    isActive: convo.isActive,
    status: convo.isActive ? "open" : "resolved",
    contactId: convo.contactId,
    ...(overrides ?? {}),
  };
}

function stateOf(convo: ConversationRow): ConversationState {
  return {
    labels: convo.labels,
    agentId: convo.agentId,
    teamId: convo.teamId,
    isActive: convo.isActive,
  };
}

async function computeEligibleUpdate(tenantId: string, convo: ConversationRow, actions: MacroAction[]) {
  const agentIds = actions.filter((action) => action.type === "ASSIGN_AGENT" && action.value).map((action) => action.value);
  const teamIds = actions.filter((action) => action.type === "ASSIGN_TEAM" && action.value).map((action) => action.value);
  const [agents, teams] = await Promise.all([
    Promise.all([...new Set(agentIds)].map((id) => findChatAssignee(tenantId, id, convo.id))).then((found) => found.flatMap((agent) => agent ?? [])),
    teamIds.length ? prisma.team.findMany({
      where: { id: { in: teamIds }, tenantId },
      select: { id: true },
    }) : [],
  ]);
  const eligibleAgents = new Set(agents.map(({ id }) => id));
  const eligibleTeams = new Set(teams.map(({ id }) => id));
  const skippedAssignments: MacroAction[] = [];
  const eligibleActions = actions.filter((action) => {
    if ((action.type === "ASSIGN_AGENT" && !eligibleAgents.has(action.value)) ||
        (action.type === "ASSIGN_TEAM" && !eligibleTeams.has(action.value))) {
      skippedAssignments.push(action);
      return false;
    }
    return true;
  });
  const computed = computeConversationUpdate(stateOf(convo), eligibleActions);
  const skipped = new Set([...computed.skipped, ...skippedAssignments]);
  return { ...computed, skipped: actions.filter((action) => skipped.has(action)) };
}

/** Hard cap on auto-sends per rule run — stops a misconfigured rule from
 *  spamming a contact or draining the wallet. */
const MAX_AUTO_MESSAGES = 3;

/**
 * Dispatch SEND_MESSAGE actions via the shared send pipeline. Each send is
 * error-swallowed (a missing WABA config or empty wallet must not abort the
 * run) and the total is capped. Returns how many were actually sent.
 *
 * No infinite-loop risk: automation fires on INBOUND events, and these sends
 * persist OUTBOUND messages directly — they never re-enter the inbound webhook.
 */
async function executeMessaging(
  tenantId: string,
  conversationId: string,
  messaging: MacroAction[],
): Promise<number> {
  if (messaging.length > MAX_AUTO_MESSAGES) {
    console.warn(
      `[automation] capping auto-replies to ${MAX_AUTO_MESSAGES} (rule produced ${messaging.length})`,
    );
  }
  let sent = 0;
  for (const action of messaging.slice(0, MAX_AUTO_MESSAGES)) {
    try {
      await sendConversationReply({
        tenantId,
        conversationId,
        body: action.value,
        reason: `Automation reply ${conversationId}`,
      });
      sent += 1;
    } catch (err) {
      console.error("[automation] auto-reply failed", err);
    }
  }
  return sent;
}

/** Hard cap on auto-notes per rule run. */
const MAX_AUTO_NOTES = 5;

/**
 * Persist ADD_PRIVATE_NOTE actions as internal conversation notes
 * (authorId null = system-authored). Capped + error-swallowed. Returns the
 * number of notes created.
 */
async function executeNotes(
  tenantId: string,
  conversationId: string,
  notes: MacroAction[],
): Promise<number> {
  if (notes.length > MAX_AUTO_NOTES) {
    console.warn(
      `[automation] capping auto-notes to ${MAX_AUTO_NOTES} (rule produced ${notes.length})`,
    );
  }
  let added = 0;
  for (const action of notes.slice(0, MAX_AUTO_NOTES)) {
    try {
      await prisma.conversationNote.create({
        data: { tenantId, conversationId, authorId: null, body: action.value },
      });
      added += 1;
    } catch (err) {
      console.error("[automation] auto-note failed", err);
    }
  }
  return added;
}

/**
 * Apply a SNOOZE: parse hours from the last snooze action and stamp
 * Conversation.snoozedUntil. Returns the new timestamp, or null if none/invalid.
 */
async function executeSnooze(
  conversationId: string,
  snooze: MacroAction[],
): Promise<Date | null> {
  if (snooze.length === 0) return null;
  const hours = Number(snooze[snooze.length - 1].value);
  if (!Number.isFinite(hours) || hours <= 0) return null;
  const snoozedUntil = new Date(Date.now() + hours * 60 * 60 * 1000);
  try {
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { snoozedUntil },
    });
    return snoozedUntil;
  } catch (err) {
    console.error("[automation] snooze failed", err);
    return null;
  }
}

/** Make the team tasks a rule asks for. One open task per chat and work type. */
async function executeTasks(tenantId: string, conversationId: string, tasks: MacroAction[]): Promise<number> {
  let made = 0;
  for (const workTypeId of new Set(tasks.map((task) => task.value))) {
    try {
      if (await createTaskFromRule(tenantId, conversationId, workTypeId)) made += 1;
    } catch (err) {
      console.error("[automation] task creation failed", err);
    }
  }
  return made;
}

export interface TestRuleResult {
  matched: boolean;
  conversationUpdated: boolean;
  applied: MacroAction[];
  messaging: MacroAction[];
  messagesSent: number;
  notes: MacroAction[];
  notesAdded: number;
  snooze: MacroAction[];
  snoozedUntil: Date | null;
  tasks: MacroAction[];
  tasksCreated: number;
  skipped: MacroAction[];
}

/** Run a single rule against one conversation. apply=false ⇒ dry-run preview. */
export async function testRule(
  tenantId: string,
  ruleId: string,
  conversationId: string,
  apply: boolean,
  { contextOverrides, conversationScope }: { contextOverrides?: AutomationContext; conversationScope?: ConversationScope } = {},
): Promise<TestRuleResult> {
  const rule = await prisma.automationRule.findFirst({ where: { id: ruleId, tenantId } });
  if (!rule) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Automation rule not found.");
  }
  const convo = await loadConversation(tenantId, conversationId, conversationScope);
  const context = buildContext(convo, contextOverrides);
  const conditions = (Array.isArray(rule.conditions) ? rule.conditions : []) as unknown as RuleCondition[];
  const matched = ruleMatches(conditions, context);
  if (!matched) {
    return {
      matched: false,
      conversationUpdated: false,
      applied: [],
      messaging: [],
      messagesSent: 0,
      notes: [],
      notesAdded: 0,
      snooze: [],
      snoozedUntil: null,
      tasks: [],
      tasksCreated: 0,
      skipped: [],
    };
  }
  const actions = (Array.isArray(rule.actions) ? rule.actions : []) as unknown as MacroAction[];
  const computed = await computeEligibleUpdate(tenantId, convo, actions);
  let updated = false;
  if (apply && Object.keys(computed.data).length > 0) {
    await prisma.conversation.update({ where: { id: convo.id, tenantId, ...conversationScope }, data: computed.data });
    emitToConversation(tenantId, convo.id, "conversation:updated", { conversationId: convo.id, ...computed.data });
    updated = true;
  }
  // Auto-replies + notes only fire on a real apply, never on a dry-run preview.
  const messagesSent = apply
    ? await executeMessaging(tenantId, convo.id, computed.messaging)
    : 0;
  const notesAdded = apply ? await executeNotes(tenantId, convo.id, computed.notes) : 0;
  const snoozedUntil = apply ? await executeSnooze(convo.id, computed.snooze) : null;
  const tasksCreated = apply ? await executeTasks(tenantId, convo.id, computed.tasks) : 0;
  return {
    matched: true,
    conversationUpdated: updated,
    applied: computed.applied,
    messaging: computed.messaging,
    messagesSent,
    notes: computed.notes,
    notesAdded,
    snooze: computed.snooze,
    snoozedUntil,
    tasks: computed.tasks,
    tasksCreated,
    skipped: computed.skipped,
  };
}

export interface RunResult {
  event: AutomationEvent;
  matchedRules: { id: string; name: string }[];
  conversationUpdated: boolean;
  applied: MacroAction[];
  messaging: MacroAction[];
  messagesSent: number;
  notes: MacroAction[];
  notesAdded: number;
  snooze: MacroAction[];
  snoozedUntil: Date | null;
  tasks: MacroAction[];
  tasksCreated: number;
  skipped: MacroAction[];
}

/**
 * Evaluate every active rule for an event against a conversation and apply the
 * combined actions in one update. Safe to call fire-and-forget from an event
 * trigger — it never throws on a no-match and the caller should swallow errors
 * so automation can't break the inbound path.
 */
export async function runAutomationRules(params: {
  tenantId: string;
  eventType: AutomationEvent;
  conversationId: string;
  context?: AutomationContext;
  apply?: boolean;
}): Promise<RunResult> {
  const apply = params.apply ?? true;
  const rules = await prisma.automationRule.findMany({
    where: { tenantId: params.tenantId, eventType: params.eventType, active: true },
    orderBy: { createdAt: "asc" },
  });
  const convo = await loadConversation(params.tenantId, params.conversationId);
  const context = buildContext(convo, params.context);

  const matched = rules.filter((r) =>
    ruleMatches((Array.isArray(r.conditions) ? r.conditions : []) as unknown as RuleCondition[], context),
  );
  const allActions = matched.flatMap(
    (r) => (Array.isArray(r.actions) ? r.actions : []) as unknown as MacroAction[],
  );
  const computed = await computeEligibleUpdate(params.tenantId, convo, allActions);

  let updated = false;
  if (apply && matched.length > 0 && Object.keys(computed.data).length > 0) {
    await prisma.conversation.update({ where: { id: convo.id, tenantId: params.tenantId }, data: computed.data });
    emitToConversation(params.tenantId, convo.id, "conversation:updated", { conversationId: convo.id, ...computed.data });
    updated = true;
  }
  const messagesSent =
    apply && matched.length > 0
      ? await executeMessaging(params.tenantId, convo.id, computed.messaging)
      : 0;
  const notesAdded =
    apply && matched.length > 0
      ? await executeNotes(params.tenantId, convo.id, computed.notes)
      : 0;
  const snoozedUntil =
    apply && matched.length > 0 ? await executeSnooze(convo.id, computed.snooze) : null;
  const tasksCreated = apply && matched.length > 0 ? await executeTasks(params.tenantId, convo.id, computed.tasks) : 0;
  return {
    event: params.eventType,
    matchedRules: matched.map((r) => ({ id: r.id, name: r.name })),
    conversationUpdated: updated,
    applied: computed.applied,
    messaging: computed.messaging,
    messagesSent,
    notes: computed.notes,
    notesAdded,
    snooze: computed.snooze,
    snoozedUntil,
    tasks: computed.tasks,
    tasksCreated,
    skipped: computed.skipped,
  };
}

/**
 * Fire-and-forget trigger for live event sources (e.g. the inbound webhook).
 * Runs each event sequentially so two events on the same conversation never
 * race on the row, and swallows every error — automation must never break the
 * caller's path. Returns the underlying promise only so tests can await it;
 * callers should `void` it.
 */
export function fireAutomation(params: {
  tenantId: string;
  conversationId: string;
  events: AutomationEvent[];
  context?: AutomationContext;
}): Promise<void> {
  return (async () => {
    for (const eventType of params.events) {
      try {
        await runAutomationRules({
          tenantId: params.tenantId,
          conversationId: params.conversationId,
          eventType,
          context: params.context,
          apply: true,
        });
      } catch (err) {
        console.error("[automation] rule run failed", { eventType, err });
      }
    }
  })();
}
