import express, { type NextFunction, type Request, type Response } from "express";
import type { Server } from "node:http";
import { ApiError } from "@nexaflow/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import appointmentsRouter, { publicBookingRouter } from "./appointments.routes";

const mocks = vi.hoisted(() => ({
  tenant: vi.fn(), findServices: vi.fn(), service: vi.fn(), settings: vi.fn(), bookings: vi.fn(), countBookings: vi.fn(),
  holds: vi.fn(), blocks: vi.fn(), addBlock: vi.fn(), upsertContact: vi.fn(), addAppointment: vi.fn(), lock: vi.fn(),
  audit: vi.fn(), webhook: vi.fn(), trigger: vi.fn(),
  staff: vi.fn(), staffFind: vi.fn(), staffCount: vi.fn(), staffCreate: vi.fn(), staffUpdate: vi.fn(), staffDelete: vi.fn(),
  members: vi.fn(), memberFind: vi.fn(), assignable: vi.fn(), notify: vi.fn(), findAppointment: vi.fn(), updateAppointment: vi.fn(),
  deleteBlock: vi.fn(),
}));

vi.mock("@nexaflow/db", () => {
  const prisma = {
    tenant: { findUnique: mocks.tenant },
    service: { findMany: mocks.findServices, findFirst: mocks.service },
    bookingSettings: { findUnique: mocks.settings },
    appointment: {
      findMany: mocks.bookings, create: mocks.addAppointment, count: mocks.countBookings,
      findFirst: mocks.findAppointment, update: mocks.updateAppointment,
    },
    bookingHold: { findMany: mocks.holds },
    bookingBlock: { findMany: mocks.blocks, create: mocks.addBlock, deleteMany: mocks.deleteBlock },
    bookingStaff: {
      findMany: mocks.staff, findFirst: mocks.staffFind, count: mocks.staffCount, create: mocks.staffCreate,
      update: mocks.staffUpdate, deleteMany: mocks.staffDelete,
    },
    user: { findMany: mocks.members, findFirst: mocks.memberFind },
    contact: { upsert: mocks.upsertContact },
    $executeRaw: mocks.lock,
    $transaction: (callback: ((tx: unknown) => unknown) | Promise<unknown>[]) => Array.isArray(callback) ? Promise.all(callback) : callback(prisma),
  };
  return { prisma, Prisma: { DbNull: "DbNull" } };
});
vi.mock("../middleware/auth", () => ({
  requireAuth: (req: Request, _res: Response, next: NextFunction) => {
    Object.assign(req, { tenantId: "tenant-a", userId: "user-a", userRole: req.get("x-test-role") ?? "BUSINESS_ADMIN" });
    next();
  },
  requireTenantScope: (_req: Request, _res: Response, next: NextFunction) => next(),
}));
vi.mock("../services/features.service", () => ({ requireFeature: () => (_req: Request, _res: Response, next: NextFunction) => next() }));
vi.mock("../services/audit.service", () => ({ logAudit: mocks.audit, extractRequestMeta: () => ({}) }));
vi.mock("../services/webhook.service", () => ({ emitWebhookEvent: mocks.webhook }));
vi.mock("../services/flow/flowTrigger.service", () => ({ dispatchFlowTriggers: mocks.trigger }));
vi.mock("../services/agentWorkforce.service", () => ({ assertAssignableWorkforceMember: mocks.assignable }));
vi.mock("../services/notification.service", () => ({ createNotification: mocks.notify }));
vi.mock("../services/businessWhatsAppAlerts.service", () => ({ enqueueBusinessWhatsAppAlert: vi.fn() }));

