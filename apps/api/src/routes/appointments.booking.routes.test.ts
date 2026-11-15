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
}));

vi.mock("@nexaflow/db", () => {
  const prisma = {
    tenant: { findUnique: mocks.tenant },
    service: { findMany: mocks.findServices, findFirst: mocks.service },
    bookingSettings: { findUnique: mocks.settings },
    appointment: { findMany: mocks.bookings, create: mocks.addAppointment, count: mocks.countBookings },
    bookingHold: { findMany: mocks.holds },
    bookingBlock: { findMany: mocks.blocks, create: mocks.addBlock },
    contact: { upsert: mocks.upsertContact },
    $executeRaw: mocks.lock,
    $transaction: (callback: ((tx: unknown) => unknown) | Promise<unknown>[]) => Array.isArray(callback) ? Promise.all(callback) : callback(prisma),
  };
  return { prisma };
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
vi.mock("../services/agentWorkforce.service", () => ({}));
vi.mock("../services/notification.service", () => ({}));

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
});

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
