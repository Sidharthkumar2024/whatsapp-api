import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  autoReplyFind: vi.fn(),
  autoReplyUpsert: vi.fn(),
  flowFind: vi.fn(),
  contactFind: vi.fn(),
  convFind: vi.fn(),
  convUpdateMany: vi.fn(),
  hours: vi.fn(),
}));

vi.mock("@nexaflow/db", () => ({
  prisma: {
    inboxAutoReply: { findUnique: mocks.autoReplyFind, upsert: mocks.autoReplyUpsert },
    chatbotFlow: { findFirst: mocks.flowFind },
    contact: { findFirst: mocks.contactFind },
    conversation: { findFirst: mocks.convFind, updateMany: mocks.convUpdateMany },
  },
}));
vi.mock("./businessHours.service", async (orig) => ({
  ...(await orig<typeof import("./businessHours.service")>()),
  getBusinessHours: mocks.hours,
}));

import { awayDue, maybeSendAway, maybeSendWelcome, renderAutoReply, updateInboxAutoReply } from "./inboxAutoReply.service";

const settings = {
  welcomeEnabled: true, welcomeText: "Hi {{name}}!", welcomeFlowId: null,
  awayEnabled: true, awayText: "We are closed, {{name}}.", awayEveryHours: 4,
};
// Monday 10:00 UTC = closed if the schedule is 09:00-17:00 IST? Use an all-closed schedule instead.
const closedHours = { timezone: "UTC", enabled: true, schedule: Array(7).fill({ open: false, start: "09:00", end: "17:00" }), holidays: [] };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.autoReplyFind.mockResolvedValue(settings);
  mocks.hours.mockResolvedValue(closedHours);
  mocks.convUpdateMany.mockResolvedValue({ count: 1 });
});

describe("helpers", () => {
  it("renders {{name}} with a fallback", () => {
    expect(renderAutoReply("Hi {{ name }}", "Asha")).toBe("Hi Asha");
    expect(renderAutoReply("Hi {{name}}", "")).toBe("Hi there");
  });
  it("throttles the away message", () => {
    const now = new Date("2026-11-12T10:00:00Z");
    expect(awayDue(null, 4, now)).toBe(true);
    expect(awayDue(new Date("2026-11-12T07:00:00Z"), 4, now)).toBe(false);
    expect(awayDue(new Date("2026-11-12T06:00:00Z"), 4, now)).toBe(true);
  });
});

describe("updateInboxAutoReply", () => {
  it("refuses to turn on an empty message and checks the flow belongs to the tenant", async () => {
    mocks.autoReplyFind.mockResolvedValue(null);
    await expect(updateInboxAutoReply("t1", { welcomeEnabled: true })).rejects.toThrow(/welcome message/);
    mocks.flowFind.mockResolvedValue(null);
    await expect(updateInboxAutoReply("t1", { welcomeText: "Hi", welcomeFlowId: "other-tenant-flow" })).rejects.toThrow(/not found/);
    expect(mocks.flowFind).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "other-tenant-flow", tenantId: "t1" } }));
  });
});

describe("maybeSendWelcome", () => {
  it("sends the rendered text and continues in the chosen bot", async () => {
    mocks.autoReplyFind.mockResolvedValue({ ...settings, welcomeFlowId: "bot1" });
    mocks.contactFind.mockResolvedValue({ name: "Asha" });
    const send = vi.fn().mockResolvedValue(undefined);
    const startFlow = vi.fn().mockResolvedValue("run");
    const sent = await maybeSendWelcome({ tenantId: "t1", contactId: "c1", conversationId: "v1", text: "hey" }, { send, startFlow });
    expect(sent).toBe(true);
    expect(send).toHaveBeenCalledWith({ tenantId: "t1", conversationId: "v1", body: "Hi Asha!", reason: "Welcome message" });
    expect(startFlow).toHaveBeenCalledWith(expect.objectContaining({ flowId: "bot1", tenantId: "t1" }));
  });
  it("does nothing for opted-out contacts", async () => {
    mocks.contactFind.mockResolvedValue(null);
    const send = vi.fn();
    expect(await maybeSendWelcome({ tenantId: "t1", contactId: "c1", conversationId: "v1", text: "x" }, { send })).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
});

describe("maybeSendAway", () => {
  const input = { tenantId: "t1", contactId: "c1", conversationId: "v1", now: new Date("2026-11-12T10:00:00Z") };

  it("sends outside hours and claims the slot first", async () => {
    mocks.convFind.mockResolvedValue({ lastAwayReplyAt: null, contact: { name: "Ravi", optedOut: false } });
    const send = vi.fn().mockResolvedValue(undefined);
    expect(await maybeSendAway(input, { send })).toBe(true);
    expect(mocks.convUpdateMany.mock.calls[0][0].where).toMatchObject({ id: "v1", tenantId: "t1" });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ body: "We are closed, Ravi.", reason: "Away message" }));
  });
  it("stays quiet during business hours, when disabled, or within the throttle", async () => {
    const send = vi.fn();
    mocks.hours.mockResolvedValue({ ...closedHours, enabled: false });
    expect(await maybeSendAway(input, { send })).toBe(false);
    mocks.hours.mockResolvedValue(closedHours);
    mocks.convFind.mockResolvedValue({ lastAwayReplyAt: new Date("2026-11-12T09:00:00Z"), contact: { name: "R", optedOut: false } });
    expect(await maybeSendAway(input, { send })).toBe(false);
    mocks.convFind.mockResolvedValue({ lastAwayReplyAt: null, contact: { name: "R", optedOut: false } });
    mocks.convUpdateMany.mockResolvedValue({ count: 0 });
    expect(await maybeSendAway(input, { send })).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });
  it("releases the slot when the send fails", async () => {
    mocks.convFind.mockResolvedValue({ lastAwayReplyAt: null, contact: { name: "R", optedOut: false } });
    const send = vi.fn().mockRejectedValue(new Error("window closed"));
    expect(await maybeSendAway(input, { send })).toBe(false);
    expect(mocks.convUpdateMany).toHaveBeenCalledTimes(2);
    expect(mocks.convUpdateMany.mock.calls[1][0].data).toEqual({ lastAwayReplyAt: null });
  });
});
