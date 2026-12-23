import { describe, it, expect, vi, beforeEach } from "vitest";
import { tagsAdded } from "./flowTrigger.service";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findHours: vi.fn(),
  pausedChat: vi.fn(),
  startFlowRun: vi.fn(),
  findFlowForInbound: vi.fn(),
  maybeRunDefaultAgentReply: vi.fn(),
  maybeSendWelcome: vi.fn(),
  maybeSendAway: vi.fn(),
  findBotByIntent: vi.fn(),
  maybeSendChatbotFallback: vi.fn(),
}));

vi.mock("../chatbotFallback.service", () => ({
  findBotByIntent: mocks.findBotByIntent,
  maybeSendChatbotFallback: mocks.maybeSendChatbotFallback,
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    chatbotFlow: { findMany: mocks.findMany },
    businessHours: { findUnique: mocks.findHours },
    conversation: { findFirst: mocks.pausedChat },
  },
}));

vi.mock("./engine", () => ({
  startFlowRun: mocks.startFlowRun,
  findFlowForInbound: mocks.findFlowForInbound,
}));

// T-052 slice 4: the AI-agent inbound fallback is exercised by its own
// test file; here we stub it to default-skip so it doesn't pollute the
// existing flow-trigger assertions.
vi.mock("../aiAgentInbound.service", () => ({
  maybeRunDefaultAgentReply: mocks.maybeRunDefaultAgentReply,
}));

// Partner basic-plan gating defaults to "not a basic plan".
vi.mock("../features.service", () => ({ isPartnerBasicPlanTenant: vi.fn(async () => false) }));

// Built-in welcome/away messages default to "not configured".
vi.mock("../inboxAutoReply.service", () => ({
  maybeSendWelcome: mocks.maybeSendWelcome,
  maybeSendAway: mocks.maybeSendAway,
}));

beforeEach(() => {
  mocks.pausedChat.mockReset().mockResolvedValue(null);
  mocks.maybeSendWelcome.mockReset().mockResolvedValue(false);
  mocks.maybeSendAway.mockReset().mockResolvedValue(false);
  mocks.findBotByIntent.mockReset().mockResolvedValue(null);
  mocks.maybeSendChatbotFallback.mockReset().mockResolvedValue(false);
});

describe("tagsAdded", () => {
  it("returns only newly added tags", () => {
    expect(tagsAdded(["a"], ["a", "b", "c"])).toEqual(["b", "c"]);
    expect(tagsAdded([], ["vip"])).toEqual(["vip"]);
    expect(tagsAdded(["vip"], ["vip"])).toEqual([]);
  });
});

describe("dispatchFlowTriggers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findMany.mockResolvedValue([]);
    mocks.startFlowRun.mockResolvedValue("run-1");
  });

  it("starts a lead_created flow", async () => {
    mocks.findMany.mockResolvedValue([{ id: "flow-1", triggerKeywords: [] }]);
    const { dispatchFlowTriggers } = await import("./flowTrigger.service");

    await dispatchFlowTriggers({
      tenantId: "t1",
      trigger: "lead_created",
      contactId: "c1",
    });

    expect(mocks.startFlowRun).toHaveBeenCalledWith(
      expect.objectContaining({ flowId: "flow-1", tenantId: "t1", contactId: "c1" }),
    );
  });

  it("dispatches a lead stage change only for a different saved stage", async () => {
    const { dispatchLeadStageChange } = await import("./flowTrigger.service");
    const lead = { id: "lead-1", tenantId: "t1", contactId: "c1", status: "CLOSED_WON" };
    mocks.findMany.mockResolvedValue([{ id: "win-flow", triggerKeywords: [] }]);

    dispatchLeadStageChange(lead, "CLOSED_WON");
    expect(mocks.findMany).not.toHaveBeenCalled();
    dispatchLeadStageChange(lead, "NEGOTIATION");
    await vi.waitFor(() => expect(mocks.startFlowRun).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "t1",
      flowId: "win-flow",
      contactId: "c1",
      initialVars: { leadId: "lead-1", previousStatus: "NEGOTIATION", leadStatus: "CLOSED_WON" },
    })));
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "t1", isActive: true, whatsappEnabled: true, trigger: "lead_stage_changed" },
    }));
  });

  it("filters tag_added flows by triggerKeywords", async () => {
    mocks.findMany.mockResolvedValue([
      { id: "any-tag", triggerKeywords: [] },
      { id: "vip-only", triggerKeywords: ["vip"] },
    ]);
    const { dispatchFlowTriggers } = await import("./flowTrigger.service");

    await dispatchFlowTriggers({
      tenantId: "t1",
      trigger: "tag_added",
      contactId: "c1",
      tag: "vip",
    });

    expect(mocks.startFlowRun).toHaveBeenCalledTimes(2);
  });

  it("looks at every tag bot, so a matching one is never cut off by a limit", async () => {
    mocks.findMany.mockResolvedValue([
      ...Array.from({ length: 8 }, (_, i) => ({ id: `other-${i}`, triggerKeywords: [`tag-${i}`] })),
      { id: "vip-only", triggerKeywords: ["vip"] },
    ]);
    const { dispatchFlowTriggers } = await import("./flowTrigger.service");
    await dispatchFlowTriggers({ tenantId: "t1", trigger: "tag_added", contactId: "c1", tag: "vip" });
    expect(mocks.findMany.mock.calls.at(-1)![0]).not.toHaveProperty("take");
    expect(mocks.startFlowRun).toHaveBeenCalledTimes(1);
  });

  it("skips tag_added flow when tag not in keyword list", async () => {
    mocks.findMany.mockResolvedValue([
      { id: "vip-only", triggerKeywords: ["vip"] },
    ]);
    const { dispatchFlowTriggers } = await import("./flowTrigger.service");

    await dispatchFlowTriggers({
      tenantId: "t1",
      trigger: "tag_added",
      contactId: "c1",
      tag: "other",
    });

    expect(mocks.startFlowRun).not.toHaveBeenCalled();
  });
});

