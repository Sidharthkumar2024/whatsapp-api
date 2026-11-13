import { prisma } from "@nexaflow/db";
import { MAX_RETRIES, readAnswerRules, validateAnswer } from "./askValidation";
import { interpolate } from "./interpolate";
import type { FlowNode } from "./types";

export interface InboundLocation {
  latitude: number;
  longitude: number;
  name?: string;
  address?: string;
}

export interface WaitingAskRun {
  id: string;
  flowId: string;
  currentNodeId: string | null;
  resumeAt: Date | null;
  context: string;
  trail: string;
}

export type AskDecision =
  | { kind: "answered"; nextNodeId: string | null; vars: Record<string, unknown> }
  | { kind: "retry"; attempts: number; reason: string; vars: Record<string, unknown> }
  | { kind: "gave_up"; nextNodeId: string | null; vars: Record<string, unknown> };

/**
 * Decide what an ASK step does with one inbound reply. Pure apart from its
 * inputs, so tests can cover every branch.
 */
export function decideAskReply(
  node: FlowNode,
  vars: Record<string, unknown>,
  reply: { text: string; location?: InboundLocation },
): AskDecision {
  const saveAs = String(node.config?.saveAs ?? "").trim();
  let result: { ok: true; value: unknown } | { ok: false; reason: string };
  if (node.type === "ASK_LOCATION") {
    result = reply.location
      ? { ok: true, value: reply.location }
      : { ok: false, reason: "not_a_location" };
  } else {
    result = validateAnswer(reply.text, readAnswerRules(node.config ?? {}));
  }

  if (result.ok) {
    const value = result.value;
    const extra = node.type === "ASK_LOCATION" && value && typeof value === "object"
      ? {
          [`${saveAs}_latitude`]: (value as InboundLocation).latitude,
          [`${saveAs}_longitude`]: (value as InboundLocation).longitude,
          [`${saveAs}_address`]: (value as InboundLocation).address ?? (value as InboundLocation).name ?? "",
        }
      : {};
    return {
      kind: "answered",
      nextNodeId: node.branches?.answered ?? node.next ?? null,
      vars: { [saveAs]: value, ...extra, askOutcome: "answered", lastReplyText: reply.text, waitingForReply: false },
    };
  }

  const retries = Math.min(MAX_RETRIES, Math.max(0, Number(node.config?.retries ?? 2) || 0));
  const attempts = (typeof vars.askAttempts === "number" ? vars.askAttempts : 0) + 1;
  if (attempts <= retries) {
    return { kind: "retry", attempts, reason: result.reason, vars: { askAttempts: attempts, lastReplyText: reply.text } };
  }
  return {
    kind: "gave_up",
    nextNodeId: node.branches?.gave_up ?? null,
    vars: { askOutcome: "gave_up", askAttempts: attempts, lastReplyText: reply.text, waitingForReply: false },
  };
}

export function askRetryText(node: FlowNode, vars: Record<string, unknown>): string {
  const custom = interpolate(String(node.config?.retryMessage ?? ""), vars).trim();
  if (custom) return custom;
  return node.type === "ASK_LOCATION"
    ? "Please tap the button to share your location."
    : "Sorry, I didn't get that. Please try again.";
}

/**
 * Apply an inbound reply to a run parked on an ASK step. Returns true when the
 * run was updated (the caller then stops looking for other waiting runs).
 */
export async function resumeAskRun(args: {
  tenantId: string;
  contactId: string;
  conversationId: string;
  run: WaitingAskRun;
  node: FlowNode;
  text: string;
  location?: InboundLocation;
  receivedAt: Date;
  execute: (runId: string) => Promise<void>;
}): Promise<boolean> {
  const { run, node } = args;
  let vars: Record<string, unknown>;
  try {
    vars = JSON.parse(run.context) as Record<string, unknown>;
  } catch {
    vars = {};
  }
  const trail = JSON.parse(run.trail) as unknown[];
  const decision = decideAskReply(node, vars, { text: args.text, location: args.location });
  const nextVars: Record<string, unknown> = { ...vars, ...decision.vars, triggerText: args.text };
  const at = args.receivedAt.toISOString();
  const where = {
    id: run.id, tenantId: args.tenantId, status: "WAITING" as const,
    currentNodeId: run.currentNodeId, resumeAt: run.resumeAt, trail: run.trail,
  };

  if (decision.kind === "retry") {
    trail.push({ nodeId: node.id, type: node.type, at, result: { waiting: true, retry: decision.attempts, reason: decision.reason } });
    const claim = await prisma.flowRun.updateMany({
      where,
      data: { context: JSON.stringify(nextVars), trail: JSON.stringify(trail) },
    });
    if (!claim.count) return false;
    // Lazy: the node registry pulls in every provider adapter.
    const { nodeRegistry } = await import("./nodes");
    await nodeRegistry.MESSAGE.run(
      { id: `${node.id}:retry`, type: "MESSAGE", config: { text: askRetryText(node, nextVars) } },
      {
        tenantId: args.tenantId, flowId: run.flowId, runId: run.id,
        contactId: args.contactId, conversationId: args.conversationId, vars: nextVars,
      },
    ).catch((err) => console.error("[flow-ask:retry-send]", err));
    return true;
  }

  if (decision.kind === "answered") {
    const field = String(node.config?.saveToContactField ?? "").trim();
    const value = nextVars[String(node.config?.saveAs ?? "")];
    if (field && typeof value === "string") {
      const { saveContactField } = await import("./actionNodes");
      await saveContactField(args.tenantId, args.contactId, field, value).catch((err) => console.error("[flow-ask:save-field]", err));
    }
  }

  trail.push({ nodeId: node.id, type: node.type, at, result: { outcome: decision.kind } });
  const nextNodeId = decision.nextNodeId;
  const claim = await prisma.flowRun.updateMany({
    where,
    data: {
      status: nextNodeId ? "RUNNING" : "COMPLETED",
      currentNodeId: nextNodeId,
      resumeAt: null,
      context: JSON.stringify(nextVars),
      trail: JSON.stringify(trail),
      ...(nextNodeId ? {} : { completedAt: args.receivedAt }),
    },
  });
  if (!claim.count) return false;
  if (nextNodeId) void args.execute(run.id).catch((err) => console.error("[flow-ask:execute]", err));
  return true;
}
