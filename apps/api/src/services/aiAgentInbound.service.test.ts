import { beforeEach, describe, expect, it, vi } from "vitest";

// T-052 slice 4 — inbound auto-reply helper. We mock the runner, the
// default-agent lookup, the WhatsApp send, the throttle, and wallet
// debit so we can exercise each gate independently.

const mocks = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(),
  contactFindUnique: vi.fn(),
  pausedChat: vi.fn(),
  conversationSender: vi.fn(),
  findNumber: vi.fn(),
  messageFindMany: vi.fn(),
  messageCreate: vi.fn(),
  runAgent: vi.fn(),
  getDefaultAgent: vi.fn(),
  sendWhatsAppText: vi.fn(),
  canSendNow: vi.fn(),
  recordSend: vi.fn(),
  assertCanAffordMessage: vi.fn(),
  debitMessage: vi.fn(),
  decryptTokenIfNeeded: vi.fn(),
  dispatchAgentTool: vi.fn(),
  aiReplies: vi.fn(),
  assertSpend: vi.fn(),
  handOff: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findUnique: mocks.tenantFindUnique },
    contact: { findUnique: mocks.contactFindUnique },
    conversation: { findFirst: (args: { where: { chatbotPaused?: boolean } }) => (
      args.where.chatbotPaused ? mocks.pausedChat(args) : mocks.conversationSender(args)
    ) },
    wabaNumber: { findFirst: mocks.findNumber },
    message: {
      findMany: mocks.messageFindMany,
      create: mocks.messageCreate,
    },
  },
}));

const fallbackTemplate = vi.hoisted(() => vi.fn());
vi.mock("./conversationTemplate.service", () => ({ prepareApprovedTextTemplate: fallbackTemplate }));
vi.mock("./aiAgentRunner.service", () => ({ runAgent: mocks.runAgent }));
vi.mock("./aiAgent.service", () => ({ getDefaultAgent: mocks.getDefaultAgent }));
vi.mock("./whatsapp", () => ({ sendWhatsAppText: mocks.sendWhatsAppText }));
vi.mock("./sendThrottle.service", () => ({
  canSendNow: mocks.canSendNow,
  recordSend: mocks.recordSend,
}));
vi.mock("./billing.service", () => ({
  assertCanAffordMessage: mocks.assertCanAffordMessage,
  debitMessage: mocks.debitMessage,
}));
vi.mock("../lib/tokenCrypto", () => ({
  decryptTokenIfNeeded: mocks.decryptTokenIfNeeded,
}));
vi.mock("./aiAgentTool.service", () => ({
  dispatchAgentTool: mocks.dispatchAgentTool,
}));
vi.mock("./aiLimits.service", () => ({
  aiRepliesInChat: mocks.aiReplies,
  assertAiSpendAllowed: mocks.assertSpend,
  chatCapReached: (sent: number, cap: number | null | undefined) => cap != null && sent >= cap,
  handChatToTeam: mocks.handOff,
}));

import { maybeRunDefaultAgentReply } from "./aiAgentInbound.service";

const baseInput = {
  tenantId: "tenant_1",
  contactId: "contact_1",
  conversationId: "conv_1",
  text: "what hours are you open?",
};

const tenantOk = {
  aiAgentAutoReply: true,
  wabaPhoneNumber: "phone_1",
  wabaAccessToken: "enc:token",
};

const agentOk = {
  id: "agent_1",
  name: "Sales Bot",
  status: "ACTIVE",
};

