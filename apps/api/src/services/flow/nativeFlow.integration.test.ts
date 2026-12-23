import { randomUUID } from "node:crypto";
import { ConversationChannel, prisma } from "@nexaflow/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { nativeAccountFingerprint } from "../aiAgentChannelBinding.service";
import { reconcileStaleNativeAiReplies } from "../nativeAiReply.worker";
import { replaceNativeFlowBindings, listNativeFlowBindings } from "./nativeFlowBinding.service";
import { executeNativeFlowEffect } from "./nativeFlowEffects.service";
import { nativeFlowContextAvailable } from "./nativeFlowGuard.service";
import type { FlowExecutionContext, FlowNode } from "./types";

const external = vi.hoisted(() => ({ handoff: vi.fn(), fetch: vi.fn() }));
vi.mock("../features.service", () => ({ getTenantFeatures: async () => ({ flows: true, aiAgents: true, channelInstagram: true, channelMessenger: true, channelWebchat: true }) }));
vi.mock("../aiLimits.service", () => ({ handChatToTeam: external.handoff }));
vi.mock("../../lib/realtime", () => ({ emitToConversation: vi.fn() }));
// Reconciliation is exercised against the real database; provider dispatch
// is intentionally absent from this isolated recovery suite.
vi.mock("../nativeAiReply.service", () => ({ processNativeAiReply: vi.fn() }));

