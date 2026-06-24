import { describe, expect, it } from "vitest";
import {
  computeConversationUpdate,
  evaluateCondition,
  ruleMatches,
  type AutomationContext,
} from "./automationEngine";
import type { RuleCondition } from "./automationRule.service";
import type { MacroAction } from "./macro.service";

const c = (field: string, operator: string, value = ""): RuleCondition =>
  ({ field, operator, value }) as RuleCondition;
const a = (type: string, value = ""): MacroAction => ({ type, value }) as MacroAction;

const ctx: AutomationContext = {
  status: "open",
  labels: ["vip", "billing"],
  agentId: null,
  priority: "5",
};

describe("evaluateCondition", () => {
  it("EQUALS is case-insensitive", () => {
    expect(evaluateCondition(c("status", "EQUALS", "OPEN"), ctx)).toBe(true);
    expect(evaluateCondition(c("status", "EQUALS", "closed"), ctx)).toBe(false);
  });
  it("NOT_EQUALS", () => {
    expect(evaluateCondition(c("status", "NOT_EQUALS", "closed"), ctx)).toBe(true);
  });
  it("CONTAINS works on arrays and strings", () => {
    expect(evaluateCondition(c("labels", "CONTAINS", "VIP"), ctx)).toBe(true);
    expect(evaluateCondition(c("labels", "CONTAINS", "nope"), ctx)).toBe(false);
    expect(evaluateCondition(c("status", "CONTAINS", "pe"), ctx)).toBe(true);
  });
  it("NOT_CONTAINS", () => {
    expect(evaluateCondition(c("labels", "NOT_CONTAINS", "spam"), ctx)).toBe(true);
    expect(evaluateCondition(c("labels", "NOT_CONTAINS", "vip"), ctx)).toBe(false);
  });
  it("IS_PRESENT / IS_NOT_PRESENT handle null, empty string, and arrays", () => {
    expect(evaluateCondition(c("labels", "IS_PRESENT"), ctx)).toBe(true);
    expect(evaluateCondition(c("agentId", "IS_PRESENT"), ctx)).toBe(false);
    expect(evaluateCondition(c("agentId", "IS_NOT_PRESENT"), ctx)).toBe(true);
    expect(evaluateCondition(c("missing", "IS_PRESENT"), ctx)).toBe(false);
  });
  it("GREATER_THAN / LESS_THAN are numeric and reject NaN", () => {
    expect(evaluateCondition(c("priority", "GREATER_THAN", "3"), ctx)).toBe(true);
    expect(evaluateCondition(c("priority", "LESS_THAN", "3"), ctx)).toBe(false);
    expect(evaluateCondition(c("status", "GREATER_THAN", "3"), ctx)).toBe(false);
  });
});

describe("ruleMatches", () => {
  it("empty conditions always match", () => {
    expect(ruleMatches([], ctx)).toBe(true);
  });
  it("requires every condition to hold", () => {
    expect(ruleMatches([c("status", "EQUALS", "open"), c("labels", "CONTAINS", "vip")], ctx)).toBe(true);
    expect(ruleMatches([c("status", "EQUALS", "open"), c("labels", "CONTAINS", "spam")], ctx)).toBe(false);
  });
});

describe("computeConversationUpdate", () => {
  const state = { labels: ["vip"], agentId: null, teamId: null, isActive: true };

  it("maps assign/label/resolve actions and only sets labels when touched", () => {
    const r = computeConversationUpdate(state, [
      a("ASSIGN_TEAM", "team_1"),
      a("ADD_LABEL", "urgent"),
      a("ADD_LABEL", "vip"), // already present → no-op
      a("RESOLVE"),
    ]);
    expect(r.data).toEqual({ teamId: "team_1", labels: ["vip", "urgent"], isActive: false });
    expect(r.applied).toHaveLength(4);
    expect(r.skipped).toHaveLength(0);
  });

  it("removes a label and reopens", () => {
    const r = computeConversationUpdate(
      { labels: ["vip", "old"], agentId: null, teamId: null, isActive: false },
      [a("REMOVE_LABEL", "old"), a("REOPEN")],
    );
    expect(r.data).toEqual({ labels: ["vip"], isActive: true });
  });

  it("routes each action type to its bucket; only value-less actions are skipped", () => {
    const r = computeConversationUpdate(state, [
      a("SEND_MESSAGE", "hi"),
      a("ADD_PRIVATE_NOTE", "note"),
      a("SNOOZE", "2"),
      a("ASSIGN_AGENT", ""),
    ]);
    expect(r.data).toEqual({});
    expect(r.applied).toHaveLength(0);
    expect(r.messaging).toEqual([{ type: "SEND_MESSAGE", value: "hi" }]);
    expect(r.notes).toEqual([{ type: "ADD_PRIVATE_NOTE", value: "note" }]);
    expect(r.snooze).toEqual([{ type: "SNOOZE", value: "2" }]);
    // Only the value-less ASSIGN_AGENT is deferred.
    expect(r.skipped).toHaveLength(1);
  });

  it("defers a value-less SEND_MESSAGE instead of dispatching it", () => {
    const r = computeConversationUpdate(state, [a("SEND_MESSAGE", "")]);
    expect(r.messaging).toHaveLength(0);
    expect(r.skipped).toHaveLength(1);
  });
});