const contactOk = { phoneNumber: "+1555", optedOut: false };

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  // Sensible defaults — each gate test overrides as needed.
  mocks.tenantFindUnique.mockResolvedValue(tenantOk);
  mocks.getDefaultAgent.mockResolvedValue(agentOk);
  mocks.contactFindUnique.mockResolvedValue(contactOk);
  mocks.pausedChat.mockResolvedValue(null);
  mocks.conversationSender.mockResolvedValue({ wabaNumberId: null });
  mocks.findNumber.mockResolvedValue(null);
  mocks.messageFindMany.mockResolvedValue([
    { direction: "INBOUND", content: "what hours" },
  ]);
  mocks.canSendNow.mockResolvedValue({ allowed: true });
  mocks.assertCanAffordMessage.mockResolvedValue(undefined);
  mocks.decryptTokenIfNeeded.mockReturnValue("decrypted-token");
  mocks.sendWhatsAppText.mockResolvedValue("meta_msg_1");
  mocks.recordSend.mockResolvedValue(undefined);
  mocks.debitMessage.mockResolvedValue(undefined);
  mocks.messageCreate.mockResolvedValue({});
  mocks.runAgent.mockResolvedValue({
    reply: "We are open 9-5 Mon-Fri",
    toolCalls: [],
    citations: [],
    escalated: false,
    escalationBehavior: null,
    modelUsed: "m",
    providerUsed: "anthropic",
    reason: "ok",
  });
});

describe("maybeRunDefaultAgentReply — gates", () => {
  it("skips automatic AI before generation or provider send if the conversation is paused", async () => {
    mocks.pausedChat.mockResolvedValue({ id: baseInput.conversationId });
    await expect(maybeRunDefaultAgentReply(baseInput)).resolves.toEqual({ fired: false, reason: "skipped_chatbot_paused" });
    expect(mocks.runAgent).not.toHaveBeenCalled();
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("rechecks pause after the model returns and before releasing a reply", async () => {
    mocks.pausedChat.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: baseInput.conversationId });
    await expect(maybeRunDefaultAgentReply(baseInput)).resolves.toEqual({ fired: false, reason: "skipped_chatbot_paused" });
    expect(mocks.runAgent).toHaveBeenCalledOnce();
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
    expect(mocks.dispatchAgentTool).not.toHaveBeenCalled();
  });
  it("skips when tenant.aiAgentAutoReply is false", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      ...tenantOk,
      aiAgentAutoReply: false,
    });
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out).toEqual({ fired: false, reason: "skipped_autoreply_off" });
    expect(mocks.runAgent).not.toHaveBeenCalled();
  });

  it("skips when no default agent is configured", async () => {
    mocks.getDefaultAgent.mockResolvedValue(null);
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out).toEqual({ fired: false, reason: "skipped_no_default_agent" });
    expect(mocks.runAgent).not.toHaveBeenCalled();
  });

  it("skips when contact is opted out", async () => {
    mocks.contactFindUnique.mockResolvedValue({
      ...contactOk,
      optedOut: true,
    });
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out.fired).toBe(false);
    expect(out.reason).toBe("skipped_contact_opted_out");
    expect(mocks.runAgent).not.toHaveBeenCalled();
  });

  it("skips when WABA isn't configured", async () => {
    mocks.tenantFindUnique.mockResolvedValue({
      ...tenantOk,
      wabaPhoneNumber: null,
    });
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out.reason).toBe("skipped_no_waba");
    expect(mocks.runAgent).not.toHaveBeenCalled();
  });

  it("skips when throttled", async () => {
    mocks.canSendNow.mockResolvedValue({ allowed: false, reason: "rate-limit" });
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out.reason).toBe("skipped_throttled");
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("skips when wallet has 402 (unfunded)", async () => {
    const { ApiError } = await import("@nexaflow/shared");
    mocks.assertCanAffordMessage.mockRejectedValue(
      new ApiError("PAYMENT_REQUIRED" as never, 402, "Wallet empty"),
    );
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out.reason).toBe("skipped_unfunded");
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("skips when token decryption fails", async () => {
    mocks.decryptTokenIfNeeded.mockReturnValue(null);
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out.reason).toBe("skipped_token_decrypt_failed");
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("follows the agent's fallback: hand over, send the template text, or stay silent", async () => {
    const failed = { reply: null, toolCalls: [], citations: [], escalated: true, modelUsed: null, providerUsed: null, reason: "fallback_llm_error" };
    mocks.runAgent.mockResolvedValue({ ...failed, escalationBehavior: "SILENT" });
    await maybeRunDefaultAgentReply(baseInput);
    expect(mocks.handOff).not.toHaveBeenCalled();

    mocks.getDefaultAgent.mockResolvedValue({ id: "agent_1", name: "Bot", fallbackTemplateId: "tpl_1" });
    mocks.runAgent.mockResolvedValue({ ...failed, escalationBehavior: "SEND_TEMPLATE" });
    fallbackTemplate.mockResolvedValue({ content: "We will reply soon." });
    await maybeRunDefaultAgentReply(baseInput);
    expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(expect.objectContaining({ body: "We will reply soon." }));
    expect(mocks.handOff).toHaveBeenCalledTimes(1);

    mocks.sendWhatsAppText.mockClear();
    fallbackTemplate.mockRejectedValue(new Error("gone"));
    await maybeRunDefaultAgentReply(baseInput);
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
    expect(mocks.handOff).toHaveBeenCalledTimes(2);
  });

  it("stops the bot after it transfers the chat to a person", async () => {
    mocks.runAgent.mockResolvedValue({ reply: "A teammate will help you.", toolCalls: [{ tool: "TRANSFER_TO_HUMAN", arguments: {} }], citations: [], escalated: false, escalationBehavior: null, modelUsed: "m", providerUsed: "anthropic", reason: "ok" });
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out.fired).toBe(true);
    expect(mocks.handOff).toHaveBeenCalledWith(baseInput.tenantId, baseInput.conversationId, "agent_escalated");
  });

  it("still gives the chat to the team when the last reply cannot be sent", async () => {
    mocks.runAgent.mockResolvedValue({ reply: "A teammate will help you.", toolCalls: [{ tool: "TRANSFER_TO_HUMAN", arguments: {} }], citations: [], escalated: false, escalationBehavior: null, modelUsed: "m", providerUsed: "anthropic", reason: "ok" });
    mocks.assertCanAffordMessage.mockRejectedValueOnce(new Error("database is down"));
    await expect(maybeRunDefaultAgentReply(baseInput)).rejects.toThrow("database is down");
    expect(mocks.handOff).toHaveBeenCalledWith(baseInput.tenantId, baseInput.conversationId, "agent_escalated");
  });

  it("skips when the agent escalates instead of replying", async () => {
    mocks.runAgent.mockResolvedValue({
      reply: null,
      toolCalls: [],
      citations: [],
      escalated: true,
      escalationBehavior: "ESCALATE_TO_HUMAN",
      modelUsed: null,
      providerUsed: null,
      reason: "fallback_llm_error",
    });
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out.reason).toBe("skipped_agent_escalated");
    expect(out.fired).toBe(false);
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("skips when the agent returns an empty reply (no tool, no text)", async () => {
    mocks.runAgent.mockResolvedValue({
      reply: "   ",
      toolCalls: [],
      citations: [],
      escalated: false,
      escalationBehavior: null,
      modelUsed: "m",
      providerUsed: "anthropic",
      reason: "ok",
    });
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out.reason).toBe("skipped_agent_empty_reply");
  });

  it("marks send_failed when sendWhatsAppText throws", async () => {
    mocks.sendWhatsAppText.mockRejectedValue(new Error("meta 500"));
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out.reason).toBe("send_failed");
    // recordSend / debitMessage must NOT run on send failure
    expect(mocks.recordSend).not.toHaveBeenCalled();
    expect(mocks.debitMessage).not.toHaveBeenCalled();
  });
});

