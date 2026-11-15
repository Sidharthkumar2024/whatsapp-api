import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  appointments: vi.fn(),
  appointmentClaim: vi.fn(),
  contacts: vi.fn(),
  contactFind: vi.fn(),
  contactUpsert: vi.fn(),
  conversations: vi.fn(),
  deliveries: vi.fn(),
  deliveryCreate: vi.fn(),
  deliveryMarker: vi.fn(),
  deliveryFindUnique: vi.fn(),
  deliveryUpdate: vi.fn(),
  deliveryCount: vi.fn(),
  paymentClaim: vi.fn(),
  eventCleanup: vi.fn(),
  events: vi.fn(),
  eventSnapshot: vi.fn(),
  rules: vi.fn(),
  settings: vi.fn(),
  features: vi.fn(),
  verifyShopifyCheckout: vi.fn(),
}));

vi.mock("@nexaflow/db", async (orig) => {
  const actual = await orig<typeof import("@nexaflow/db")>();
  return {
    Prisma: actual.Prisma,
    prisma: {
      appointment: { findMany: m.appointments, updateMany: m.appointmentClaim },
      contact: { findMany: m.contacts, findFirst: m.contactFind, upsert: m.contactUpsert },
      conversation: { findMany: m.conversations },
      reminderDelivery: {
        findMany: m.deliveries, createMany: m.deliveryCreate, create: m.deliveryMarker, findUnique: m.deliveryFindUnique, update: m.deliveryUpdate, count: m.deliveryCount,
      },
      reminderEvent: { findMany: m.events, findFirst: m.eventSnapshot, deleteMany: m.eventCleanup },
      reminderRule: { findMany: m.rules },
      reminderPaymentClaim: { findFirst: m.paymentClaim },
      reminderSettings: { findUnique: m.settings },
    },
  };
});
vi.mock("../lib/queue", () => ({ getQueueConnection: vi.fn(), getReminderQueue: vi.fn(), QueueNames: {}, trackWorker: vi.fn() }));
vi.mock("./flow/flowTimeTriggers.service", async () => {
  const real = await vi.importActual<typeof import("./flow/flowTimeTriggers.service")>("./flow/flowTimeTriggers.service");
  return { contactDateOccurrence: real.contactDateOccurrence };
});
vi.mock("./flow/engine", () => ({ startFlowRun: vi.fn() }));
vi.mock("./features.service", () => ({ getTenantFeatures: m.features }));
vi.mock("./integrationEvents.service", () => ({ verifyShopifyCheckoutRecovery: m.verifyShopifyCheckout }));

import { hasQuickReplyButton, runRule, scanReminders, type ReminderSettingsView } from "./reminder.service";
import { DEFAULT_ALREADY_PAID, eventVars, matchesAlreadyPaid, parseRuleConfig, RECIPES, renderParams, windowDecision } from "./reminderRules";

const settings: ReminderSettingsView = {
  enabled: true, timezone: "Asia/Kolkata", sendFrom: "09:00", sendUntil: "21:00",
  maxPerContactPerDay: 2, skipIfLateMinutes: 360, testMode: false, testNumber: null,
};
// 12 Nov 2026 12:00 IST.
const now = new Date("2026-11-12T06:30:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  m.appointmentClaim.mockResolvedValue({ count: 1 });
  m.eventCleanup.mockResolvedValue({ count: 0 });
  m.deliveries.mockResolvedValue([]);
  m.deliveryCreate.mockResolvedValue({ count: 1 });
  m.deliveryFindUnique.mockImplementation(async ({ where }) => ({ id: `d-${where.ruleId_occurrenceKey.occurrenceKey}` }));
  m.deliveryCount.mockResolvedValue(0);
  m.paymentClaim.mockResolvedValue(null);
  m.contactFind.mockResolvedValue({ tags: [], optedOut: false });
  m.contacts.mockResolvedValue([]);
  m.verifyShopifyCheckout.mockResolvedValue(null);
});

