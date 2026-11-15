import { enqueueBusinessWhatsAppAlert } from "./businessWhatsAppAlerts.service";
import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { isValidTimezone } from "./businessHours.service";
import {
  addDays, defaultWeekly, isSlotOpen, LIMITS, listSlots, localDateOf, normalizeWeekly, zonedToUtc,
  type AvailabilitySettings, type Block, type Busy, type Slot, type WeeklyDay,
} from "./bookingSlots";

/**
 * Appointment availability (Appointments → Availability / Block time) and the
 * booking guard every booking path uses.
 *
 * A tenant without BookingSettings keeps the earlier behaviour: bookings are
 * not limited. Once availability is saved, every booking (admin, public page,
 * chatbot, reschedule) must land on an offered slot with room left. Checks and
 * writes run under a per-tenant Postgres advisory lock so two requests cannot
 * both take the last place.
 */

export interface BookingSettingsView extends AvailabilitySettings {
  configured: boolean;
  selfBookingEnabled: boolean;
  holdMinutes: number;
  defaultServiceId: string | null;
}

const COUNTED_STATUSES = ["PENDING", "CONFIRMED", "COMPLETED"] as const;

function clamp(value: unknown, [min, max]: readonly [number, number], fallback: number): number {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function toView(row: {
  selfBookingEnabled: boolean; timezone: string; weekly: unknown; slotMinutes: number; capacity: number;
  bufferMinutes: number; minNoticeMinutes: number; horizonDays: number; holdMinutes: number; defaultServiceId: string | null;
} | null): BookingSettingsView {
  if (!row) {
    return {
      configured: false, selfBookingEnabled: true, timezone: "Asia/Kolkata", weekly: defaultWeekly(), slotMinutes: 30,
      capacity: 1, bufferMinutes: 0, minNoticeMinutes: 60, horizonDays: 30, holdMinutes: 10, defaultServiceId: null,
    };
  }
  return {
    configured: true,
    selfBookingEnabled: row.selfBookingEnabled,
    timezone: row.timezone,
    weekly: normalizeWeekly(row.weekly),
    slotMinutes: row.slotMinutes,
    capacity: row.capacity,
    bufferMinutes: row.bufferMinutes,
    minNoticeMinutes: row.minNoticeMinutes,
    horizonDays: row.horizonDays,
    holdMinutes: row.holdMinutes,
    defaultServiceId: row.defaultServiceId,
  };
}

type Db = Prisma.TransactionClient | typeof prisma;

export async function getBookingSettings(tenantId: string, db: Db = prisma): Promise<BookingSettingsView> {
  return toView(await db.bookingSettings.findUnique({ where: { tenantId } }));
}

export interface BookingSettingsInput {
  selfBookingEnabled?: boolean;
  timezone?: string;
  weekly?: WeeklyDay[];
  slotMinutes?: number;
  capacity?: number;
  bufferMinutes?: number;
  minNoticeMinutes?: number;
  horizonDays?: number;
  holdMinutes?: number;
  defaultServiceId?: string | null;
}

export async function updateBookingSettings(tenantId: string, input: BookingSettingsInput): Promise<BookingSettingsView> {
  return withBookingLock(tenantId, async (tx) => {
    const current = await getBookingSettings(tenantId, tx);
    const timezone = (input.timezone ?? current.timezone).trim();
    if (!isValidTimezone(timezone)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a valid time zone.");
    const defaultServiceId = input.defaultServiceId === undefined ? current.defaultServiceId : input.defaultServiceId;
    if (defaultServiceId) {
      const service = await tx.service.findFirst({ where: { id: defaultServiceId, tenantId }, select: { id: true } });
      if (!service) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "That service was not found in this workspace.");
    }
    const data = {
      selfBookingEnabled: input.selfBookingEnabled ?? current.selfBookingEnabled,
      timezone,
      weekly: normalizeWeekly(input.weekly ?? current.weekly) as unknown as Prisma.InputJsonValue,
      slotMinutes: clamp(input.slotMinutes ?? current.slotMinutes, LIMITS.slotMinutes, 30),
      capacity: clamp(input.capacity ?? current.capacity, LIMITS.capacity, 1),
      bufferMinutes: clamp(input.bufferMinutes ?? current.bufferMinutes, LIMITS.bufferMinutes, 0),
      minNoticeMinutes: clamp(input.minNoticeMinutes ?? current.minNoticeMinutes, LIMITS.minNoticeMinutes, 60),
      horizonDays: clamp(input.horizonDays ?? current.horizonDays, LIMITS.horizonDays, 30),
      holdMinutes: clamp(input.holdMinutes ?? current.holdMinutes, LIMITS.holdMinutes, 10),
      defaultServiceId: defaultServiceId || null,
    };
    return toView(await tx.bookingSettings.upsert({ where: { tenantId }, update: data, create: { tenantId, ...data } }));
  });
}

/** Bookings, unexpired holds and blocks that overlap a window, for the slot engine. */
async function loadOccupancy(
  db: Db,
  tenantId: string,
  from: Date,
  to: Date,
  exclude: { appointmentId?: string; holdId?: string } = {},
): Promise<{ busy: Busy[]; blocks: Block[] }> {
  const now = new Date();
  // Look back a day so long bookings that started earlier still count.
  const lookback = new Date(from.getTime() - 24 * 3_600_000);
  const [appointments, holds, blocks] = await Promise.all([
    db.appointment.findMany({
      where: {
        tenantId, status: { in: [...COUNTED_STATUSES] }, scheduledAt: { gte: lookback, lt: to },
        ...(exclude.appointmentId ? { id: { not: exclude.appointmentId } } : {}),
      },
      select: { scheduledAt: true, durationMinutes: true },
    }),
    db.bookingHold.findMany({
      where: {
        tenantId, expiresAt: { gt: now }, startsAt: { gte: lookback, lt: to },
        ...(exclude.holdId ? { id: { not: exclude.holdId } } : {}),
      },
      select: { startsAt: true, durationMinutes: true },
    }),
    db.bookingBlock.findMany({
      where: { tenantId, endsAt: { gt: from }, startsAt: { lt: to } },
      select: { startsAt: true, endsAt: true },
    }),
  ]);
  return {
    busy: [
      ...appointments.map((a) => ({ startsAt: a.scheduledAt, durationMinutes: a.durationMinutes })),
      ...holds.map((h) => ({ startsAt: h.startsAt, durationMinutes: h.durationMinutes })),
    ],
    blocks,
  };
}

async function serviceMinutes(db: Db, tenantId: string, serviceId: string | null | undefined, fallback: number): Promise<number> {
  if (!serviceId) return fallback;
  const service = await db.service.findFirst({ where: { id: serviceId, tenantId, isActive: true }, select: { durationMinutes: true } });
  if (!service) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Service not found.");
  return service.durationMinutes;
}

export function assertPublicBookingEnabled(settings: Pick<BookingSettingsView, "selfBookingEnabled">) {
  if (!settings.selfBookingEnabled) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Online booking is turned off for this business.");
  }
}

