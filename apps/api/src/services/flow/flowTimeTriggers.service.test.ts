import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  flowFindMany: vi.fn(),
  contactFindMany: vi.fn(),
  conversationFindMany: vi.fn(),
  flowRunFindFirst: vi.fn(),
  startFlowRun: vi.fn(),
  getBusinessHours: vi.fn(),
  paused: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    chatbotFlow: { findMany: mocks.flowFindMany },
    contact: { findMany: mocks.contactFindMany },
    conversation: { findMany: mocks.conversationFindMany },
    flowRun: { findFirst: mocks.flowRunFindFirst },
  },
}));
vi.mock("../../lib/queue", () => ({ getQueueConnection: vi.fn(), getFlowTimeTriggerQueue: vi.fn(), QueueNames: {}, trackWorker: vi.fn() }));
vi.mock("./engine", () => ({ startFlowRun: mocks.startFlowRun }));
vi.mock("../chatbotPause.service", () => ({ isConversationChatbotPaused: mocks.paused }));
vi.mock("../businessHours.service", async (orig) => ({
  ...(await orig<typeof import("../businessHours.service")>()),
  getBusinessHours: mocks.getBusinessHours,
}));

import {
  contactDateOccurrence, parseContactDateConfig, parseNoReplyHours, scanContactDateTriggers, scanNoReplyTriggers, validateTimeTrigger,
} from "./flowTimeTriggers.service";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getBusinessHours.mockResolvedValue({ timezone: "Asia/Kolkata", enabled: false, schedule: [] });
  mocks.flowRunFindFirst.mockResolvedValue(null);
  mocks.startFlowRun.mockResolvedValue("run");
  mocks.paused.mockResolvedValue(false);
});

describe("settings", () => {
  it("parses and validates contact date and no-reply settings", () => {
    expect(parseContactDateConfig(["birthday", "0", "10:00", "yearly"])).toEqual({ field: "birthday", offsetDays: 0, time: "10:00", repeat: "yearly" });
    expect(parseContactDateConfig(["renewal_date", "-7", "09:30", "once"])?.offsetDays).toBe(-7);
    expect(parseContactDateConfig(["bad field", "0", "10:00", "yearly"])).toBeNull();
    expect(parseContactDateConfig(["x", "400", "10:00", "yearly"])).toBeNull();
    expect(parseContactDateConfig(["x", "0", "25:00", "yearly"])).toBeNull();
    expect(parseNoReplyHours(["24"])).toBe(24);
    expect(parseNoReplyHours(["0"])).toBeNull();
    expect(() => validateTimeTrigger("no_reply", ["abc"])).toThrow(/1 to 720/);
    expect(() => validateTimeTrigger("keyword", ["anything"])).not.toThrow();
  });
});

describe("contactDateOccurrence", () => {
  const yearly = { field: "birthday", offsetDays: 0, time: "10:00", repeat: "yearly" as const };
  it("matches the day every year, in either date format", () => {
    expect(contactDateOccurrence("1990-11-12", yearly, "2026-11-12")).toBe("2026-11-12");
    expect(contactDateOccurrence("12/11/1990", yearly, "2026-11-12")).toBe("2026-11-12");
    expect(contactDateOccurrence("1990-11-13", yearly, "2026-11-12")).toBeNull();
    expect(contactDateOccurrence("not a date", yearly, "2026-11-12")).toBeNull();
  });
  it("applies days before or after", () => {
    const before = { ...yearly, repeat: "once" as const, offsetDays: -3 };
    expect(contactDateOccurrence("2026-11-15", before, "2026-11-12")).toBe("2026-11-15");
    const after = { ...yearly, repeat: "once" as const, offsetDays: 2 };
    expect(contactDateOccurrence("2026-11-10", after, "2026-11-12")).toBe("2026-11-10");
    expect(contactDateOccurrence("2025-11-10", after, "2026-11-12")).toBeNull();
  });
  it("runs Feb 29 birthdays on Feb 28 in other years", () => {
    expect(contactDateOccurrence("2000-02-29", yearly, "2027-02-28")).toBe("2027-02-28");
    expect(contactDateOccurrence("2000-02-29", yearly, "2028-02-29")).toBe("2028-02-29");
  });
});

