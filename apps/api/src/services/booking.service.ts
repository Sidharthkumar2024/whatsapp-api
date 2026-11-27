import { enqueueBusinessWhatsAppAlert } from "./businessWhatsAppAlerts.service";
import { Prisma, prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, UserRole } from "@nexaflow/shared";
import { assertAssignableWorkforceMember } from "./agentWorkforce.service";
import { isValidTimezone } from "./businessHours.service";
import {
  addDays, defaultWeekly, isSlotOpen, LIMITS, listSlots, listStaffSlots, localDateOf, normalizeWeekly, pickStaff, staffDoesService, zonedToUtc,
  type AvailabilitySettings, type Slot, type StaffBlock, type StaffBusy, type StaffCalendar, type StaffSlot, type WeeklyDay,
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
 *
 * Per-staff calendars (ADR-091): once a workspace has active booking staff,
 * each person has their own hours, services, capacity and time off. A time
 * is free when at least one suitable person is free; the guard returns who
 * the booking is with (the chosen person, or the fairest free one).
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

// ---------------------------------------------------------------------------
// Booking staff (ADR-091)
// ---------------------------------------------------------------------------

export const MAX_BOOKING_STAFF = 100;
/**
 * Who can be booked: agents and team leads (the appointment-assignment rule)
 * and business admins, since owners often see customers too (ADR-091).
 */
const STAFF_ROLES = ["AGENT", "TEAM_LEAD", "BUSINESS_ADMIN"] as const;

export interface BookingStaffView {
  id: string;
  userId: string;
  displayName: string;
  active: boolean;
  /** false when the member was deactivated or changed role; never offered. */
  memberActive: boolean;
  /** false = follows the business hours. */
  ownHours: boolean;
  weekly: WeeklyDay[];
  serviceIds: string[];
  capacity: number;
  sortOrder: number;
}

type StaffRow = { id: string; userId: string; displayName: string; active: boolean; weekly: unknown; serviceIds: string[]; capacity: number; sortOrder: number };

function staffView(row: StaffRow, businessWeekly: WeeklyDay[], memberActive = true): BookingStaffView {
  const ownHours = Array.isArray(row.weekly);
  return {
    id: row.id, userId: row.userId, displayName: row.displayName, active: row.active, memberActive, ownHours,
    weekly: ownHours ? normalizeWeekly(row.weekly) : businessWeekly,
    serviceIds: row.serviceIds, capacity: row.capacity, sortOrder: row.sortOrder,
  };
}

export async function listBookingStaff(tenantId: string, db: Db = prisma, settings?: BookingSettingsView): Promise<BookingStaffView[]> {
  const business = settings ?? await getBookingSettings(tenantId, db);
  const rows = await db.bookingStaff.findMany({
    where: { tenantId },
    orderBy: [{ sortOrder: "asc" }, { displayName: "asc" }],
    take: MAX_BOOKING_STAFF,
  });
  if (!rows.length) return [];
  const members = await db.user.findMany({
    where: { tenantId, id: { in: rows.map((r) => r.userId) }, status: "ACTIVE", role: { in: [...STAFF_ROLES] } },
    select: { id: true },
  });
  const activeIds = new Set(members.map((m) => m.id));
  return rows.map((row) => staffView(row, business.weekly, activeIds.has(row.userId)));
}

async function activeStaffCalendars(db: Db, tenantId: string, settings: BookingSettingsView): Promise<(StaffCalendar & { id: string; displayName: string })[]> {
  const staff = await listBookingStaff(tenantId, db, settings);
  return staff.filter((s) => s.active && s.memberActive).map((s) => ({
    id: s.id, displayName: s.displayName, userId: s.userId, weekly: s.weekly, capacity: s.capacity, serviceIds: s.serviceIds,
  }));
}

/** Bookable people for the public page: opaque ids and names only, never user ids. */
export async function listPublicBookingStaff(tenantId: string): Promise<Array<{ id: string; name: string; serviceIds: string[] }>> {
  const settings = await getBookingSettings(tenantId);
  return (await activeStaffCalendars(prisma, tenantId, settings))
    .map((s) => ({ id: s.id, name: s.displayName, serviceIds: [...s.serviceIds] }));
}

/** Is this user active booking staff (entry on, member active)? */
export async function isActiveBookingStaff(tenantId: string, userId: string, db: Db = prisma): Promise<boolean> {
  const entry = await db.bookingStaff.findFirst({ where: { tenantId, userId, active: true }, select: { id: true } });
  if (!entry) return false;
  return !!(await db.user.findFirst({ where: { id: userId, tenantId, status: "ACTIVE", role: { in: [...STAFF_ROLES] } }, select: { id: true } }));
}

/** Active members who can be added to booking staff (for the staff dialog). */
export async function listBookingStaffCandidates(tenantId: string): Promise<Array<{ id: string; name: string; role: string }>> {
  return prisma.user.findMany({
    where: { tenantId, status: "ACTIVE", role: { in: [...STAFF_ROLES] } },
    orderBy: { name: "asc" },
    select: { id: true, name: true, role: true },
    take: 500,
  });
}

/**
 * Who an appointment, or a booking-staff entry, can belong to. Agents and team
 * leads follow the workforce rule (assertAssignableWorkforceMember, which
 * conversation assignment also uses). An active business admin is allowed
 * only when a business admin is acting, and for appointments only once that
 * admin is active booking staff (ADR-091).
 */
export async function assertAppointmentAssignee(
  tenantId: string, userId: string, actorRole: UserRole, opts: { forAppointment: boolean },
): Promise<{ id: string; name: string }> {
  const target = await prisma.user.findFirst({ where: { id: userId, tenantId }, select: { id: true, name: true, role: true, status: true } });
  if (target?.role !== UserRole.BUSINESS_ADMIN) return assertAssignableWorkforceMember(tenantId, userId, actorRole);
  if (target.status !== "ACTIVE" || actorRole !== UserRole.BUSINESS_ADMIN) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Assignee must be an active member of this account.");
  }
  if (opts.forAppointment && !(await isActiveBookingStaff(tenantId, userId))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Add this admin to booking staff before giving them appointments.");
  }
  return { id: target.id, name: target.name };
}