describe("recipes and rules", () => {
  it("every recipe is a valid rule", () => {
    for (const recipe of RECIPES) expect(() => parseRuleConfig(recipe.kind, recipe.config)).not.toThrow();
    expect(RECIPES.map(({ id }) => id)).toContain("woo_order_review");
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
    expect(m.deliveryCreate.mock.calls[0][0].data[0]).toMatchObject({ tenantId: "t1", ruleId: "r1", occurrenceKey: "live:appt:a1:-120", status: "SENDING" });
    expect(send).toHaveBeenCalledWith({ tenantId: "t1", contactId: "c1", templateName: "appt_reminder", languageCode: "en", bodyParams: ["Asha", "13:30"] });
    expect(m.deliveryUpdate).toHaveBeenCalledWith({ where: { id: "d-live:appt:a1:-120", tenantId: "t1" }, data: { status: "SENT", reason: null } });
  });

  it("skips occurrences already in the log and ones another worker claimed", async () => {
    const send = vi.fn();
    m.deliveries.mockResolvedValue([{ occurrenceKey: "appt:a1:-120", contactId: "c1" }]);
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
    expect(m.deliveryCreate.mock.calls[0][0].data[0]).toMatchObject({ contactId: "c1", testMode: true, occurrenceKey: "test:appt:a1:-120" });
  });

  it("keeps old previews, new previews and live deliveries isolated when test mode is toggled", async () => {
    type Delivery = { occurrenceKey: string; contactId: string; testMode: boolean };
    const rows: Delivery[] = [{ occurrenceKey: "appt:a1:-120", contactId: "c1", testMode: true }];
    m.deliveries.mockImplementation(async ({ where }) => rows.filter((row) => where.occurrenceKey.in.includes(row.occurrenceKey) && row.testMode === where.testMode));
    m.deliveryCreate.mockImplementation(async ({ data }: { data: Delivery[] }) => {
      if (rows.some((row) => row.occurrenceKey === data[0].occurrenceKey)) return { count: 0 };
      rows.push(data[0]);
      return { count: 1 };
    });
    m.deliveryCount.mockImplementation(async ({ where }) => rows.filter((row) => row.contactId === where.contactId && row.testMode === where.testMode).length);
    m.contactUpsert.mockResolvedValue({ id: "test-contact" });
    const liveSettings = { ...settings, maxPerContactPerDay: 1 };
    const previewSettings = { ...liveSettings, testMode: true, testNumber: "+919810000000" };
    const send = vi.fn().mockResolvedValue({ status: "SENT" });
    expect((await runRule(appointmentRule, previewSettings, now, send)).sent).toBe(0);
    expect((await runRule(appointmentRule, liveSettings, now, send)).sent).toBe(1);
    expect((await runRule(appointmentRule, liveSettings, now, send)).sent).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ contactId: "c1" }));
    expect(rows[1]).toMatchObject({ testMode: false, occurrenceKey: "live:appt:a1:-120" });
  });

  it("refuses to send to the customer if test mode has no valid test number", async () => {
    const send = vi.fn();
    await runRule(appointmentRule, { ...settings, testMode: true }, now, send);
    expect(send).not.toHaveBeenCalled();
    expect(m.deliveryCreate).not.toHaveBeenCalled();
  });

  it("finds both contacts with the same birthday once a year", async () => {
    const send = vi.fn().mockResolvedValue({ status: "SENT" });
    m.contacts.mockResolvedValueOnce([
      { id: "c9", name: "Ravi K", tags: [], customFields: JSON.stringify({ birthday: "12/11/1990" }) },
      { id: "c10", name: "Anita K", tags: [], customFields: JSON.stringify({ birthday: "12/11/1991" }) },
    ]);
    const rule = { id: "r2", tenantId: "t1", kind: "date_field", config: RECIPES.find((r) => r.id === "birthday")!.config,
      templateName: "bday", languageCode: "en", bodyParams: ["{{first_name}}"] };
    expect((await runRule(rule, settings, now, send)).sent).toBe(2);
    expect(m.deliveryCreate.mock.calls.map(([{ data }]) => data[0].occurrenceKey)).toEqual(["live:date:c9:2026-11-12:0", "live:date:c10:2026-11-12:0"]);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ contactId: "c9", bodyParams: ["Ravi"] }));
  });

  it("honors a legacy monthly claim for its recipient and sends to the other contacts", async () => {
    const rule = { ...appointmentRule, kind: "monthly_tag", config: { tag: "students", dayOfMonth: 12, time: "10:00" } };
    m.contacts.mockResolvedValue([{ id: "c1", name: "Asha" }, { id: "c2", name: "Ravi" }]);
    m.deliveries.mockResolvedValue([{ occurrenceKey: "month:2026-11", contactId: "c1" }]);
    const send = vi.fn().mockResolvedValue({ status: "SENT" });
    expect((await runRule(rule, settings, now, send)).sent).toBe(1);
    expect(m.deliveryCreate.mock.calls[0][0].data[0].occurrenceKey).toBe("live:month:c2:2026-11");
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ contactId: "c2" }));
  });

  it("stops only the confirmed due, and records the actual message sent for an unrelated due", async () => {
    const rule = { ...appointmentRule, kind: "date_field", config: {
      field: "due_date", offsetsDays: [0, -1], time: "10:00", repeat: "once", alreadyPaid: DEFAULT_ALREADY_PAID,
    } };
    m.contacts.mockResolvedValue([{ id: "c1", name: "Asha", customFields: JSON.stringify({ due_date: "2026-11-12" }) }]);
    m.paymentClaim.mockImplementation(async ({ where }) => where.paymentDueKey === "date:due_date:2026-11-12" ? { status: "CONFIRMED" } : null);
    const send = vi.fn().mockResolvedValue({ status: "SENT", receipt: { providerMessageId: "wamid.second", senderPhoneNumberId: "phone-1" } });
    expect((await runRule(rule, settings, now, send)).skipped).toBe(1);
    expect(send).not.toHaveBeenCalled();
    m.contacts.mockResolvedValue([{ id: "c1", name: "Asha", customFields: JSON.stringify({ due_date: "2026-11-13" }) }]);
    expect((await runRule(rule, settings, now, send)).sent).toBe(1);
    expect(m.paymentClaim.mock.calls.map(([query]) => query.where)).toEqual([
      expect.objectContaining({ tenantId: "t1", ruleId: "r1", contactId: "c1", paymentDueKey: "date:due_date:2026-11-12" }),
      expect.objectContaining({ tenantId: "t1", ruleId: "r1", contactId: "c1", paymentDueKey: "date:due_date:2026-11-13" }),
    ]);
    expect(m.deliveryUpdate).toHaveBeenLastCalledWith({
      where: { id: "d-live:date:c1:2026-11-13:-1", tenantId: "t1" },
      data: { status: "SENT", reason: null, providerMessageId: "wamid.second", senderPhoneNumberId: "phone-1", paymentDueKey: "date:due_date:2026-11-13", paymentButtonText: "Already paid" },
    });
  });

  it("can resume a pending due after rejection and never exposes preview receipts to payment claims", async () => {
    const rule = { ...appointmentRule, kind: "monthly_tag", config: { tag: "students", dayOfMonth: 12, time: "10:00", alreadyPaid: DEFAULT_ALREADY_PAID } };
    m.contacts.mockResolvedValue([{ id: "c1", name: "Asha" }]);
    m.paymentClaim.mockResolvedValueOnce({ status: "CLAIMED" });
    m.contactUpsert.mockResolvedValue({ id: "test-contact" });
    const send = vi.fn().mockResolvedValue({ status: "SENT", receipt: { providerMessageId: "wamid.preview", senderPhoneNumberId: "phone-1" } });
    expect((await runRule(rule, settings, now, send)).waiting).toBe(1);
    expect(m.deliveryCreate).not.toHaveBeenCalled();
    expect((await runRule(rule, { ...settings, testMode: true, testNumber: "+919810000000" }, now, send)).sent).toBe(1);
    expect(m.deliveryUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ data: { status: "SENT", reason: null } }));
    expect(m.paymentClaim).toHaveBeenCalledTimes(1);
    expect((await runRule(rule, settings, now, send)).sent).toBe(1);
    expect(m.deliveryUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ paymentDueKey: "month:students:2026-11" }) }));
  });

  it("does not send the 24-hour template if the legacy reminder already claimed the appointment", async () => {
    const rule = { ...appointmentRule, config: { offsetsMinutes: [-1440], statuses: ["CONFIRMED"] } };
    const scheduledAt = new Date("2026-11-13T06:00:00Z");
    m.appointments.mockResolvedValue([{ id: "a1", scheduledAt, contactId: "c1", contact: { name: "Asha" }, service: { name: "Consultation" } }]);
    m.appointmentClaim.mockResolvedValue({ count: 0 });
    const send = vi.fn();
    expect((await runRule(rule, settings, now, send)).skipped).toBe(1);
    expect(send).not.toHaveBeenCalled();
    expect(m.appointmentClaim).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({
      id: "a1", tenantId: "t1", scheduledAt, status: { in: ["CONFIRMED"] }, reminderSentAt: null,
    }) }));
  });
});