describe.skipIf(process.env.NEXAFLOW_NATIVE_FLOW_DB_TEST !== "1")("Native visual-flow guards and effect receipts on isolated PostgreSQL", () => {
  const prefix = `native-flow-fixture-${randomUUID()}`;
  const tenants = new Set<string>();
  let tenantId: string;
  let flowId: string;
  const graph: FlowNode[] = [{ id: "start", type: "START", isEntry: true, config: {}, next: "end" }, { id: "end", type: "END", config: {} }];

  beforeAll(() => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !url.port || !/^\/nexaflow_(?:native_flow_[a-z\d_]+|calling_test_wa)$/.test(url.pathname)) {
      throw new Error("An explicitly isolated local native-flow database is required.");
    }
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
      if (override && new URL(override).href !== url.href) throw new Error("Native-flow database overrides must use the same isolated test database.");
    }
  });

  async function workspace(nodes = graph) {
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", status: "ACTIVE" } });
    tenants.add(tenant.id);
    const flow = await prisma.chatbotFlow.create({ data: {
      tenantId: tenant.id, name: "Native test flow", isActive: true, isPublished: true, runtimeVersion: 1,
      trigger: "message_received", triggerKeywords: [], nodes: JSON.stringify(nodes), edges: "[]",
    } });
    await prisma.chatbotFlowVersion.create({ data: {
      tenantId: tenant.id, flowId: flow.id, version: 1, nodes: flow.nodes, edges: flow.edges,
      trigger: flow.trigger, triggerKeywords: [], timeoutMinutes: 5, fallbackMessage: null, aiIntentEnabled: false, aiIntentModels: null, kind: "PUBLISH",
    } });
    return { tenantId: tenant.id, flowId: flow.id };
  }

  async function context(): Promise<FlowExecutionContext> {
    await replaceNativeFlowBindings(tenantId, flowId, [{ channel: "WEBCHAT", accountId: tenantId, enabled: true, priority: 100 }]);
    const binding = await prisma.nativeFlowBinding.findFirstOrThrow({ where: { tenantId, flowId } });
    const visitor = `visitor-${randomUUID()}`;
    const contact = await prisma.contact.create({ data: { tenantId, name: "Test visitor", phoneNumber: `webchat:${visitor}`, channel: "WEBCHAT" } });
    const chat = await prisma.conversation.create({ data: { tenantId, contactId: contact.id, channel: "WEBCHAT", channelUserId: visitor, isActive: true } });
    const inbound = await prisma.message.create({ data: { conversationId: chat.id, direction: "INBOUND", content: "A fixture question", status: "DELIVERED" } });
    const inboundAt = new Date();
    const token = randomUUID();
    const fingerprint = nativeAccountFingerprint("WEBCHAT", tenantId, tenantId);
    const run = await prisma.flowRun.create({ data: {
      tenantId, flowId, flowVersion: 1, contactId: contact.id, conversationId: chat.id, channel: "WEBCHAT", status: "RUNNING",
      receivingAccountId: tenantId, nativeBindingId: binding.id, nativeBindingUpdatedAt: binding.updatedAt,
      nativeAccountFingerprint: fingerprint, nativeSourceMessageId: inbound.id, nativeInboundAt: inboundAt,
      nativeTurnId: inbound.id, nativeExecutionToken: token,
    } });
    return { tenantId, flowId, runId: run.id, contactId: contact.id, conversationId: chat.id, vars: {}, native: {
      channel: "WEBCHAT", accountId: tenantId, accountFingerprint: fingerprint, sourceMessageId: inbound.id, inboundAt,
      bindingId: binding.id, bindingUpdatedAt: binding.updatedAt, executionToken: token,
    } };
  }

  beforeEach(async () => {
    vi.clearAllMocks(); external.handoff.mockResolvedValue(undefined);
    external.fetch.mockImplementation(() => { throw new Error("Provider calls are forbidden in isolated native-flow tests."); });
    vi.stubGlobal("fetch", external.fetch);
    ({ tenantId, flowId } = await workspace());
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    for (const id of tenants) {
      await prisma.instagramAccount.deleteMany({ where: { tenantId: id } });
      await prisma.socialAccount.deleteMany({ where: { tenantId: id } });
      await prisma.tenant.deleteMany({ where: { id, name: prefix } });
    }
    tenants.clear();
  });
  afterAll(() => prisma.$disconnect());

  it("publishing a flow leaves native connections off until an explicit binding", async () => {
    expect(await listNativeFlowBindings(tenantId, flowId)).toEqual({ whatsappEnabled: true, bindings: [], revision: expect.stringMatching(/^[a-f0-9]{64}$/) });
    await replaceNativeFlowBindings(tenantId, flowId, [{ channel: "WEBCHAT", accountId: tenantId, enabled: false, priority: 100 }]);
    expect(await prisma.nativeFlowBinding.count({ where: { tenantId, enabled: true } })).toBe(0);
    expect(await prisma.nativeAiReplyJob.count({ where: { tenantId } })).toBe(0);
  });

  it("rejects stale channel replacements without erasing a newer assignment or WhatsApp choice", async () => {
    const first = await listNativeFlowBindings(tenantId, flowId);
    const latest = await replaceNativeFlowBindings(tenantId, flowId, [{ channel: "WEBCHAT", accountId: tenantId, enabled: true, priority: 50 }], false, first.revision);
    await expect(replaceNativeFlowBindings(tenantId, flowId, [], true, first.revision)).rejects.toMatchObject({ statusCode: 409 });
    expect(await listNativeFlowBindings(tenantId, flowId)).toEqual(latest);
    const removed = await replaceNativeFlowBindings(tenantId, flowId, [], false, latest.revision);
    expect(removed).toMatchObject({ whatsappEnabled: false, bindings: [] });
    expect(removed.revision).not.toBe(latest.revision);
  });

  it("allows one of two concurrent editors to replace a configuration", async () => {
    const initial = await listNativeFlowBindings(tenantId, flowId);
    const results = await Promise.allSettled([
      replaceNativeFlowBindings(tenantId, flowId, [{ channel: "WEBCHAT", accountId: tenantId, enabled: true, priority: 10 }], true, initial.revision),
      replaceNativeFlowBindings(tenantId, flowId, [], false, initial.revision),
    ]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find(result => result.status === "rejected");
    expect(rejected).toMatchObject({ reason: { statusCode: 409 } });
  });

  it("refuses foreign flows, Website accounts and connected social accounts", async () => {
    const foreign = await workspace();
    await prisma.instagramAccount.create({ data: { tenantId: foreign.tenantId, igUserId: `ig-${randomUUID()}`, connected: true, accessToken: "fixture-credential-never-used" } });
    const account = await prisma.instagramAccount.findUniqueOrThrow({ where: { tenantId: foreign.tenantId } });
    await expect(replaceNativeFlowBindings(tenantId, foreign.flowId, [])).rejects.toMatchObject({ statusCode: 404 });
    await expect(replaceNativeFlowBindings(tenantId, flowId, [{ channel: "WEBCHAT", accountId: foreign.tenantId, enabled: true, priority: 100 }])).rejects.toMatchObject({ statusCode: 400 });
    await expect(replaceNativeFlowBindings(tenantId, flowId, [{ channel: "INSTAGRAM", accountId: account.igUserId!, enabled: true, priority: 100 }])).rejects.toMatchObject({ statusCode: 400 });
    expect(await prisma.nativeFlowBinding.count({ where: { tenantId } })).toBe(0);
    await expect(prisma.nativeFlowBinding.create({ data: { tenantId, flowId: foreign.flowId, channel: "WEBCHAT", accountId: tenantId } })).rejects.toMatchObject({ code: "P2003" });
  });

  it.each(["SEND_TEMPLATE", "SEND_FORM", "CATALOG"])("rejects WhatsApp-only %s graphs before enabling native delivery", async type => {
    await prisma.chatbotFlow.update({ where: { id: flowId }, data: { nodes: JSON.stringify([{ id: "wa", type, config: {}, isEntry: true }]) } });
    await expect(replaceNativeFlowBindings(tenantId, flowId, [{ channel: "WEBCHAT", accountId: tenantId, enabled: true, priority: 100 }])).rejects.toMatchObject({ statusCode: 400 });
    expect(await prisma.nativeFlowBinding.count({ where: { tenantId, enabled: true } })).toBe(0);
  });

  it("does not enable an unpublished flow", async () => {
    await prisma.chatbotFlow.update({ where: { id: flowId }, data: { isPublished: false, runtimeVersion: null } });
    await expect(replaceNativeFlowBindings(tenantId, flowId, [{ channel: "WEBCHAT", accountId: tenantId, enabled: true, priority: 100 }])).rejects.toMatchObject({ statusCode: 400 });
  });

  it("claims an effect once across concurrent executors and replays its saved result", async () => {
    const ctx = await context();
    let release!: () => void;
    let entered = false;
    const effect = vi.fn(async () => {
      entered = true;
      await new Promise<void>(resolve => { release = resolve; });
      return { nextNodeId: "end", vars: { saved: "once" } };
    });
    const node: FlowNode = { id: "action", type: "ADD_TAG", config: { tag: "fixture" } };
    const winner = executeNativeFlowEffect(node, ctx, 1, effect);
    await vi.waitFor(() => expect(entered).toBe(true));
    const duplicate = vi.fn(async () => ({ nextNodeId: "wrong-path" }));
    try {
      await expect(executeNativeFlowEffect(node, ctx, 1, duplicate)).rejects.toThrow(/unconfirmed/i);
    } finally { release(); }
    await expect(winner).resolves.toEqual({ nextNodeId: "end", vars: { saved: "once" } });
    await expect(executeNativeFlowEffect(node, ctx, 1, duplicate)).resolves.toEqual({ nextNodeId: "end", vars: { saved: "once" } });
    expect(duplicate).not.toHaveBeenCalled();
    expect(effect).toHaveBeenCalledTimes(1);
    expect(await prisma.flowNodeExecution.count({ where: { tenantId, runId: ctx.runId } })).toBe(1);
  });

  it("keeps a partially completed effect UNKNOWN and prevents automatic replay", async () => {
    const ctx = await context();
    const node: FlowNode = { id: "action", type: "ADD_TAG", config: { tag: "partial" } };
    const effect = vi.fn(async () => {
      await prisma.contact.update({ where: { id: ctx.contactId! }, data: { tags: { push: "partial" } } });
      throw new Error("Interrupted after action mutation");
    });
    await expect(executeNativeFlowEffect(node, ctx, 1, effect)).rejects.toThrow("Interrupted after action mutation");
    await expect(executeNativeFlowEffect(node, ctx, 1, effect)).rejects.toThrow(/unconfirmed/i);
    expect(effect).toHaveBeenCalledTimes(1);
    expect(await prisma.flowNodeExecution.findFirst({ where: { tenantId, runId: ctx.runId } })).toMatchObject({ status: "UNKNOWN" });
    expect(await prisma.contact.findUnique({ where: { id: ctx.contactId! } })).toMatchObject({ tags: ["partial"] });
    expect(external.handoff).toHaveBeenCalledWith(tenantId, ctx.conversationId, "agent_failed", "WEBCHAT");
  });

  it("restores saved delay results as dates without executing the effect again", async () => {
    const ctx = await context();
    const waitUntil = new Date(Date.now() + 60_000);
    await prisma.flowNodeExecution.create({ data: { tenantId, runId: ctx.runId, nodeId: "delay", visit: 1, status: "COMPLETE", result: { nextNodeId: "end", waitUntil: waitUntil.toISOString() } } });
    const effect = vi.fn();
    const result = await executeNativeFlowEffect({ id: "delay", type: "DELAY", config: {} }, ctx, 1, effect);
    expect(result.waitUntil).toEqual(waitUntil); expect(effect).not.toHaveBeenCalled();
  });

  it("finalizes a prepared outbound when its effect fails before transport confirmation", async () => {
    const ctx = await context();
    let messageId = "";
    await expect(executeNativeFlowEffect({ id: "send", type: "MESSAGE", config: {} }, ctx, 1, async scoped => {
      const message = await prisma.message.create({ data: { conversationId: ctx.conversationId!, direction: "OUTBOUND", content: "Unconfirmed fixture", status: "PENDING", inboxHumanReply: false } });
      messageId = message.id;
      await prisma.flowNodeExecution.update({ where: { id: scoped.native!.receiptId! }, data: { outboundMessageId: message.id } });
      throw new Error("Transport interrupted");
    })).rejects.toThrow("Transport interrupted");
    expect(await prisma.message.findUnique({ where: { id: messageId } })).toMatchObject({ status: "FAILED" });
    expect(await prisma.flowNodeExecution.findFirst({ where: { tenantId, runId: ctx.runId } })).toMatchObject({ status: "UNKNOWN" });
  });

  async function staleRouteJob(ctx: FlowExecutionContext) {
    const job = await prisma.nativeAiReplyJob.create({ data: {
      tenantId, kind: "ROUTE", inboundMessageId: ctx.native!.sourceMessageId, channel: "WEBCHAT", accountId: tenantId,
      bindingUpdatedAt: ctx.native!.bindingUpdatedAt, accountFingerprint: ctx.native!.accountFingerprint, inboundAt: ctx.native!.inboundAt,
      flowRunId: ctx.runId, status: "RUNNING", updatedAt: new Date(Date.now() - 2 * 3_600_000),
    } });
    await prisma.flowRun.update({ where: { id: ctx.runId }, data: { nativeTurnId: job.id } });
    return job;
  }

  it("reconciles a crashed visual turn once and never retries its uncertain outbound", async () => {
    const ctx = await context();
    const job = await staleRouteJob(ctx);
    const message = await prisma.message.create({ data: { conversationId: ctx.conversationId!, direction: "OUTBOUND", content: "Unconfirmed fixture", status: "PENDING", inboxHumanReply: false } });
    await prisma.flowNodeExecution.create({ data: { tenantId, runId: ctx.runId, nodeId: "send", visit: 1, outboundMessageId: message.id } });
    await Promise.all([reconcileStaleNativeAiReplies(), reconcileStaleNativeAiReplies()]);
    expect(await prisma.nativeAiReplyJob.findUnique({ where: { id: job.id } })).toMatchObject({ status: "UNKNOWN" });
    expect(await prisma.flowRun.findUnique({ where: { id: ctx.runId } })).toMatchObject({ status: "FAILED", nativeExecutionToken: null, resumeAt: null });
    expect(await prisma.flowNodeExecution.findFirst({ where: { tenantId, runId: ctx.runId } })).toMatchObject({ status: "UNKNOWN" });
    expect(await prisma.message.findUnique({ where: { id: message.id } })).toMatchObject({ status: "FAILED" });
    expect(external.handoff).toHaveBeenCalledTimes(1);
  });

  it("does not reconcile or pause a newer turn when an older route job is stale", async () => {
    const ctx = await context();
    const old = await staleRouteJob(ctx);
    const inbound = await prisma.message.create({ data: { conversationId: ctx.conversationId!, direction: "INBOUND", content: "A newer turn", status: "DELIVERED" } });
    await prisma.flowRun.update({ where: { id: ctx.runId }, data: { nativeSourceMessageId: inbound.id, nativeTurnId: "newer-route-job", nativeExecutionToken: "newer-token" } });
    const message = await prisma.message.create({ data: { conversationId: ctx.conversationId!, direction: "OUTBOUND", content: "New turn preparation", status: "PENDING", inboxHumanReply: false } });
    await prisma.flowNodeExecution.create({ data: { tenantId, runId: ctx.runId, nodeId: "new-send", visit: 2, outboundMessageId: message.id } });
    await reconcileStaleNativeAiReplies();
    expect(await prisma.nativeAiReplyJob.findUnique({ where: { id: old.id } })).toMatchObject({ status: "UNKNOWN" });
    expect(await prisma.flowRun.findUnique({ where: { id: ctx.runId } })).toMatchObject({ status: "RUNNING", nativeExecutionToken: "newer-token" });
    expect(await prisma.flowNodeExecution.findFirst({ where: { tenantId, runId: ctx.runId } })).toMatchObject({ status: "RUNNING" });
    expect(await prisma.message.findUnique({ where: { id: message.id } })).toMatchObject({ status: "PENDING" });
    expect(external.handoff).not.toHaveBeenCalled();
  });

  it.each(["WHATSAPP", "INSTAGRAM"])("rejects a Website run whose contact identity changed to %s", async channel => {
    const ctx = await context();
    await prisma.contact.update({ where: { id: ctx.contactId! }, data: { channel: channel as ConversationChannel } });
    expect(await nativeFlowContextAvailable(ctx)).toBe(false);
  });

  it("rejects a changed Website visitor identity before creating an effect receipt", async () => {
    const ctx = await context();
    await prisma.contact.update({ where: { id: ctx.contactId! }, data: { phoneNumber: "webchat:another-visitor" } });
    const effect = vi.fn();
    await expect(executeNativeFlowEffect({ id: "action", type: "ADD_TAG", config: {} }, ctx, 1, effect)).rejects.toThrow(/stopped/i);
    expect(effect).not.toHaveBeenCalled();
    expect(await prisma.flowNodeExecution.count({ where: { tenantId, runId: ctx.runId } })).toBe(0);
  });

  it("refuses implicit WhatsApp starts for native conversations and contacts", async () => {
    const ctx = await context();
    const { startFlowRun } = await import("./engine");
    await expect(startFlowRun({ tenantId, flowId, contactId: ctx.contactId, conversationId: ctx.conversationId })).rejects.toMatchObject({ statusCode: 400 });
    await expect(startFlowRun({ tenantId, flowId, contactId: ctx.contactId })).rejects.toMatchObject({ statusCode: 400 });
    expect(await prisma.flowRun.count({ where: { tenantId } })).toBe(1);
    expect(external.fetch).not.toHaveBeenCalled();
  });

  it("preserves an existing contact-only WhatsApp flow start", async () => {
    const contact = await prisma.contact.create({ data: { tenantId, name: "WhatsApp fixture", phoneNumber: "+12025550123", channel: "WHATSAPP" } });
    const { startFlowRun } = await import("./engine");
    const runId = await startFlowRun({ tenantId, flowId, contactId: contact.id });
    await vi.waitFor(async () => expect(await prisma.flowRun.findUnique({ where: { id: runId } })).toMatchObject({ status: "COMPLETED", channel: "WHATSAPP" }));
    expect(external.fetch).not.toHaveBeenCalled();
  });

  it("pins a delayed native run to its published graph and claims a due resume once", async () => {
    const first: FlowNode[] = [
      { id: "start", type: "START", isEntry: true, config: {}, next: "delay" },
      { id: "delay", type: "DELAY", config: { seconds: 60 }, next: "action" },
      { id: "action", type: "ADD_TAG", config: { tag: "version-one" }, next: "end" },
      { id: "end", type: "END", config: {} },
    ];
    await prisma.chatbotFlow.update({ where: { id: flowId }, data: { nodes: JSON.stringify(first) } });
    await prisma.chatbotFlowVersion.update({ where: { tenantId_flowId_version: { tenantId, flowId, version: 1 } }, data: { nodes: JSON.stringify(first) } });
    const ctx = await context();
    await prisma.flowRun.update({ where: { id: ctx.runId }, data: { nativeExecutionToken: null } });
    const { executeFlowRun } = await import("./engine");
    await executeFlowRun(ctx.runId);
    expect(await prisma.flowRun.findUnique({ where: { id: ctx.runId } })).toMatchObject({ status: "WAITING", flowVersion: 1, currentNodeId: "action", nativeExecutionToken: null });
    const second = first.map(node => node.id === "action" ? { ...node, config: { tag: "version-two" } } : node);
    const current = await prisma.chatbotFlow.update({ where: { id: flowId }, data: { nodes: JSON.stringify(second), runtimeVersion: 2 } });
    await prisma.chatbotFlowVersion.create({ data: {
      tenantId, flowId, version: 2, nodes: current.nodes, edges: current.edges, trigger: current.trigger, triggerKeywords: [],
      timeoutMinutes: 5, fallbackMessage: null, aiIntentEnabled: false, aiIntentModels: null, kind: "PUBLISH",
    } });
    await prisma.flowRun.update({ where: { id: ctx.runId }, data: { status: "RUNNING", resumeAt: new Date(Date.now() - 1000) } });
    await Promise.all([executeFlowRun(ctx.runId, true), executeFlowRun(ctx.runId, true)]);
    expect(await prisma.flowRun.findUnique({ where: { id: ctx.runId } })).toMatchObject({ status: "COMPLETED", flowVersion: 1, nativeExecutionToken: null });
    expect(await prisma.contact.findUnique({ where: { id: ctx.contactId! } })).toMatchObject({ tags: ["version-one"] });
    expect(await prisma.flowNodeExecution.count({ where: { tenantId, runId: ctx.runId, nodeId: "action" } })).toBe(1);
    expect(external.fetch).not.toHaveBeenCalled();
  });

  async function sameTenantFlow(nodes: FlowNode[]) {
    const created = await prisma.chatbotFlow.create({ data: { tenantId, name: "Linked native fixture", trigger: "manual", triggerKeywords: [],
      nodes: JSON.stringify(nodes), edges: "[]", isActive: true, isPublished: true, runtimeVersion: 1 } });
    await prisma.chatbotFlowVersion.create({ data: { tenantId, flowId: created.id, version: 1, nodes: created.nodes, edges: created.edges,
      trigger: created.trigger, triggerKeywords: [], timeoutMinutes: 5, fallbackMessage: null, aiIntentEnabled: false, aiIntentModels: null, kind: "PUBLISH" } });
    return created;
  }

  async function linkedJob(childId: string, maxJumps = 5) {
    const parent: FlowNode[] = [{ id: "link", type: "LINK_BOT", isEntry: true, config: { flowId: childId } }];
    await prisma.chatbotFlow.update({ where: { id: flowId }, data: { nodes: JSON.stringify(parent), runLimits: { maxSteps: 50, maxStepVisits: 3, maxJumps } } });
    await prisma.chatbotFlowVersion.update({ where: { tenantId_flowId_version: { tenantId, flowId, version: 1 } }, data: { nodes: JSON.stringify(parent) } });
    const ctx = await context();
    await prisma.flowRun.delete({ where: { id: ctx.runId } });
    const binding = await prisma.nativeFlowBinding.findFirstOrThrow({ where: { tenantId, flowId } });
    const job = await prisma.nativeAiReplyJob.create({ data: { tenantId, kind: "ROUTE", status: "RUNNING", inboundMessageId: ctx.native!.sourceMessageId,
      channel: "WEBCHAT", accountId: tenantId, accountFingerprint: ctx.native!.accountFingerprint, inboundAt: ctx.native!.inboundAt, bindingUpdatedAt: new Date(0),
      flowBindingSnapshot: [{ id: binding.id, flowId, updatedAt: binding.updatedAt.toISOString(), priority: binding.priority }] } });
    return { ctx, job };
  }

  it.each(["disabled", "unbound"])("fails the shared job when LINK_BOT targets a %s native child", async kind => {
    const child = await sameTenantFlow(graph);
    if (kind === "disabled") {
      await replaceNativeFlowBindings(tenantId, child.id, [{ channel: "WEBCHAT", accountId: tenantId, enabled: true, priority: 200 }]);
      await prisma.chatbotFlow.update({ where: { id: child.id }, data: { isActive: false } });
    }
    const { ctx, job } = await linkedJob(child.id);
    const { routeNativeFlowJob } = await import("./nativeFlowRouter.service");
    await routeNativeFlowJob(job);
    expect(await prisma.nativeAiReplyJob.findUnique({ where: { id: job.id } })).toMatchObject({ status: "FAILED" });
    expect(await prisma.flowRun.findFirst({ where: { tenantId, flowId } })).toMatchObject({ status: "FAILED" });
    expect(await prisma.flowRun.count({ where: { tenantId, flowId: child.id } })).toBe(0);
    expect(external.handoff).toHaveBeenCalledWith(tenantId, ctx.conversationId, "agent_failed", "WEBCHAT");
    expect(external.fetch).not.toHaveBeenCalled();
  });

  it("links to a waiting child, saves the newest job pointer and resumes its pinned graph", async () => {
    const nodes: FlowNode[] = [{ id: "wait", type: "WAIT_FOR_REPLY", isEntry: true, config: { timeoutSeconds: 60 }, next: "action" },
      { id: "action", type: "ADD_TAG", config: { tag: "child-v1" }, next: "end" }, { id: "end", type: "END", config: {} }];
    const child = await sameTenantFlow(nodes);
    await replaceNativeFlowBindings(tenantId, child.id, [{ channel: "WEBCHAT", accountId: tenantId, enabled: true, priority: 200 }]);
    const { ctx, job } = await linkedJob(child.id);
    const { routeNativeFlowJob } = await import("./nativeFlowRouter.service");
    await routeNativeFlowJob(job);
    const waiting = await prisma.flowRun.findFirstOrThrow({ where: { tenantId, flowId: child.id } });
    expect(waiting).toMatchObject({ status: "WAITING", flowVersion: 1 });
    expect(await prisma.nativeAiReplyJob.findUnique({ where: { id: job.id } })).toMatchObject({ status: "SENT", flowRunId: waiting.id });
    const newer = nodes.map(node => node.id === "action" ? { ...node, config: { tag: "child-v2" } } : node);
    await prisma.chatbotFlow.update({ where: { id: child.id }, data: { nodes: JSON.stringify(newer), runtimeVersion: 2 } });
    await prisma.chatbotFlowVersion.create({ data: { tenantId, flowId: child.id, version: 2, nodes: JSON.stringify(newer), edges: "[]", trigger: "manual", triggerKeywords: [],
      timeoutMinutes: 5, fallbackMessage: null, aiIntentEnabled: false, aiIntentModels: null, kind: "PUBLISH" } });
    const inbound = await prisma.message.create({ data: { conversationId: ctx.conversationId!, direction: "INBOUND", content: "Continue", status: "DELIVERED" } });
    const reply = await prisma.nativeAiReplyJob.create({ data: { tenantId, kind: "ROUTE", status: "RUNNING", inboundMessageId: inbound.id, channel: "WEBCHAT", accountId: tenantId,
      accountFingerprint: ctx.native!.accountFingerprint, inboundAt: new Date(), bindingUpdatedAt: new Date(0) } });
    await routeNativeFlowJob(reply);
    expect(await prisma.nativeAiReplyJob.findUnique({ where: { id: reply.id } })).toMatchObject({ status: "SENT", flowRunId: waiting.id });
    expect(await prisma.flowRun.findUnique({ where: { id: waiting.id } })).toMatchObject({ status: "COMPLETED", flowVersion: 1 });
    expect(await prisma.contact.findUnique({ where: { id: ctx.contactId! } })).toMatchObject({ tags: ["child-v1"] });
    expect(await prisma.flowRun.count({ where: { tenantId } })).toBe(2);
    expect(external.fetch).not.toHaveBeenCalled();
  });

  it("reconciles the latest linked child instead of its completed parent", async () => {
    const child = await sameTenantFlow([{ id: "wait", type: "WAIT_FOR_REPLY", isEntry: true, config: { timeoutSeconds: 60 } }]);
    await replaceNativeFlowBindings(tenantId, child.id, [{ channel: "WEBCHAT", accountId: tenantId, enabled: true, priority: 200 }]);
    const { job } = await linkedJob(child.id);
    await (await import("./nativeFlowRouter.service")).routeNativeFlowJob(job);
    const pointer = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { id: job.id } });
    await prisma.nativeAiReplyJob.update({ where: { id: job.id }, data: { status: "RUNNING", updatedAt: new Date(Date.now() - 2 * 3_600_000) } });
    await reconcileStaleNativeAiReplies();
    expect(await prisma.flowRun.findUnique({ where: { id: pointer.flowRunId! } })).toMatchObject({ flowId: child.id, status: "FAILED", nativeExecutionToken: null });
    expect(await prisma.flowRun.findFirst({ where: { tenantId, flowId } })).toMatchObject({ status: "COMPLETED" });
    expect(external.handoff).toHaveBeenCalledTimes(1);
  });

  it("reports native link-depth exhaustion as FAILED rather than SENT", async () => {
    const child = await sameTenantFlow(graph);
    await replaceNativeFlowBindings(tenantId, child.id, [{ channel: "WEBCHAT", accountId: tenantId, enabled: true, priority: 200 }]);
    const { job } = await linkedJob(child.id, 0);
    await (await import("./nativeFlowRouter.service")).routeNativeFlowJob(job);
    expect(await prisma.nativeAiReplyJob.findUnique({ where: { id: job.id } })).toMatchObject({ status: "FAILED" });
    expect(await prisma.flowRun.findFirst({ where: { tenantId, flowId } })).toMatchObject({ status: "FAILED", error: expect.stringContaining("link limit") });
    expect(await prisma.flowRun.count({ where: { tenantId, flowId: child.id } })).toBe(0);
    expect(external.handoff).toHaveBeenCalledTimes(1);
  });

  it("exposes an unconfirmed child send as UNKNOWN on the same durable job", async () => {
    const child = await sameTenantFlow([{ id: "send", type: "MESSAGE", isEntry: true, config: { text: "Linked child fixture" } }]);
    await replaceNativeFlowBindings(tenantId, child.id, [{ channel: "WEBCHAT", accountId: tenantId, enabled: true, priority: 200 }]);
    const { ctx, job } = await linkedJob(child.id);
    const failure = vi.spyOn(prisma.message, "update").mockRejectedValueOnce(new Error("Injected child finalization failure"));
    try { await (await import("./nativeFlowRouter.service")).routeNativeFlowJob(job); }
    finally { failure.mockRestore(); }
    const outcome = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(outcome).toMatchObject({ status: "UNKNOWN" });
    expect(await prisma.flowRun.findUnique({ where: { id: outcome.flowRunId! } })).toMatchObject({ flowId: child.id, status: "FAILED" });
    expect(await prisma.flowNodeExecution.findFirst({ where: { tenantId, runId: outcome.flowRunId!, nodeId: "send" } })).toMatchObject({ status: "UNKNOWN" });
    expect(await prisma.message.findFirst({ where: { conversationId: ctx.conversationId!, direction: "OUTBOUND" } })).toMatchObject({ content: "Linked child fixture", status: "FAILED" });
    expect(external.fetch).not.toHaveBeenCalled();
  });
});
