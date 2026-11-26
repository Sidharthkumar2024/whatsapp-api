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
  staff: vi.fn(),
  staffFind: vi.fn(),
  staffCount: vi.fn(),
  staffCreate: vi.fn(),
  staffUpdate: vi.fn(),
  members: vi.fn(),
  memberFind: vi.fn(),
  serviceCount: vi.fn(),
  holdFind: vi.fn(),
  holdDeleteOne: vi.fn(),
  contactFind: vi.fn(),
  appointmentCreate: vi.fn(),
  workforce: vi.fn(),
}));

vi.mock("@nexaflow/db", () => {
  const client = {
    bookingSettings: { findUnique: m.settings, upsert: m.upsert },
    appointment: { findMany: m.appointments, create: m.appointmentCreate },
    bookingHold: { findMany: m.holds, create: m.holdCreate, deleteMany: m.holdDelete, findFirst: m.holdFind, delete: m.holdDeleteOne },
    bookingBlock: { findMany: m.blocks, create: m.blockCreate, deleteMany: m.blockDelete },
    bookingStaff: { findMany: m.staff, findFirst: m.staffFind, count: m.staffCount, create: m.staffCreate, update: m.staffUpdate },
    user: { findMany: m.members, findFirst: m.memberFind },
    service: { findFirst: m.service, count: m.serviceCount },
    contact: { findFirst: m.contactFind },
    $executeRaw: m.lock,
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(client),
  };
  return { prisma: client, Prisma: { DbNull: "DbNull" } };
});
vi.mock("./businessWhatsAppAlerts.service", () => ({ enqueueBusinessWhatsAppAlert: vi.fn() }));
vi.mock("./agentWorkforce.service", () => ({ assertAssignableWorkforceMember: m.workforce }));

import { prisma } from "@nexaflow/db";
import { UserRole } from "@nexaflow/shared";
import {
  assertAppointmentAssignee, assertSlotBookable, bookingPersonName, confirmBookingHold, createBookingBlock, createBookingHold, deleteBookingBlock,
  listFreeSlots, listOwnBookingBlocks, updateBookingSettings, upsertBookingStaff,
} from "./booking.service";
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
  m.service.mockResolvedValue({ durationMinutes: 30, id: "s1", name: "Consultation" });
  m.staff.mockResolvedValue([]);
  m.members.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map((id) => ({ id })));
});

/** A booking-staff row; weekly null = follows the business hours. */
const person = (userId: string, extra: Record<string, unknown> = {}) => ({
  id: `bs-${userId}`, userId, displayName: userId.toUpperCase(), active: true, weekly: null, serviceIds: [] as string[],
  capacity: 1, sortOrder: 0, ...extra,
});