describe("maybeRunDefaultAgentReply — happy path", () => {
  it("uses the conversation's secondary number for delivery, throttling and its Inbox message", async () => {
    mocks.conversationSender.mockResolvedValue({ wabaNumberId: "secondary" });
    mocks.findNumber.mockResolvedValue({ phoneNumberId: "phone_2", accessToken: "secondary-token", status: "ACTIVE" });

    await expect(maybeRunDefaultAgentReply(baseInput)).resolves.toMatchObject({ fired: true });

    expect(mocks.conversationSender).toHaveBeenCalledWith(expect.objectContaining({ where: {
      id: "conv_1", tenantId: "tenant_1", contactId: "contact_1", channel: "WHATSAPP",
    } }));
    expect(mocks.findNumber).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "secondary", tenantId: "tenant_1" } }));
    expect(mocks.sendWhatsAppText).toHaveBeenCalledWith(expect.objectContaining({ phoneNumberId: "phone_2", accessToken: "decrypted-token" }));
    expect(mocks.canSendNow).toHaveBeenCalledWith("tenant_1", { phoneNumberId: "phone_2" });
    expect(mocks.recordSend).toHaveBeenCalledWith("tenant_1", { phoneNumberId: "phone_2" });
    expect(mocks.messageCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ conversationId: "conv_1" }) }));
  });

  it("skips a disabled secondary number without falling back to the primary sender", async () => {
    mocks.conversationSender.mockResolvedValue({ wabaNumberId: "disabled-secondary" });
    mocks.findNumber.mockResolvedValue({ status: "DISABLED" });

    await expect(maybeRunDefaultAgentReply(baseInput)).resolves.toEqual({ fired: false, reason: "skipped_no_waba" });
    expect(mocks.runAgent).not.toHaveBeenCalled();
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("sends the reply and writes an OUTBOUND aiGenerated Message", async () => {
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out.fired).toBe(true);
    expect(out.reason).toBe("ok_sent");
    expect(out.reply).toBe("We are open 9-5 Mon-Fri");
    expect(out.metaMessageId).toBe("meta_msg_1");
    expect(out.agentId).toBe("agent_1");

    // Phone number stripped of + per Meta API rules
    expect(mocks.sendWhatsAppText.mock.calls[0][0].to).toBe("1555");
    expect(mocks.sendWhatsAppText.mock.calls[0][0].body).toBe(
      "We are open 9-5 Mon-Fri",
    );

    expect(mocks.recordSend).toHaveBeenCalledTimes(1);
    expect(mocks.debitMessage).toHaveBeenCalledWith(
      "tenant_1",
      "meta_msg_1",
      { reason: expect.stringContaining("Sales Bot"), metaBillingDirect: false },
    );

    const msgData = mocks.messageCreate.mock.calls[0][0].data;
    expect(msgData.direction).toBe("OUTBOUND");
    expect(msgData.aiGenerated).toBe(true);
    expect(msgData.content).toBe("We are open 9-5 Mon-Fri");
  });

  it("dispatches tool calls (in background) when the agent returns any", async () => {
    mocks.runAgent.mockResolvedValue({
      reply: "noted",
      toolCalls: [{ tool: "CREATE_LEAD", arguments: { title: "Sid" } }],
      citations: [],
      escalated: false,
      escalationBehavior: null,
      modelUsed: "m",
      providerUsed: "anthropic",
      reason: "ok",
    });
    mocks.dispatchAgentTool.mockResolvedValue({
      ok: true,
      tool: "CREATE_LEAD",
      result: { leadId: "lead_1" },
    });

    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out.fired).toBe(true);
    // Tool dispatch is fire-and-forget — let the microtask queue drain
    // so the mock's call count stabilizes before we assert.
    await new Promise((resolve) => setImmediate(resolve));
    expect(mocks.dispatchAgentTool).toHaveBeenCalledTimes(1);
    expect(mocks.dispatchAgentTool.mock.calls[0][0].tenantId).toBe("tenant_1");
    expect(mocks.dispatchAgentTool.mock.calls[0][0].allowedTools).toEqual([
      "CREATE_LEAD",
    ]);
  });

  it("synthesizes a conversation from the input text when no Message rows exist", async () => {
    mocks.messageFindMany.mockResolvedValue([]); // empty conversation
    await maybeRunDefaultAgentReply(baseInput);
    expect(mocks.runAgent.mock.calls[0][0].conversation).toEqual([
      { role: "user", content: "what hours are you open?" },
    ]);
  });
});