let server: Server;
let origin: string;
const service = { id: "ckv89xei00001siv2n7bfqwgg", name: "Consultation", durationMinutes: 30 };
const availability = {
  selfBookingEnabled: true, timezone: "America/New_York", slotMinutes: 30, capacity: 1, bufferMinutes: 0,
  minNoticeMinutes: 0, horizonDays: 14, holdMinutes: 10, defaultServiceId: null,
  weekly: Array.from({ length: 7 }, () => ({ open: true, ranges: [{ start: "09:00", end: "10:00" }] })),
};

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/public/booking", publicBookingRouter);
  app.use("/api/v1/appointments", appointmentsRouter);
  app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
    res.status(error instanceof ApiError ? error.statusCode : error instanceof ZodError ? 400 : 500).json({ message: error.message });
  });
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Booking HTTP fixture could not start.");
  origin = `http://127.0.0.1:${address.port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.tenant.mockImplementation(async ({ where }) => where.id === "tenant-a" ? { id: "tenant-a", status: "ACTIVE" } : null);
  mocks.findServices.mockResolvedValue([service]);
  mocks.service.mockImplementation(async ({ where }) => where.id === service.id && where.tenantId === "tenant-a" ? service : null);
  mocks.settings.mockResolvedValue(availability);
  mocks.bookings.mockResolvedValue([]);
  mocks.countBookings.mockResolvedValue(0);
  mocks.holds.mockResolvedValue([]);
  mocks.blocks.mockResolvedValue([]);
  mocks.upsertContact.mockResolvedValue({ id: "contact-a" });
  mocks.addAppointment.mockImplementation(async ({ data }) => ({ id: "appt-a", ...data }));
  mocks.addBlock.mockImplementation(async ({ data }) => ({ id: "block-a", ...data }));
  mocks.staff.mockResolvedValue([]);
  mocks.members.mockImplementation(async ({ where }) => (where.id?.in ? where.id.in.map((id: string) => ({ id })) : []));
  mocks.notify.mockResolvedValue({});
  mocks.assignable.mockImplementation(async (_tenantId: string, id: string) => ({ id, name: id }));
});

// Booking staff (ADR-091): public ids are BookingStaff ids; user ids stay private.
const asha = { id: "ckv89xei00011siv2n7bfqwgg", userId: "ckv89xei00021siv2n7bfqwgg", displayName: "Dr Asha", active: true, weekly: null, serviceIds: [] as string[], capacity: 1, sortOrder: 0 };
const ben = { id: "ckv89xei00012siv2n7bfqwgg", userId: "ckv89xei00022siv2n7bfqwgg", displayName: "Dr Ben", active: true, weekly: null, serviceIds: [] as string[], capacity: 1, sortOrder: 1 };
const futureDay = () => new Date(Date.now() + 48 * 3_600_000).toISOString().slice(0, 10);

function send(method: string, path: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${origin}${path}`, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${origin}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
}

describe("public booking slot discovery", () => {
  it("exposes availability configuration and only offers free slots for an active service in the same tenant", async () => {
    const base = `${origin}/public/booking/tenant-a`;
    expect(await (await fetch(base)).json()).toMatchObject({ data: { availability: { configured: true, timezone: "America/New_York" } } });
    const day = new Date(Date.now() + 48 * 3_600_000).toISOString().slice(0, 10);
    const url = `${base}/slots?serviceId=${service.id}&from=${day}&days=1`;
    const first = await fetch(url);
    const { data } = await first.json();
    expect(first.status).toBe(200);
    expect(first.headers.get("cache-control")).toBe("no-store");
    expect(data.slots.map((slot: { localTime: string }) => slot.localTime)).toEqual(["09:00", "09:30"]);
    mocks.bookings.mockResolvedValue([{ scheduledAt: new Date(data.slots[0].startsAt), durationMinutes: 30 }]);
    const second = await (await fetch(url)).json();
    expect(second.data.slots.map((slot: { localTime: string }) => slot.localTime)).toEqual(["09:30"]);
    expect(mocks.bookings.mock.calls.at(-1)?.[0].where.tenantId).toBe("tenant-a");
    expect((await fetch(url.replace("tenant-a", "tenant-b"))).status).toBe(404);
    expect((await fetch(url.replace(service.id, "ckv89xei00002siv2n7bfqwgg"))).status).toBe(404);
    expect((await fetch(url.replace(day, "2026-02-30"))).status).toBe(400);
  });

  it("keeps self-booking settings and slot validation inside the locked write", async () => {
    const path = "/public/booking/tenant-a";
    const { data } = await (await fetch(`${origin}${path}/slots?serviceId=${service.id}&days=7`)).json();
    const startsAt = data.slots[0].startsAt as string;
    const request = { serviceId: service.id, scheduledAt: startsAt, name: "Customer", phoneNumber: "+12025550101" };
    mocks.settings.mockResolvedValue({ ...availability, selfBookingEnabled: false });
    expect((await fetch(`${origin}${path}/slots?serviceId=${service.id}`)).status).toBe(403);
    expect((await post(path, request)).status).toBe(403);
    expect(mocks.lock).toHaveBeenCalled();
    expect(mocks.upsertContact).not.toHaveBeenCalled();
    mocks.settings.mockResolvedValue(availability);
    mocks.bookings.mockResolvedValue([{ scheduledAt: new Date(startsAt), durationMinutes: 30 }]);
    expect((await post(path, request)).status).toBe(409);
    expect(mocks.upsertContact).not.toHaveBeenCalled();
    mocks.bookings.mockResolvedValue([]);
    expect((await post(path, request)).status).toBe(201);
    expect(mocks.addAppointment).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: "tenant-a", contactId: "contact-a", scheduledAt: new Date(startsAt) }) });
  });
});