describe("assertSlotBookable", () => {
  it("does not limit workspaces without saved availability", async () => {
    m.settings.mockResolvedValue(null);
    await expect(assertSlotBookable(tx, "t1", { startsAt: new Date("2026-11-16T02:13:00Z"), durationMinutes: 30, now })).resolves.toEqual({ staffUserId: null });
    expect(m.appointments).not.toHaveBeenCalled();
  });

  it("refuses a full slot and a time that is not offered", async () => {
    m.appointments.mockResolvedValue([{ scheduledAt: slot, durationMinutes: 30 }]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).rejects.toMatchObject({ statusCode: 409 });
    m.appointments.mockResolvedValue([]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: new Date(slot.getTime() + 7 * 60_000), durationMinutes: 30, now })).rejects.toMatchObject({ statusCode: 409 });
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).resolves.toEqual({ staffUserId: null });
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

describe("per-staff calendars (ADR-091)", () => {
  const at = (time: string) => zonedToUtc("2026-11-16", time, "Asia/Kolkata");

  it("books the fairest free person, and a chosen person only when they are free", async () => {
    m.staff.mockResolvedValue([person("ua"), person("ub")]);
    m.appointments.mockResolvedValue([{ scheduledAt: slot, durationMinutes: 30, assignedAgentId: "ua" }]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).resolves.toEqual({ staffUserId: "ub" });
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now, staffUserId: "ua" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now, staffUserId: "ub" })).resolves.toEqual({ staffUserId: "ub" });
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now, staffUserId: "uc" })).rejects.toMatchObject({ statusCode: 400 });
    // Both busy: the time is gone.
    m.appointments.mockResolvedValue([
      { scheduledAt: slot, durationMinutes: 30, assignedAgentId: "ua" },
      { scheduledAt: slot, durationMinutes: 30, assignedAgentId: "ub" },
    ]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("spreads work: fewest bookings that day first, then staff order; unassigned bookings count against nobody", async () => {
    m.staff.mockResolvedValue([person("ua"), person("ub")]);
    m.appointments.mockResolvedValue([{ scheduledAt: slot, durationMinutes: 30, assignedAgentId: null }]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).resolves.toEqual({ staffUserId: "ua" });
    m.appointments.mockResolvedValue([{ scheduledAt: at("09:00"), durationMinutes: 30, assignedAgentId: "ua" }]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).resolves.toEqual({ staffUserId: "ub" });
  });

  it("uses each person's own hours, services and time off, and skips members who left", async () => {
    const mornings = Array.from({ length: 7 }, () => ({ open: true, ranges: [{ start: "09:00", end: "10:00" }] }));
    m.staff.mockResolvedValue([person("ua", { weekly: mornings }), person("ub", { serviceIds: ["s2"] })]);
    // 10:00 is after ua's hours and ub doesn't do s1.
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now, serviceId: "s1" })).rejects.toMatchObject({ statusCode: 409 });
    await expect(assertSlotBookable(tx, "t1", { startsAt: at("09:30"), durationMinutes: 30, now, serviceId: "s1" })).resolves.toEqual({ staffUserId: "ua" });
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now, serviceId: "s2" })).resolves.toEqual({ staffUserId: "ub" });
    m.blocks.mockResolvedValue([{ startsAt: slot, endsAt: at("11:00"), staffUserId: "ub" }]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now, serviceId: "s2" })).rejects.toMatchObject({ statusCode: 409 });
    m.blocks.mockResolvedValue([]);
    m.members.mockResolvedValue([{ id: "ua" }]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now, serviceId: "s2" })).rejects.toMatchObject({ statusCode: 409 });
    expect(m.members.mock.calls.at(-1)?.[0].where).toMatchObject({ tenantId: "t1", status: "ACTIVE", role: { in: ["AGENT", "TEAM_LEAD", "BUSINESS_ADMIN"] } });
  });

  it("without booking staff, one person's time off doesn't close the business", async () => {
    m.blocks.mockResolvedValue([{ startsAt: slot, endsAt: at("11:00"), staffUserId: "ua" }]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).resolves.toEqual({ staffUserId: null });
    m.blocks.mockResolvedValue([{ startsAt: slot, endsAt: at("11:00"), staffUserId: null }]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("a person-only check does nothing without booking staff", async () => {
    const past = new Date("2020-01-01T00:00:00Z");
    await expect(assertSlotBookable(tx, "t1", { startsAt: past, durationMinutes: 30, now, staffUserId: "ua", onlyStaffCheck: true }))
      .resolves.toEqual({ staffUserId: "ua" });
    expect(m.appointments).not.toHaveBeenCalled();
  });

  it("lists free times with who is free, for one person or anyone who does the service", async () => {
    m.staff.mockResolvedValue([person("ua"), person("ub", { serviceIds: ["s2"] })]);
    const anyone = await listFreeSlots("t1", { serviceId: "s1", fromDate: "2026-11-16", days: 1, now });
    expect(anyone.staff.map((s) => s.userId)).toEqual(["ua"]);
    expect(anyone.slots[0]).toMatchObject({ localTime: "09:00", remaining: 1, staffUserIds: ["ua"] });
    const s2 = await listFreeSlots("t1", { serviceId: "s1", fromDate: "2026-11-16", days: 1, now, staffUserId: "ub" });
    expect(s2.slots).toEqual([]);
  });

  it("adds only active team members, with services from the same workspace", async () => {
    m.memberFind.mockResolvedValue(null);
    await expect(upsertBookingStaff("t1", "ux", {})).rejects.toMatchObject({ statusCode: 400 });
    expect(m.memberFind.mock.calls[0][0].where).toMatchObject({ id: "ux", tenantId: "t1", status: "ACTIVE", role: { in: ["AGENT", "TEAM_LEAD", "BUSINESS_ADMIN"] } });
    m.memberFind.mockResolvedValue({ id: "ua", name: "Asha" });
    m.staffFind.mockResolvedValue(null);
    m.staffCount.mockResolvedValue(0);
    m.serviceCount.mockResolvedValue(1);
    await expect(upsertBookingStaff("t1", "ua", { serviceIds: ["s1", "s9"] })).rejects.toMatchObject({ statusCode: 400 });
    expect(m.serviceCount.mock.calls[0][0].where).toMatchObject({ tenantId: "t1" });
    m.staffCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "bs1", ...data, weekly: null }));
    const { before, after } = await upsertBookingStaff("t1", "ua", { capacity: 500, weekly: null });
    expect(m.staffCreate.mock.calls[0][0].data).toMatchObject({ tenantId: "t1", userId: "ua", displayName: "Asha", capacity: 100, weekly: "DbNull", active: true });
    expect(before).toBeNull();
    expect(after).toMatchObject({ id: "bs1", ownHours: false, memberActive: true });
  });

  it("gives a chat booking to someone else free when the held person can't take it", async () => {
    m.staff.mockResolvedValue([person("ua"), person("ub")]);
    m.members.mockResolvedValue([{ id: "ub" }]); // ua left the team after the hold
    m.holdFind.mockResolvedValue({ id: "h1", tenantId: "t1", startsAt: slot, durationMinutes: 30, serviceId: "s1", staffUserId: "ua" });
    m.contactFind.mockResolvedValue({ id: "c1" });
    m.appointmentCreate.mockImplementation(async ({ data }: { data: { scheduledAt: Date; durationMinutes: number } }) => ({ id: "a1", scheduledAt: data.scheduledAt, durationMinutes: data.durationMinutes }));
    m.staffFind.mockResolvedValue({ displayName: "Ben" });
    vi.useFakeTimers({ now });
    try {
      await expect(confirmBookingHold("t1", { holdId: "h1", contactId: "c1" })).resolves.toMatchObject({ staffUserId: "ub", staffName: "Ben" });
    } finally {
      vi.useRealTimers();
    }
    expect(m.appointmentCreate.mock.calls[0][0].data).toMatchObject({ tenantId: "t1", assignedAgentId: "ub", status: "CONFIRMED" });
    expect(m.holdDeleteOne).toHaveBeenCalledWith({ where: { id: "h1" } });
  });

  it("holds the fairest free person for a chat", async () => {
    m.staff.mockResolvedValue([person("ua"), person("ub")]);
    m.appointments.mockResolvedValue([{ scheduledAt: slot, durationMinutes: 30, assignedAgentId: "ua" }]);
    m.holdCreate.mockResolvedValue({ id: "h1", expiresAt: new Date() });
    vi.useFakeTimers({ now });
    try {
      await createBookingHold("t1", { startsAt: slot, serviceId: "s1", contactId: "c1" });
    } finally {
      vi.useRealTimers();
    }
    expect(m.holdCreate.mock.calls[0][0].data).toMatchObject({ tenantId: "t1", staffUserId: "ub", serviceId: "s1" });
  });
});

