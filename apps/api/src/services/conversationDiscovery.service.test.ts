import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma, type ConversationChannel } from "@nexaflow/db";
import { ApiError, UserRole } from "@nexaflow/shared";
import type { RequestWithAuth } from "../middleware/auth";
import { BOT_DISCOVERY_CONVERSATION_LIMIT, canUseCallHistoryFilters, conversationActivityConditions, conversationSearchCondition, inboxDiscoveryQuerySchema, withActiveVisualFlowFilter } from "./conversationDiscovery.service";

const m = vi.hoisted(() => ({ actor: vi.fn(), enabled: vi.fn(), channel: vi.fn(), candidates: vi.fn(), runs: vi.fn() }));
vi.mock("./whatsappCalling.service", () => ({ currentCallActor: m.actor, whatsAppCallingEnabled: m.enabled }));
vi.mock("./channelAvailability.service", () => ({ assertChannelAvailable: m.channel }));
const actor = { tenantId: "tenant-a", userId: "agent-a", userRole: UserRole.AGENT } as RequestWithAuth;
const db = { conversation: { findMany: m.candidates }, flowRun: { groupBy: m.runs } } as unknown as Parameters<typeof withActiveVisualFlowFilter>[2];
beforeEach(() => { vi.resetAllMocks(); m.enabled.mockReturnValue(true); m.actor.mockResolvedValue(actor); m.channel.mockResolvedValue(undefined); m.candidates.mockResolvedValue([]); m.runs.mockResolvedValue([]); });

describe("bounded Inbox discovery query", () => {
  it("preserves omitted defaults and validates the four explicit toggles", () => {
    expect(inboxDiscoveryQuerySchema.parse({})).toEqual({});
    expect(inboxDiscoveryQuerySchema.parse({ search: " Asha ", callsOnly: "true", missedCallsOnly: "true", fromAdsOnly: "true", botActiveOnly: "true" })).toEqual({ search: "Asha", callsOnly: "true", missedCallsOnly: "true", fromAdsOnly: "true", botActiveOnly: "true" });
    for (const invalid of [{ search: " " }, { search: "a".repeat(81) }, { search: "bad\u0000query" }, { callsOnly: "false" }, { missedCallsOnly: "all" }, { botActiveOnly: true }, { botStatus: "agent_handoff" }]) expect(inboxDiscoveryQuerySchema.safeParse(invalid).success).toBe(false);
  });
  it("matches names, normalized numbers and visible message content on the server", () => {
    expect(conversationSearchCondition("+91 (987) 654-3210", false)).toEqual({ OR: [
      { contact: { name: { contains: "+91 (987) 654-3210", mode: "insensitive" } } },
      { contact: { phoneNumber: { contains: "919876543210", mode: "insensitive" } } },
      { messages: { some: { hiddenInInbox: false, content: { contains: "+91 (987) 654-3210", mode: "insensitive" } } } },
    ] });
  });
  it("does not add hidden-number predicates and rejects numeric probes for masked operators", () => {
    expect(JSON.stringify(conversationSearchCondition("Asha", true))).not.toContain("phoneNumber");
    for (const value of ["9876543210", "+91 (987)", "3210"]) expect(() => conversationSearchCondition(value, true)).toThrow(/hides phone numbers/);
  });
  it("intersects From ads with actual stored WhatsApp referral identity", async () => {
    expect(await conversationActivityConditions(actor, { fromAdsOnly: "true" })).toEqual([{ channel: "WHATSAPP", OR: [{ adSourceId: { not: null } }, { ctwaClid: { not: null } }] }]);
    expect(m.actor).not.toHaveBeenCalled();
  });
  it.each(["paused", "timed_pause", "paused_until_resumed"] as const)("uses the saved %s state without guessing a pause reason", async status => {
    const conditions = await conversationActivityConditions(actor, { botStatus: status });
    expect(conditions).toHaveLength(1);
    expect(conditions[0]).toMatchObject({ chatbotPaused: true });
    if (status === "paused") expect(conditions[0].OR).toEqual([{ chatbotPausedUntil: null }, { chatbotPausedUntil: { gt: expect.any(Date) } }]);
    if (status === "timed_pause") expect(conditions[0].chatbotPausedUntil).toEqual({ gt: expect.any(Date) });
    if (status === "paused_until_resumed") expect(conditions[0].chatbotPausedUntil).toBeNull();
    expect(m.actor).not.toHaveBeenCalled();
    expect(m.candidates).not.toHaveBeenCalled();
  });
});