describe("appointment calendar", () => {
  it.each([
    ["2026-03-08", "2026-03-08T05:00:00.000Z", "2026-03-09T04:00:00.000Z"],
    ["2026-11-01", "2026-11-01T04:00:00.000Z", "2026-11-02T05:00:00.000Z"],
  ])("uses workspace day boundaries for bookings and blocks on %s", async (day, from, to) => {
    const query = `?calendarStart=${day}&calendarDays=1`;
    expect((await fetch(`${origin}/api/v1/appointments${query}`)).status).toBe(200);
    expect(mocks.bookings).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", scheduledAt: { gte: new Date(from), lt: new Date(to) } } }));
    expect((await fetch(`${origin}/api/v1/appointments/blocks${query}`)).status).toBe(200);
    expect(mocks.blocks).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", startsAt: { lt: new Date(to) }, endsAt: { gt: new Date(from) } } }));
  });

  it("reads a six-week month grid and nothing longer", async () => {
    const month = "?calendarStart=2026-10-26&calendarDays=42";
    expect((await fetch(`${origin}/api/v1/appointments${month}`)).status).toBe(200);
    expect(mocks.bookings).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", scheduledAt: { gte: new Date("2026-10-26T04:00:00.000Z"), lt: new Date("2026-12-07T05:00:00.000Z") } } }));
    expect((await fetch(`${origin}/api/v1/appointments/blocks${month}`)).status).toBe(200);
    mocks.bookings.mockClear();
    const tooLong = "?calendarStart=2026-10-26&calendarDays=43";
    expect((await fetch(`${origin}/api/v1/appointments${tooLong}`)).status).toBeGreaterThanOrEqual(400);
    expect((await fetch(`${origin}/api/v1/appointments/blocks${tooLong}`)).status).toBeGreaterThanOrEqual(400);
    expect(mocks.bookings).not.toHaveBeenCalled();
  });
});

describe("authenticated whole-day blocks", () => {
  it.each([
    ["2026-03-08", "2026-03-08T05:00:00.000Z", "2026-03-09T04:00:00.000Z"],
    ["2026-11-01", "2026-11-01T04:00:00.000Z", "2026-11-02T05:00:00.000Z"],
  ])("uses consecutive workspace midnights on %s", async (day, start, end) => {
    expect((await post("/api/v1/appointments/blocks", { from: day, through: day })).status).toBe(201);
    expect(mocks.addBlock.mock.calls[0]?.[0].data).toMatchObject({ tenantId: "tenant-a", startsAt: new Date(start), endsAt: new Date(end) });
    expect(mocks.audit).toHaveBeenCalledOnce();
  });

  it("retains the role boundary for schedule mutations", async () => {
    expect((await post("/api/v1/appointments/blocks", { from: "2026-03-08", through: "2026-03-08" }, { "x-test-role": "AGENT" })).status).toBe(403);
    expect(mocks.addBlock).not.toHaveBeenCalled();
  });
});

