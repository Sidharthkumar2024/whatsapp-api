import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rules: vi.fn(), createMany: vi.fn(), findFirst: vi.fn() }));
vi.mock("@nexaflow/db", () => ({
  Prisma: {},
  prisma: { reminderRule: { findMany: m.rules }, reminderEvent: { createMany: m.createMany, findFirst: m.findFirst } },
}));

import { eventUsage, recordReminderEvent, recordStoreEvent } from "./reminderEvents.service";

const cartRule = { config: { event: "cart_abandoned", offsetsMinutes: [60], stopOnEvents: ["order_placed"] } };

beforeEach(() => {
  vi.clearAllMocks();
  m.rules.mockResolvedValue([cartRule]);
  m.createMany.mockResolvedValue({ count: 1 });
  m.findFirst.mockResolvedValue({ id: "ev1" });
});

describe("reminder events (ADR-090)", () => {
  it("counts the rules an event starts and stops", () => {
    expect(eventUsage([cartRule, { config: { bad: true } }], "cart_abandoned")).toEqual({ starts: 1, stops: 0 });
    expect(eventUsage([cartRule], "order_placed")).toEqual({ starts: 0, stops: 1 });
    expect(eventUsage([cartRule], "other")).toEqual({ starts: 0, stops: 0 });
  });

  it("records once per external id, scoped to the tenant", async () => {
    const out = await recordReminderEvent({ tenantId: "t1", contactId: "c1", name: "cart_abandoned", externalId: "shopify-checkout:9", data: { checkout_url: "u", cart_total: null }, source: "SHOPIFY" });
    expect(m.rules).toHaveBeenCalledWith({ where: { tenantId: "t1", enabled: true, kind: "event" }, select: { config: true }, take: 200 });
    expect(m.createMany.mock.calls[0][0]).toMatchObject({ data: [{ tenantId: "t1", contactId: "c1", name: "cart_abandoned", externalId: "shopify-checkout:9", data: { checkout_url: "u" } }], skipDuplicates: true });
    expect(out).toEqual({ id: "ev1", duplicate: false, starts: 1, stops: 0 });
    m.createMany.mockResolvedValueOnce({ count: 0 });
    expect(await recordReminderEvent({ tenantId: "t1", contactId: "c1", name: "cart_abandoned", externalId: "shopify-checkout:9", source: "SHOPIFY" }))
      .toMatchObject({ id: "ev1", duplicate: true });
  });

  it("drops store events no rule uses, and never throws for store webhooks", async () => {
    m.rules.mockResolvedValue([]);
    await recordStoreEvent({ tenantId: "t1", contactId: "c1", name: "order_placed", externalId: "woo-order:5", source: "WOOCOMMERCE" });
    expect(m.createMany).not.toHaveBeenCalled();
    m.rules.mockRejectedValueOnce(new Error("db down"));
    await expect(recordStoreEvent({ tenantId: "t1", contactId: "c1", name: "order_placed", source: "WOOCOMMERCE" })).resolves.toBeUndefined();
    await expect(recordReminderEvent({ tenantId: "t1", contactId: "c1", name: "Bad Name", source: "API" })).rejects.toThrow();
  });
});