describe("scanContactDateTriggers", () => {
  // 05:00 UTC = 10:30 IST on 12 Nov 2026.
  const now = new Date("2026-11-12T05:00:00Z");
  beforeEach(() => {
    mocks.flowFindMany.mockResolvedValue([{ id: "f1", tenantId: "t1", triggerKeywords: ["birthday", "0", "10:00", "yearly"] }]);
    mocks.contactFindMany.mockResolvedValueOnce([
      { id: "c1", customFields: JSON.stringify({ birthday: "1990-11-12" }) },
      { id: "c2", customFields: JSON.stringify({ birthday: "1990-01-01" }) },
      { id: "c3", customFields: "not json" },
    ]).mockResolvedValue([]);
  });

  it("starts the bot once per contact and occurrence, scoped to the tenant", async () => {
    expect(await scanContactDateTriggers(now)).toBe(1);
    expect(mocks.contactFindMany.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", optedOut: false });
    expect(mocks.startFlowRun).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: "t1", flowId: "f1", contactId: "c1", initialVars: expect.objectContaining({ __dateTrigger: "2026-11-12" }),
    }));
    expect(mocks.flowRunFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ flowId: "f1", tenantId: "t1", contactId: "c1", context: { contains: '"__dateTrigger":"2026-11-12"' } }),
    }));
  });

  it("waits for the configured local time and skips repeats", async () => {
    expect(await scanContactDateTriggers(new Date("2026-11-12T04:00:00Z"))).toBe(0); // 09:30 IST
    mocks.flowRunFindFirst.mockResolvedValue({ id: "earlier" });
    mocks.contactFindMany.mockReset().mockResolvedValueOnce([{ id: "c1", customFields: JSON.stringify({ birthday: "1990-11-12" }) }]).mockResolvedValue([]);
    expect(await scanContactDateTriggers(now)).toBe(0);
    expect(mocks.startFlowRun).not.toHaveBeenCalled();
  });
});

describe("scanNoReplyTriggers", () => {
  const now = new Date("2026-11-12T12:00:00Z");
  beforeEach(() => {
    mocks.flowFindMany.mockResolvedValue([{ id: "f2", tenantId: "t1", triggerKeywords: ["24"] }]);
  });

  it("nudges chats where our message is last and the bot has not run since the customer wrote", async () => {
    mocks.conversationFindMany.mockResolvedValue([
      { id: "v1", contactId: "c1", lastInboundAt: new Date("2026-11-10T09:00:00Z"), lastOutboundAt: new Date("2026-11-11T10:00:00Z") },
      { id: "v2", contactId: "c2", lastInboundAt: new Date("2026-11-11T11:00:00Z"), lastOutboundAt: new Date("2026-11-11T10:00:00Z") },
    ]);
    expect(await scanNoReplyTriggers(now)).toBe(1);
    const where = mocks.conversationFindMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ tenantId: "t1", channel: "WHATSAPP", contact: { tenantId: "t1", optedOut: false } });
    expect(where.lastOutboundAt.lte).toEqual(new Date("2026-11-11T12:00:00Z"));
    expect(mocks.startFlowRun).toHaveBeenCalledWith(expect.objectContaining({ flowId: "f2", conversationId: "v1", contactId: "c1" }));
    expect(mocks.flowRunFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ conversationId: "v1", startedAt: { gt: new Date("2026-11-10T09:00:00Z") } }),
    }));
  });

  it("skips paused chats and chats already nudged", async () => {
    mocks.conversationFindMany.mockResolvedValue([
      { id: "v1", contactId: "c1", lastInboundAt: null, lastOutboundAt: new Date("2026-11-11T10:00:00Z") },
    ]);
    mocks.paused.mockResolvedValueOnce(true);
    expect(await scanNoReplyTriggers(now)).toBe(0);
    mocks.flowRunFindFirst.mockResolvedValueOnce({ id: "done" });
    expect(await scanNoReplyTriggers(now)).toBe(0);
    expect(mocks.startFlowRun).not.toHaveBeenCalled();
  });
});

describe("large workspaces", () => {
  it("nudges a silent chat behind a full page of chats that were already nudged", async () => {
    const now = new Date("2026-11-12T12:00:00Z");
    const sent = new Date("2026-11-11T10:00:00Z");
    const chat = (id: string) => ({ id, contactId: `contact-${id}`, lastInboundAt: null, lastOutboundAt: sent });
    mocks.flowFindMany.mockResolvedValue([{ id: "f1", tenantId: "t1", triggerKeywords: ["24"] }]);
    mocks.conversationFindMany
      .mockResolvedValueOnce(Array.from({ length: 200 }, (_, i) => chat(`old-${i}`)))
      .mockResolvedValueOnce([chat("new")]);
    mocks.flowRunFindFirst.mockImplementation(async ({ where }: { where: { conversationId: string } }) =>
      where.conversationId.startsWith("old-") ? { id: "done" } : null);
    expect(await scanNoReplyTriggers(now)).toBe(1);
    expect(mocks.startFlowRun).toHaveBeenCalledWith(expect.objectContaining({ conversationId: "new" }));
    expect(mocks.conversationFindMany.mock.calls[1][0]).toMatchObject({ cursor: { id: "old-199" }, skip: 1 });
  });
});
