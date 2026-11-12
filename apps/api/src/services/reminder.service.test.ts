import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  appointments: vi.fn(),
  contacts: vi.fn(),
  contactFind: vi.fn(),
  contactUpsert: vi.fn(),
  conversations: vi.fn(),
  deliveries: vi.fn(),
  deliveryCreate: vi.fn(),
  deliveryFindUnique: vi.fn(),
  deliveryUpdate: vi.fn(),
  deliveryCount: vi.fn(),
}));

vi.mock("@nexaflow/db", async (orig) => {
  const actual = await orig<typeof import("@nexaflow/db")>();
  return {
    Prisma: actual.Prisma,
    prisma: {
      appointment: { findMany: m.appointments },
      contact: { findMany: m.contacts, findFirst: m.contactFind, upsert: m.contactUpsert },
      conversation: { findMany: m.conversations },
      reminderDelivery: {
        findMany: m.deliveries, createMany: m.deliveryCreate, findUnique: m.deliveryFindUnique, update: m.deliveryUpdate, count: m.deliveryCount,
      },
    },
  };
});
vi.mock("../lib/queue", () => ({ getQueueConnection: vi.fn(), getReminderQueue: vi.fn(), QueueNames: {}, trackWorker: vi.fn() }));
vi.mock("./flow/flowTimeTriggers.service", async () => {
  const real = await vi.importActual<typeof import("./flow/flowTimeTriggers.service")>("./flow/flowTimeTriggers.service");
  return { contactDateOccurrence: real.contactDateOccurrence };
});
vi.mock("./flow/engine", () => ({ startFlowRun: vi.fn() }));

import { runRule, type ReminderSettingsView } from "./reminder.service";
import { parseRuleConfig, RECIPES, renderParams, windowDecision } from "./reminderRules";

const settings: ReminderSettingsView = {
  enabled: true, timezone: "Asia/Kolkata", sendFrom: "09:00", sendUntil: "21:00",
  maxPerContactPerDay: 2, skipIfLateMinutes: 360, testMode: false, testNumber: null,
};
// 12 Nov 2026 12:00 IST.
const now = new Date("2026-11-12T06:30:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  m.deliveries.mockResolvedValue([]);
  m.deliveryCreate.mockResolvedValue({ count: 1 });
  m.deliveryFindUnique.mockImplementation(async ({ where }) => ({ id: `d-${where.ruleId_occurrenceKey.occurrenceKey}` }));
  m.deliveryCount.mockResolvedValue(0);
  m.contactFind.mockResolvedValue({ tags: [], optedOut: false });
  m.contacts.mockResolvedValue([]);
});

describe("recipes and rules", () => {
  it("every recipe is a valid rule", () => {
    for (const recipe of RECIPES) expect(() => parseRuleConfig(recipe.kind, recipe.config)).not.toThrow();
    expect(RECIPES).toHaveLength(10);
  });
  it("rejects bad settings", () => {
    expect(() => parseRuleConfig("no_reply", { hours: [0] })).toThrow();
    expect(() => parseRuleConfig("date_field", { field: "bad field", offsetsDays: [0], time: "10:00", repeat: "once" })).toThrow();
  });
  it("renders template values on one line and never blank", () => {
    expect(renderParams(["Hi {{first_name}}", "{{service}}", "{{missing}}"], { first_name: "Asha", service: "Spa\nDay" }))
      .toEqual(["Hi Asha", "Spa Day", "-"]);
  });
});

describe("windowDecision", () => {
  it("sends inside quiet hours, waits outside them, skips when too late", () => {
    const due = new Date("2026-11-12T05:00:00Z");
    expect(windowDecision(settings, due, now)).toBe("send");
    expect(windowDecision(settings, due, new Date("2026-11-12T04:00:00Z"))).toBe("wait"); // not due yet
    expect(windowDecision(settings, new Date("2026-11-12T00:00:00Z"), new Date("2026-11-12T01:00:00Z"))).toBe("wait"); // 06:30 IST
    expect(windowDecision(settings, new Date("2026-11-11T20:00:00Z"), now)).toBe("late");
    expect(windowDecision({ ...settings, skipIfLateMinutes: 0 }, new Date("2026-11-01T00:00:00Z"), now)).toBe("send");
  });
});

const appointmentRule = {
  id: "r1", tenantId: "t1", kind: "appointment", config: { offsetsMinutes: [-120], statuses: ["CONFIRMED"] },
  templateName: "appt_reminder", languageCode: "en", bodyParams: ["{{first_name}}", "{{time}}"],
};