export async function listFreeSlots(tenantId: string, input: { serviceId?: string | null; fromDate?: string; days?: number; now?: Date; selfBookingOnly?: boolean }): Promise<{
  settings: BookingSettingsView; slots: Slot[];
}> {
  const settings = await getBookingSettings(tenantId);
  if (input.selfBookingOnly) assertPublicBookingEnabled(settings);
  const now = input.now ?? new Date();
  const days = Math.min(62, Math.max(1, input.days ?? 7));
  const duration = await serviceMinutes(prisma, tenantId, input.serviceId ?? settings.defaultServiceId, settings.slotMinutes);
  if (input.selfBookingOnly && !settings.configured) return { settings, slots: [] };
  const today = localDateOf(now, settings.timezone);
  const fromDate = input.fromDate && input.fromDate > today ? input.fromDate : today;
  const horizonEnd = addDays(today, settings.horizonDays);
  if (fromDate >= horizonEnd) return { settings, slots: [] };
  const rangeEnd = addDays(fromDate, days);
  const effectiveEnd = rangeEnd < horizonEnd ? rangeEnd : horizonEnd;
  const windowStart = zonedToUtc(fromDate, "00:00", settings.timezone);
  const windowEnd = new Date(zonedToUtc(effectiveEnd, "00:00", settings.timezone).getTime() + settings.bufferMinutes * 60_000);
  const occupancy = await loadOccupancy(prisma, tenantId, windowStart, windowEnd);
  return { settings, slots: listSlots({ settings, serviceMinutes: duration, now, fromDate: input.fromDate, days, ...occupancy }) };
}

