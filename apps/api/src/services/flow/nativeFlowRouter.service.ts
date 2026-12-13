import { prisma, type NativeAiReplyJob, type Prisma, type FlowRun } from "@nexaflow/db";
import { z } from "zod";
import { channelReceivingAccount } from "../../lib/channelMessageIdentity";
import { getNativeAccountFingerprint, isNativeAiChannel } from "../aiAgentChannelBinding.service";
import { isConversationChatbotPaused } from "../chatbotPause.service";
import { handChatToTeam } from "../aiLimits.service";
import { consumeNativeCommentContinuation } from "../commentContinuation.service";
import { getBusinessHours, isWithinBusinessHours } from "../businessHours.service";
import { nativeFlowAccess } from "./nativeFlowBinding.service";
import { assertNativeGraph } from "./nativeFlowCapabilities";
import { decideAskReply, askRetryText } from "./askResume";
import { isPromptButtonId, readWaitingButtonPrompt, routeButtonReply } from "./buttonReply";
import { loadConditionFields, matchesConditionGroups, matchesTriggerKeyword, storedTriggerOptions } from "./conditionGroups";
import { executeFlowRun } from "./engine";
import { saveContactField } from "./actionNodes";
import type { FlowNode } from "./types";

const bindingSnapshots = z.array(z.object({ id: z.string(), flowId: z.string(), updatedAt: z.string().datetime(), priority: z.number() }));
type RouterInput = NonNullable<Awaited<ReturnType<typeof loadNativeInput>>>;
type RouteResult = { kind: "FLOW"; runId: string; continuationId?: string; saveAnswer?: { field: string; value: string } } | { kind: "AI"; continuationId?: string }
  | { kind: "DEFER"; reason: string } | { kind: "SKIP"; reason: string } | { kind: "BLOCK"; reason: string };

async function loadNativeInput(job: NativeAiReplyJob) {
  if (!isNativeAiChannel(job.channel) || Date.now() - job.inboundAt.getTime() >= 86_400_000 || job.inboundAt.getTime() > Date.now() + 60_000) return null;
  if (await getNativeAccountFingerprint(job.tenantId, job.channel, job.accountId) !== job.accountFingerprint) return null;
  const message = await prisma.message.findFirst({ where: { id: job.inboundMessageId, direction: "INBOUND", conversation: { tenantId: job.tenantId, channel: job.channel,
    isActive: true, contact: { tenantId: job.tenantId, optedOut: false } } }, include: { conversation: { include: { contact: true } } } });
  if (!message || message.mediaUrl || message.mediaType || !message.content.trim()) return null;
  const chat = message.conversation;
  const key = job.channel === "WEBCHAT" ? `webchat:${chat.channelUserId}` : `${job.channel.toLowerCase()}:${job.accountId}:${chat.channelUserId}`;
  if (!chat.channelUserId || chat.contact.channel !== job.channel || chat.contact.phoneNumber !== key || job.channel !== "WEBCHAT" && channelReceivingAccount(message.metaMessageId, job.channel) !== job.accountId) return null;
  if (await isConversationChatbotPaused({ tenantId: job.tenantId, conversationId: chat.id, channel: job.channel })) return null;
  const [latest, human] = await Promise.all([
    prisma.message.findFirst({ where: { conversationId: chat.id, conversation: { tenantId: job.tenantId }, direction: "INBOUND" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true } }),
    prisma.message.findFirst({ where: { conversationId: chat.id, conversation: { tenantId: job.tenantId }, direction: "OUTBOUND", createdAt: { gte: message.createdAt },
      OR: [{ inboxHumanReply: true }, { inboxHumanReply: null, aiGenerated: false }] }, select: { id: true } }),
  ]);
  return latest?.id === message.id && !human ? { message, chat, channel: job.channel } : null;
}

