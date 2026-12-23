import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  tenantFindUnique: vi.fn(), tenantUpdateMany: vi.fn(), tenantUpdate: vi.fn(), aggregate: vi.fn(), messageCount: vi.fn(), convUpdateMany: vi.fn(), notify: vi.fn(),
}));
vi.mock("@nexaflow/db", () => ({
  prisma: {
    tenant: { findUnique: m.tenantFindUnique, updateMany: m.tenantUpdateMany, update: m.tenantUpdate },
    aiUsage: { aggregate: m.aggregate },
    message: { count: m.messageCount },
    conversation: { updateMany: m.convUpdateMany },
  },
}));
vi.mock("./notification.service", () => ({ notifyTenantRoles: m.notify }));

import { aiRepliesInChat, assertAiSpendAllowed, chatCapReached, handChatToTeam, monthStart, spendCapReached } from "./aiLimits.service";
import { usageByDay } from "./aiUsageReport.service";

const NOW = new Date("2026-11-13T10:00:00Z");
beforeEach(() => {
  vi.clearAllMocks();
  m.notify.mockResolvedValue(1);
});

describe("pure rules", () => {
  it("treats null as no limit", () => {
    expect(spendCapReached(10_000, null)).toBe(false);
    expect(spendCapReached(499, 500)).toBe(false);
    expect(spendCapReached(500, 500)).toBe(true);
    expect(spendCapReached(0, 0)).toBe(true);
    expect(chatCapReached(9, null)).toBe(false);
    expect(chatCapReached(4, 5)).toBe(false);
    expect(chatCapReached(5, 5)).toBe(true);
  });
  it("counts the month from the 1st (UTC)", () => {
    expect(monthStart(NOW).toISOString()).toBe("2026-11-01T00:00:00.000Z");
  });
  it("fills empty days in the daily report", () => {
    const out = usageByDay([{ createdAt: new Date("2026-11-12T08:00:00Z"), costInCents: 30 }, { createdAt: new Date("2026-11-12T20:00:00Z"), costInCents: 5 }], 3, NOW);
    expect(out).toEqual([
      { day: "2026-11-11", requests: 0, costCents: 0 },
      { day: "2026-11-12", requests: 2, costCents: 35 },
      { day: "2026-11-13", requests: 0, costCents: 0 },
    ]);
  });
});

