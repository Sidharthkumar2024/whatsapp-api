import { Worker } from "bullmq";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { nodeRegistry } from "./nodes";
import { REPLY_STEP_TYPES } from "./askValidation";
import { eligibleScheduledConversation, isInitialScheduledRun, isSchedulableFlow } from "./flowSchedule.service";
import { ensureFlowRuntimeVersion, findFlowVersion } from "./flowVersions.service";
import { CHATBOT_PAUSED_REASON, isConversationChatbotPaused } from "../chatbotPause.service";
import { loadConditionFields, matchesConditionGroups, matchesTriggerKeyword, storedTriggerOptions } from "./conditionGroups";
import {
  FlowDefinition,
  FlowExecutionContext,
  FlowNode,
  FlowRuntimeError,
} from "./types";
import {
  getFlowQueue,
  getQueueConnection,
  QueueNames,
  trackWorker,
  type FlowJobData,
} from "../../lib/queue";

export const MAX_NODES_PER_RUN = 50; // guard against runaway loops
export const MAX_CHATBOT_JUMPS = 5;

/** Per-chatbot loop limits (ADR-085). */
export interface RunLimits {
  maxSteps: number;
  /** Times one step may run with no customer reply in between; null = no limit. */
  maxStepVisits: number | null;
  maxJumps: number;
}

/** Defaults given to new chatbots. */
export const DEFAULT_RUN_LIMITS = { maxSteps: 50, maxStepVisits: 3, maxJumps: 5 } as const;

/** Pure: read stored limits; missing (older chatbots) keeps the older behaviour. */
export function readRunLimits(raw: unknown): RunLimits {
  const r = (raw ?? {}) as Record<string, unknown>;
  const int = (v: unknown, min: number, max: number, fallback: number | null) =>
    typeof v === "number" && Number.isInteger(v) ? Math.min(Math.max(v, min), max) : fallback;
  return {
    maxSteps: int(r.maxSteps, 1, MAX_NODES_PER_RUN, MAX_NODES_PER_RUN)!,
    maxStepVisits: int(r.maxStepVisits, 1, 20, null),
    maxJumps: int(r.maxJumps, 0, MAX_CHATBOT_JUMPS, MAX_CHATBOT_JUMPS)!,
  };
}

type TrailLike = { nodeId?: string; type?: string; result?: Record<string, unknown> };

/** Pure: is this trail entry a customer's reply to a waiting step? */
export function isReplyRecord(step: TrailLike, isReplyWait: (type: string | undefined) => boolean): boolean {
  if (step?.type === "BUTTONS") return Boolean(step.result?.reply || step.result?.outcome);
  return isReplyWait(step?.type) && Boolean(step.result?.outcome);
}

/** Pure: how many times this step ran since the customer last replied. */
export function visitsSinceLastReply(trail: TrailLike[], nodeId: string, isReplyWait: (type: string | undefined) => boolean): number {
  let visits = 0;
  for (let i = trail.length - 1; i >= 0; i -= 1) {
    const step = trail[i];
    if (isReplyRecord(step, isReplyWait)) break;
    if (step?.nodeId === nodeId) visits += 1;
  }
  return visits;
}

export function parseDefinition(flow: {
  nodes: string;
  edges: string | null;
}): FlowDefinition {
  try {
    const nodes = JSON.parse(flow.nodes) as FlowNode[];
    const edges = flow.edges ? JSON.parse(flow.edges) : [];
    return { nodes, edges };
  } catch {
    throw new FlowRuntimeError("Flow JSON is malformed");
  }
}

export function findEntryNode(def: FlowDefinition): FlowNode {
  const entry =
    def.nodes.find((n) => n.isEntry) ??
    def.nodes.find((n) => n.type === "START") ??
    def.nodes[0];
  if (!entry) throw new FlowRuntimeError("Flow has no entry node");
  return entry;
}

interface TrailEntry {
  nodeId: string;
  type: string;
  at: string;
  result?: Record<string, unknown>;
  error?: string;
}

/**
 * Drive a single flow run forward. If the run hits a DELAY node, it suspends
 * itself and returns; the flow worker (or a manual resume) will pick it back
 * up when `resumeAt` arrives.
 */
