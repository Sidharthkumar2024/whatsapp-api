import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ConversationChannel, prisma } from "@nexaflow/db";

vi.mock("./routing.service", () => ({ pickNextAgent: async () => null }));
const events = vi.hoisted(() => ({ emit: vi.fn() }));
vi.mock("../lib/realtime", () => ({ emitToConversation: events.emit }));
const external = vi.hoisted(() => ({ run: vi.fn(), publish: vi.fn(), notify: vi.fn(), ig: vi.fn() }));
vi.mock("./aiAgentRunner.service", () => ({ runAgent: external.run }));
vi.mock("./features.service", () => ({ getTenantFeatures: async () => ({ aiAgents: true, channelInstagram: true, channelMessenger: true, channelWebchat: true }) }));
vi.mock("./notification.service", () => ({ notifyTenantRoles: external.notify }));
vi.mock("./webchatStream.service", () => ({ publishWebchatMessage: external.publish }));
vi.mock("./igSend.service", () => ({ sendInstagramReply: external.ig }));
vi.mock("./facebook.service", () => ({ sendFacebookReply: vi.fn(() => { throw new Error("No real provider calls in native AI DB tests."); }) }));
vi.mock("./compliance.service", () => ({ enforceCompliance: async () => undefined, ComplianceScope: { REPLY: "REPLY" } }));
import { ingestInboundChannelMessage } from "./channelIngest.service";
import { processNativeAiReply } from "./nativeAiReply.service";
import { reconcileStaleNativeAiReplies } from "./nativeAiReply.worker";
import { replaceNativeChannelBindings } from "./aiAgentChannelBinding.service";

