import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  settings: vi.fn(),
  upsert: vi.fn(),
  appointments: vi.fn(),
  holds: vi.fn(),
  holdCreate: vi.fn(),
  holdDelete: vi.fn(),
  blocks: vi.fn(),
  blockCreate: vi.fn(),
  blockDelete: vi.fn(),
  service: vi.fn(),
  lock: vi.fn(),
}));

vi.mock("@nexaflow/db", () => {
  const client = {
    bookingSettings: { findUnique: m.settings, upsert: m.upsert },
    appointment: { findMany: m.appointments },
    bookingHold: { findMany: m.holds, create: m.holdCreate, deleteMany: m.holdDelete },
    bookingBlock: { findMany: m.blocks, create: m.blockCreate, deleteMany: m.blockDelete },
    service: { findFirst: m.service },
    $executeRaw: m.lock,
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(client),
  };
  return { prisma: client };
});

import { prisma } from "@nexaflow/db";
import { assertSlotBookable, createBookingBlock, createBookingHold, listFreeSlots, updateBookingSettings } from "./booking.service";
import { zonedToUtc } from "./bookingSlots";

const tx = prisma as never;
const row = {
  selfBookingEnabled: true, timezone: "Asia/Kolkata", slotMinutes: 30, capacity: 1, bufferMinutes: 0,
  minNoticeMinutes: 0, horizonDays: 30, holdMinutes: 10, defaultServiceId: null,
  weekly: Array.from({ length: 7 }, () => ({ open: true, ranges: [{ start: "09:00", end: "18:00" }] })),
};
const slot = zonedToUtc("2026-11-16", "10:00", "Asia/Kolkata");
const now = new Date("2026-11-15T06:30:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  m.settings.mockResolvedValue(row);
  m.appointments.mockResolvedValue([]);
  m.holds.mockResolvedValue([]);
  m.blocks.mockResolvedValue([]);
  m.service.mockResolvedValue({ durationMinutes: 30, id: "s1" });
});

describe("assertSlotBookable", () => {
  it("does not limit workspaces without saved availability", async () => {
    m.settings.mockResolvedValue(null);
    await expect(assertSlotBookable(tx, "t1", { startsAt: new Date("2026-11-16T02:13:00Z"), durationMinutes: 30, now })).resolves.toBeUndefined();
    expect(m.appointments).not.toHaveBeenCalled();
  });

  it("refuses a full slot and a time that is not offered", async () => {
    m.appointments.mockResolvedValue([{ scheduledAt: slot, durationMinutes: 30 }]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).rejects.toMatchObject({ statusCode: 409 });
    m.appointments.mockResolvedValue([]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: new Date(slot.getTime() + 7 * 60_000), durationMinutes: 30, now })).rejects.toMatchObject({ statusCode: 409 });
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).resolves.toBeUndefined();
  });

  it("counts unexpired holds, and ignores the appointment being moved", async () => {
    m.holds.mockResolvedValue([{ startsAt: slot, durationMinutes: 30 }]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).rejects.toMatchObject({ statusCode: 409 });
    m.holds.mockResolvedValue([]);
    await assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now, excludeAppointmentId: "a1" });
    expect(m.appointments.mock.calls.at(-1)?.[0].where).toMatchObject({ tenantId: "t1", id: { not: "a1" } });
    expect(m.holds.mock.calls.at(-1)?.[0].where).toMatchObject({ tenantId: "t1", expiresAt: { gt: expect.any(Date) } });
  });
});

describe("holds and locking", () => {
  it("takes the tenant lock, checks the slot, then holds it", async () => {
    m.holdCreate.mockResolvedValue({ id: "h1", expiresAt: new Date() });
    vi.useFakeTimers({ now });
    try {
      await createBookingHold("t1", { startsAt: slot, serviceId: "s1", contactId: "c1" });
    } finally {
      vi.useRealTimers();
    }
    expect(m.lock).toHaveBeenCalledTimes(1);
    expect(m.service).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "s1", tenantId: "t1", isActive: true } }));
    expect(m.holdCreate.mock.calls[0][0].data).toMatchObject({ tenantId: "t1", startsAt: slot, durationMinutes: 30, contactId: "c1" });
  });
});

describe("settings, slots and blocks", () => {
  it("rejects an unknown time zone and a service from another workspace", async () => {
    await expect(updateBookingSettings("t1", { timezone: "Mars/Base" })).rejects.toMatchObject({ statusCode: 400 });
    m.service.mockResolvedValue(null);
    await expect(updateBookingSettings("t1", { defaultServiceId: "other" })).rejects.toMatchObject({ statusCode: 404 });
    expect(m.upsert).not.toHaveBeenCalled();
  });

  it("lists free slots using the service length", async () => {
    const { slots } = await listFreeSlots("t1", { serviceId: "s1", fromDate: "2026-11-16", days: 1, now });
    expect(slots[0]).toMatchObject({ localDate: "2026-11-16", localTime: "09:00", remaining: 1 });
    expect(slots.at(-1)?.localTime).toBe("17:30");
  });

  it("validates blocked time", async () => {
    await expect(createBookingBlock("t1", { startsAt: slot, endsAt: slot })).rejects.toMatchObject({ statusCode: 400 });
    m.blockCreate.mockResolvedValue({ id: "b1" });
    await createBookingBlock("t1", { startsAt: slot, endsAt: new Date(slot.getTime() + 3_600_000), reason: "  Diwali  " });
    expect(m.blockCreate.mock.calls[0][0].data).toMatchObject({ tenantId: "t1", reason: "Diwali" });
  });
});