export async function executeFlowRun(runId: string, resumeDue = false): Promise<void> {
  const run = await prisma.flowRun.findUnique({ where: { id: runId } });
  if (!run) return;
  if (run.status === "COMPLETED" || run.status === "FAILED" || run.status === "ABORTED") {
    return;
  }
  const scope = { id: run.id, tenantId: run.tenantId, status: run.status };
  // The Inbox can cancel a run while a node is awaiting a dependency. Never
  // let its old executor overwrite that terminal state or hand off afterward.
  const persist = (data: Prisma.FlowRunUncheckedUpdateManyInput) => prisma.flowRun.updateMany({ where: scope, data });
  const stopIfPaused = async () => {
    if (!(await isConversationChatbotPaused(run))) return false;
    await persist({ status: "ABORTED", resumeAt: null, completedAt: new Date(), error: CHATBOT_PAUSED_REASON });
    return true;
  };
  if (await stopIfPaused()) return;

  const flow = await prisma.chatbotFlow.findUnique({ where: { id: run.flowId, tenantId: run.tenantId } });
  if (isInitialScheduledRun(run)) {
    // A future run only starts through the worker's atomic due claim.
    if (!resumeDue || run.status !== "RUNNING" || !run.resumeAt || run.resumeAt > new Date()) return;
    const stillEligible = isSchedulableFlow(flow) &&
      run.conversationId && run.contactId && await eligibleScheduledConversation(run.tenantId, run.conversationId, run.contactId);
    if (!stillEligible) {
      await persist({
        status: "ABORTED", resumeAt: null, completedAt: new Date(),
        error: "The flow or WhatsApp conversation is no longer eligible.",
      });
      return;
    }
  }
  if (!flow) {
    await persist({ status: "FAILED", error: "flow not found", completedAt: new Date() });
    return;
  }

  // Due jobs choose the current version on their first execution. Every later
  // reply or delay must resume the same graph, even after publication changes.
  const runtime = flow.runtimeVersion === null && run.flowVersion == null
    ? await ensureFlowRuntimeVersion(run.tenantId, run.flowId)
    : flow;
  const version = run.flowVersion ?? runtime.runtimeVersion;
  const content = version != null && runtime.runtimeVersion !== version
    ? await findFlowVersion(run.tenantId, run.flowId, version)
    : runtime;
  if (!content) {
    await persist({ status: "FAILED", error: "flow version not found", completedAt: new Date() });
    return;
  }
  if (run.flowVersion == null && version != null) {
    const pin = await prisma.flowRun.updateMany({ where: { ...scope, flowVersion: null }, data: { flowVersion: version } });
    if (!pin.count) return;
  }

  const def = parseDefinition(content);
  const nodeById = new Map(def.nodes.map((n) => [n.id, n]));

  let vars = (() => {
    try {
      return JSON.parse(run.context) as Record<string, unknown>;
    } catch {
      return {};
    }
  })();
  const trail: TrailEntry[] = (() => {
    try {
      return JSON.parse(run.trail) as TrailEntry[];
    } catch {
      return [];
    }
  })();

  const previousStep = trail.at(-1);
  // A delay at the end of a path has no next node. Its due run is complete,
  // while a newly started run without a current node still uses the entry.
  if (resumeDue && run.resumeAt && run.currentNodeId == null && previousStep?.type === "DELAY") {
    await persist({ status: "COMPLETED", resumeAt: null, completedAt: new Date() });
    return;
  }
  let currentNodeId: string | null = run.currentNodeId ?? findEntryNode(def).id;
  if (resumeDue && run.resumeAt && previousStep?.type === "BUTTONS" &&
      previousStep.nodeId === currentNodeId && previousStep.result?.waiting === true) {
    trail.push({ nodeId: currentNodeId, type: "BUTTONS", at: new Date().toISOString(), result: { outcome: "no_reply" } });
    await persist({
      status: "COMPLETED", currentNodeId: null, resumeAt: null,
      context: JSON.stringify({ ...vars, waitingForReply: false, waitOutcome: "no_reply" }),
      trail: JSON.stringify(trail), completedAt: new Date(),
    });
    return;
  }
  const isReplyWait = (type: string | undefined) => type === "WAIT_FOR_REPLY" || (type !== undefined && REPLY_STEP_TYPES.has(type));
  if (resumeDue && run.resumeAt && isReplyWait(previousStep?.type) &&
      previousStep?.nodeId === currentNodeId && previousStep.result?.waiting === true) {
    const waitNode = nodeById.get(currentNodeId);
    // An ASK step that is still waiting at its deadline never got a valid answer.
    const askTimedOut = waitNode !== undefined && REPLY_STEP_TYPES.has(waitNode.type);
    const timeoutTarget = waitNode?.config?.timeoutNodeId;
    const eligible = flow.isActive !== false && (!run.contactId || await prisma.contact.findFirst({
      where: { id: run.contactId, tenantId: run.tenantId, optedOut: false },
      select: { id: true },
    }));
    const recentInbound = eligible && !askTimedOut && run.conversationId && run.contactId
      ? await prisma.message.findFirst({
          where: {
            conversationId: run.conversationId,
            conversation: { tenantId: run.tenantId, contactId: run.contactId },
            direction: "INBOUND",
            createdAt: { gt: new Date(previousStep.at), lte: run.resumeAt },
          },
          select: { content: true },
          orderBy: { createdAt: "asc" },
        })
      : null;
    currentNodeId = !eligible ? null : recentInbound ? waitNode?.next ?? null :
      (typeof timeoutTarget === "string" && timeoutTarget ? timeoutTarget : waitNode?.branches?.timeout ?? null);
    vars = {
      ...vars,
      waitingForReply: false,
      waitOutcome: !eligible ? "cancelled" : recentInbound ? "reply" : "no_reply",
      ...(recentInbound && { lastReplyText: recentInbound.content, triggerText: recentInbound.content }),
    };
    trail.push({ nodeId: previousStep.nodeId, type: previousStep.type, at: new Date().toISOString(), result: { outcome: vars.waitOutcome } });
    if (!currentNodeId) {
      await persist({
        status: "COMPLETED", currentNodeId: null, resumeAt: null,
        context: JSON.stringify(vars), trail: JSON.stringify(trail), completedAt: new Date(),
      });
      return;
    }
  }
  // The trail survives pauses and older runs already use these reply records.
  // Only node executions spend the budget, not the outcome of a wait.
  let steps = trail.filter((step) => !isReplyRecord(step, isReplyWait)).length;
  const limits = readRunLimits(flow.runLimits);
  while (currentNodeId && steps < limits.maxSteps) {
    if (run.conversationId || run.contactId) {
      if (await stopIfPaused()) return;
      const current = await prisma.flowRun.findUnique({
        where: { id: run.id, tenantId: run.tenantId }, select: { status: true },
      });
      if (current?.status !== scope.status) return;
    }
    steps += 1;
    const node = nodeById.get(currentNodeId);
    if (!node) {
      trail.push({
        nodeId: currentNodeId,
        type: "?",
        at: new Date().toISOString(),
        error: "node id not found",
      });
      await persist({
        status: "FAILED",
        error: `Missing node ${currentNodeId}`,
        trail: JSON.stringify(trail),
        context: JSON.stringify(vars),
        completedAt: new Date(),
      });
      return;
    }

    // Loop limit (ADR-085): the same step running again and again with no
    // customer reply in between is a loop. Reply-wait steps are exempt —
    // they can't loop without the customer.
    if (limits.maxStepVisits !== null && !isReplyWait(node.type) && node.type !== "BUTTONS" &&
        visitsSinceLastReply(trail, node.id, isReplyWait) >= limits.maxStepVisits) {
      const error = `Step ran ${limits.maxStepVisits} times without a customer reply (possible loop)`;
      trail.push({ nodeId: node.id, type: node.type, at: new Date().toISOString(), error });
      await persist({ status: "FAILED", error, trail: JSON.stringify(trail), context: JSON.stringify(vars), completedAt: new Date() });
      return;
    }

    const handler = nodeRegistry[node.type];
    if (!handler) {
      trail.push({
        nodeId: node.id,
        type: node.type,
        at: new Date().toISOString(),
        error: "no handler registered",
      });
      await persist({
        status: "FAILED",
        error: `No handler for node type ${node.type}`,
        trail: JSON.stringify(trail),
        context: JSON.stringify(vars),
        completedAt: new Date(),
      });
      return;
    }

    const ctx: FlowExecutionContext = {
      tenantId: run.tenantId,
      flowId: flow.id,
      runId: run.id,
      contactId: run.contactId,
      conversationId: run.conversationId,
      vars,
      triggerText: vars.triggerText as string | undefined,
    };

    try {
      const result = await handler.run(node, ctx);
      if (result.vars) vars = { ...vars, ...result.vars };

      trail.push({
        nodeId: node.id,
        type: node.type,
        at: new Date().toISOString(),
        result: result.trail,
      });

      if (result.waitForReply) {
        await persist({
          status: "WAITING",
          ...(result.replyConversationId && !run.conversationId ? { conversationId: result.replyConversationId } : {}),
          currentNodeId: node.id,
          resumeAt: result.waitUntil ?? null,
          context: JSON.stringify({ ...vars, waitingForReply: true }),
          trail: JSON.stringify(trail),
        });
        return;
      }
      if (result.waitUntil) {
        await persist({
          status: "WAITING",
          currentNodeId: result.nextNodeId,
          resumeAt: result.waitUntil,
          context: JSON.stringify(vars),
          trail: JSON.stringify(trail),
        });
        return;
      }
      if (result.status === "FAILED" || result.status === "ABORTED") {
        await persist({
          status: result.status,
          ...(typeof result.trail?.error === "string" ? { error: result.trail.error } : {}),
          context: JSON.stringify(vars),
          trail: JSON.stringify(trail),
          completedAt: new Date(),
        });
        return;
      }
      if (result.linkToFlowId) {
        // LINK_BOT: complete this run, then hand off to the target flow for the
        // same contact. A depth guard in `vars.__linkDepth` prevents bot A↔B
        // handoff cycles from recursing forever.
        const finished = await persist({
          status: "COMPLETED",
          currentNodeId: null,
          context: JSON.stringify(vars),
          trail: JSON.stringify(trail),
          completedAt: new Date(),
        });
        if (finished.count === 0) return;
        const linkDepth =
          typeof vars.__linkDepth === "number" ? (vars.__linkDepth as number) : 0;
        if (linkDepth < limits.maxJumps) {
          try {
            await startFlowRun({
              tenantId: run.tenantId,
              flowId: result.linkToFlowId,
              contactId: run.contactId,
              conversationId: run.conversationId,
              initialVars: { ...vars, __linkDepth: linkDepth + 1 },
            });
          } catch {
            // Target flow missing/inactive — this run already completed, so the
            // handoff is best-effort; swallow rather than fail the finished run.
          }
        }
        return;
      }
      if (result.status === "COMPLETED" || result.nextNodeId === null) {
        await persist({
          status: "COMPLETED",
          currentNodeId: null,
          context: JSON.stringify(vars),
          trail: JSON.stringify(trail),
          completedAt: new Date(),
        });
        return;
      }
      currentNodeId = result.nextNodeId;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "unknown error";
      trail.push({
        nodeId: node.id,
        type: node.type,
        at: new Date().toISOString(),
        error: msg,
      });
      await persist({
        status: "FAILED",
        error: msg,
        context: JSON.stringify(vars),
        trail: JSON.stringify(trail),
        completedAt: new Date(),
      });
      return;
    }
  }

  if (steps >= limits.maxSteps) {
    await persist({
      status: "FAILED",
      resumeAt: null,
      error: `Exceeded ${limits.maxSteps}-node guard (possible loop)`,
      trail: JSON.stringify(trail),
      context: JSON.stringify(vars),
      completedAt: new Date(),
    });
  }
}