describe("scanReminders", () => {
  it("excludes suspended workspaces and partners and checks plan features once per workspace", async () => {
    m.rules.mockResolvedValue([appointmentRule, { ...appointmentRule, id: "r2" }, { ...appointmentRule, id: "r3", tenantId: "t2" }]);
    m.features.mockImplementation(async (tenantId) => ({ flows: tenantId === "t2" }));
    m.settings.mockResolvedValue({ ...settings, enabled: false });
    await scanReminders(now);
    expect(m.rules).toHaveBeenCalledWith(expect.objectContaining({ where: { enabled: true, tenant: {
      status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }],
    } } }));
    expect(m.features.mock.calls).toEqual([["t1"], ["t2"]]);
    expect(m.settings.mock.calls).toEqual([[{ where: { tenantId: "t2" } }]]);
    expect(m.deliveryCreate).not.toHaveBeenCalled();
  });
});

describe("event reminders (ADR-090)", () => {
  const cartRule = {
    id: "r-cart", tenantId: "t1", kind: "event", config: RECIPES.find((r) => r.id === "abandoned_cart")!.config,
    templateName: "cart_nudge", languageCode: "en", bodyParams: ["{{first_name}}", "{{checkout_url}}"],
  };
  const cart = { id: "e1", contactId: "c1", occurredAt: new Date("2026-11-12T05:00:00Z"), data: { checkout_url: "https://shop.example/c/1", cart_total: "1499 INR" } };

  it("sends an hour after the cart with the checkout link", async () => {
    m.events.mockResolvedValueOnce([cart]).mockResolvedValueOnce([]); // carts, then stop events
    m.contacts.mockResolvedValue([{ id: "c1", name: "Asha Rao" }]);
    const send = vi.fn().mockResolvedValue({ status: "SENT" });
    await runRule(cartRule, settings, now, send);
    expect(m.events.mock.calls[0][0].where).toMatchObject({ tenantId: "t1", name: "cart_abandoned" });
    expect(m.events.mock.calls[1][0].where).toMatchObject({ tenantId: "t1", OR: [{ contactId: { in: ["c1"] } }], name: { in: ["order_placed"] } });
    expect(m.deliveryCreate.mock.calls[0][0].data[0]).toMatchObject({ occurrenceKey: "live:event:e1:60", status: "SENDING" });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ contactId: "c1", bodyParams: ["Asha", "https://shop.example/c/1"] }));
  });

  it("skips a WooCommerce review when the customer has not opted in", async () => {
    const rule = {
      ...cartRule,
      config: { event: "woo_order_completed", offsetsMinutes: [60], stopOnEvents: [] },
    };
    m.events.mockResolvedValueOnce([{ ...cart, source: "WOOCOMMERCE" }]);
    m.contacts.mockResolvedValue([{ id: "c1", name: "Asha Rao" }]);
    m.contactFind.mockResolvedValueOnce({ tags: [], optedOut: false, optedInAt: null });
    const send = vi.fn();
    await runRule(rule, settings, now, send);
    expect(m.deliveryCreate.mock.calls[0][0].data[0]).toMatchObject({
      status: "SKIPPED", reason: "Contact has not opted in to WhatsApp messages",
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("skips with the reason once the order came after the cart", async () => {
    m.events.mockResolvedValueOnce([cart]).mockResolvedValueOnce([{ contactId: "c1", name: "order_placed", occurredAt: new Date("2026-11-12T05:20:00Z") }]);
    m.contacts.mockResolvedValue([{ id: "c1", name: "Asha Rao" }]);
    const send = vi.fn();
    await runRule(cartRule, settings, now, send);
    expect(m.deliveryCreate.mock.calls[0][0].data[0]).toMatchObject({ status: "SKIPPED", reason: "Stopped by order_placed" });
    expect(send).not.toHaveBeenCalled();
  });

  it("ignores an order from before this cart", async () => {
    m.events.mockResolvedValueOnce([cart]).mockResolvedValueOnce([{ contactId: "c1", name: "order_placed", occurredAt: new Date("2026-11-12T04:00:00Z") }]);
    m.contacts.mockResolvedValue([{ id: "c1", name: "Asha Rao" }]);
    const send = vi.fn().mockResolvedValue({ status: "SENT" });
    await runRule(cartRule, settings, now, send);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("validates event rules and builds template values from event data", () => {
    expect(() => parseRuleConfig("event", { event: "Cart Abandoned", offsetsMinutes: [60] })).toThrow();
    expect(() => parseRuleConfig("event", { event: "cart_abandoned", offsetsMinutes: [0] })).toThrow();
    expect(parseRuleConfig("event", { event: "cart_abandoned", offsetsMinutes: [60] })).toMatchObject({ stopOnEvents: [] });
    expect(eventVars({ "Checkout URL": "https://x\n/y", total: 12, ok: true, nested: { a: 1 }, name: "spoof" }))
      .toEqual({ checkout_url: "https://x /y", total: "12", ok: "true" });
  });
});

describe("Shopify checkout reminders", () => {
  const rule = {
    ...appointmentRule, kind: "event", config: { event: "cart_abandoned", offsetsMinutes: [60], stopOnEvents: ["order_placed"] },
    bodyParams: ["{{first_name}}", "{{checkout_url}}", "{{checkout_token}}", "{{integration_id}}"],
  };
  const checkout = {
    id: "checkout-a", contactId: "c1", source: "SHOPIFY", occurredAt: new Date("2026-11-12T05:00:00Z"),
    data: {
      integration_id: "store-a", checkout_token: "a".repeat(64), checkout_url: "https://shop.example/c/1",
      checkout_created_at: "2026-11-12T04:30:00Z",
    },
  };
  const order = {
    contactId: "c1", source: "SHOPIFY", name: "order_placed", occurredAt: new Date("2026-11-12T05:40:00Z"),
  };

  beforeEach(() => {
    m.contacts.mockResolvedValue([{ id: "c1", name: "Asha Rao" }]);
    m.contactFind.mockResolvedValue({ tags: [], optedOut: false, optedInAt: new Date("2026-10-01T00:00:00Z"), phoneNumber: "+919810000111" });
    m.eventSnapshot.mockResolvedValue({ id: "checkout-a" });
  });

  it("stops only the matching checkout even if the order is linked to a different contact", async () => {
    const checkoutB = { ...checkout, id: "checkout-b", data: { ...checkout.data, checkout_token: "b".repeat(64) } };
    m.events.mockResolvedValueOnce([checkout, checkoutB]).mockResolvedValueOnce([
      { ...order, contactId: "updated-contact", data: checkout.data },
      { ...order, data: { ...checkoutB.data, integration_id: "other-store" } },
      { ...order, source: "API", data: checkoutB.data },
    ]);
    m.verifyShopifyCheckout.mockResolvedValue({ updatedAt: checkout.occurredAt, checkoutUrl: "https://shop.example/current/2" });
    const send = vi.fn().mockResolvedValue({ status: "SENT" });
    expect(await runRule(rule, settings, now, send)).toMatchObject({ sent: 1, skipped: 1 });
    expect(m.verifyShopifyCheckout.mock.calls).toEqual([[{
      tenantId: "t1", integrationId: "store-a", checkoutToken: "b".repeat(64), checkoutUrl: "https://shop.example/c/1",
      checkoutCreatedAt: "2026-11-12T04:30:00Z", expectedPhone: "+919810000111",
    }]]);
    expect(m.eventSnapshot.mock.calls).toEqual([[{ where: {
      id: "checkout-b", tenantId: "t1", source: "SHOPIFY", contactId: "c1", occurredAt: checkout.occurredAt,
    }, select: { id: true } }]]);
    expect(send.mock.calls).toEqual([[expect.objectContaining({ bodyParams: ["Asha", "https://shop.example/current/2", "-", "-"] })]]);
    expect(m.deliveryCreate.mock.calls[0][0].data[0]).toMatchObject({ occurrenceKey: "live:event:checkout-a:60", status: "SKIPPED", reason: "Stopped by order_placed" });
  });

  it("waits when Shopify has not confirmed abandonment or checkout activity moved the due time", async () => {
    m.events.mockResolvedValueOnce([checkout]).mockResolvedValueOnce([])
      .mockResolvedValueOnce([checkout]).mockResolvedValueOnce([]);
    m.verifyShopifyCheckout.mockResolvedValueOnce(null).mockResolvedValueOnce({
      updatedAt: new Date("2026-11-12T06:00:00Z"), checkoutUrl: "https://shop.example/current/1",
    });
    const send = vi.fn();
    expect((await runRule(rule, settings, now, send)).waiting).toBe(1);
    expect((await runRule(rule, settings, now, send)).waiting).toBe(1);
    expect(m.deliveryCreate).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("requires WhatsApp opt-in and skips legacy checkouts without a verifiable identity", async () => {
    const legacyCheckout = { ...checkout, id: "old-checkout", data: { checkout_url: "https://shop.example/old" } };
    m.events.mockResolvedValueOnce([checkout, legacyCheckout]).mockResolvedValueOnce([]);
    m.contactFind.mockResolvedValue({ tags: [], optedOut: false, optedInAt: null });
    const send = vi.fn();
    expect((await runRule(rule, settings, now, send)).skipped).toBe(2);
    expect(m.deliveryCreate.mock.calls.map(([{ data }]) => data[0].reason)).toEqual([
      "Contact has not opted in to WhatsApp messages", "Shopify checkout cannot be verified",
    ]);
    expect(m.verifyShopifyCheckout).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("defers if the checkout changed while its provider status was being fetched", async () => {
    m.events.mockResolvedValueOnce([checkout]).mockResolvedValueOnce([]);
    m.verifyShopifyCheckout.mockResolvedValue({ updatedAt: checkout.occurredAt, checkoutUrl: "https://shop.example/current/1" });
    m.eventSnapshot.mockResolvedValue(null);
    const send = vi.fn();
    expect((await runRule(rule, settings, now, send)).waiting).toBe(1);
    expect(m.deliveryCreate).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("Already paid (ADR-090)", () => {
  it("pauses a payment reminder while the customer's claim is checked", async () => {
    const rule = { ...appointmentRule, kind: "date_field", config: RECIPES.find((r) => r.id === "payment_due")!.config, bodyParams: ["{{name}}"] };
    m.contacts.mockResolvedValueOnce([{ id: "c9", name: "Ravi", tags: [], customFields: JSON.stringify({ due_date: "2026-11-15" }) }]).mockResolvedValue([]);
    m.contactFind.mockResolvedValue({ tags: ["payment_claimed"], optedOut: false });
    const send = vi.fn();
    await runRule(rule, settings, now, send);
    expect(m.deliveryCreate.mock.calls[0][0].data[0]).toMatchObject({ status: "SKIPPED", reason: "Customer says it's already paid" });
    expect(send).not.toHaveBeenCalled();
  });

  it("matches only the configured button text and needs it on the template", () => {
    const config = { alreadyPaid: DEFAULT_ALREADY_PAID };
    expect(matchesAlreadyPaid(config, ["  already PAID "])).toBe(true);
    expect(matchesAlreadyPaid(config, ["paid already?"])).toBe(false);
    expect(matchesAlreadyPaid({}, ["Already paid"])).toBe(false);
    expect(hasQuickReplyButton([{ type: "QUICK_REPLY", text: "Already paid" }], "already paid")).toBe(true);
    expect(hasQuickReplyButton([{ type: "URL", text: "Already paid" }], "Already paid")).toBe(false);
    expect(hasQuickReplyButton(null, "Already paid")).toBe(false);
  });
});