describe.skipIf(process.env.NEXAFLOW_NATIVE_AI_DB_TEST !== "1")("Native AI transactional outbox on isolated PostgreSQL", () => {
  const prefix = `native-ai-fixture-${randomUUID()}`;
  const tenants = new Set<string>();
  let tenantId = "";
  let agentId = "";

  beforeAll(() => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !url.port ||
        !/^\/nexaflow_(?:native_ai_[a-z\d_]+|calling_test_wa)$/.test(url.pathname)) {
      throw new Error("An explicitly isolated local native AI test database is required.");
    }
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) {
      if (override && new URL(override).href !== url.href) throw new Error("Native AI database overrides must use the same isolated test database.");
    }
  });

  async function workspace() {
    const tenant = await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", status: "ACTIVE" } });
    tenants.add(tenant.id);
    const agent = await prisma.aiAgent.create({ data: { tenantId: tenant.id, name: "Native fixture bot", persona: "Answer test questions.", status: "ACTIVE" } });
    return { tenantId: tenant.id, agentId: agent.id };
  }

  async function bind(channel: ConversationChannel = ConversationChannel.WEBCHAT, accountId = tenantId, enabled = true) {
    return prisma.aiAgentChannelBinding.create({ data: { tenantId, agentId, channel, accountId, enabled } });
  }

  function website(clientMessageId = randomUUID(), externalId = "fixture-visitor-session") {
    return { tenantId, channel: ConversationChannel.WEBCHAT, externalId, clientMessageId, text: "A fixture question",
      nativeReplyEligible: true, inboundAt: new Date() };
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    external.run.mockResolvedValue({ reply: "Fixture answer.", toolCalls: [], escalated: false });
    external.publish.mockResolvedValue(undefined);
    external.notify.mockResolvedValue(1);
    external.ig.mockImplementation(() => { throw new Error("No real provider calls in native AI DB tests."); });
    ({ tenantId, agentId } = await workspace());
  });
  afterEach(async () => {
    for (const id of tenants) {
      // These legacy connection models do not have cascading tenant relations.
      await prisma.instagramAccount.deleteMany({ where: { tenantId: id } });
      await prisma.socialAccount.deleteMany({ where: { tenantId: id } });
      await prisma.tenant.deleteMany({ where: { id, name: prefix } });
    }
    tenants.clear();
  });
  afterAll(() => prisma.$disconnect());

  it("commits one inbound and one durable job across concurrent website retries", async () => {
    await bind();
    const input = website();
    const results = await Promise.all(Array.from({ length: 3 }, () => ingestInboundChannelMessage(input)));
    expect(new Set(results.map(row => row.messageId)).size).toBe(1);
    expect(results.filter(row => row.duplicate)).toHaveLength(2);
    expect(await prisma.contact.count({ where: { tenantId } })).toBe(1);
    expect(await prisma.conversation.count({ where: { tenantId } })).toBe(1);
    expect(await prisma.message.count({ where: { conversation: { tenantId } } })).toBe(1);
    const jobs = await prisma.nativeAiReplyJob.findMany({ where: { tenantId } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ inboundMessageId: results[0].messageId, agentId, status: "PENDING", channel: "WEBCHAT", accountId: tenantId });
    expect(events.emit).toHaveBeenCalledTimes(2);
  });

  it("keeps replay identity separate across visitor sessions and tenants", async () => {
    await bind();
    const clientMessageId = randomUUID();
    const first = await ingestInboundChannelMessage(website(clientMessageId, "visitor-session-one"));
    const second = await ingestInboundChannelMessage(website(clientMessageId, "visitor-session-two"));
    const foreign = await workspace();
    await prisma.aiAgentChannelBinding.create({ data: { ...foreign, channel: "WEBCHAT", accountId: foreign.tenantId, enabled: true } });
    const third = await ingestInboundChannelMessage({ ...website(clientMessageId, "visitor-session-one"), tenantId: foreign.tenantId });
    expect(new Set([first.messageId, second.messageId, third.messageId]).size).toBe(3);
    expect(await prisma.nativeAiReplyJob.count({ where: { tenantId } })).toBe(2);
    expect(await prisma.nativeAiReplyJob.count({ where: { tenantId: foreign.tenantId } })).toBe(1);
  });

  it("does not retrofit an automatic reply onto a retry after enabling a binding", async () => {
    const binding = await bind(ConversationChannel.WEBCHAT, tenantId, false);
    const input = website();
    const first = await ingestInboundChannelMessage(input);
    expect(await prisma.nativeAiReplyJob.count({ where: { tenantId } })).toBe(0);
    await prisma.aiAgentChannelBinding.update({ where: { id: binding.id }, data: { enabled: true } });
    await expect(ingestInboundChannelMessage(input)).resolves.toMatchObject({ messageId: first.messageId, duplicate: true });
    expect(await prisma.nativeAiReplyJob.count({ where: { tenantId } })).toBe(0);
    await ingestInboundChannelMessage(website());
    expect(await prisma.nativeAiReplyJob.count({ where: { tenantId } })).toBe(1);
  });

  it("rejects cross-tenant bot binding and competing ownership at the database boundary", async () => {
    const foreign = await workspace();
    await expect(prisma.aiAgentChannelBinding.create({ data: {
      tenantId, agentId: foreign.agentId, channel: "WEBCHAT", accountId: tenantId, enabled: true,
    } })).rejects.toMatchObject({ code: "P2003" });
    await bind();
    const competitor = await prisma.aiAgent.create({ data: { tenantId, name: "Other native bot", persona: "Fixture only.", status: "ACTIVE" } });
    await expect(prisma.aiAgentChannelBinding.create({ data: {
      tenantId, agentId: competitor.id, channel: "WEBCHAT", accountId: tenantId, enabled: true,
    } })).rejects.toMatchObject({ code: "P2002" });
    expect(await prisma.aiAgentChannelBinding.count({ where: { tenantId } })).toBe(1);
  });

  it("allows only one bot to win concurrent account binding requests without changing its owner", async () => {
    const competitor = await prisma.aiAgent.create({ data: { tenantId, name: "Competing bot", persona: "Fixture only.", status: "ACTIVE" } });
    const input = [{ channel: "WEBCHAT" as const, accountId: tenantId, enabled: true }];
    const outcomes = await Promise.allSettled([
      replaceNativeChannelBindings(tenantId, agentId, input),
      replaceNativeChannelBindings(tenantId, competitor.id, input),
    ]);
    expect(outcomes.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const rejected = outcomes.find(result => result.status === "rejected");
    expect(rejected).toMatchObject({ status: "rejected", reason: { statusCode: 409 } });
    const owner = await prisma.aiAgentChannelBinding.findUniqueOrThrow({ where: { tenantId_channel_accountId: { tenantId, channel: "WEBCHAT", accountId: tenantId } } });
    const loser = owner.agentId === agentId ? competitor.id : agentId;
    await expect(replaceNativeChannelBindings(tenantId, loser, input)).rejects.toMatchObject({ statusCode: 409 });
    await expect(prisma.aiAgentChannelBinding.findUniqueOrThrow({ where: { id: owner.id } })).resolves.toMatchObject({ agentId: owner.agentId, enabled: true });
  });

  it("rejects foreign accounts and draft activation but can remove disconnected saved bindings", async () => {
    const foreign = await workspace();
    await expect(replaceNativeChannelBindings(tenantId, agentId, [{ channel: "WEBCHAT", accountId: foreign.tenantId, enabled: true }])).rejects.toMatchObject({ statusCode: 400 });
    await prisma.aiAgent.update({ where: { id: agentId }, data: { status: "DRAFT" } });
    await expect(replaceNativeChannelBindings(tenantId, agentId, [{ channel: "WEBCHAT", accountId: tenantId, enabled: true }])).rejects.toMatchObject({ statusCode: 400 });
    const stale = await bind(ConversationChannel.INSTAGRAM, "disconnected-fixture-account", true);
    await expect(replaceNativeChannelBindings(tenantId, agentId, [{ channel: "INSTAGRAM", accountId: stale.accountId, enabled: false }])).resolves.toMatchObject({ bindings: [{ id: stale.id, enabled: false }] });
    await expect(replaceNativeChannelBindings(tenantId, agentId, [])).resolves.toEqual({ bindings: [] });
  });

  it("persists delayed social messages without opening an AI reply window", async () => {
    const accountId = `native-fixture-ig-${tenantId}`;
    await prisma.instagramAccount.create({ data: { tenantId, connected: true, igUserId: accountId, accessToken: "fixture-token-never-used" } });
    await bind(ConversationChannel.INSTAGRAM, accountId);
    const input = { tenantId, channel: ConversationChannel.INSTAGRAM, externalId: "fixture-instagram-user", receivingAccountId: accountId,
      providerMessageId: "native-old-social-mid", text: "Old signed question", nativeReplyEligible: true,
      inboundAt: new Date(Date.now() - 86_400_001) };
    await ingestInboundChannelMessage(input);
    expect(await prisma.message.count({ where: { conversation: { tenantId } } })).toBe(1);
    expect(await prisma.nativeAiReplyJob.count({ where: { tenantId } })).toBe(0);
    await ingestInboundChannelMessage({ ...input, providerMessageId: "native-fresh-social-mid", inboundAt: new Date() });
    expect(await prisma.nativeAiReplyJob.count({ where: { tenantId } })).toBe(1);
  });

  it("claims generation once under concurrency and sends the first reply with a one-reply cap", async () => {
    await prisma.tenant.update({ where: { id: tenantId }, data: { aiChatReplyCap: 1 } });
    await bind();
    const first = await ingestInboundChannelMessage(website());
    const job = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { tenantId_inboundMessageId: { tenantId, inboundMessageId: first.messageId } } });
    await Promise.all([processNativeAiReply(tenantId, job.id), processNativeAiReply(tenantId, job.id), processNativeAiReply(tenantId, job.id)]);
    expect(external.run).toHaveBeenCalledTimes(1);
    await expect(prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { id: job.id } })).resolves.toMatchObject({ status: "SENT" });
    expect(await prisma.message.count({ where: { conversationId: first.conversationId, aiGenerated: true, status: "SENT" } })).toBe(1);
    expect(external.publish).toHaveBeenCalledTimes(1);

    const second = await ingestInboundChannelMessage(website());
    const secondJob = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { tenantId_inboundMessageId: { tenantId, inboundMessageId: second.messageId } } });
    await processNativeAiReply(tenantId, secondJob.id);
    expect(external.run).toHaveBeenCalledTimes(1);
    await expect(prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { id: secondJob.id } })).resolves.toMatchObject({ status: "SKIPPED", reason: "ai_limit" });
    await expect(prisma.conversation.findUniqueOrThrow({ where: { id: first.conversationId } })).resolves.toMatchObject({ chatbotPaused: true });
  });

  it("discards generated content when a human answers during the model call", async () => {
    await bind();
    const inbound = await ingestInboundChannelMessage(website());
    const job = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { tenantId_inboundMessageId: { tenantId, inboundMessageId: inbound.messageId } } });
    external.run.mockImplementationOnce(async () => {
      await prisma.message.create({ data: { conversationId: inbound.conversationId, direction: "OUTBOUND", status: "SENT", aiGenerated: false, content: "Human answer." } });
      return { reply: "Stale generated answer.", toolCalls: [], escalated: false };
    });
    await processNativeAiReply(tenantId, job.id);
    await expect(prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { id: job.id } })).resolves.toMatchObject({ status: "SKIPPED", reason: "reply_invalidated" });
    expect(await prisma.message.count({ where: { conversationId: inbound.conversationId, aiGenerated: true } })).toBe(0);
    expect(external.publish).not.toHaveBeenCalled();
  });

  it("leaves queued work unsent when its white-label parent is suspended", async () => {
    await bind();
    const inbound = await ingestInboundChannelMessage(website());
    const job = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { tenantId_inboundMessageId: { tenantId, inboundMessageId: inbound.messageId } } });
    const parent = await workspace();
    await prisma.tenant.update({ where: { id: parent.tenantId }, data: { status: "SUSPENDED" } });
    await prisma.tenant.update({ where: { id: tenantId }, data: { parentTenantId: parent.tenantId } });
    await processNativeAiReply(tenantId, job.id);
    await expect(prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { id: job.id } })).resolves.toMatchObject({ status: "SKIPPED" });
    expect(external.run).not.toHaveBeenCalled();
    expect(external.publish).not.toHaveBeenCalled();
  });

  it("reconciles a crashed send to human review without another generation or send", async () => {
    await bind();
    const inbound = await ingestInboundChannelMessage(website());
    const job = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { tenantId_inboundMessageId: { tenantId, inboundMessageId: inbound.messageId } } });
    const outbound = await prisma.message.create({ data: { conversationId: inbound.conversationId, direction: "OUTBOUND", status: "PENDING", aiGenerated: true, content: "Unconfirmed fixture reply." } });
    await prisma.nativeAiReplyJob.update({ where: { id: job.id }, data: {
      status: "SENDING", outboundMessageId: outbound.id, updatedAt: new Date(Date.now() - 61 * 60_000),
    } });
    await reconcileStaleNativeAiReplies();
    await expect(prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { id: job.id } })).resolves.toMatchObject({ status: "UNKNOWN", reason: "worker_interrupted_review_required" });
    await expect(prisma.message.findUniqueOrThrow({ where: { id: outbound.id } })).resolves.toMatchObject({ status: "FAILED", failureReason: expect.stringMatching(/check the native conversation/i) });
    await expect(prisma.conversation.findUniqueOrThrow({ where: { id: inbound.conversationId } })).resolves.toMatchObject({ chatbotPaused: true });
    await processNativeAiReply(tenantId, job.id);
    expect(external.run).not.toHaveBeenCalled();
    expect(external.publish).not.toHaveBeenCalled();
  });

  it.each(["agent-failure", "chat-cap"])("renews an expired native timed pause as indefinite handoff after %s", async reason => {
    await bind();
    const inbound = await ingestInboundChannelMessage(website());
    const job = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { tenantId_inboundMessageId: { tenantId, inboundMessageId: inbound.messageId } } });
    await prisma.conversation.update({ where: { id: inbound.conversationId }, data: { chatbotPaused: true, chatbotPausedUntil: new Date(Date.now() - 60_000) } });
    if (reason === "chat-cap") await prisma.tenant.update({ where: { id: tenantId }, data: { aiChatReplyCap: 0 } });
    else external.run.mockResolvedValueOnce({ reply: null, toolCalls: [], escalated: true });
    await processNativeAiReply(tenantId, job.id);
    await expect(prisma.conversation.findUniqueOrThrow({ where: { id: inbound.conversationId } })).resolves.toMatchObject({ chatbotPaused: true, chatbotPausedUntil: null });
    await expect(prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { id: job.id } })).resolves.toMatchObject({ status: reason === "chat-cap" ? "SKIPPED" : "FAILED" });
    expect(external.publish).not.toHaveBeenCalled();
    expect(external.notify).toHaveBeenCalledWith(expect.objectContaining({ type: "AI_HANDOFF", linkUrl: expect.stringContaining("channel=WEBCHAT") }));
  });

  it("keeps uncertain Instagram delivery durable and hands off before processing the next inbound", async () => {
    const accountId = `native-unknown-ig-${tenantId}`;
    await prisma.instagramAccount.create({ data: { tenantId, connected: true, igUserId: accountId, accessToken: "fixture-token-never-used" } });
    await bind(ConversationChannel.INSTAGRAM, accountId);
    const input = { tenantId, channel: ConversationChannel.INSTAGRAM, externalId: "fixture-unknown-user", receivingAccountId: accountId,
      providerMessageId: "native-unknown-first-mid", text: "A signed fixture question", nativeReplyEligible: true, inboundAt: new Date() };
    const inbound = await ingestInboundChannelMessage(input);
    const job = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { tenantId_inboundMessageId: { tenantId, inboundMessageId: inbound.messageId } } });
    await prisma.conversation.update({ where: { id: inbound.conversationId }, data: { chatbotPaused: true, chatbotPausedUntil: new Date(Date.now() - 60_000) } });
    external.ig.mockImplementationOnce(async (_tenant, _recipient, _reply, receivingAccountId, beforeSend) => {
      expect(receivingAccountId).toBe(accountId);
      expect(await beforeSend()).toBe(true);
      return { ok: false, error: "Fixture timeout after the provider may have accepted." };
    });
    await processNativeAiReply(tenantId, job.id);
    const unknown = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { id: job.id } });
    expect(unknown).toMatchObject({ status: "UNKNOWN", reason: "delivery_unconfirmed" });
    await expect(prisma.message.findUniqueOrThrow({ where: { id: unknown.outboundMessageId! } })).resolves.toMatchObject({ status: "FAILED", failureReason: expect.stringContaining("Check the native conversation") });
    await expect(prisma.conversation.findUniqueOrThrow({ where: { id: inbound.conversationId } })).resolves.toMatchObject({ chatbotPaused: true, chatbotPausedUntil: null });

    const next = await ingestInboundChannelMessage({ ...input, providerMessageId: "native-unknown-second-mid", inboundAt: new Date() });
    const nextJob = await prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { tenantId_inboundMessageId: { tenantId, inboundMessageId: next.messageId } } });
    await processNativeAiReply(tenantId, nextJob.id);
    await processNativeAiReply(tenantId, job.id);
    expect(external.run).toHaveBeenCalledTimes(1);
    expect(external.ig).toHaveBeenCalledTimes(1);
    await expect(prisma.nativeAiReplyJob.findUniqueOrThrow({ where: { id: nextJob.id } })).resolves.toMatchObject({ status: "SKIPPED" });
  });
});