/**
 * Start a fresh run for a flow against a contact/conversation. Returns the
 * run id; the engine executes immediately (until DELAY or end).
 */
export async function startFlowRun(args: {
  tenantId: string;
  flowId: string;
  contactId?: string | null;
  conversationId?: string | null;
  initialVars?: Record<string, unknown>;
  triggerText?: string;
}): Promise<string> {
  const flow = await prisma.chatbotFlow.findFirst({
    where: { id: args.flowId, tenantId: args.tenantId },
  });
  if (!flow) {
    throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Flow not found.");
  }
  if (await isConversationChatbotPaused(args)) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, CHATBOT_PAUSED_REASON);
  }

  const vars = {
    ...(args.initialVars ?? {}),
    ...(args.triggerText ? { triggerText: args.triggerText } : {}),
  };

  const runtime = flow.runtimeVersion === null ? await ensureFlowRuntimeVersion(args.tenantId, args.flowId) : flow;

  const run = await prisma.flowRun.create({
    data: {
      tenantId: args.tenantId,
      flowId: flow.id,
      ...(runtime.runtimeVersion != null ? { flowVersion: runtime.runtimeVersion } : {}),
      contactId: args.contactId ?? null,
      conversationId: args.conversationId ?? null,
      status: "RUNNING",
      context: JSON.stringify(vars),
      trail: "[]",
    },
  });

  // Fire-and-forget; the caller doesn't need to await full execution.
  void executeFlowRun(run.id);
  return run.id;
}