describe("assertAiSpendAllowed", () => {
  it("does nothing without a limit and never sums usage", async () => {
    m.tenantFindUnique.mockResolvedValue({ aiMonthlyCapCents: null, aiCapAlertedMonth: null });
    await expect(assertAiSpendAllowed("t1", NOW)).resolves.toBeUndefined();
    expect(m.aggregate).not.toHaveBeenCalled();
  });
  it("allows spending under the limit", async () => {
    m.tenantFindUnique.mockResolvedValue({ aiMonthlyCapCents: 1000, aiCapAlertedMonth: null });
    m.aggregate.mockResolvedValue({ _sum: { costInCents: 999 } });
    await expect(assertAiSpendAllowed("t1", NOW)).resolves.toBeUndefined();
    expect(m.aggregate.mock.calls[0][0].where).toEqual({ tenantId: "t1", createdAt: { gte: new Date("2026-11-01T00:00:00Z") } });
  });
  it("refuses at the daily limit, alerts once a day, and counts from midnight UTC", async () => {
    m.tenantFindUnique.mockResolvedValue({ aiMonthlyCapCents: null, aiDailyCapCents: 200, aiDailyCapAlertedOn: null });
    m.aggregate.mockResolvedValue({ _sum: { costInCents: 200 } });
    m.tenantUpdateMany.mockResolvedValue({ count: 1 });
    await expect(assertAiSpendAllowed("t1", NOW)).rejects.toMatchObject({ statusCode: 402 });
    expect(m.aggregate.mock.calls[0][0].where).toEqual({ tenantId: "t1", createdAt: { gte: new Date("2026-11-13T00:00:00Z") } });
    expect(m.notify).toHaveBeenCalledTimes(1);
    m.tenantFindUnique.mockResolvedValue({ aiMonthlyCapCents: null, aiDailyCapCents: 200, aiDailyCapAlertedOn: "2026-11-13" });
    await expect(assertAiSpendAllowed("t1", NOW)).rejects.toMatchObject({ statusCode: 402 });
    expect(m.notify).toHaveBeenCalledTimes(1);
  });
  it("refuses at the limit and alerts admins once a month", async () => {
    m.tenantFindUnique.mockResolvedValue({ aiMonthlyCapCents: 1000, aiCapAlertedMonth: null });
    m.aggregate.mockResolvedValue({ _sum: { costInCents: 1000 } });
    m.tenantUpdateMany.mockResolvedValueOnce({ count: 1 });
    await expect(assertAiSpendAllowed("t1", NOW)).rejects.toMatchObject({ statusCode: 402 });
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "t1", type: "AI_LIMIT", roles: ["BUSINESS_ADMIN"] }));
    expect(m.tenantUpdateMany.mock.calls[0][0].data).toEqual({ aiCapAlertedMonth: "2026-11" });

    m.tenantFindUnique.mockResolvedValue({ aiMonthlyCapCents: 1000, aiCapAlertedMonth: "2026-11" });
    await expect(assertAiSpendAllowed("t1", NOW)).rejects.toMatchObject({ statusCode: 402 });
    expect(m.notify).toHaveBeenCalledTimes(1);
  });
  it("does not alert twice when two requests race", async () => {
    m.tenantFindUnique.mockResolvedValue({ aiMonthlyCapCents: 1000, aiCapAlertedMonth: "2026-10" });
    m.aggregate.mockResolvedValue({ _sum: { costInCents: 5000 } });
    m.tenantUpdateMany.mockResolvedValueOnce({ count: 0 });
    await expect(assertAiSpendAllowed("t1", NOW)).rejects.toMatchObject({ statusCode: 402 });
    expect(m.notify).not.toHaveBeenCalled();
  });
});

describe("per-chat limit and hand-off", () => {
  it("replaces an expired native timed pause with an indefinite human handoff", async () => {
    m.convUpdateMany.mockResolvedValueOnce({ count: 1 });
    expect(await handChatToTeam("t1", "c1", "agent_failed", "WEBCHAT")).toBe(true);
    expect(m.convUpdateMany).toHaveBeenCalledWith({
      where: { id: "c1", tenantId: "t1", OR: [{ chatbotPaused: false }, { chatbotPaused: true, chatbotPausedUntil: { lte: expect.any(Date) } }] },
      data: { chatbotPaused: true, chatbotPausedUntil: null },
    });
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ linkUrl: "/inbox?conversation=c1&channel=WEBCHAT" }));
  });
  it("counts only this tenant's AI replies in the last 24 hours", async () => {
    m.messageCount.mockResolvedValue(3);
    expect(await aiRepliesInChat("t1", "c1", NOW)).toBe(3);
    expect(m.messageCount.mock.calls[0][0].where).toEqual({
      conversationId: "c1", conversation: { tenantId: "t1" }, direction: "OUTBOUND", aiGenerated: true,
      createdAt: { gte: new Date("2026-11-12T10:00:00Z") },
    });
  });
  it("pauses the bot on the chat and alerts the team once", async () => {
    m.convUpdateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect(await handChatToTeam("t1", "c1", "chat_limit")).toBe(true);
    expect(m.convUpdateMany.mock.calls[0][0]).toEqual({ where: { id: "c1", tenantId: "t1", chatbotPaused: false }, data: { chatbotPaused: true, chatbotPausedUntil: null } });
    expect(m.notify).toHaveBeenCalledWith(expect.objectContaining({ type: "AI_HANDOFF", roles: ["BUSINESS_ADMIN", "TEAM_LEAD"], linkUrl: "/inbox?conversation=c1" }));
    expect(await handChatToTeam("t1", "c1", "chat_limit")).toBe(false);
    expect(m.notify).toHaveBeenCalledTimes(1);
  });
});
