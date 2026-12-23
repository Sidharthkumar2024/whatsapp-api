import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma, ConversationChannel } from "@nexaflow/db";
const external = vi.hoisted(() => ({ fetch: vi.fn(), flags: { aiAgents: true, flows: true, aiStudio: true, channelInstagram: true, channelMessenger: true, channelWebchat: true } }));
vi.mock("./features.service", () => ({ getTenantFeatures: async () => external.flags }));
vi.mock("./routing.service", () => ({ pickNextAgent: async () => null }));
vi.mock("../lib/realtime", () => ({ emitToConversation: vi.fn() }));
vi.mock("../lib/tokenCrypto", () => ({ decryptTokenIfNeeded: (value: string) => value }));
vi.mock("./aiAgentRunner.service", () => ({ runAgent: vi.fn(() => { throw new Error("No model calls in comment continuation database tests."); }) }));
import { createRule } from "./instagram.service";
import { handleCommentEvent, type CommentEvent } from "./commentAutomation.service";
import { processEnhancedCommentReply } from "./enhancedCommentAutomation.service";
import { consumeNativeCommentContinuation, nativeCommentContinuationCandidates } from "./commentContinuation.service";
import { ingestInboundChannelMessage } from "./channelIngest.service";

describe.skipIf(process.env.NEXAFLOW_NATIVE_AI_DB_TEST !== "1")("Comment automation and native continuation on isolated PostgreSQL", () => {
  const prefix = `comment-native-fixture-${randomUUID()}`;
  const tenants = new Set<string>();
  let tenantId = "";
  let agentId = "";
  let pageId = "";
  let event: CommentEvent;
  let privateId = "";
  let recipientId = "";
  let privateResponse: Record<string, unknown>;

  beforeAll(() => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (url.hostname !== "127.0.0.1" || !url.port || !/^\/nexaflow_(?:native_ai_[a-z\d_]+|calling_test_wa)$/.test(url.pathname)) throw new Error("An explicitly isolated local native AI test database is required.");
    for (const override of [process.env.DATABASE_URL_POOLED, process.env.DATABASE_URL_READ]) if (override && new URL(override).href !== url.href) throw new Error("Comment test database overrides must use the same isolated test database.");
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    external.flags = { aiAgents: true, flows: true, aiStudio: true, channelInstagram: true, channelMessenger: true, channelWebchat: true };
    tenantId = (await prisma.tenant.create({ data: { name: prefix, type: "BUSINESS", status: "ACTIVE" } })).id;
    tenants.add(tenantId);
    agentId = (await prisma.aiAgent.create({ data: { tenantId, name: "Comment fixture bot", persona: "Fixture only.", status: "ACTIVE" } })).id;
    pageId = `PAGE_${tenantId}`; recipientId = `PSID_${tenantId}`; privateId = `private_${tenantId}`;
    await prisma.socialAccount.create({ data: { tenantId, platform: "FACEBOOK", status: "CONNECTED", externalId: pageId, handle: "Fixture Page", accessToken: "comment-fixture-token-no-provider" } });
    await prisma.aiAgentChannelBinding.create({ data: { tenantId, agentId, channel: "FACEBOOK", accountId: pageId, enabled: true } });
    event = { platform: "FACEBOOK", accountId: pageId, commentId: `comment_${tenantId}`, postId: `post_${tenantId}`, text: "price", senderId: `raw_comment_user_${tenantId}`, senderName: "Fixture Customer" };
    privateResponse = { recipient_id: recipientId, message_id: privateId };
    external.fetch.mockImplementation(async (_input: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === "POST"
      ? String(_input).endsWith("/messages") ? privateResponse : String(_input).endsWith("/comments") ? { id: `public_${tenantId}` } : { success: true }
      : { id: pageId }), { status: 200 }));
    vi.stubGlobal("fetch", external.fetch);
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    for (const id of tenants) {
      await prisma.commentContinuation.deleteMany({ where: { tenantId: id } });
      await prisma.commentReplyLog.deleteMany({ where: { tenantId: id } });
      await prisma.instagramAutoReply.deleteMany({ where: { tenantId: id } });
      await prisma.instagramAccount.deleteMany({ where: { tenantId: id } });
      await prisma.socialAccount.deleteMany({ where: { tenantId: id } });
      await prisma.tenant.deleteMany({ where: { id, name: prefix } });
    }
    tenants.clear();
  });
  afterAll(() => prisma.$disconnect());

  async function rule(overrides: Record<string, unknown> = {}) {
    return createRule(tenantId, { name: "Native comment fixture", trigger: "COMMENT", replyVia: "DM", platform: "FACEBOOK", keywords: ["price"], responseText: "Reply yes for our prices.",
      continuationType: "AI_AGENT", continuationTargetId: agentId, autoHide: true, autoLike: true, publicReply: "Sent a private message.", oncePerSender: true, ...overrides });
  }
  async function queued() {
    await rule();
    await expect(handleCommentEvent(event)).resolves.toMatchObject({ status: "queued", tenantId });
    return prisma.commentReplyLog.findUniqueOrThrow({ where: { platform_commentId: { platform: event.platform, commentId: event.commentId } } });
  }
  async function inbound(senderId = recipientId, replyToProviderMessageId?: string) {
    const providerMessageId = `dm_${randomUUID()}`;
    const inboundAt = new Date();
    const result = await ingestInboundChannelMessage({ tenantId, channel: ConversationChannel.FACEBOOK, externalId: senderId, receivingAccountId: pageId, providerMessageId, text: "yes", inboundAt, nativeReplyEligible: true });
    return { ...result, input: { tenantId, channel: "FACEBOOK" as const, accountId: pageId, providerRecipientId: senderId, inboundMessageId: result.messageId, providerMessageId, inboundAt, ...(replyToProviderMessageId ? { replyToProviderMessageId } : {}) } };
  }

  it("queues enhanced work without provider writes, confirms each action once and waits for a genuine reply", async () => {
    const log = await queued();
    expect(external.fetch).not.toHaveBeenCalled();
    expect(await prisma.contact.count({ where: { tenantId } })).toBe(0);
    expect(await prisma.nativeAiReplyJob.count({ where: { tenantId } })).toBe(0);
    await Promise.all([processEnhancedCommentReply(tenantId, log.id), processEnhancedCommentReply(tenantId, log.id)]);
    const finished = await prisma.commentReplyLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(finished).toMatchObject({ status: "SENT", processingStatus: "COMPLETE" });
    expect(finished.actionResults).toMatchObject([{ kind: "private", status: "CONFIRMED" }, { kind: "continuation", status: "CONFIRMED" }, { kind: "public", status: "CONFIRMED" }, { kind: "hide", status: "CONFIRMED" }, { kind: "like", status: "CONFIRMED" }]);
    expect(external.fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(4);
    const pending = await prisma.commentContinuation.findUniqueOrThrow({ where: { replyLogId: log.id } });
    expect(pending).toMatchObject({ status: "WAITING_REPLY", accountId: pageId, recipientId, privateReplyMessageId: privateId });
    expect(pending.recipientId).not.toBe(event.senderId);
    expect(await prisma.contact.count({ where: { tenantId } })).toBe(0);
    await expect(handleCommentEvent(event)).resolves.toMatchObject({ status: "duplicate" });
    await processEnhancedCommentReply(tenantId, log.id);
    expect(external.fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(4);
  });

  it("consumes the confirmed native recipient once and never infers a Messenger identity from the public commenter", async () => {
    const log = await queued(); await processEnhancedCommentReply(tenantId, log.id);
    const wrong = await inbound(event.senderId);
    expect(await nativeCommentContinuationCandidates(prisma, wrong.input)).toBe(false);
    await expect(prisma.$transaction(tx => consumeNativeCommentContinuation(tx, wrong.input))).resolves.toBeNull();
    const actual = await inbound();
    expect(await nativeCommentContinuationCandidates(prisma, actual.input)).toBe(true);
    await expect(prisma.$transaction(tx => consumeNativeCommentContinuation(tx, actual.input))).resolves.toMatchObject({ kind: "AI_AGENT", targetId: agentId });
    await expect(prisma.$transaction(tx => consumeNativeCommentContinuation(tx, actual.input))).resolves.toBeNull();
    await expect(prisma.commentContinuation.findUniqueOrThrow({ where: { replyLogId: log.id } })).resolves.toMatchObject({ status: "CLAIMED", claimedInboundMessageId: actual.messageId });
    expect(await prisma.message.count({ where: { conversationId: actual.conversationId, direction: "OUTBOUND", content: "Reply yes for our prices.", inboxHumanReply: false } })).toBe(1);
  });

  it("keeps incomplete private acknowledgements unarmed, skips the misleading public note and never retries the write", async () => {
    const log = await queued(); privateResponse = { message_id: privateId };
    await processEnhancedCommentReply(tenantId, log.id);
    const finished = await prisma.commentReplyLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(finished).toMatchObject({ status: "FAILED", processingStatus: "COMPLETE" });
    expect(finished.actionResults).toMatchObject([{ kind: "private", status: "UNKNOWN" }, { kind: "public", status: "SKIPPED" }, { kind: "hide", status: "CONFIRMED" }, { kind: "like", status: "CONFIRMED" }]);
    expect(await prisma.commentContinuation.count({ where: { tenantId } })).toBe(0);
    const count = external.fetch.mock.calls.length;
    await processEnhancedCommentReply(tenantId, log.id);
    expect(external.fetch).toHaveBeenCalledTimes(count);
  });

  it("does not write to Meta after a queued rule is disabled", async () => {
    const log = await queued();
    await prisma.instagramAutoReply.update({ where: { id: log.ruleId! }, data: { enabled: false } });
    await processEnhancedCommentReply(tenantId, log.id);
    expect(external.fetch).not.toHaveBeenCalled();
    await expect(prisma.commentReplyLog.findUniqueOrThrow({ where: { id: log.id } })).resolves.toMatchObject({ status: "FAILED", processingStatus: "COMPLETE" });
    expect(await prisma.commentContinuation.count({ where: { tenantId } })).toBe(0);
  });

  it("rejects Instagram auto-like and refuses native continuation with a WhatsApp link", async () => {
    await expect(rule({ platform: "INSTAGRAM", autoLike: true })).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("Facebook") });
    await expect(rule({ waNumberId: "not-a-workspace-number" })).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining("native chatbot") });
    expect(await prisma.instagramAutoReply.count({ where: { tenantId } })).toBe(0);
  });

  it("invalidates a pending target after account credentials are replaced", async () => {
    const log = await queued(); await processEnhancedCommentReply(tenantId, log.id);
    await prisma.socialAccount.updateMany({ where: { tenantId, externalId: pageId }, data: { accessToken: "replaced-fixture-token-no-provider" } });
    const actual = await inbound();
    await expect(prisma.$transaction(tx => consumeNativeCommentContinuation(tx, actual.input))).resolves.toMatchObject({ kind: "BLOCKED", reason: "comment_continuation_unavailable" });
    await expect(prisma.commentContinuation.findUniqueOrThrow({ where: { replyLogId: log.id } })).resolves.toMatchObject({ status: "INVALID" });
  });

  it("executes Instagram hide with its supported parameter and never issues an Instagram like", async () => {
    const igId = `IG_${tenantId}`;
    await prisma.instagramAccount.create({ data: { tenantId, connected: true, igUserId: igId, pageId, accessToken: "comment-instagram-fixture-token" } });
    await rule({ platform: "INSTAGRAM", continuationType: "NONE", continuationTargetId: null, autoLike: false, replyVia: "COMMENT", publicReply: null });
    const igEvent = { ...event, platform: "INSTAGRAM" as const, accountId: igId };
    external.fetch.mockImplementation(async (input: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === "POST"
      ? String(input).endsWith("/replies") ? { id: `public_ig_${tenantId}` } : { success: true }
      : { id: pageId, instagram_business_account: { id: igId } }), { status: 200 }));
    await expect(handleCommentEvent(igEvent)).resolves.toMatchObject({ status: "queued" });
    const log = await prisma.commentReplyLog.findUniqueOrThrow({ where: { platform_commentId: { platform: "INSTAGRAM", commentId: event.commentId } } });
    await processEnhancedCommentReply(tenantId, log.id);
    await expect(prisma.commentReplyLog.findUniqueOrThrow({ where: { id: log.id } })).resolves.toMatchObject({ status: "SENT" });
    const posts = external.fetch.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(2);
    expect(posts.some(([url]) => String(url).endsWith("/likes"))).toBe(false);
    expect(JSON.parse(posts[1][1]!.body as string)).toEqual({ hide: true });
  });

  it("records a failed public note separately while preserving a confirmed private continuation", async () => {
    const log = await queued();
    external.fetch.mockImplementation(async (input: string, init?: RequestInit) => {
      if (init?.method !== "POST") return new Response(JSON.stringify({ id: pageId }));
      if (String(input).endsWith("/messages")) return new Response(JSON.stringify(privateResponse));
      if (String(input).endsWith("/comments")) return new Response(JSON.stringify({ error: { message: "Fixture permission rejection" } }), { status: 403 });
      return new Response(JSON.stringify({ success: true }));
    });
    await processEnhancedCommentReply(tenantId, log.id);
    const result = await prisma.commentReplyLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(result.status).toBe("FAILED");
    expect(result.actionResults).toMatchObject([{ kind: "private", status: "CONFIRMED" }, { kind: "continuation", status: "CONFIRMED" }, { kind: "public", status: "FAILED" }, { kind: "hide", status: "CONFIRMED" }, { kind: "like", status: "CONFIRMED" }]);
    await expect(prisma.commentContinuation.findUniqueOrThrow({ where: { replyLogId: log.id } })).resolves.toMatchObject({ status: "WAITING_REPLY" });
    const count = external.fetch.mock.calls.length;
    await processEnhancedCommentReply(tenantId, log.id);
    expect(external.fetch).toHaveBeenCalledTimes(count);
  });

  it("rechecks account disconnection after provider identity lookup and before every write", async () => {
    const log = await queued();
    external.fetch.mockImplementationOnce(async () => {
      await prisma.socialAccount.updateMany({ where: { tenantId, externalId: pageId }, data: { status: "DISCONNECTED" } });
      return new Response(JSON.stringify({ id: pageId }));
    });
    await processEnhancedCommentReply(tenantId, log.id);
    expect(external.fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
    const result = await prisma.commentReplyLog.findUniqueOrThrow({ where: { id: log.id } });
    expect(result.status).toBe("FAILED");
    expect(result.actionResults).toMatchObject([{ kind: "private", status: "SKIPPED" }, { kind: "public", status: "SKIPPED" }, { kind: "hide", status: "SKIPPED" }, { kind: "like", status: "SKIPPED" }]);
    expect(await prisma.commentContinuation.count({ where: { tenantId } })).toBe(0);
  });
});