/**
 * Find any flow that matches the inbound text via keyword triggers.
 * Returns the first matching active flow.
 */
export async function findFlowForInbound(
  tenantId: string,
  inboundText: string,
  contactId?: string,
  conversationId?: string,
  inboundAt?: Date,
  inboundLabel?: string,
): Promise<string | null> {
  const flows = await prisma.chatbotFlow.findMany({
    where: { tenantId, isActive: true, trigger: "keyword" },
    select: { id: true, triggerKeywords: true, nodes: true },
  });
  const candidates = flows.flatMap((flow) => {
    const options = storedTriggerOptions(flow.nodes);
    const keywordText = options?.keywordMatch ? inboundLabel || inboundText : inboundText;
    return flow.triggerKeywords.some((keyword) => matchesTriggerKeyword(keywordText, keyword, options?.keywordMatch))
      ? [{ id: flow.id, conditions: options?.conditions }] : [];
  });
  const conditions = candidates.flatMap((candidate) => candidate.conditions?.groups.length ? [candidate.conditions] : []);
  const fields = conditions.length ? await loadConditionFields({ tenantId, contactId, conversationId, message: inboundLabel || inboundText, at: inboundAt, conditions }) : {};
  return candidates.find((candidate) => !candidate.conditions || matchesConditionGroups(candidate.conditions, fields))?.id ?? null;
}