describe("runRule", () => {
  beforeEach(() => {
    m.appointments.mockResolvedValue([{
      id: "a1", scheduledAt: new Date("2026-11-12T08:00:00Z"), contactId: "c1",
      contact: { name: "Asha Rao" }, service: { name: "Consultation" },
    }]);
  });

  it("claims the occurrence, sends the template and logs SENT", async () => {
    const send = vi.fn().mockResolvedValue({ status: "SENT" });
    const counts = await runRule(appointmentRule, settings, now, send);
    expect(counts).toMatchObject({ sent: 1 });
    expect(m.appointments.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", status: { in: ["CONFIRMED"] }, contact: { tenantId: "t1" } });
    expect(m.deliveryCreate.mock.calls[0][0].data[0]).toMatchObject({ tenantId: "t1", ruleId: "r1", occurrenceKey: "appt:a1:-120", status: "SENDING" });
    expect(send).toHaveBeenCalledWith({ tenantId: "t1", contactId: "c1", templateName: "appt_reminder", languageCode: "en", bodyParams: ["Asha", "13:30"] });
    expect(m.deliveryUpdate).toHaveBeenCalledWith({ where: { id: "d-appt:a1:-120" }, data: { status: "SENT", reason: null } });
  });

  it("skips occurrences already in the log and ones another worker claimed", async () => {
    const send = vi.fn();
    m.deliveries.mockResolvedValue([{ occurrenceKey: "appt:a1:-120" }]);
    expect((await runRule(appointmentRule, settings, now, send)).sent).toBe(0);
    m.deliveries.mockResolvedValue([]);
    m.deliveryCreate.mockResolvedValue({ count: 0 }); // another worker claimed it
    expect((await runRule(appointmentRule, settings, now, send)).sent).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("logs a skip for the stop tag and the daily limit without sending", async () => {
    const send = vi.fn();
    m.contactFind.mockResolvedValue({ tags: ["paid"], optedOut: false });
    await runRule({ ...appointmentRule, config: { ...appointmentRule.config, stopIfTag: "paid" } }, settings, now, send);
    expect(m.deliveryCreate.mock.calls[0][0].data[0]).toMatchObject({ status: "SKIPPED", reason: "Contact is tagged paid" });
    m.contactFind.mockResolvedValue({ tags: [], optedOut: false });
    m.deliveryCount.mockResolvedValue(2);
    await runRule(appointmentRule, settings, now, send);
    expect(m.deliveryCreate.mock.calls[1][0].data[0]).toMatchObject({ status: "SKIPPED", reason: "Daily limit for this contact reached" });
    expect(send).not.toHaveBeenCalled();
  });

  it("waits outside quiet hours without logging anything", async () => {
    const send = vi.fn();
    const night = new Date("2026-11-12T17:00:00Z"); // 22:30 IST
    m.appointments.mockResolvedValue([{ id: "a2", scheduledAt: new Date("2026-11-12T19:00:00Z"), contactId: "c1", contact: { name: "A" }, service: { name: "S" } }]);
    expect((await runRule(appointmentRule, settings, night, send)).waiting).toBe(1);
    expect(m.deliveryCreate).not.toHaveBeenCalled();
  });

  it("sends to the owner's number in test mode", async () => {
    m.contactUpsert.mockResolvedValue({ id: "test-contact" });
    const send = vi.fn().mockResolvedValue({ status: "SENT" });
    await runRule(appointmentRule, { ...settings, testMode: true, testNumber: "+919810000000" }, now, send);
    expect(m.contactUpsert).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId_phoneNumber: { tenantId: "t1", phoneNumber: "+919810000000" } } }));
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ contactId: "test-contact" }));
    expect(m.deliveryCreate.mock.calls[0][0].data[0]).toMatchObject({ contactId: "c1", testMode: true });
  });

  it("finds birthdays by contact field once a year", async () => {
    const send = vi.fn().mockResolvedValue({ status: "SENT" });
    m.contacts.mockResolvedValueOnce([{ id: "c9", name: "Ravi K", tags: [], customFields: JSON.stringify({ birthday: "12/11/1990" }) }]).mockResolvedValue([]);
    const rule = { id: "r2", tenantId: "t1", kind: "date_field", config: RECIPES.find((r) => r.id === "birthday")!.config,
      templateName: "bday", languageCode: "en", bodyParams: ["{{first_name}}"] };
    await runRule(rule, settings, now, send);
    expect(m.deliveryCreate.mock.calls[0][0].data[0].occurrenceKey).toBe("date:2026-11-12:0");
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ contactId: "c9", bodyParams: ["Ravi"] }));
  });
});