/** The name a booking is "with": the booking-staff name, else the member's name. */
export async function bookingPersonName(tenantId: string, userId: string | null | undefined, db: Db = prisma): Promise<string | null> {
  if (!userId) return null;
  const entry = await db.bookingStaff.findFirst({ where: { tenantId, userId }, select: { displayName: true } });
  if (entry) return entry.displayName;
  return (await db.user.findFirst({ where: { id: userId, tenantId }, select: { name: true } }))?.name ?? null;
}

/** Map a public staff id to the person behind it. 404 unless they take bookings. */
export async function resolvePublicStaff(tenantId: string, staffId: string): Promise<{ userId: string; name: string }> {
  const settings = await getBookingSettings(tenantId);
  const person = (await activeStaffCalendars(prisma, tenantId, settings)).find((s) => s.id === staffId);
  if (!person) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "That person isn't taking bookings.");
  return { userId: person.userId, name: person.displayName };
}

export interface BookingStaffInput {
  displayName?: string;
  active?: boolean;
  /** null = follow the business hours. */
  weekly?: WeeklyDay[] | null;
  serviceIds?: string[];
  capacity?: number;
  sortOrder?: number;
}

/** Add or update one bookable person. The user must be an active member. */
export async function upsertBookingStaff(tenantId: string, userId: string, input: BookingStaffInput): Promise<{ before: BookingStaffView | null; after: BookingStaffView }> {
  return withBookingLock(tenantId, async (tx) => {
    const user = await tx.user.findFirst({
      where: { id: userId, tenantId, status: "ACTIVE", role: { in: [...STAFF_ROLES] } },
      select: { id: true, name: true },
    });
    if (!user) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose an active member of this account.");
    const settings = await getBookingSettings(tenantId, tx);
    const existing = await tx.bookingStaff.findFirst({ where: { tenantId, userId } });
    if (!existing && await tx.bookingStaff.count({ where: { tenantId } }) >= MAX_BOOKING_STAFF) {
      throw new ApiError(ErrorCodes.BAD_REQUEST, 400, `You can have up to ${MAX_BOOKING_STAFF} bookable people.`);
    }
    const serviceIds = input.serviceIds === undefined ? existing?.serviceIds ?? [] : [...new Set(input.serviceIds)];
    if (serviceIds.length) {
      const found = await tx.service.count({ where: { tenantId, id: { in: serviceIds } } });
      if (found !== serviceIds.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose services from this account.");
    }
    const weekly = input.weekly === undefined
      ? (existing?.weekly ?? null)
      : input.weekly === null ? null : (normalizeWeekly(input.weekly) as unknown as Prisma.InputJsonValue);
    const data = {
      displayName: (input.displayName ?? existing?.displayName ?? user.name).trim().slice(0, 80) || user.name,
      active: input.active ?? existing?.active ?? true,
      weekly: weekly === null ? Prisma.DbNull : (weekly as Prisma.InputJsonValue),
      serviceIds,
      capacity: clamp(input.capacity ?? existing?.capacity ?? 1, LIMITS.capacity, 1),
      sortOrder: clamp(input.sortOrder ?? existing?.sortOrder ?? 0, [0, 1000], 0),
    };
    const row = existing
      ? await tx.bookingStaff.update({ where: { id: existing.id }, data })
      : await tx.bookingStaff.create({ data: { tenantId, userId, ...data } });
    return { before: existing ? staffView(existing, settings.weekly) : null, after: staffView(row, settings.weekly) };
  });
}

/** Upcoming bookings with no person. With booking staff they hold nobody's time, so the UI asks to assign them. */
export async function countUnassignedUpcoming(tenantId: string, now = new Date()): Promise<number> {
  return prisma.appointment.count({
    where: { tenantId, assignedAgentId: null, status: { in: ["PENDING", "CONFIRMED"] }, scheduledAt: { gte: now } },
  });
}

/** Stop taking bookings for a person. Their existing appointments stay assigned. */
export async function removeBookingStaff(tenantId: string, userId: string): Promise<boolean> {
  return (await prisma.bookingStaff.deleteMany({ where: { tenantId, userId } })).count > 0;
}

/** Bookings, unexpired holds and blocks that overlap a window, for the slot engine. */
async function loadOccupancy(
  db: Db,
  tenantId: string,
  from: Date,
  to: Date,
  exclude: { appointmentId?: string; holdId?: string } = {},
): Promise<{ busy: StaffBusy[]; blocks: StaffBlock[] }> {
  const now = new Date();
  // Look back a day so long bookings that started earlier still count.
  const lookback = new Date(from.getTime() - 24 * 3_600_000);
  const [appointments, holds, blocks] = await Promise.all([
    db.appointment.findMany({
      where: {
        tenantId, status: { in: [...COUNTED_STATUSES] }, scheduledAt: { gte: lookback, lt: to },
        ...(exclude.appointmentId ? { id: { not: exclude.appointmentId } } : {}),
      },
      select: { scheduledAt: true, durationMinutes: true, assignedAgentId: true },
    }),
    db.bookingHold.findMany({
      where: {
        tenantId, expiresAt: { gt: now }, startsAt: { gte: lookback, lt: to },
        ...(exclude.holdId ? { id: { not: exclude.holdId } } : {}),
      },
      select: { startsAt: true, durationMinutes: true, staffUserId: true },
    }),
    db.bookingBlock.findMany({
      where: { tenantId, endsAt: { gt: from }, startsAt: { lt: to } },
      select: { startsAt: true, endsAt: true, staffUserId: true },
    }),
  ]);
  return {
    busy: [
      ...appointments.map((a) => ({ startsAt: a.scheduledAt, durationMinutes: a.durationMinutes, staffUserId: a.assignedAgentId ?? null })),
      ...holds.map((h) => ({ startsAt: h.startsAt, durationMinutes: h.durationMinutes, staffUserId: h.staffUserId ?? null })),
    ],
    // Without staff calendars, one person's time off doesn't close the business.
    blocks: blocks.map((b) => ({ startsAt: b.startsAt, endsAt: b.endsAt, staffUserId: b.staffUserId ?? null })),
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

export interface SlotStaff { id: string; userId: string; displayName: string }

export async function listFreeSlots(tenantId: string, input: {
  serviceId?: string | null; fromDate?: string; days?: number; now?: Date; selfBookingOnly?: boolean;
  /** ADR-091: only this person's free times. */
  staffUserId?: string | null;
}): Promise<{
  settings: BookingSettingsView; slots: Array<Slot | StaffSlot>;
  /** Bookable people who do this service (empty without staff calendars). */
  staff: SlotStaff[];
  /** true once the workspace has active booking staff: times follow their calendars. */
  staffMode: boolean;
}> {
  const settings = await getBookingSettings(tenantId);
  if (input.selfBookingOnly) assertPublicBookingEnabled(settings);
  const now = input.now ?? new Date();
  const days = Math.min(62, Math.max(1, input.days ?? 7));
  const serviceId = input.serviceId ?? settings.defaultServiceId;
  const duration = await serviceMinutes(prisma, tenantId, serviceId, settings.slotMinutes);
  const everyone = await activeStaffCalendars(prisma, tenantId, settings);
  const staffMode = everyone.length > 0;
  const calendars = everyone.filter((s) => staffDoesService(s, serviceId));
  const staff = calendars.map(({ id, userId, displayName }) => ({ id, userId, displayName }));
  if (input.staffUserId && !calendars.some((s) => s.userId === input.staffUserId)) return { settings, slots: [], staff, staffMode };
  if (input.selfBookingOnly && !settings.configured && !staffMode) return { settings, slots: [], staff, staffMode };
  const today = localDateOf(now, settings.timezone);
  const fromDate = input.fromDate && input.fromDate > today ? input.fromDate : today;
  const horizonEnd = addDays(today, settings.horizonDays);
  if (fromDate >= horizonEnd) return { settings, slots: [], staff, staffMode };
  const rangeEnd = addDays(fromDate, days);
  const effectiveEnd = rangeEnd < horizonEnd ? rangeEnd : horizonEnd;
  const windowStart = zonedToUtc(fromDate, "00:00", settings.timezone);
  const windowEnd = new Date(zonedToUtc(effectiveEnd, "00:00", settings.timezone).getTime() + settings.bufferMinutes * 60_000);
  const occupancy = await loadOccupancy(prisma, tenantId, windowStart, windowEnd);
  if (staffMode) {
    return {
      settings, staff, staffMode,
      slots: listStaffSlots({ settings, serviceMinutes: duration, now, fromDate: input.fromDate, days, staff: calendars, serviceId, onlyUserId: input.staffUserId, ...occupancy }),
    };
  }
  return {
    settings, staff, staffMode,
    slots: listSlots({ settings, serviceMinutes: duration, now, fromDate: input.fromDate, days, busy: occupancy.busy, blocks: occupancy.blocks.filter((b) => b.staffUserId === null) }),
  };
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
 *
 * Returns who the booking is with (ADR-091). With staff calendars that is the
 * requested person if they are free, else the fairest free person who does
 * the service; without them it is whatever the caller passed in.
 */
export async function assertSlotBookable(tx: Prisma.TransactionClient, tenantId: string, input: {
  startsAt: Date;
  durationMinutes: number;
  excludeAppointmentId?: string;
  excludeHoldId?: string;
  now?: Date;
  selfBookingOnly?: boolean;
  serviceId?: string | null;
  staffUserId?: string | null;
  /** Only check the person's calendar; do nothing when there is no booking staff. */
  onlyStaffCheck?: boolean;
}): Promise<{ staffUserId: string | null }> {
  const settings = await getBookingSettings(tenantId, tx);
  if (input.selfBookingOnly) assertPublicBookingEnabled(settings);
  const calendars = await activeStaffCalendars(tx, tenantId, settings);
  if (!calendars.length && (input.onlyStaffCheck || !settings.configured)) return { staffUserId: input.staffUserId ?? null };
  const now = input.now ?? new Date();
  const from = new Date(input.startsAt.getTime() - 86_400_000);
  const to = new Date(input.startsAt.getTime() + 86_400_000 * 2);
  const occupancy = await loadOccupancy(tx, tenantId, from, to, { appointmentId: input.excludeAppointmentId, holdId: input.excludeHoldId });

  if (!calendars.length) {
    const open = isSlotOpen({
      settings, serviceMinutes: input.durationMinutes, now, days: 1, startsAt: input.startsAt,
      busy: occupancy.busy, blocks: occupancy.blocks.filter((b) => b.staffUserId === null),
    });
    if (!open) throw new ApiError(ErrorCodes.CONFLICT, 409, "That time is not available. Choose one of the free times.");
    return { staffUserId: input.staffUserId ?? null };
  }

  if (input.staffUserId && !calendars.some((s) => s.userId === input.staffUserId)) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "That person doesn't take bookings. Choose someone from the booking staff.");
  }
  const date = localDateOf(input.startsAt, settings.timezone);
  const slot = listStaffSlots({
    settings, serviceMinutes: input.durationMinutes, now, fromDate: date, days: 1,
    staff: calendars, serviceId: input.serviceId, onlyUserId: input.staffUserId, ...occupancy,
  }).find((s) => s.startsAt === input.startsAt.toISOString());
  if (!slot) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, input.staffUserId
      ? "That person isn't free then. Choose another time or person."
      : "That time is not available. Choose one of the free times.");
  }
  if (input.staffUserId) return { staffUserId: input.staffUserId };
  const counts = new Map<string, number>();
  for (const b of occupancy.busy) {
    if (b.staffUserId && localDateOf(b.startsAt, settings.timezone) === date) counts.set(b.staffUserId, (counts.get(b.staffUserId) ?? 0) + 1);
  }
  return { staffUserId: pickStaff(slot.staffUserIds, counts) };
}

