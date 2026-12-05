import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NativeAiReplyJob } from "@nexaflow/db";
import { channelProviderMessageId } from "../lib/channelMessageIdentity";

const m = vi.hoisted(() => ({
  jobUpdate: vi.fn(), jobFind: vi.fn(), binding: vi.fn(), messageFind: vi.fn(), messages: vi.fn(), create: vi.fn(), update: vi.fn(), updateMessages: vi.fn(), tenant: vi.fn(), chatUpdate: vi.fn(),
  access: vi.fn(), fingerprint: vi.fn(), paused: vi.fn(), count: vi.fn(), spend: vi.fn(), handoff: vi.fn(), runner: vi.fn(), ig: vi.fn(), fb: vi.fn(), web: vi.fn(), compliance: vi.fn(), emit: vi.fn(),
}));
vi.mock("@nexaflow/db", () => {
  const db = { nativeAiReplyJob: { updateMany: m.jobUpdate, findFirst: m.jobFind, update: vi.fn() }, aiAgentChannelBinding: { findFirst: m.binding },
    message: { findFirst: m.messageFind, findMany: m.messages, create: m.create, update: m.update, updateMany: m.updateMessages }, tenant: { findUnique: m.tenant }, conversation: { update: m.chatUpdate } };
  return { prisma: { ...db, $transaction: async (fn: (db: unknown) => Promise<unknown>) => fn(db) } };
});
vi.mock("./aiAgentChannelBinding.service", () => ({ isNativeAiChannel: (c: string) => ["INSTAGRAM", "FACEBOOK", "WEBCHAT"].includes(c), nativeAiAccess: m.access, getNativeAccountFingerprint: m.fingerprint }));
vi.mock("./chatbotPause.service", () => ({ isConversationChatbotPaused: m.paused }));
vi.mock("./aiLimits.service", () => ({ aiRepliesInChat: m.count, assertAiSpendAllowed: m.spend, chatCapReached: (n: number, cap: number | null) => cap != null && n >= cap, handChatToTeam: m.handoff }));
vi.mock("./aiAgentRunner.service", () => ({ runAgent: m.runner }));
vi.mock("./igSend.service", () => ({ sendInstagramReply: m.ig }));
vi.mock("./facebook.service", () => ({ sendFacebookReply: m.fb }));
vi.mock("./webchatStream.service", () => ({ publishWebchatMessage: m.web }));
vi.mock("./compliance.service", () => ({ enforceCompliance: m.compliance, ComplianceScope: { REPLY: "REPLY" } }));
vi.mock("../lib/realtime", () => ({ emitToConversation: m.emit }));
import { processNativeAiReply } from "./nativeAiReply.service";

let job: NativeAiReplyJob;
let human = false;
let latest = "inbound";
let version: Date;
beforeEach(() => {
  vi.resetAllMocks(); human = false; latest = "inbound"; version = new Date("2026-01-01T00:00:00Z");
  job = { id: "job", tenantId: "tenant", bindingId: "binding", bindingUpdatedAt: version, agentId: "agent", inboundMessageId: "inbound", channel: "INSTAGRAM", accountId: "IG1", accountFingerprint: "fp", inboundAt: new Date(), status: "PENDING", reason: null, outboundMessageId: null, createdAt: new Date(), updatedAt: new Date() };
  m.jobUpdate.mockImplementation(async ({ where, data }) => {
    const allowed = typeof where.status === "string" ? where.status === job.status : where.status.in.includes(job.status);
    if (!allowed) return { count: 0 }; Object.assign(job, data); return { count: 1 };
  });
  m.jobFind.mockImplementation(async ({ where }) => !where.status || where.status.in.includes(job.status) ? job : null);
  m.binding.mockImplementation(async () => ({ agent: { status: "ACTIVE", updatedAt: version } }));
  m.messageFind.mockImplementation(async ({ where }) => where.id ? {
    id: "inbound", content: "hello", createdAt: new Date(Date.now() - 100), mediaUrl: null, mediaType: null,
    metaMessageId: channelProviderMessageId("tenant", "INSTAGRAM", "IG1", "provider-inbound"),
    conversation: { id: "chat", channelUserId: "USER1", contact: { optedOut: false, phoneNumber: "instagram:IG1:USER1", channel: "INSTAGRAM" } },
  } : where.direction === "INBOUND" ? { id: latest } : human ? { id: "human-reply" } : null);
  m.messages.mockResolvedValue([{ direction: "INBOUND", content: "hello" }]);
  m.create.mockResolvedValue({ id: "prepared", createdAt: new Date() }); m.updateMessages.mockResolvedValue({ count: 1 });
  m.tenant.mockResolvedValue({ aiChatReplyCap: 1 }); m.access.mockResolvedValue(true); m.fingerprint.mockResolvedValue("fp");
  m.paused.mockResolvedValue(false); m.count.mockResolvedValue(0); m.spend.mockResolvedValue(undefined); m.web.mockResolvedValue(undefined);
  m.runner.mockResolvedValue({ reply: "Helpful reply", escalated: false, toolCalls: [] });
  m.ig.mockImplementation(async (_t, _u, _text, _account, beforeSend) => ({ ok: await beforeSend(), messageId: "provider-reply" }));
});