describe("booking staff (ADR-091)", () => {
  it("lets public visitors choose a person by public id without exposing user ids", async () => {
    mocks.staff.mockResolvedValue([asha, ben]);
    const base = `${origin}/public/booking/tenant-a`;
    const page = await (await fetch(base)).json();
    expect(page.data.staff).toEqual([
      { id: asha.id, name: "Dr Asha", serviceIds: [] },
      { id: ben.id, name: "Dr Ben", serviceIds: [] },
    ]);
    expect(JSON.stringify(page)).not.toContain(asha.userId);

    const url = `${base}/slots?serviceId=${service.id}&from=${futureDay()}&days=1`;
    mocks.bookings.mockResolvedValue([]);
    const first = (await (await fetch(url)).json()).data.slots;
    const nine = first[0].startsAt as string;
    mocks.bookings.mockResolvedValue([{ scheduledAt: new Date(nine), durationMinutes: 30, assignedAgentId: asha.userId }]);
    const withAsha = (await (await fetch(`${url}&staffId=${asha.id}`)).json()).data.slots;
    expect(withAsha.map((s: { localTime: string }) => s.localTime)).toEqual(["09:30"]);
    const anyone = (await (await fetch(url)).json()).data.slots;
    expect(anyone.map((s: { localTime: string }) => s.localTime)).toEqual(["09:00", "09:30"]);
    expect(JSON.stringify(anyone)).not.toContain(ben.userId);
    expect((await fetch(`${url}&staffId=ckv89xei00099siv2n7bfqwgg`)).status).toBe(404);

    const request = { serviceId: service.id, scheduledAt: nine, name: "Customer", phoneNumber: "+12025550101" };
    expect((await post("/public/booking/tenant-a", { ...request, staffId: asha.id })).status).toBe(409);
    mocks.staffFind.mockResolvedValue({ displayName: "Dr Ben" });
    const booked = await post("/public/booking/tenant-a", request);
    expect(booked.status).toBe(201);
    expect((await booked.json()).data).toMatchObject({ staffName: "Dr Ben" });
    expect(mocks.addAppointment.mock.calls.at(-1)?.[0].data).toMatchObject({ tenantId: "tenant-a", assignedAgentId: ben.userId, status: "PENDING" });
    expect(mocks.notify).toHaveBeenCalledWith(expect.objectContaining({ tenantId: "tenant-a", userId: ben.userId, type: "APPOINTMENT_ASSIGNED" }));
    expect(mocks.webhook).toHaveBeenLastCalledWith("tenant-a", "APPOINTMENT_BOOKED", expect.objectContaining({
      source: "PUBLIC_FORM", staffUserId: ben.userId, staffName: "Dr Ben",
    }));
  });

  it("keeps staff changes to account managers, checks the member, and audits", async () => {
    const path = `/api/v1/appointments/staff/${asha.userId}`;
    expect((await send("PUT", path, { capacity: 2 }, { "x-test-role": "AGENT" })).status).toBe(403);
    expect((await send("PUT", path, { capacity: 2, tenantId: "tenant-b" })).status).toBe(400);
    mocks.memberFind.mockResolvedValue({ id: asha.userId, name: "Asha" });
    mocks.staffFind.mockResolvedValue(null);
    mocks.staffCount.mockResolvedValue(0);
    mocks.staffCreate.mockImplementation(async ({ data }) => ({ id: asha.id, ...data, weekly: null }));
    const created = await send("PUT", path, { capacity: 2, displayName: "Dr Asha" });
    expect(created.status).toBe(201);
    expect(mocks.assignable).toHaveBeenCalledWith("tenant-a", asha.userId, "BUSINESS_ADMIN");
    expect(mocks.staffCreate.mock.calls[0][0].data).toMatchObject({ tenantId: "tenant-a", userId: asha.userId, capacity: 2, displayName: "Dr Asha" });
    expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "CREATE", resource: "BookingStaff", tenantId: "tenant-a" }));

    mocks.staffDelete.mockResolvedValue({ count: 0 });
    expect((await send("DELETE", path, {})).status).toBe(404);
    expect(mocks.staffDelete).toHaveBeenCalledWith({ where: { tenantId: "tenant-a", userId: asha.userId } });

    mocks.staff.mockResolvedValue([asha]);
    mocks.countBookings.mockResolvedValue(3);
    const list = await (await fetch(`${origin}/api/v1/appointments/staff`)).json();
    expect(list.data).toMatchObject({ unassignedUpcoming: 3, staff: [{ id: asha.id, userId: asha.userId, memberActive: true, ownHours: false }] });
    expect(mocks.countBookings.mock.calls.at(-1)?.[0].where).toMatchObject({ tenantId: "tenant-a", assignedAgentId: null });
  });

  it("records one person's time off", async () => {
    mocks.staffFind.mockResolvedValue({ id: asha.id });
    expect((await post("/api/v1/appointments/blocks", { from: "2026-03-08", through: "2026-03-08", staffUserId: asha.userId })).status).toBe(201);
    expect(mocks.staffFind).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: "tenant-a", userId: asha.userId } }));
    expect(mocks.addBlock.mock.calls[0]?.[0].data).toMatchObject({ tenantId: "tenant-a", staffUserId: asha.userId });
    mocks.staffFind.mockResolvedValue(null);
    expect((await post("/api/v1/appointments/blocks", { from: "2026-03-08", through: "2026-03-08", staffUserId: ben.userId })).status).toBe(400);
  });

  it("assigns new and moved bookings to someone free, and refuses a busy person", async () => {
    mocks.staff.mockResolvedValue([asha, ben]);
    mocks.upsertContact.mockResolvedValue({ id: "contact-a", name: "Walk in" });
    const day = futureDay();
    const slots = (await (await fetch(`${origin}/api/v1/appointments/slots?serviceId=${service.id}&from=${day}&days=1`)).json()).data;
    expect(slots.staff.map((s: { userId: string }) => s.userId)).toEqual([asha.userId, ben.userId]);
    const nine = slots.slots[0].startsAt as string;
    mocks.bookings.mockResolvedValue([{ scheduledAt: new Date(nine), durationMinutes: 30, assignedAgentId: asha.userId }]);
    mocks.addAppointment.mockImplementation(async ({ data }) => ({ id: "appt-b", ...data, contact: { name: "Walk in" } }));
    const walkIn = { walkIn: { name: "Walk in", phoneNumber: "+12025550102" }, serviceId: service.id, scheduledAt: nine };
    expect((await post("/api/v1/appointments", { ...walkIn, assignedAgentId: asha.userId })).status).toBe(409);
    expect((await post("/api/v1/appointments", walkIn)).status).toBe(201);
    expect(mocks.addAppointment.mock.calls.at(-1)?.[0].data).toMatchObject({ assignedAgentId: ben.userId, source: "ADMIN" });

    // Reassigning an upcoming booking to someone busy then is refused.
    mocks.findAppointment.mockResolvedValue({
      id: "appt-c", tenantId: "tenant-a", serviceId: service.id, status: "CONFIRMED", scheduledAt: new Date(nine), durationMinutes: 30, assignedAgentId: ben.userId,
    });
    expect((await send("PATCH", "/api/v1/appointments/appt-c", { assignedAgentId: asha.userId })).status).toBe(409);
    expect(mocks.updateAppointment).not.toHaveBeenCalled();
    // Moving keeps the person when they are free.
    mocks.updateAppointment.mockImplementation(async ({ data }) => ({ id: "appt-c", assignedAgentId: data.assignedAgentId, service: { name: "Consultation" }, contact: { name: "C" } }));
    const half = slots.slots[1].startsAt as string;
    expect((await send("PATCH", "/api/v1/appointments/appt-c", { scheduledAt: half })).status).toBe(200);
    expect(mocks.updateAppointment.mock.calls.at(-1)?.[0].data).toMatchObject({ assignedAgentId: ben.userId, scheduledAt: new Date(half) });
  });
});