describe("admins, own time off and names (ADR-091)", () => {
  const owner = { id: "uo", name: "Owner", role: "BUSINESS_ADMIN", status: "ACTIVE" };

  it("keeps the workforce rule for agents and leads, and lets only an admin book an admin who takes bookings", async () => {
    m.workforce.mockResolvedValue({ id: "ua", name: "Asha" });
    m.memberFind.mockResolvedValueOnce({ id: "ua", name: "Asha", role: "AGENT", status: "ACTIVE" });
    await expect(assertAppointmentAssignee("t1", "ua", UserRole.TEAM_LEAD, { forAppointment: true })).resolves.toEqual({ id: "ua", name: "Asha" });
    expect(m.workforce).toHaveBeenCalledWith("t1", "ua", UserRole.TEAM_LEAD);
    expect(m.memberFind.mock.calls.at(-1)?.[0].where).toEqual({ id: "ua", tenantId: "t1" });

    m.memberFind.mockResolvedValue(owner);
    await expect(assertAppointmentAssignee("t1", "uo", UserRole.TEAM_LEAD, { forAppointment: false })).rejects.toMatchObject({ statusCode: 400 });
    m.staffFind.mockResolvedValue(null);
    await expect(assertAppointmentAssignee("t1", "uo", UserRole.BUSINESS_ADMIN, { forAppointment: true })).rejects.toMatchObject({ statusCode: 400 });
    await expect(assertAppointmentAssignee("t1", "uo", UserRole.BUSINESS_ADMIN, { forAppointment: false })).resolves.toEqual({ id: "uo", name: "Owner" });
    m.staffFind.mockResolvedValue({ id: "bs-uo" });
    await expect(assertAppointmentAssignee("t1", "uo", UserRole.BUSINESS_ADMIN, { forAppointment: true })).resolves.toEqual({ id: "uo", name: "Owner" });
    expect(m.staffFind.mock.calls.at(-1)?.[0].where).toEqual({ tenantId: "t1", userId: "uo", active: true });
    m.memberFind.mockResolvedValue({ ...owner, status: "SUSPENDED" });
    await expect(assertAppointmentAssignee("t1", "uo", UserRole.BUSINESS_ADMIN, { forAppointment: false })).rejects.toMatchObject({ statusCode: 400 });
    expect(m.workforce).toHaveBeenCalledTimes(1);
  });

  it("offers an admin who takes bookings", async () => {
    m.staff.mockResolvedValue([person("uo")]);
    await expect(assertSlotBookable(tx, "t1", { startsAt: slot, durationMinutes: 30, now })).resolves.toEqual({ staffUserId: "uo" });
    expect(m.members.mock.calls.at(-1)?.[0].where.role).toEqual({ in: ["AGENT", "TEAM_LEAD", "BUSINESS_ADMIN"] });
  });

  it("keeps own time off to the person", async () => {
    await listOwnBookingBlocks("t1", "ua", now);
    expect(m.blocks.mock.calls.at(-1)?.[0].where).toEqual({ tenantId: "t1", staffUserId: "ua", endsAt: { gt: now } });
    m.blockDelete.mockResolvedValue({ count: 0 });
    await expect(deleteBookingBlock("t1", "b1", "ua")).resolves.toBe(false);
    expect(m.blockDelete).toHaveBeenLastCalledWith({ where: { id: "b1", tenantId: "t1", staffUserId: "ua" } });
    m.blockDelete.mockResolvedValue({ count: 1 });
    await expect(deleteBookingBlock("t1", "b1")).resolves.toBe(true);
    expect(m.blockDelete).toHaveBeenLastCalledWith({ where: { id: "b1", tenantId: "t1" } });
  });

  it("names the person a booking is with", async () => {
    m.staffFind.mockResolvedValueOnce({ displayName: "Dr Asha" });
    await expect(bookingPersonName("t1", "ua")).resolves.toBe("Dr Asha");
    m.staffFind.mockResolvedValueOnce(null);
    m.memberFind.mockResolvedValueOnce({ name: "Ben" });
    await expect(bookingPersonName("t1", "ub")).resolves.toBe("Ben");
    expect(m.memberFind.mock.calls.at(-1)?.[0].where).toEqual({ id: "ub", tenantId: "t1" });
    await expect(bookingPersonName("t1", null)).resolves.toBeNull();
  });
});
