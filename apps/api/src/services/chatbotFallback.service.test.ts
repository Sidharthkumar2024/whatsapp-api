import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(), findBot: vi.fn(), chat: vi.fn(), claim: vi.fn(), teammate: vi.fn(), configured: vi.fn(), spend: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({ prisma: {
  chatbotFlow: { findMany: mocks.findMany, findFirst: mocks.findBot },
  conversation: { findFirst: mocks.chat, updateMany: mocks.claim },
  message: { findFirst: mocks.teammate },
} }));
vi.mock("./ai.service", () => ({ classifyIntent: vi.fn(), hasConfiguredAiClient: mocks.configured }));
vi.mock("./aiLimits.service", () => ({ assertAiSpendAllowed: mocks.spend }));
vi.mock("./inboxAutoReply.service", () => ({ renderAutoReply: (text: string, name: string) => text.replace("{{name}}", name) }));

import { findBotByIntent, intentLabels, maybeSendChatbotFallback } from "./chatbotFallback.service";

const bots = [{ id: "a", name: "Prices", triggerKeywords: ["price"] }, { id: "b", name: "Timings", triggerKeywords: [] }];
const chat = { tenantId: "t1", contactId: "c1", conversationId: "v1" };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.configured.mockReturnValue(true);
  mocks.spend.mockResolvedValue(undefined);
  mocks.findMany.mockResolvedValue(bots);
  mocks.findBot.mockResolvedValue({ fallbackMessage: "Sorry {{name}}" });
  mocks.chat.mockResolvedValue({ lastFallbackReplyAt: null, contact: { name: "Asha", optedOut: false } });
  mocks.claim.mockResolvedValue({ count: 1 });
  mocks.teammate.mockResolvedValue(null);
});

describe("AI intent", () => {
  const ask = (intent: string, confidence = 0.9) =>
    findBotByIntent({ tenantId: "t1", text: "how much" }, vi.fn().mockResolvedValue({ intent, confidence, reasoning: "" }));

  it("picks this account's active bot whose topic fits", async () => {
    expect(await ask(intentLabels(bots)[0])).toBe("a");
    expect(mocks.findMany.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", isActive: true, aiIntentEnabled: true });
  });
  it("starts nothing when unsure or unknown", async () => {
    expect(await ask("unknown")).toBeNull();
    expect(await ask(intentLabels(bots)[0], 0.3)).toBeNull();
  });
  it("does nothing without AI, over the spending limit, or when AI fails", async () => {
    const classify = vi.fn().mockRejectedValue(new Error("down"));
    expect(await findBotByIntent({ tenantId: "t1", text: "x" }, classify)).toBeNull();
    classify.mockClear();
    mocks.spend.mockRejectedValue(new Error("limit"));
    expect(await findBotByIntent({ tenantId: "t1", text: "x" }, classify)).toBeNull();
    mocks.configured.mockReturnValue(false);
    expect(await findBotByIntent({ tenantId: "t1", text: "x" }, classify)).toBeNull();
    expect(classify).not.toHaveBeenCalled();
  });
});

describe("fallback message", () => {
  it("sends once and claims the slot for this chat", async () => {
    const send = vi.fn().mockResolvedValue({});
    expect(await maybeSendChatbotFallback(chat, { send })).toBe(true);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", conversationId: "v1", body: "Sorry Asha" }));
  });
  it("stays quiet for opted-out people, a teammate in the chat, or a recent fallback", async () => {
    const send = vi.fn();
    mocks.chat.mockResolvedValueOnce({ lastFallbackReplyAt: null, contact: { name: "A", optedOut: true } });
    expect(await maybeSendChatbotFallback(chat, { send })).toBe(false);
    mocks.teammate.mockResolvedValueOnce({ id: "m" });
    expect(await maybeSendChatbotFallback(chat, { send })).toBe(false);
    mocks.claim.mockResolvedValueOnce({ count: 0 });
    expect(await maybeSendChatbotFallback(chat, { send })).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  it("gives the slot back when sending fails", async () => {
    expect(await maybeSendChatbotFallback(chat, { send: vi.fn().mockRejectedValue(new Error("no")) })).toBe(false);
    expect(mocks.claim).toHaveBeenCalledTimes(2);
  });
});