/** Run `fn` while holding this tenant's booking lock (one transaction). */
export async function withBookingLock<T>(tenantId: string, fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`booking:${tenantId}`}, 0))`;
    return fn(tx);
  });
}

/**
 * Throws 409 unless `startsAt` is an offered slot with room left. Call inside
 * withBookingLock. Workspaces without availability settings are not limited.
 */
export async function assertSlotBookable(tx: Prisma.TransactionClient, tenantId: string, input: {
  startsAt: Date;
  durationMinutes: number;
  excludeAppointmentId?: string;
  excludeHoldId?: string;
  now?: Date;
  selfBookingOnly?: boolean;
}): Promise<void> {
  const settings = await getBookingSettings(tenantId, tx);
  if (input.selfBookingOnly) assertPublicBookingEnabled(settings);
  if (!settings.configured) return;
  const now = input.now ?? new Date();
  const from = new Date(input.startsAt.getTime() - 86_400_000);
  const to = new Date(input.startsAt.getTime() + 86_400_000 * 2);
  const occupancy = await loadOccupancy(tx, tenantId, from, to, { appointmentId: input.excludeAppointmentId, holdId: input.excludeHoldId });
  const open = isSlotOpen({ settings, serviceMinutes: input.durationMinutes, now, days: 1, startsAt: input.startsAt, ...occupancy });
  if (!open) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "That time is not available. Choose one of the free times.");
  }
}

/** Hold a time for a chat while the customer confirms. Returns the hold. */
export async function createBookingHold(tenantId: string, input: {
  startsAt: Date; serviceId?: string | null; contactId?: string | null; flowRunId?: string | null;
}): Promise<{ id: string; expiresAt: Date }> {
  return withBookingLock(tenantId, async (tx) => {
    const settings = await getBookingSettings(tenantId, tx);
    const duration = await serviceMinutes(tx, tenantId, input.serviceId ?? settings.defaultServiceId, settings.slotMinutes);
    await assertSlotBookable(tx, tenantId, { startsAt: input.startsAt, durationMinutes: duration });
    const expiresAt = new Date(Date.now() + settings.holdMinutes * 60_000);
    return tx.bookingHold.create({
      data: {
        tenantId, startsAt: input.startsAt, durationMinutes: duration, expiresAt,
        serviceId: input.serviceId ?? settings.defaultServiceId, contactId: input.contactId ?? null, flowRunId: input.flowRunId ?? null,
      },
      select: { id: true, expiresAt: true },
    });
  });
}

export async function releaseBookingHold(tenantId: string, holdId: string): Promise<void> {
  await prisma.bookingHold.deleteMany({ where: { id: holdId, tenantId } });
}

export async function listBookingBlocks(tenantId: string, from: Date, to: Date) {
  return prisma.bookingBlock.findMany({
    where: { tenantId, endsAt: { gt: from }, startsAt: { lt: to } },
    orderBy: { startsAt: "asc" },
    select: { id: true, startsAt: true, endsAt: true, reason: true },
  });
}

export async function createBookingBlock(tenantId: string, input: { startsAt: Date; endsAt: Date; reason?: string | null; createdById?: string }, db: Db = prisma) {
  if (!(input.endsAt > input.startsAt)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The end must be after the start.");
  if (input.endsAt.getTime() - input.startsAt.getTime() > 366 * 86_400_000) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Block at most one year at a time.");
  }
  return db.bookingBlock.create({
    data: { tenantId, startsAt: input.startsAt, endsAt: input.endsAt, reason: input.reason?.trim().slice(0, 120) || null, createdById: input.createdById ?? null },
    select: { id: true, startsAt: true, endsAt: true, reason: true },
  });
}

export async function deleteBookingBlock(tenantId: string, id: string): Promise<boolean> {
  const result = await prisma.bookingBlock.deleteMany({ where: { id, tenantId } });
  return result.count > 0;
}

/**
 * Turn a chat hold into a confirmed appointment. The hold must still be
 * unexpired; the slot is re-checked (excluding the hold itself) under the
 * booking lock, then the hold is removed.
 */
export async function confirmBookingHold(tenantId: string, input: { holdId: string; contactId: string; notes?: string | null }) {
  const appointment = await withBookingLock(tenantId, async (tx) => {
    const hold = await tx.bookingHold.findFirst({ where: { id: input.holdId, tenantId, expiresAt: { gt: new Date() } } });
    if (!hold) throw new ApiError(ErrorCodes.CONFLICT, 409, "The held time expired.");
    if (!hold.serviceId) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a service for chat bookings.");
    const service = await tx.service.findFirst({ where: { id: hold.serviceId, tenantId, isActive: true }, select: { id: true, name: true } });
    if (!service) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Service not found.");
    const contact = await tx.contact.findFirst({ where: { id: input.contactId, tenantId }, select: { id: true } });
    if (!contact) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
    await assertSlotBookable(tx, tenantId, { startsAt: hold.startsAt, durationMinutes: hold.durationMinutes, excludeHoldId: hold.id });
    const appointment = await tx.appointment.create({
      data: {
        tenantId, contactId: contact.id, serviceId: service.id, scheduledAt: hold.startsAt,
        durationMinutes: hold.durationMinutes, status: "CONFIRMED", source: "WHATSAPP_FLOW", notes: input.notes ?? null,
      },
      select: { id: true, scheduledAt: true, durationMinutes: true },
    });
    await tx.bookingHold.delete({ where: { id: hold.id } });
    return { ...appointment, serviceId: service.id, serviceName: service.name };
  });
  void enqueueBusinessWhatsAppAlert({
    tenantId,
    eventType: "APPOINTMENT_BOOKED",
    referenceId: appointment.id,
    details: `${appointment.serviceName} · ${appointment.scheduledAt.toISOString()}`,
  });
  return appointment;
}