describe("dispatchInboundMessageFlows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findFlowForInbound.mockResolvedValue(null);
    mocks.findMany.mockResolvedValue([{ id: "mr-1", triggerKeywords: [] }]);
    mocks.startFlowRun.mockResolvedValue("run-1");
    mocks.maybeRunDefaultAgentReply.mockResolvedValue({
      fired: false,
      reason: "skipped_autoreply_off",
    });
  });

  it("skips keyword, event and default AI routing for a paused WhatsApp conversation", async () => {
    mocks.pausedChat.mockResolvedValue({ id: "conv-1" });
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");
    await dispatchInboundMessageFlows({ tenantId: "t1", contactId: "c1", conversationId: "conv-1", text: "hello" });
    expect(mocks.pausedChat).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      id: "conv-1", tenantId: "t1", channel: "WHATSAPP", chatbotPaused: true,
    }) }));
    expect(mocks.findFlowForInbound).not.toHaveBeenCalled();
    expect(mocks.startFlowRun).not.toHaveBeenCalled();
    expect(mocks.maybeRunDefaultAgentReply).not.toHaveBeenCalled();
  });

  it("uses keyword flow when matched (skips event triggers AND ai fallback)", async () => {
    mocks.findFlowForInbound.mockResolvedValue("kw-flow");
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");

    await dispatchInboundMessageFlows({
      tenantId: "t1",
      contactId: "c1",
      conversationId: "conv-1",
      text: "price",
    });

    expect(mocks.startFlowRun).toHaveBeenCalledWith(
      expect.objectContaining({ flowId: "kw-flow" }),
    );
    expect(mocks.findMany).not.toHaveBeenCalled();
    // Keyword match short-circuits — the AI fallback must NOT run.
    expect(mocks.maybeRunDefaultAgentReply).not.toHaveBeenCalled();
  });

  it("skips AI fallback when message_received flow fires", async () => {
    mocks.findFlowForInbound.mockResolvedValue(null);
    mocks.findMany.mockResolvedValue([{ id: "mr-1", triggerKeywords: [] }]);
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");

    await dispatchInboundMessageFlows({
      tenantId: "t1",
      contactId: "c1",
      conversationId: "conv-1",
      text: "hello",
    });

    expect(mocks.startFlowRun).toHaveBeenCalledTimes(1);
    // A flow fired — AI fallback must NOT run.
    expect(mocks.maybeRunDefaultAgentReply).not.toHaveBeenCalled();
  });

  it("runs an ad referral flow before general inbound flows", async () => {
    mocks.findMany.mockResolvedValue([{ id: "ad-flow", triggerKeywords: [] }]);
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");
    const adReferral = { adId: "ad-1", headline: "New customers" };
    await dispatchInboundMessageFlows({
      tenantId: "t1", contactId: "c1", conversationId: "conv-1", text: "hello", adReferral,
    });

    expect(mocks.findMany).toHaveBeenCalledTimes(1);
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "t1", isActive: true, whatsappEnabled: true, trigger: "ad_referral" },
    }));
    expect(mocks.startFlowRun).toHaveBeenCalledWith(expect.objectContaining({ flowId: "ad-flow", initialVars: { adReferral } }));
    expect(mocks.maybeRunDefaultAgentReply).not.toHaveBeenCalled();
  });

  it("runs an unmatched flow only after the general inbound lookup returns empty", async () => {
    mocks.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "fallback", triggerKeywords: [] }]);
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");
    await dispatchInboundMessageFlows({ tenantId: "t1", contactId: "c1", conversationId: "conv-1", text: "hello" });

    expect(mocks.findMany.mock.calls.map(([query]) => query.where.trigger)).toEqual(["message_received", "unmatched_message"]);
    expect(mocks.startFlowRun).toHaveBeenCalledWith(expect.objectContaining({ flowId: "fallback" }));
    expect(mocks.maybeRunDefaultAgentReply).not.toHaveBeenCalled();
  });

  it("lets a first message start a welcome flow without routing textless media to the AI agent", async () => {
    mocks.findMany.mockResolvedValueOnce([{ id: "welcome", triggerKeywords: [] }]);
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");
    await dispatchInboundMessageFlows({
      tenantId: "t1", contactId: "c1", conversationId: "conv-1", text: "", firstMessage: true,
    });

    expect(mocks.findMany.mock.calls.map(([query]) => query.where.trigger)).toEqual(["first_message"]);
    expect(mocks.startFlowRun).toHaveBeenCalledWith(expect.objectContaining({ flowId: "welcome" }));
    expect(mocks.findFlowForInbound).not.toHaveBeenCalled();
    expect(mocks.maybeRunDefaultAgentReply).not.toHaveBeenCalled();
  });

  it("runs the closed-hours flow when the workspace is closed in its own timezone", async () => {
    mocks.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "away", triggerKeywords: [] }]);
    mocks.findHours.mockResolvedValueOnce({ timezone: "Asia/Kolkata", enabled: true, schedule: [] });
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");
    await dispatchInboundMessageFlows({
      tenantId: "t1",
      contactId: "c1",
      conversationId: "conv-1",
      text: "hello",
      firstMessage: true,
      inboundAt: new Date("2026-06-22T12:00:00Z"), // Monday 17:30 IST
    });

    expect(mocks.findMany.mock.calls.map(([query]) => query.where.trigger))
      .toEqual(["first_message", "outside_business_hours"]);
    expect(mocks.findHours).toHaveBeenCalledWith({ where: { tenantId: "t1" } });
    expect(mocks.startFlowRun).toHaveBeenCalledWith(expect.objectContaining({
      flowId: "away", initialVars: { businessHoursTimezone: "Asia/Kolkata" },
    }));
  });

  it.each([
    { timezone: "Asia/Kolkata", enabled: true, schedule: [] },
    { timezone: "UTC", enabled: false, schedule: [] },
    null,
  ])("keeps regular inbound routing when the schedule is open or disabled (%j)", async (schedule) => {
    mocks.findMany
      .mockResolvedValueOnce([{ id: "away", triggerKeywords: [] }])
      .mockResolvedValueOnce([{ id: "inbound", triggerKeywords: [] }]);
    mocks.findHours.mockResolvedValueOnce(schedule);
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");
    await dispatchInboundMessageFlows({
      tenantId: "t1",
      contactId: "c1",
      conversationId: "conv-1",
      text: "hello",
      inboundAt: new Date("2026-06-22T05:00:00Z"), // Monday 10:30 IST
    });

    expect(mocks.startFlowRun).toHaveBeenCalledTimes(1);
    expect(mocks.startFlowRun).toHaveBeenCalledWith(expect.objectContaining({ flowId: "inbound" }));
  });

  it("does not start a fallback after one matching flow started and a second failed", async () => {
    mocks.findMany.mockResolvedValue([
      { id: "first", triggerKeywords: [] },
      { id: "second", triggerKeywords: [] },
    ]);
    mocks.startFlowRun.mockResolvedValueOnce("run-1").mockRejectedValueOnce(new Error("run creation failed"));
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");
      await dispatchInboundMessageFlows({ tenantId: "t1", contactId: "c1", conversationId: "conv-1", text: "hello" });
      expect(mocks.findMany).toHaveBeenCalledTimes(1);
      expect(mocks.maybeRunDefaultAgentReply).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it("sends the built-in welcome only when no first-message bot started", async () => {
    mocks.findMany.mockResolvedValue([]);
    mocks.maybeSendWelcome.mockResolvedValue(true);
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");
    await dispatchInboundMessageFlows({ tenantId: "t1", contactId: "c1", conversationId: "conv-1", text: "hello", firstMessage: true });
    expect(mocks.maybeSendWelcome).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", conversationId: "conv-1", text: "hello" }));
    expect(mocks.maybeRunDefaultAgentReply).not.toHaveBeenCalled();
    expect(mocks.maybeSendAway).not.toHaveBeenCalled();

    vi.clearAllMocks();
    mocks.findFlowForInbound.mockResolvedValue(null);
    mocks.findMany.mockResolvedValue([{ id: "welcome-bot", triggerKeywords: [] }]);
    mocks.startFlowRun.mockResolvedValue("run-1");
    await dispatchInboundMessageFlows({ tenantId: "t1", contactId: "c1", conversationId: "conv-1", text: "hello", firstMessage: true });
    expect(mocks.maybeSendWelcome).not.toHaveBeenCalled();
  });

  it("tries the away message only after bots and the AI agent did not answer", async () => {
    mocks.findMany.mockResolvedValue([]);
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");
    await dispatchInboundMessageFlows({ tenantId: "t1", contactId: "c1", conversationId: "conv-1", text: "price?" });
    expect(mocks.maybeSendAway).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", conversationId: "conv-1" }));

    mocks.maybeSendAway.mockClear();
    mocks.maybeRunDefaultAgentReply.mockResolvedValue({ fired: true });
    await dispatchInboundMessageFlows({ tenantId: "t1", contactId: "c1", conversationId: "conv-1", text: "price?" });
    expect(mocks.maybeSendAway).not.toHaveBeenCalled();
  });

  it("falls through to AI fallback when no keyword AND no event-triggered flow matches", async () => {
    mocks.findFlowForInbound.mockResolvedValue(null);
    mocks.findMany.mockResolvedValue([]); // no message_received flow
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");

    await dispatchInboundMessageFlows({
      tenantId: "t1",
      contactId: "c1",
      conversationId: "conv-1",
      text: "anything",
    });

    expect(mocks.maybeRunDefaultAgentReply).toHaveBeenCalledTimes(1);
    expect(mocks.maybeRunDefaultAgentReply.mock.calls[0][0]).toMatchObject({
      tenantId: "t1",
      contactId: "c1",
      conversationId: "conv-1",
      text: "anything",
    });
  });

  it("starts the bot whose topic fits before any catch-all bot", async () => {
    mocks.findBotByIntent.mockResolvedValue("intent-flow");
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");
    await dispatchInboundMessageFlows({ tenantId: "t1", contactId: "c1", conversationId: "conv-1", text: "how much is it" });
    expect(mocks.startFlowRun).toHaveBeenCalledTimes(1);
    expect(mocks.startFlowRun).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", flowId: "intent-flow" }));
    expect(mocks.maybeRunDefaultAgentReply).not.toHaveBeenCalled();
  });

  it("sends the chatbot fallback only when no bot, agent or away message answered", async () => {
    mocks.findMany.mockResolvedValue([]);
    const { dispatchInboundMessageFlows } = await import("./flowTrigger.service");
    const message = { tenantId: "t1", contactId: "c1", conversationId: "conv-1", text: "hmm" };
    await dispatchInboundMessageFlows(message);
    expect(mocks.maybeSendChatbotFallback).toHaveBeenCalledWith({ tenantId: "t1", contactId: "c1", conversationId: "conv-1" });

    mocks.maybeSendChatbotFallback.mockClear();
    mocks.maybeSendAway.mockResolvedValue(true);
    await dispatchInboundMessageFlows(message);
    mocks.maybeSendAway.mockResolvedValue(false);
    mocks.maybeRunDefaultAgentReply.mockResolvedValue({ fired: false, reason: "skipped_paused" });
    await dispatchInboundMessageFlows(message);
    expect(mocks.maybeSendChatbotFallback).not.toHaveBeenCalled();
  });
});