describe("calling-history capability", () => {
  it("keeps flag-off discovery hidden and rejects forced call filters before actor/database reads", async () => {
    m.enabled.mockReturnValue(false);
    expect(await canUseCallHistoryFilters(actor)).toBe(false);
    await expect(conversationActivityConditions(actor, { callsOnly: "true" })).rejects.toMatchObject({ statusCode: 403 });
    expect(m.actor).not.toHaveBeenCalled(); expect(m.channel).not.toHaveBeenCalled();
  });
  it("fails closed for a revoked actor or unavailable channel", async () => {
    m.actor.mockRejectedValue(new ApiError("FORBIDDEN", 403, "Access revoked"));
    expect(await canUseCallHistoryFilters(actor)).toBe(false);
    await expect(conversationActivityConditions(actor, { missedCallsOnly: "true" })).rejects.toMatchObject({ statusCode: 403 });
    m.actor.mockReset(); m.channel.mockRejectedValue(new ApiError("FORBIDDEN", 403, "Channel unavailable"));
    expect(await canUseCallHistoryFilters(actor)).toBe(false); expect(m.actor).not.toHaveBeenCalled();
  });
  it("rechecks current Agent assignment/number restrictions and only counts actual MISSED sessions", async () => {
    m.actor.mockResolvedValue({ ...actor, customRole: { chatScope: "assigned", numberIds: ["number-current"] } });
    const result = await conversationActivityConditions(actor, { callsOnly: "true", missedCallsOnly: "true" });
    expect(result).toContainEqual({ agentId: "agent-a" });
    expect(result).toContainEqual(expect.objectContaining({ channel: "WHATSAPP", whatsAppCallSessions: { some: {
      tenantId: "tenant-a", status: "MISSED", wabaNumber: { is: { tenantId: "tenant-a", status: "ACTIVE", id: { in: ["number-current"] } } },
    } } }));
    expect(JSON.stringify(result)).not.toMatch(/SDP|claimToken|answerEncrypted|offerEncrypted/);
  });
  it("Calls includes stored statuses without treating rejected or failed sessions as missed", async () => {
    const result = await conversationActivityConditions(actor, { callsOnly: "true" });
    expect(result.at(-1)).toMatchObject({ whatsAppCallSessions: { some: { tenantId: "tenant-a" } } });
    expect(result.at(-1)?.whatsAppCallSessions?.some).not.toHaveProperty("status");
    expect(await canUseCallHistoryFilters(actor)).toBe(true);
  });
});

describe("active visual-flow lookup", () => {
  const where: Prisma.ConversationWhereInput = { tenantId: "tenant-a", wabaNumberId: "number-a", isActive: true,
    messages: { some: { direction: "INBOUND", readAt: null } }, AND: [{ agentId: "agent-a" }, { channel: { in: ["WHATSAPP", "INSTAGRAM"] } }, { contact: { name: { contains: "Asha" } } }] };
  it("applies all access/search/number/unread predicates and timed pause before bounded eligibility, then filters real runs", async () => {
    m.candidates.mockResolvedValue([{ id: "eligible", channel: "WHATSAPP" }, { id: "ig", channel: "INSTAGRAM" }]);
    m.runs.mockResolvedValue([{ conversationId: "eligible", channel: "WHATSAPP" }, { conversationId: "eligible", channel: "WHATSAPP" }, { conversationId: "ig", channel: "WHATSAPP" }, { conversationId: "foreign", channel: "WHATSAPP" }]);
    const result = await withActiveVisualFlowFilter(where, "tenant-a", db);
    const candidateQuery = m.candidates.mock.calls[0][0];
    expect(candidateQuery).toMatchObject({ where: { tenantId: "tenant-a", wabaNumberId: "number-a", isActive: true, messages: where.messages }, take: 5001, select: { id: true, channel: true } });
    expect(candidateQuery.where.AND).toEqual(expect.arrayContaining([...(where.AND as Prisma.ConversationWhereInput[]), { OR: [{ chatbotPaused: false }, { chatbotPausedUntil: { lte: expect.any(Date) } }] }]));
    expect(candidateQuery).not.toHaveProperty("skip");
    expect(m.runs).toHaveBeenCalledWith({ by: ["conversationId", "channel"], where: { tenantId: "tenant-a", conversationId: { in: ["eligible", "ig"] }, status: { in: ["RUNNING", "WAITING"] } } });
    expect(result.AND).toContainEqual({ id: { in: ["eligible"] } });
    expect(where.AND).toHaveLength(3);
  });
  it("fails explicitly on an over-budget eligible set rather than truncating results", async () => {
    m.candidates.mockResolvedValue(Array.from({ length: BOT_DISCOVERY_CONVERSATION_LIMIT + 1 }, (_, i) => ({ id: `chat-${i}`, channel: "WHATSAPP" as ConversationChannel })));
    await expect(withActiveVisualFlowFilter(where, "tenant-a", db)).rejects.toMatchObject({ code: "FILTER_TOO_BROAD", statusCode: 422 });
    expect(m.runs).not.toHaveBeenCalled();
  });
  it("accepts exactly the budget and never broadens an empty eligible set", async () => {
    m.candidates.mockResolvedValueOnce([]);
    expect(await withActiveVisualFlowFilter(where, "tenant-a", db)).toMatchObject({ id: { in: [] } });
    expect(m.runs).not.toHaveBeenCalled();
    m.candidates.mockResolvedValueOnce(Array.from({ length: BOT_DISCOVERY_CONVERSATION_LIMIT }, (_, i) => ({ id: `chat-${i}`, channel: "WHATSAPP" })));
    expect(await withActiveVisualFlowFilter(where, "tenant-a", db)).toMatchObject({ AND: expect.arrayContaining([{ id: { in: [] } }]) });
    expect(m.runs).toHaveBeenCalledTimes(1);
  });
  it.each([["running", "RUNNING"], ["waiting", "WAITING"]] as const)("distinguishes %s using current same-channel visual runs", async (status, saved) => {
    m.candidates.mockResolvedValue([{ id: "eligible", channel: "WHATSAPP" }]);
    m.runs.mockResolvedValue([{ conversationId: "eligible", channel: "WHATSAPP" }]);
    const result = await withActiveVisualFlowFilter(where, "tenant-a", db, status);
    expect(m.runs.mock.calls[0][0].where.status).toEqual({ in: [saved] });
    expect(result.AND).toContainEqual({ id: { in: ["eligible"] } });
    expect(result.AND).toEqual(expect.arrayContaining(where.AND as Prisma.ConversationWhereInput[]));
  });
});