describe("booking staff: admins, own time off, webhook person (ADR-091)", () => {
  const owner = { id: "ckv89xei00031siv2n7bfqwgg", name: "Owner", role: "BUSINESS_ADMIN", status: "ACTIVE" };

  it("lists who can be added (admins included) for managers only", async () => {
    mocks.members.mockImplementation(async ({ where }) => (where.id?.in ? where.id.in.map((id: string) => ({ id })) : [{ id: owner.id, name: owner.name, role: owner.role }]));
    const forAdmin = await (await fetch(`${origin}/api/v1/appointments/staff`)).json();
    expect(forAdmin.data.candidates).toEqual([{ id: owner.id, name: "Owner", role: "BUSINESS_ADMIN" }]);
    expect(mocks.members).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "tenant-a", status: "ACTIVE", role: { in: ["AGENT", "TEAM_LEAD", "BUSINESS_ADMIN"] } },
    }));
    const forLead = await (await fetch(`${origin}/api/v1/appointments/staff`, { headers: { "x-test-role": "TEAM_LEAD" } })).json();
    expect(forLead.data).not.toHaveProperty("candidates");
  });

  it("lets an admin book an admin who takes bookings, and tells webhooks who it is with", async () => {
    mocks.staff.mockResolvedValue([{ ...asha, userId: owner.id, displayName: "Owner" }]);
    mocks.memberFind.mockResolvedValue(owner);
    mocks.staffFind.mockResolvedValue({ id: asha.id, displayName: "Owner" });
    mocks.upsertContact.mockResolvedValue({ id: "contact-a", name: "Walk in" });
    mocks.addAppointment.mockImplementation(async ({ data }) => ({ id: "appt-o", ...data, contact: { name: "Walk in" } }));
    const free = (await (await fetch(`${origin}/api/v1/appointments/slots?serviceId=${service.id}&from=${futureDay()}&days=1`)).json()).data;
    const request = { walkIn: { name: "Walk in", phoneNumber: "+12025550103" }, serviceId: service.id, scheduledAt: free.slots[0].startsAt, assignedAgentId: owner.id };
    expect((await post("/api/v1/appointments", request, { "x-test-role": "TEAM_LEAD" })).status).toBe(400);
    expect(mocks.addAppointment).not.toHaveBeenCalled();
    expect((await post("/api/v1/appointments", request)).status).toBe(201);
    expect(mocks.assignable).not.toHaveBeenCalled();
    expect(mocks.addAppointment.mock.calls.at(-1)?.[0].data).toMatchObject({ tenantId: "tenant-a", assignedAgentId: owner.id, source: "ADMIN" });
    expect(mocks.webhook).toHaveBeenLastCalledWith("tenant-a", "APPOINTMENT_BOOKED", expect.objectContaining({
      source: "ADMIN", staffUserId: owner.id, staffName: "Owner",
    }));
  });

  it("lets booking staff manage only their own time off", async () => {
    const path = "/api/v1/appointments/my-time-off";
    const agent = { "x-test-role": "AGENT" };
    mocks.staffFind.mockResolvedValue(null);
    expect((await (await fetch(`${origin}${path}`, { headers: agent })).json()).data).toMatchObject({ bookable: false, timezone: "America/New_York", blocks: [] });
    expect((await post(path, { from: "2026-12-01", through: "2026-12-01" }, agent)).status).toBe(403);
    expect(mocks.addBlock).not.toHaveBeenCalled();

    mocks.staffFind.mockResolvedValue({ id: asha.id });
    mocks.memberFind.mockResolvedValue({ id: "user-a" });
    expect((await post(path, { from: "2026-12-01", through: "2026-12-01", staffUserId: ben.userId }, agent)).status).toBe(400);
    expect((await post(path, { from: "2026-12-01", through: "2026-12-01", reason: "Leave" }, agent)).status).toBe(201);
    expect(mocks.addBlock.mock.calls.at(-1)?.[0].data).toMatchObject({ tenantId: "tenant-a", staffUserId: "user-a", createdById: "user-a", reason: "Leave" });
    expect(mocks.audit).toHaveBeenLastCalledWith(expect.objectContaining({
      tenantId: "tenant-a", action: "CREATE", resource: "BookingBlock", newValues: expect.objectContaining({ actorScope: "SELF" }),
    }));

    const listed = await (await fetch(`${origin}${path}`, { headers: agent })).json();
    expect(listed.data.bookable).toBe(true);
    expect(mocks.blocks.mock.calls.at(-1)?.[0].where).toMatchObject({ tenantId: "tenant-a", staffUserId: "user-a" });

    mocks.deleteBlock.mockResolvedValue({ count: 0 });
    expect((await send("DELETE", `${path}/block-b`, {}, agent)).status).toBe(404);
    expect(mocks.deleteBlock).toHaveBeenLastCalledWith({ where: { id: "block-b", tenantId: "tenant-a", staffUserId: "user-a" } });
    mocks.deleteBlock.mockResolvedValue({ count: 1 });
    expect((await send("DELETE", `${path}/block-a`, {}, agent)).status).toBe(200);
  });
});