describe("explicit native channel AI routing", () => {
  it("uses only the receiving IG account and excludes its prepared row from cap=1", async () => {
    await processNativeAiReply("tenant", "job");
    expect(m.ig).toHaveBeenCalledWith("tenant", "USER1", "Helpful reply", "IG1", expect.any(Function));
    expect(m.runner).toHaveBeenCalledWith(expect.objectContaining({ allowedTools: ["TRANSFER_TO_HUMAN"], context: { channel: "INSTAGRAM" } }));
    expect(m.count).toHaveBeenLastCalledWith("tenant", "chat", expect.any(Date), "prepared");
    expect(job.status).toBe("SENT"); expect(m.fb).not.toHaveBeenCalled();
  });
  it("never runs a claimed inbound twice, including unknown delivery outcomes", async () => {
    m.ig.mockResolvedValue({ ok: false });
    await processNativeAiReply("tenant", "job"); await processNativeAiReply("tenant", "job");
    expect(job.status).toBe("UNKNOWN"); expect(m.runner).toHaveBeenCalledTimes(1); expect(m.ig).toHaveBeenCalledTimes(1);
    expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED", failureReason: expect.stringContaining("Check the native conversation") }) }));
    expect(m.handoff).toHaveBeenCalledExactlyOnceWith("tenant", "chat", "agent_failed", "INSTAGRAM");
  });
  it.each(["disabled", "disconnected", "paused", "old-session", "new-inbound", "human-reply"])("does no AI work for %s", async reason => {
    if (reason === "disabled") m.access.mockResolvedValue(false);
    if (reason === "disconnected") m.fingerprint.mockResolvedValue(null);
    if (reason === "paused") m.paused.mockResolvedValue(true);
    if (reason === "old-session") job.inboundAt = new Date(Date.now() - 86_400_001);
    if (reason === "new-inbound") latest = "newer";
    if (reason === "human-reply") human = true;
    await processNativeAiReply("tenant", "job");
    expect(m.runner).not.toHaveBeenCalled(); expect(m.ig).not.toHaveBeenCalled(); expect(job.status).toBe("SKIPPED");
  });
  it.each(["human", "new-inbound", "agent-edited", "pause"])("invalidates generated text after %s takeover", async reason => {
    m.runner.mockImplementation(async () => {
      if (reason === "human") human = true;
      if (reason === "new-inbound") latest = "newer";
      if (reason === "agent-edited") version = new Date(version.getTime() + 1);
      if (reason === "pause") m.paused.mockResolvedValue(true);
      return { reply: "Old response", escalated: false, toolCalls: [] };
    });
    await processNativeAiReply("tenant", "job"); expect(m.ig).not.toHaveBeenCalled(); expect(job.status).toBe("SKIPPED");
  });
  it("checks human takeover again after account validation immediately before provider POST", async () => {
    m.ig.mockImplementation(async (_t, _u, _text, _account, beforeSend) => { human = true; return { ok: await beforeSend() }; });
    await processNativeAiReply("tenant", "job"); expect(job.status).toBe("SKIPPED");
    expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: "FAILED", failureReason: expect.stringContaining("stopped") }) }));
  });
  it.each([{ escalated: true, toolCalls: [], reply: null }, { escalated: false, toolCalls: [{ tool: "TRANSFER_TO_HUMAN" }], reply: null }, { escalated: false, toolCalls: [], reply: "x".repeat(1001) }])("hands unavailable/unsupported AI output to human Inbox", async result => {
    m.runner.mockResolvedValue(result); await processNativeAiReply("tenant", "job");
    expect(m.handoff).toHaveBeenCalledWith("tenant", "chat", expect.stringMatching(/^agent_/), "INSTAGRAM"); expect(m.ig).not.toHaveBeenCalled();
  });
  it("pauses at the chat cap before calling the model", async () => {
    m.count.mockResolvedValue(1); await processNativeAiReply("tenant", "job");
    expect(m.handoff).toHaveBeenCalledWith("tenant", "chat", "chat_limit", "INSTAGRAM"); expect(m.runner).not.toHaveBeenCalled();
  });
});