/** Hold a time for a chat while the customer confirms. Returns the hold. */
export async function createBookingHold(tenantId: string, input: {
  startsAt: Date; serviceId?: string | null; contactId?: string | null; flowRunId?: string | null;
  /** ADR-091: hold with this person; omitted = the fairest free person. */
  staffUserId?: string | null;
}): Promise<{ id: string; expiresAt: Date }> {
  return withBookingLock(tenantId, async (tx) => {
    const settings = await getBookingSettings(tenantId, tx);
    const serviceId = input.serviceId ?? settings.defaultServiceId;
    const duration = await serviceMinutes(tx, tenantId, serviceId, settings.slotMinutes);
    const { staffUserId } = await assertSlotBookable(tx, tenantId, { startsAt: input.startsAt, durationMinutes: duration, serviceId, staffUserId: input.staffUserId });
    const expiresAt = new Date(Date.now() + settings.holdMinutes * 60_000);
    return tx.bookingHold.create({
      data: {
        tenantId, startsAt: input.startsAt, durationMinutes: duration, expiresAt, staffUserId,
        serviceId, contactId: input.contactId ?? null, flowRunId: input.flowRunId ?? null,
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
    select: { id: true, startsAt: true, endsAt: true, reason: true, staffUserId: true },
  });
}

export async function createBookingBlock(tenantId: string, input: {
  startsAt: Date; endsAt: Date; reason?: string | null; createdById?: string;
  /** ADR-091: one person's time off; omitted = the whole business. */
  staffUserId?: string | null;
}, db: Db = prisma) {
  if (!(input.endsAt > input.startsAt)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "The end must be after the start.");
  if (input.endsAt.getTime() - input.startsAt.getTime() > 366 * 86_400_000) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Block at most one year at a time.");
  }
  if (input.staffUserId && !(await db.bookingStaff.findFirst({ where: { tenantId, userId: input.staffUserId }, select: { id: true } }))) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose someone from the booking staff.");
  }
  return db.bookingBlock.create({
    data: {
      tenantId, startsAt: input.startsAt, endsAt: input.endsAt, reason: input.reason?.trim().slice(0, 120) || null,
      createdById: input.createdById ?? null, staffUserId: input.staffUserId ?? null,
    },
    select: { id: true, startsAt: true, endsAt: true, reason: true, staffUserId: true },
  });
}

/** Delete blocked time. With `onlyStaffUserId`, only that person's own time off. */
export async function deleteBookingBlock(tenantId: string, id: string, onlyStaffUserId?: string): Promise<boolean> {
  const result = await prisma.bookingBlock.deleteMany({ where: { id, tenantId, ...(onlyStaffUserId ? { staffUserId: onlyStaffUserId } : {}) } });
  return result.count > 0;
}

/** A booking person's own time off, current and ahead (ADR-091). */
export async function listOwnBookingBlocks(tenantId: string, userId: string, now = new Date()) {
  return prisma.bookingBlock.findMany({
    where: { tenantId, staffUserId: userId, endsAt: { gt: now } },
    orderBy: { startsAt: "asc" },
    select: { id: true, startsAt: true, endsAt: true, reason: true, staffUserId: true },
    take: 100,
  });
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
    const check = { startsAt: hold.startsAt, durationMinutes: hold.durationMinutes, excludeHoldId: hold.id, serviceId: service.id };
    // The customer didn't choose the person: if the held person can no longer
    // take it (left the staff, time off added), give it to someone else free.
    const { staffUserId } = await assertSlotBookable(tx, tenantId, { ...check, staffUserId: hold.staffUserId })
      .catch((err: unknown) => {
        if (hold.staffUserId && err instanceof ApiError && (err.statusCode === 400 || err.statusCode === 409)) {
          return assertSlotBookable(tx, tenantId, check);
        }
        throw err;
      });
    const appointment = await tx.appointment.create({
      data: {
        tenantId, contactId: contact.id, serviceId: service.id, scheduledAt: hold.startsAt, assignedAgentId: staffUserId,
        durationMinutes: hold.durationMinutes, status: "CONFIRMED", source: "WHATSAPP_FLOW", notes: input.notes ?? null,
      },
      select: { id: true, scheduledAt: true, durationMinutes: true },
    });
    await tx.bookingHold.delete({ where: { id: hold.id } });
    const staffName = staffUserId
      ? (await tx.bookingStaff.findFirst({ where: { tenantId, userId: staffUserId }, select: { displayName: true } }))?.displayName ?? null
      : null;
    return { ...appointment, serviceId: service.id, serviceName: service.name, staffUserId, staffName };
  });
  void enqueueBusinessWhatsAppAlert({
    tenantId,
    eventType: "APPOINTMENT_BOOKED",
    referenceId: appointment.id,
    details: `${appointment.serviceName} · ${appointment.scheduledAt.toISOString()}`,
  });
  return appointment;
}