// ----------------------------------------------------------------------------
// BullMQ worker — replaces setInterval polling for resuming WAITING runs.
//
// DELAY semantics are preserved: when a flow node sets resumeAt, it stays in
// status=WAITING in Postgres. The scan job (every SCAN_INTERVAL_MS) finds
// runs whose resumeAt has passed, atomically transitions to RUNNING, then
// re-enters executeFlowRun. The flip-to-RUNNING is the lock — two concurrent
// scanners can't both pick up the same run because `update where status =
// WAITING` is racy-safe in Postgres.
// ----------------------------------------------------------------------------

const SCAN_INTERVAL_MS = 30_000;
const SCAN_JOB_NAME = "scan";

let flowWorker: Worker<FlowJobData> | null = null;

async function tickResumeDue(): Promise<void> {
  const due = await prisma.flowRun.findMany({
    where: {
      status: "WAITING",
      resumeAt: { lte: new Date() },
    },
    select: { id: true, tenantId: true, resumeAt: true, currentNodeId: true, trail: true },
    orderBy: [{ resumeAt: "asc" }, { id: "asc" }],
    take: 25,
  });
  for (const r of due) {
    // Atomic claim: only flip RUNNING if still WAITING.
    const claim = await prisma.flowRun.updateMany({
      where: { id: r.id, tenantId: r.tenantId, status: "WAITING", resumeAt: r.resumeAt },
      data: { status: "RUNNING", ...(isInitialScheduledRun(r) && { startedAt: new Date() }) },
    });
    if (claim.count === 0) continue; // another worker beat us
    try {
      await executeFlowRun(r.id, true);
    } catch (error) {
      console.error(`[flow-worker] run ${r.id} failed:`, error instanceof Error ? error.message : "Unknown error");
      await prisma.flowRun.updateMany({
        where: { id: r.id, tenantId: r.tenantId, status: "RUNNING" },
        data: { status: "FAILED", resumeAt: null, completedAt: new Date(), error: "The flow stopped before it finished." },
      });
    }
  }
}

export async function startFlowWorker(): Promise<void> {
  if (flowWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn("[flow-worker] database unavailable; worker not started.");
    return;
  }

  const q = getFlowQueue();
  try {
    await q.removeJobScheduler(SCAN_JOB_NAME).catch(() => undefined);
    await q.upsertJobScheduler(
      SCAN_JOB_NAME,
      { every: SCAN_INTERVAL_MS },
      { name: SCAN_JOB_NAME, data: { kind: "scan" } },
    );
  } catch (err) {
    console.warn(
      "[flow-worker] could not register scan scheduler (Redis unavailable?)",
      (err as Error).message,
    );
    return;
  }

  flowWorker = new Worker<FlowJobData>(
    QueueNames.FLOW_DISPATCH,
    async () => {
      await tickResumeDue();
    },
    {
      connection: getQueueConnection(),
      concurrency: 1,
    },
  );

  flowWorker.on("failed", (job, err) => {
    console.error(`[flow-worker] job ${job?.id} failed:`, err?.message);
  });
  flowWorker.on("error", (err) => {
    console.error("[flow-worker] worker error:", err.message);
  });

  trackWorker(flowWorker);
}

export function stopFlowWorker(): void {
  if (flowWorker) {
    void flowWorker.close();
    flowWorker = null;
  }
}