describe("AI limits (ADR-077)", () => {
  it("hands the chat to the team after the per-chat AI reply limit", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ ...tenantOk, aiChatReplyCap: 3 });
    mocks.aiReplies.mockResolvedValue(3);
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out).toMatchObject({ fired: false, reason: "skipped_ai_chat_limit" });
    expect(mocks.aiReplies).toHaveBeenCalledWith("tenant_1", "conv_1");
    expect(mocks.handOff).toHaveBeenCalledWith("tenant_1", "conv_1", "chat_limit");
    expect(mocks.runAgent).not.toHaveBeenCalled();
    expect(mocks.sendWhatsAppText).not.toHaveBeenCalled();
  });

  it("hands the chat to the team when the monthly AI limit is reached", async () => {
    const { ApiError, ErrorCodes } = await import("@nexaflow/shared");
    mocks.assertSpend.mockRejectedValue(new ApiError(ErrorCodes.QUOTA_EXCEEDED, 402, "limit"));
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out).toMatchObject({ fired: false, reason: "skipped_ai_spend_limit" });
    expect(mocks.handOff).toHaveBeenCalledWith("tenant_1", "conv_1", "monthly_limit");
    expect(mocks.runAgent).not.toHaveBeenCalled();
  });

  it("does not count replies when there is no per-chat limit", async () => {
    mocks.runAgent.mockResolvedValue({ reply: null, toolCalls: [], citations: [], escalated: true });
    await maybeRunDefaultAgentReply(baseInput);
    expect(mocks.aiReplies).not.toHaveBeenCalled();
    expect(mocks.runAgent).toHaveBeenCalled();
  });
});