async function resumeNativeRun(tx: Prisma.TransactionClient, job: NativeAiReplyJob, input: RouterInput, run: FlowRun): Promise<RouteResult | null> {
  const bound = run.nativeBindingId && run.nativeBindingUpdatedAt && await tx.nativeFlowBinding.findFirst({ where: { id: run.nativeBindingId, tenantId: job.tenantId, flowId: run.flowId, channel: input.channel,
    accountId: job.accountId, enabled: true, updatedAt: run.nativeBindingUpdatedAt!, flow: { tenantId: job.tenantId, isActive: true, isPublished: true } }, select: { id: true } });
  const human = await tx.message.findFirst({ where: { conversationId: input.chat.id, conversation: { tenantId: job.tenantId }, direction: "OUTBOUND", createdAt: { gte: run.startedAt },
    OR: [{ inboxHumanReply: true }, { inboxHumanReply: null, aiGenerated: false }] }, select: { id: true } });
  if (!bound || run.receivingAccountId !== job.accountId || run.nativeAccountFingerprint !== job.accountFingerprint || run.contactId !== input.chat.contactId || human) {
    await tx.flowRun.updateMany({ where: { id: run.id, tenantId: job.tenantId, status: run.status }, data: { status: "ABORTED", nativeExecutionToken: null, resumeAt: null, completedAt: new Date(), error: "Native account, binding or human ownership changed." } });
    return { kind: "BLOCK", reason: "native_run_binding_or_owner_changed" };
  }
  if (run.status === "RUNNING") return { kind: "DEFER", reason: "native_turn_in_progress" };
  const flow = run.flowVersion == null ? null : await tx.chatbotFlowVersion.findUnique({ where: { tenantId_flowId_version: { tenantId: job.tenantId, flowId: run.flowId, version: run.flowVersion } } });
  const nodes = flow ? JSON.parse(flow.nodes) as FlowNode[] : [];
  const node = nodes.find(node => node.id === run.currentNodeId);
  const trail = JSON.parse(run.trail) as Array<{ nodeId: string; type: string; at: string; result?: Record<string, unknown> }>;
  const previous = trail.at(-1);
  if (previous?.type === "DELAY") {
    await tx.flowRun.updateMany({ where: { id: run.id, tenantId: job.tenantId, status: "WAITING", nativeExecutionToken: null },
      data: { status: "ABORTED", resumeAt: null, completedAt: new Date(), error: "A newer inbound replaced the delayed native turn." } });
    return null;
  }
  if (!node || previous?.nodeId !== node.id || previous.result?.waiting !== true) return { kind: "BLOCK", reason: "native_wait_unavailable" };
  if (Math.floor(job.inboundAt.getTime() / 1000) < Math.floor(Date.parse(previous.at) / 1000) || run.resumeAt && job.inboundAt > run.resumeAt) return { kind: "SKIP", reason: "reply_outside_prompt_window" };
  const vars = JSON.parse(run.context) as Record<string, unknown>;
  let next: string | null = node.next ?? null;
  let updates: Record<string, unknown> = { triggerText: input.message.content, lastReplyText: input.message.content, waitingForReply: false, waitOutcome: "reply" };
  let saveAnswer: { field: string; value: string } | undefined;
  if (node.type === "BUTTONS") {
    const prompt = readWaitingButtonPrompt(run.trail);
    if (!prompt) return { kind: "BLOCK", reason: "button_prompt_unavailable" };
    const button = job.inboundReplyId ? prompt.buttons[job.inboundReplyId] : undefined;
    if (job.inboundReplyId && !button) return { kind: "SKIP", reason: "button_does_not_belong_to_prompt" };
    const outcome = routeButtonReply(node, button ? { kind: "button", buttonId: button.id } : { kind: "text", text: input.message.content }, button?.title);
    next = outcome.nextNodeId; updates = outcome.vars;
  } else if (node.type === "ASK_QUESTION") {
    const decision = decideAskReply(node, vars, { text: input.message.content });
    updates = { ...updates, ...decision.vars };
    if (decision.kind === "retry") {
      next = node.id; updates.__nativeAskRetryText = askRetryText(node, { ...vars, ...updates }); updates.__nativeAskDeadline = run.resumeAt?.toISOString() ?? null;
    } else {
      next = decision.nextNodeId;
      const field = String(node.config.saveToContactField ?? "").trim();
      const value = updates[String(node.config.saveAs ?? "")];
      if (decision.kind === "answered" && field && typeof value === "string") saveAnswer = { field, value };
    }
  } else if (node.type !== "WAIT_FOR_REPLY") return { kind: "BLOCK", reason: "unsupported_native_wait" };
  trail.push({ nodeId: node.id, type: node.type, at: new Date().toISOString(), result: { outcome: node.type === "ASK_QUESTION" && next === node.id ? "retry" : "reply" } });
  const changed = await tx.flowRun.updateMany({ where: { id: run.id, tenantId: job.tenantId, status: "WAITING", nativeExecutionToken: null, currentNodeId: run.currentNodeId, trail: run.trail },
    data: { status: next ? "RUNNING" : "COMPLETED", currentNodeId: next, resumeAt: null, context: JSON.stringify({ ...vars, ...updates }), trail: JSON.stringify(trail),
      nativeSourceMessageId: job.inboundMessageId, nativeInboundAt: job.inboundAt, nativeTurnId: job.id, nativeAccountFingerprint: job.accountFingerprint,
      ...(next ? {} : { completedAt: new Date() }) } });
  if (!changed.count) return { kind: "DEFER", reason: "native_wait_claim_changed" };
  return { kind: "FLOW", runId: run.id, ...(saveAnswer ? { saveAnswer } : {}) };
}

