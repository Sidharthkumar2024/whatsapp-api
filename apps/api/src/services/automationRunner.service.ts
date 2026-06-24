import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import type { AutomationEvent, RuleCondition } from "./automationRule.service";
import type { MacroAction } from "./macro.service";
import {
  computeConversationUpdate,
  ruleMatches,
  type AutomationContext,
  type ConversationState,
} from "./automationEngine";

// =====================================================================
// Automation runner. Loads a tenant's active rules, matches them against a
// conversation event via the pure engine, and applies the resulting actions.
// `testRule` powers the dry-run endpoint; `runAutomationRules` is the entry
// point a live event trigger (slice 3) will call.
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

async function loadConversation(tenantId: string, conversationId: string): Promise<ConversationRow> {
  const convo = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId },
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

export interface TestRuleResult {
  matched: boolean;
  conversationUpdated: boolean;
  applied: MacroAction[];
  skipped: MacroAction[];
}

/** Run a single rule against one conversation. apply=false ⇒ dry-run preview. */
export async function testRule(
  tenantId: string,
  ruleId: string,
  conversationId: string,
  apply: boolean,
  contextOverrides?: AutomationContext,
): Promise<TestRuleResult> {
  const rule = await prisma.automationRule.findFirst({ where: { id: ruleId, tenantId } });
  if (!rule) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Automation rule not found.");
  }
  const convo = await loadConversation(tenantId, conversationId);
  const context = buildContext(convo, contextOverrides);
  const conditions = (Array.isArray(rule.conditions) ? rule.conditions : []) as unknown as RuleCondition[];
  const matched = ruleMatches(conditions, context);
  if (!matched) {
    return { matched: false, conversationUpdated: false, applied: [], skipped: [] };
  }
  const actions = (Array.isArray(rule.actions) ? rule.actions : []) as unknown as MacroAction[];
  const computed = computeConversationUpdate(stateOf(convo), actions);
  let updated = false;
  if (apply && Object.keys(computed.data).length > 0) {
    await prisma.conversation.update({ where: { id: convo.id }, data: computed.data });
    updated = true;
  }
  return {
    matched: true,
    conversationUpdated: updated,
    applied: computed.applied,
    skipped: computed.skipped,
  };
}

export interface RunResult {
  event: AutomationEvent;
  matchedRules: { id: string; name: string }[];
  conversationUpdated: boolean;
  applied: MacroAction[];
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
  const computed = computeConversationUpdate(stateOf(convo), allActions);

  let updated = false;
  if (apply && matched.length > 0 && Object.keys(computed.data).length > 0) {
    await prisma.conversation.update({ where: { id: convo.id }, data: computed.data });
    updated = true;
  }
  return {
    event: params.eventType,
    matchedRules: matched.map((r) => ({ id: r.id, name: r.name })),
    conversationUpdated: updated,
    applied: computed.applied,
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