describe("actions and the AI Receptionist (ADR-143)", () => {
  const run = (over: object) => ({ reply: null, toolCalls: [], citations: [], escalated: false, escalationBehavior: null, modelUsed: "m", providerUsed: "anthropic", reason: "ok", ...over });
  const book = { tool: "BOOK_APPOINTMENT", arguments: { serviceId: "s1" } };

  it("tells the customer what happened after an action that came without words", async () => {
    mocks.runAgent.mockResolvedValueOnce(run({ toolCalls: [book] })).mockResolvedValueOnce(run({ reply: "Booked for 5 PM." }));
    mocks.dispatchAgentTool.mockResolvedValue({ ok: true, tool: "BOOK_APPOINTMENT", result: { appointmentId: "a1" } });
    const out = await maybeRunDefaultAgentReply(baseInput);
    expect(out).toMatchObject({ fired: true, reply: "Booked for 5 PM." });
    expect(mocks.dispatchAgentTool).toHaveBeenCalledTimes(1);
    expect(mocks.runAgent.mock.calls[1][0].allowedTools).toEqual([]);
  });

  it("gives the chat to the team when there is still nothing to say", async () => {
    mocks.runAgent.mockResolvedValueOnce(run({ toolCalls: [book] })).mockResolvedValueOnce(run({}));
    mocks.dispatchAgentTool.mockResolvedValue({ ok: false, tool: "BOOK_APPOINTMENT", error: "taken" });
    expect((await maybeRunDefaultAgentReply(baseInput)).fired).toBe(false);
    expect(mocks.handOff).toHaveBeenCalledWith("tenant_1", "conv_1", "agent_escalated");
  });

  it("never passes another customer's details back to the model", async () => {
    mocks.runAgent.mockResolvedValueOnce(run({ toolCalls: [{ tool: "LOOKUP_CONTACT", arguments: { phone: "+1" } }] })).mockResolvedValueOnce(run({ reply: "Sorry, I can't find that." }));
    mocks.dispatchAgentTool.mockResolvedValue({ ok: true, tool: "LOOKUP_CONTACT", result: { found: true, id: "someone_else", email: "x@y.test" } });
    await maybeRunDefaultAgentReply(baseInput);
    expect(JSON.stringify(mocks.runAgent.mock.calls[1][0].context)).not.toContain("x@y.test");
  });

  it("uses the booking switch, and the greeting only on the first reply", async () => {
    mocks.tenantFindUnique.mockResolvedValue({ ...tenantOk, receptionistConfig: { enabled: true, booking: false, greeting: "Welcome to Glow!" } });
    mocks.runAgent.mockResolvedValue(run({ reply: "We open at 9." }));
    expect((await maybeRunDefaultAgentReply(baseInput)).reply).toBe("Welcome to Glow!\n\nWe open at 9.");
    expect(mocks.runAgent.mock.calls[0][0].booking).toBe(false);
    mocks.messageFindMany.mockResolvedValue([{ direction: "INBOUND", content: "ok" }, { direction: "OUTBOUND", content: "hi" }]);
    expect((await maybeRunDefaultAgentReply(baseInput)).reply).toBe("We open at 9.");
  });
});