async function chooseNativeRoute(tx: Prisma.TransactionClient, job: NativeAiReplyJob, input: RouterInput): Promise<RouteResult> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`native-flow-turn:${job.tenantId}:${input.chat.id}`}, 0))`;
  const active = await tx.flowRun.findFirst({ where: { tenantId: job.tenantId, conversationId: input.chat.id, channel: input.channel, status: { in: ["RUNNING", "WAITING"] } }, orderBy: { startedAt: "desc" } });
  if (active) { const resumed = await resumeNativeRun(tx, job, input, active); if (resumed) return resumed; }
  if (job.inboundReplyId && isPromptButtonId(job.inboundReplyId)) return { kind: "SKIP", reason: "expired_button_prompt" };
  const continuation = (input.channel === "INSTAGRAM" || input.channel === "FACEBOOK") && job.providerMessageId ? await consumeNativeCommentContinuation(tx, {
    tenantId: job.tenantId, channel: input.channel, accountId: job.accountId, providerRecipientId: input.chat.channelUserId!, inboundMessageId: job.inboundMessageId,
    providerMessageId: job.providerMessageId, replyToProviderMessageId: job.replyToProviderMessageId ?? undefined, inboundAt: job.inboundAt,
  }) : null;
  if (continuation?.kind === "BLOCKED") return { kind: "BLOCK", reason: continuation.reason };
  if (continuation?.kind === "AI_AGENT") return job.agentId === continuation.targetId && job.bindingId
    ? { kind: "AI", continuationId: continuation.continuationId } : { kind: "BLOCK", reason: "comment_agent_binding_changed" };
  const snapshots = bindingSnapshots.safeParse(job.flowBindingSnapshot);
  const captured = snapshots.success ? snapshots.data : [];
  const bindings = captured.length && await nativeFlowAccess(job.tenantId, input.channel) ? await tx.nativeFlowBinding.findMany({ where: {
    tenantId: job.tenantId, channel: input.channel, accountId: job.accountId, enabled: true,
    OR: captured.map(row => ({ id: row.id, flowId: row.flowId, updatedAt: new Date(row.updatedAt) })), flow: { tenantId: job.tenantId, isActive: true, isPublished: true },
  }, include: { flow: true }, orderBy: [{ priority: "asc" }, { flowId: "asc" }] }) : [];
  let selected = continuation?.kind === "VISUAL_FLOW" ? bindings.find(binding => binding.flowId === continuation.targetId) : undefined;
  if (continuation?.kind === "VISUAL_FLOW" && !selected) return { kind: "BLOCK", reason: "comment_flow_binding_changed" };
  if (!continuation) for (const binding of bindings) {
    const flow = binding.flow;
    const options = storedTriggerOptions(flow.nodes);
    const text = input.message.content;
    const matched = flow.trigger === "keyword" ? flow.triggerKeywords.some(keyword => matchesTriggerKeyword(text, keyword, options?.keywordMatch))
      : flow.trigger === "first_message" ? await tx.message.count({ where: { conversationId: input.chat.id, direction: "INBOUND" } }) === 1
      : flow.trigger === "outside_business_hours" ? !isWithinBusinessHours(await getBusinessHours(job.tenantId), job.inboundAt)
      : ["message_received", "unmatched_message"].includes(flow.trigger);
    if (!matched) continue;
    if (options?.conditions) {
      const fields = await loadConditionFields({ tenantId: job.tenantId, contactId: input.chat.contactId, conversationId: input.chat.id, message: text, at: job.inboundAt, conditions: [options.conditions] });
      if (!matchesConditionGroups(options.conditions, fields)) continue;
    }
    selected = binding; break;
  }
  if (!selected) return { kind: "AI" };
  const flow = selected.flow;
  if (flow.runtimeVersion == null) return { kind: "BLOCK", reason: "published_flow_version_unavailable" };
  assertNativeGraph(JSON.parse(flow.nodes) as FlowNode[], input.channel, flow.trigger);
  const run = await tx.flowRun.create({ data: { tenantId: job.tenantId, flowId: flow.id, flowVersion: flow.runtimeVersion, contactId: input.chat.contactId, conversationId: input.chat.id,
    channel: input.channel, receivingAccountId: job.accountId, nativeBindingId: selected.id, nativeBindingUpdatedAt: selected.updatedAt,
    nativeAccountFingerprint: job.accountFingerprint, nativeSourceMessageId: job.inboundMessageId, nativeInboundAt: job.inboundAt, nativeTurnId: job.id,
    context: JSON.stringify({ triggerText: input.message.content, name: input.chat.contact.name, first_name: input.chat.contact.name.split(/\s+/)[0], phone: "", channel_user_id: input.chat.channelUserId }), trail: "[]" } });
  return { kind: "FLOW", runId: run.id, ...(continuation?.kind === "VISUAL_FLOW" ? { continuationId: continuation.continuationId } : {}) };
}

/** Returns false only when this same durable inbound claim should use saved AI fallback. */
export async function routeNativeFlowJob(job: NativeAiReplyJob): Promise<boolean> {
  const input = await loadNativeInput(job);
  if (!input) { await prisma.nativeAiReplyJob.updateMany({ where: { id: job.id, tenantId: job.tenantId, status: "RUNNING" }, data: { status: "SKIPPED", reason: "native_turn_unavailable" } }); return true; }
  try {
    const outcome = await prisma.$transaction(async tx => {
      const outcome = await chooseNativeRoute(tx, job, input);
      if (outcome.kind === "FLOW") await tx.nativeAiReplyJob.update({ where: { id: job.id, tenantId: job.tenantId }, data: { flowRunId: outcome.runId, continuationId: outcome.continuationId } });
      if (outcome.kind === "AI" && outcome.continuationId) await tx.nativeAiReplyJob.update({ where: { id: job.id, tenantId: job.tenantId }, data: { continuationId: outcome.continuationId } });
      return outcome;
    }, { timeout: 15_000 });
    if (outcome.kind === "AI") { job.continuationId = outcome.continuationId ?? null; return false; }
    if (outcome.kind === "DEFER") { await prisma.nativeAiReplyJob.updateMany({ where: { id: job.id, tenantId: job.tenantId, status: "RUNNING" }, data: { status: "PENDING", reason: outcome.reason } }); return true; }
    if (outcome.kind === "BLOCK" || outcome.kind === "SKIP") {
      if (outcome.kind === "BLOCK") await handChatToTeam(job.tenantId, input.chat.id, "agent_failed", input.channel);
      await prisma.nativeAiReplyJob.updateMany({ where: { id: job.id, tenantId: job.tenantId, status: "RUNNING" }, data: { status: "SKIPPED", reason: outcome.reason } }); return true;
    }
    job.flowRunId = outcome.runId;
    if (outcome.saveAnswer) await saveContactField(job.tenantId, input.chat.contactId, outcome.saveAnswer.field, outcome.saveAnswer.value);
    await executeFlowRun(outcome.runId);
    const currentJob = await prisma.nativeAiReplyJob.findFirst({ where: { id: job.id, tenantId: job.tenantId }, select: { flowRunId: true } });
    const run = await prisma.flowRun.findFirst({ where: { id: currentJob?.flowRunId ?? outcome.runId, tenantId: job.tenantId }, select: { status: true } });
    const unknown = await prisma.flowNodeExecution.count({ where: { tenantId: job.tenantId, run: { tenantId: job.tenantId, nativeTurnId: job.id }, status: "UNKNOWN" } });
    const failed = await prisma.flowRun.count({ where: { tenantId: job.tenantId, nativeTurnId: job.id, status: "FAILED" } });
    const status = unknown ? "UNKNOWN" : failed || run?.status === "FAILED" ? "FAILED" : run?.status === "ABORTED" ? "SKIPPED" : "SENT";
    await prisma.nativeAiReplyJob.updateMany({ where: { id: job.id, tenantId: job.tenantId, status: "RUNNING" }, data: { status, reason: `native_flow_${run?.status.toLowerCase() ?? "unavailable"}` } });
    if (outcome.continuationId) await prisma.commentContinuation.updateMany({ where: { id: outcome.continuationId, tenantId: job.tenantId, status: "CLAIMED" }, data: { status: status === "SENT" ? "STARTED" : status === "UNKNOWN" ? "UNKNOWN" : "INVALID" } });
    return true;
  } catch {
    if (job.flowRunId) await prisma.flowRun.updateMany({ where: { id: job.flowRunId, tenantId: job.tenantId, nativeTurnId: job.id, status: { in: ["RUNNING", "WAITING"] } }, data: { status: "FAILED", nativeExecutionToken: null, resumeAt: null, completedAt: new Date(), error: "Native execution stopped; inspect the conversation before restarting." } });
    await handChatToTeam(job.tenantId, input.chat.id, "agent_failed", input.channel);
    await prisma.nativeAiReplyJob.updateMany({ where: { id: job.id, tenantId: job.tenantId, status: "RUNNING" }, data: { status: "UNKNOWN", reason: "native_flow_outcome_unconfirmed" } });
    return true;
  }
}
