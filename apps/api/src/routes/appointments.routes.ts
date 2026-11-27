import { enqueueBusinessWhatsAppAlert } from "../services/businessWhatsAppAlerts.service";
import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, UserRole } from "@nexaflow/shared";
import {
  requireAuth,
  requireTenantScope,
  RequestWithAuth,
} from "../middleware/auth";
import { requirePermission } from "../middleware/rbac";
import { logAudit, extractRequestMeta } from "../services/audit.service";
import { emitWebhookEvent } from "../services/webhook.service";
import { dispatchFlowTriggers } from "../services/flow/flowTrigger.service";
import { requireFeature } from "../services/features.service";
import { createNotification } from "../services/notification.service";
import {
  assertAppointmentAssignee, assertPublicBookingEnabled, assertSlotBookable, bookingPersonName, countUnassignedUpcoming, createBookingBlock, deleteBookingBlock,
  getBookingSettings, isActiveBookingStaff, listBookingBlocks, listBookingStaff, listBookingStaffCandidates, listOwnBookingBlocks,
  listFreeSlots, listPublicBookingStaff, removeBookingStaff, resolvePublicStaff, updateBookingSettings, upsertBookingStaff, withBookingLock,
} from "../services/booking.service";
import { addDays, LIMITS, zonedToUtc } from "../services/bookingSlots";

// ============================================================================
// PUBLIC booking router — mounted at /public/booking (no auth)
// ============================================================================

export const publicBookingRouter = Router();

const phoneSchema = z
  .string()
  .trim()
  .regex(
    /^\+?[1-9]\d{6,14}$/,
    "Phone number must be E.164 (e.g. +919876543210)",
  );

const publicBookingSchema = z.object({
  serviceId: z.string().cuid(),
  scheduledAt: z.string().datetime(),
  name: z.string().min(1).max(120),
  phoneNumber: phoneSchema,
  email: z.string().email().optional(),
  notes: z.string().max(2000).optional(),
  reviewRequestOptIn: z.boolean().default(false),
  /** ADR-091: the person to book with (public staff id); omitted = anyone free. */
  staffId: z.string().cuid().optional(),
});

/** Tell the person a booking landed with (never blocks the booking). */
function notifyAssignedStaff(tenantId: string, userId: string | null, serviceName: string, contactName: string | null) {
  if (!userId) return;
  void createNotification({
    tenantId, userId, type: "APPOINTMENT_ASSIGNED",
    title: `New appointment: ${serviceName}`,
    body: contactName ? `With ${contactName}` : undefined,
    linkUrl: "/agent/appointments",
  }).catch(() => undefined);
}

const slotsQuerySchema = z.object({
  serviceId: z.string().cuid().optional(),
  from: z.string().date().optional(),
  days: z.coerce.number().int().min(1).max(62).default(7),
});

// GET /public/booking/:tenantId — returns tenant info + active services
publicBookingRouter.get(
  "/:tenantId",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tenantId = req.params.tenantId;
      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: {
          id: true,
          name: true,
          status: true,
          logoUrl: true,
          brandColors: true,
        },
      });
      if (!tenant || tenant.status !== "ACTIVE") {
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "This booking page is not available.",
        );
      }
      const settings = await getBookingSettings(tenantId);
      assertPublicBookingEnabled(settings);
      const services = await prisma.service.findMany({
        where: { tenantId, isActive: true },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          description: true,
          durationMinutes: true,
          priceInPaisa: true,
        },
      });
      // ADR-091: bookable people (public ids and names only). Empty = book the business.
      const staff = await listPublicBookingStaff(tenantId);
      res.json({ success: true, data: { tenant, services, staff, availability: { configured: settings.configured, timezone: settings.timezone } } });
    } catch (err) {
      next(err);
    }
  },
);

publicBookingRouter.get("/:tenantId/slots", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.params.tenantId;
    const { serviceId, from, days, staffId } = slotsQuerySchema.extend({
      serviceId: z.string().cuid(), days: z.coerce.number().int().min(1).max(14).default(7), staffId: z.string().cuid().optional(),
    }).parse(req.query);
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true } });
    if (tenant?.status !== "ACTIVE") throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This booking page is not available.");
    const person = staffId ? await resolvePublicStaff(tenantId, staffId) : null;
    const { settings, slots } = await listFreeSlots(tenantId, { serviceId, fromDate: from, days, selfBookingOnly: true, staffUserId: person?.userId });
    res.set("Cache-Control", "no-store").json({ success: true, data: {
      configured: settings.configured, timezone: settings.timezone,
      slots: slots.map(({ startsAt, localDate, localTime }) => ({ startsAt, localDate, localTime })),
    } });
  } catch (err) {
    next(err);
  }
});

// POST /public/booking/:tenantId — create a booking, no auth
publicBookingRouter.post(
  "/:tenantId",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const tenantId = req.params.tenantId;
      const body = publicBookingSchema.parse(req.body);

      const tenant = await prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, status: true },
      });
      if (!tenant || tenant.status !== "ACTIVE") {
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "This booking page is not available.",
        );
      }

      const service = await prisma.service.findFirst({
        where: { id: body.serviceId, tenantId, isActive: true },
      });
      if (!service) {
        throw new ApiError(
          ErrorCodes.NOT_FOUND,
          404,
          "Service not found or not available.",
        );
      }
      const scheduledAt = new Date(body.scheduledAt);
      if (scheduledAt.getTime() < Date.now() - 60_000) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Cannot book in the past.",
        );
      }
      if (scheduledAt.getTime() > Date.now() + 365 * 24 * 60 * 60 * 1000) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "Booking too far in the future (max 1 year).",
        );
      }

      const person = body.staffId ? await resolvePublicStaff(tenantId, body.staffId) : null;
      const { staffName, ...appointment } = await withBookingLock(tenantId, async (tx) => {
        // With availability saved, only offered free times can be booked;
        // with booking staff, the booking lands with the chosen or fairest free person.
        const { staffUserId } = await assertSlotBookable(tx, tenantId, {
          startsAt: scheduledAt, durationMinutes: service.durationMinutes, selfBookingOnly: true,
          serviceId: service.id, staffUserId: person?.userId ?? null,
        });
        const contact = await tx.contact.upsert({
          where: { tenantId_phoneNumber: { tenantId, phoneNumber: body.phoneNumber } },
          update: { lastInteractionAt: new Date() },
          create: {
            tenantId, phoneNumber: body.phoneNumber, name: body.name, email: body.email,
            tags: ["booking"], source: "WEBSITE_FORM", lastInteractionAt: new Date(),
          },
        });
        const created = await tx.appointment.create({
          data: {
            tenantId,
            contactId: contact.id,
            serviceId: service.id,
            scheduledAt,
            durationMinutes: service.durationMinutes,
            status: "PENDING",
            notes: body.notes,
            source: "PUBLIC_FORM",
            assignedAgentId: staffUserId,
            reviewRequestOptInAt: body.reviewRequestOptIn ? new Date() : null,
            reviewRequestOptInSource: body.reviewRequestOptIn
              ? "PUBLIC_BOOKING"
              : null,
          },
        });
        const staffName = !staffUserId ? null : person?.userId === staffUserId ? person.name
          : (await tx.bookingStaff.findFirst({ where: { tenantId, userId: staffUserId }, select: { displayName: true } }))?.displayName ?? null;
        return { ...created, staffName };
      });
      notifyAssignedStaff(tenantId, appointment.assignedAgentId, service.name, body.name);

      void enqueueBusinessWhatsAppAlert({
        tenantId,
        eventType: "APPOINTMENT_BOOKED",
        referenceId: appointment.id,
        details: `${service.name} · ${appointment.scheduledAt.toISOString()}`,
      });
      void emitWebhookEvent(tenantId, "APPOINTMENT_BOOKED", {
        appointmentId: appointment.id,
        contactId: appointment.contactId,
        serviceId: service.id,
        serviceName: service.name,
        scheduledAt: appointment.scheduledAt.toISOString(),
        source: "PUBLIC_FORM",
        // ADR-091: who the booking is with (null without booking staff).
        staffUserId: appointment.assignedAgentId ?? null,
        staffName,
      });
      void dispatchFlowTriggers({
        tenantId,
        trigger: "appointment_booked",
        contactId: appointment.contactId,
        initialVars: {
          appointmentId: appointment.id,
          serviceName: service.name,
          scheduledAt: appointment.scheduledAt.toISOString(),
        },
      });

      res.status(201).json({
        success: true,
        data: {
          id: appointment.id,
          scheduledAt: appointment.scheduledAt,
          status: appointment.status,
          serviceName: service.name,
          staffName,
          message:
            "Booking received. You'll get a WhatsApp confirmation once the business confirms.",
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ============================================================================
// AUTHENTICATED router — mounted at /api/v1/appointments
// ============================================================================

const router = Router();
router.use(requireAuth, requireTenantScope, requireFeature("appointments"));

// Day, week or a month grid (up to six weeks).
const MAX_CALENDAR_DAYS = 42;

const listQuerySchema = z.object({
  status: z
    .enum(["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED", "NO_SHOW"])
    .optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  calendarStart: z.string().date().optional(),
  calendarDays: z.coerce.number().int().min(1).max(MAX_CALENDAR_DAYS).optional(),
  assignedAgentId: z.string().cuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
}).refine(({ calendarStart, calendarDays }) => Boolean(calendarStart) === Boolean(calendarDays), "Choose a calendar start and number of days.");

const createSchema = z.object({
  contactId: z.string().cuid().optional(),
  /** A customer not yet in Contacts; found or created by phone. */
  walkIn: z.object({ name: z.string().trim().min(1).max(120), phoneNumber: phoneSchema }).optional(),
  serviceId: z.string().cuid(),
  scheduledAt: z.string().datetime(),
  notes: z.string().max(2000).optional(),
  reviewRequestOptIn: z.boolean().default(false),
  assignedAgentId: z.string().cuid().nullable().optional(),
});

const updateSchema = z.object({
  scheduledAt: z.string().datetime().optional(),
  status: z
    .enum(["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED", "NO_SHOW"])
    .optional(),
  notes: z.string().max(2000).nullable().optional(),
  assignedAgentId: z.string().cuid().nullable().optional(),
});

const agentStatusSchema = z
  .object({
    status: z.enum(["CONFIRMED", "CANCELLED", "COMPLETED", "NO_SHOW"]),
  })
  .strict();

// ---------------------------------------------------------------------------
// Availability, free times and blocked time
// ---------------------------------------------------------------------------

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM");
const weeklySchema = z.array(z.object({ open: z.boolean(), ranges: z.array(z.object({ start: time, end: time })).max(4) })).length(7);
const availabilitySchema = z.object({
  selfBookingEnabled: z.boolean().optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
  weekly: weeklySchema.optional(),
  slotMinutes: z.number().int().min(LIMITS.slotMinutes[0]).max(LIMITS.slotMinutes[1]).optional(),
  capacity: z.number().int().min(LIMITS.capacity[0]).max(LIMITS.capacity[1]).optional(),
  bufferMinutes: z.number().int().min(LIMITS.bufferMinutes[0]).max(LIMITS.bufferMinutes[1]).optional(),
  minNoticeMinutes: z.number().int().min(LIMITS.minNoticeMinutes[0]).max(LIMITS.minNoticeMinutes[1]).optional(),
  horizonDays: z.number().int().min(LIMITS.horizonDays[0]).max(LIMITS.horizonDays[1]).optional(),
  holdMinutes: z.number().int().min(LIMITS.holdMinutes[0]).max(LIMITS.holdMinutes[1]).optional(),
  defaultServiceId: z.string().cuid().nullable().optional(),
}).strict();
const blocksQuerySchema = z.object({ from: z.string().datetime(), to: z.string().datetime() });
const calendarQuerySchema = z.object({ calendarStart: z.string().date(), calendarDays: z.coerce.number().int().min(1).max(MAX_CALENDAR_DAYS) });

async function calendarBounds(tenantId: string, start: string, days: number) {
  const { timezone } = await getBookingSettings(tenantId);
  return { from: zonedToUtc(start, "00:00", timezone), to: zonedToUtc(addDays(start, days), "00:00", timezone) };
}
const blockReason = z.string().trim().max(120).optional();
/** Start and end of a whole-days or hours block, in the workspace time zone. */
function blockRange(body: { from: string; through: string; startTime?: string; endTime?: string }, timezone: string) {
  return {
    startsAt: zonedToUtc(body.from, body.startTime ?? "00:00", timezone),
    endsAt: body.endTime ? zonedToUtc(body.through, body.endTime, timezone) : zonedToUtc(addDays(body.through, 1), "00:00", timezone),
  };
}
/** ADR-091: one person's time off; omitted or null = the whole business. */
const blockStaff = z.string().cuid().nullable().optional();
const blockSchema = z.union([
  z.object({ startsAt: z.string().datetime(), endsAt: z.string().datetime(), reason: blockReason, staffUserId: blockStaff }),
  z.object({ from: z.string().date(), through: z.string().date(), startTime: time.optional(), endTime: time.optional(), reason: blockReason, staffUserId: blockStaff }).strict()
    .refine(({ from, through, startTime, endTime }) => from <= through && Boolean(startTime) === Boolean(endTime), "Choose a valid date range and both times."),
]);

router.get("/availability", requirePermission(Permissions.CONTACT_READ), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getBookingSettings(req.tenantId!) });
  } catch (err) {
    next(err);
  }
});

router.put("/availability", requirePermission(Permissions.TEAM_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = availabilitySchema.parse(req.body);
    const before = await getBookingSettings(req.tenantId!);
    const after = await updateBookingSettings(req.tenantId!, body);
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "UPDATE", resource: "BookingSettings",
      oldValues: before, newValues: after, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: after });
  } catch (err) {
    next(err);
  }
});

router.get("/slots", requirePermission(Permissions.CONTACT_READ), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const q = slotsQuerySchema.extend({ staffUserId: z.string().cuid().optional() }).parse(req.query);
    const { settings, slots, staff, staffMode } = await listFreeSlots(req.tenantId!, { serviceId: q.serviceId, fromDate: q.from, days: q.days, staffUserId: q.staffUserId });
    res.json({ success: true, data: { configured: settings.configured, timezone: settings.timezone, slots, staff, staffMode } });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Booking staff: per-person hours, services and capacity (ADR-091)
// ---------------------------------------------------------------------------

const staffSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  active: z.boolean().optional(),
  /** null = follow the business hours. */
  weekly: weeklySchema.nullable().optional(),
  /** Empty = every service. */
  serviceIds: z.array(z.string().cuid()).max(200).optional(),
  capacity: z.number().int().min(LIMITS.capacity[0]).max(LIMITS.capacity[1]).optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
}).strict();

/** Same test as requirePermission(TEAM_MANAGE), for including manager-only data. */
function canManageStaff(req: RequestWithAuth): boolean {
  const granted = req.userRole ? RolePermissions[req.userRole]?.includes(Permissions.TEAM_MANAGE) ?? false : false;
  const trimmed = req.customRole?.permissions;
  return granted && (trimmed === undefined || trimmed.includes(Permissions.TEAM_MANAGE));
}

router.get("/staff", requirePermission(Permissions.CONTACT_READ), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const manager = canManageStaff(req);
    const [staff, unassignedUpcoming, candidates] = await Promise.all([
      listBookingStaff(req.tenantId!), countUnassignedUpcoming(req.tenantId!),
      // Who can be added (agents, team leads, admins); managers only.
      manager ? listBookingStaffCandidates(req.tenantId!) : Promise.resolve(undefined),
    ]);
    res.json({ success: true, data: { staff, unassignedUpcoming, ...(candidates ? { candidates } : {}) } });
  } catch (err) {
    next(err);
  }
});

router.put("/staff/:userId", requirePermission(Permissions.TEAM_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const userId = z.string().cuid().parse(req.params.userId);
    const body = staffSchema.parse(req.body);
    await assertAppointmentAssignee(req.tenantId!, userId, req.userRole!, { forAppointment: false });
    const { before, after } = await upsertBookingStaff(req.tenantId!, userId, body);
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: before ? "UPDATE" : "CREATE", resource: "BookingStaff",
      resourceId: after.id, oldValues: before ?? undefined, newValues: after, ...extractRequestMeta(req),
    });
    res.status(before ? 200 : 201).json({ success: true, data: after });
  } catch (err) {
    next(err);
  }
});

router.delete("/staff/:userId", requirePermission(Permissions.TEAM_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const userId = z.string().cuid().parse(req.params.userId);
    if (!(await removeBookingStaff(req.tenantId!, userId))) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "This person isn't on the booking staff.");
    }
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "BookingStaff",
      resourceId: userId, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

router.get("/blocks", requirePermission(Permissions.CONTACT_READ), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const q = z.union([calendarQuerySchema, blocksQuerySchema]).parse(req.query);
    const bounds = "calendarStart" in q ? await calendarBounds(req.tenantId!, q.calendarStart, q.calendarDays) : { from: new Date(q.from), to: new Date(q.to) };
    res.json({ success: true, data: await listBookingBlocks(req.tenantId!, bounds.from, bounds.to) });
  } catch (err) {
    next(err);
  }
});

router.post("/blocks", requirePermission(Permissions.TEAM_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = blockSchema.parse(req.body);
    const tenantId = req.tenantId!;
    const block = await withBookingLock(tenantId, async (tx) => {
      const metadata = { reason: body.reason, createdById: req.userId, staffUserId: body.staffUserId ?? null };
      if (!("from" in body)) {
        return createBookingBlock(tenantId, { ...metadata, startsAt: new Date(body.startsAt), endsAt: new Date(body.endsAt) }, tx);
      }
      const { timezone } = await getBookingSettings(tenantId, tx);
      return createBookingBlock(tenantId, { ...metadata, ...blockRange(body, timezone) }, tx);
    });
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "CREATE", resource: "BookingBlock", resourceId: block.id,
      newValues: block, ...extractRequestMeta(req),
    });
    res.status(201).json({ success: true, data: block });
  } catch (err) {
    next(err);
  }
});

router.delete("/blocks/:blockId", requirePermission(Permissions.TEAM_MANAGE), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (!(await deleteBookingBlock(req.tenantId!, req.params.blockId))) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Blocked time not found.");
    }
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "BookingBlock",
      resourceId: req.params.blockId, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// My time off: booking staff manage their own (ADR-091). Always the caller's
// own time; managers use /blocks for anyone.
// ---------------------------------------------------------------------------

const ownBlockSchema = z.union([
  z.object({ startsAt: z.string().datetime(), endsAt: z.string().datetime(), reason: blockReason }).strict(),
  z.object({ from: z.string().date(), through: z.string().date(), startTime: time.optional(), endTime: time.optional(), reason: blockReason }).strict()
    .refine(({ from, through, startTime, endTime }) => from <= through && Boolean(startTime) === Boolean(endTime), "Choose a valid date range and both times."),
]);

router.get("/my-time-off", requirePermission(Permissions.CONTACT_READ), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const tenantId = req.tenantId!;
    const [bookable, settings, blocks] = await Promise.all([
      isActiveBookingStaff(tenantId, req.userId!), getBookingSettings(tenantId), listOwnBookingBlocks(tenantId, req.userId!),
    ]);
    res.json({ success: true, data: { bookable, timezone: settings.timezone, blocks } });
  } catch (err) {
    next(err);
  }
});

router.post("/my-time-off", requirePermission(Permissions.CONTACT_READ), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    const body = ownBlockSchema.parse(req.body);
    const tenantId = req.tenantId!;
    const userId = req.userId!;
    const block = await withBookingLock(tenantId, async (tx) => {
      if (!(await isActiveBookingStaff(tenantId, userId, tx))) {
        throw new ApiError(ErrorCodes.FORBIDDEN, 403, "You don't take bookings, so there is no booking time off to add.");
      }
      const metadata = { reason: body.reason, createdById: userId, staffUserId: userId };
      if (!("from" in body)) {
        return createBookingBlock(tenantId, { ...metadata, startsAt: new Date(body.startsAt), endsAt: new Date(body.endsAt) }, tx);
      }
      const { timezone } = await getBookingSettings(tenantId, tx);
      return createBookingBlock(tenantId, { ...metadata, ...blockRange(body, timezone) }, tx);
    });
    await logAudit({
      tenantId, userId, action: "CREATE", resource: "BookingBlock", resourceId: block.id,
      newValues: { ...block, actorScope: "SELF" }, ...extractRequestMeta(req),
    });
    res.status(201).json({ success: true, data: block });
  } catch (err) {
    next(err);
  }
});

router.delete("/my-time-off/:blockId", requirePermission(Permissions.CONTACT_READ), async (req: RequestWithAuth, res: Response, next: NextFunction) => {
  try {
    if (!(await deleteBookingBlock(req.tenantId!, req.params.blockId, req.userId!))) {
      throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Time off not found.");
    }
    await logAudit({
      tenantId: req.tenantId!, userId: req.userId!, action: "DELETE", resource: "BookingBlock",
      resourceId: req.params.blockId, newValues: { actorScope: "SELF" }, ...extractRequestMeta(req),
    });
    res.json({ success: true, data: { deleted: true } });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/",
  requirePermission(Permissions.CONTACT_READ),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const q = listQuerySchema.parse(req.query);
      const where: Record<string, unknown> = { tenantId: req.tenantId };
      if (req.userRole === UserRole.AGENT) {
        where.assignedAgentId = req.userId;
      } else if (q.assignedAgentId) {
        where.assignedAgentId = q.assignedAgentId;
      }
      if (q.status) where.status = q.status;
      if (q.calendarStart && q.calendarDays) {
        const { from, to } = await calendarBounds(req.tenantId!, q.calendarStart, q.calendarDays);
        where.scheduledAt = { gte: from, lt: to };
      } else if (q.from || q.to) {
        const range: Record<string, Date> = {};
        if (q.from) range.gte = new Date(q.from);
        if (q.to) range.lte = new Date(q.to);
        where.scheduledAt = range;
      }

      const [total, items] = await prisma.$transaction([
        prisma.appointment.count({ where }),
        prisma.appointment.findMany({
          where,
          skip: (q.page - 1) * q.limit,
          take: q.limit,
          orderBy: { scheduledAt: "asc" },
          include: {
            contact: { select: { id: true, name: true, phoneNumber: true } },
            service: { select: { id: true, name: true, priceInPaisa: true } },
          },
        }),
      ]);

      const assignedIds = [
        ...new Set(
          items.flatMap((item) =>
            item.assignedAgentId ? [item.assignedAgentId] : [],
          ),
        ),
      ];
      const assignedUsers = assignedIds.length
        ? await prisma.user.findMany({
            where: { tenantId: req.tenantId, id: { in: assignedIds } },
            select: { id: true, name: true },
          })
        : [];
      const assignedNames = new Map(
        assignedUsers.map((user) => [user.id, user.name]),
      );

      res.json({
        success: true,
        data: items.map((item) => ({
          ...item,
          assignedAgent: item.assignedAgentId
            ? {
                id: item.assignedAgentId,
                name:
                  assignedNames.get(item.assignedAgentId) ?? "Former member",
              }
            : null,
        })),
        pagination: {
          page: q.page,
          limit: q.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / q.limit)),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/",
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = createSchema.parse(req.body);
      if (!body.contactId === !body.walkIn) {
        throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a contact or enter the walk-in customer's name and phone.");
      }
      const [contact, service, assignedAgent] = await Promise.all([
        body.contactId
          ? prisma.contact.findFirst({ where: { id: body.contactId, tenantId: req.tenantId } })
          : prisma.contact.upsert({
              where: { tenantId_phoneNumber: { tenantId: req.tenantId!, phoneNumber: body.walkIn!.phoneNumber } },
              update: { lastInteractionAt: new Date() },
              create: {
                tenantId: req.tenantId!, phoneNumber: body.walkIn!.phoneNumber, name: body.walkIn!.name,
                tags: ["walk-in"], source: "WALK_IN", lastInteractionAt: new Date(),
              },
            }),
        prisma.service.findFirst({
          where: { id: body.serviceId, tenantId: req.tenantId, isActive: true },
        }),
        body.assignedAgentId
          ? assertAppointmentAssignee(req.tenantId!, body.assignedAgentId, req.userRole!, { forAppointment: true })
          : Promise.resolve(null),
      ]);
      if (!contact) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Contact not found.");
      }
      if (!service) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Service not found.");
      }

      const scheduledAt = new Date(body.scheduledAt);
      const created = await withBookingLock(req.tenantId!, async (tx) => {
        // ADR-091: with booking staff, the chosen person must be free; no choice = fairest free person.
        const { staffUserId } = await assertSlotBookable(tx, req.tenantId!, {
          startsAt: scheduledAt, durationMinutes: service.durationMinutes, serviceId: service.id, staffUserId: assignedAgent?.id ?? null,
        });
        return tx.appointment.create({
        data: {
          tenantId: req.tenantId!,
          contactId: contact.id,
          serviceId: service.id,
          scheduledAt,
          durationMinutes: service.durationMinutes,
          notes: body.notes,
          status: "CONFIRMED", // admin-created appointments default to confirmed
          source: "ADMIN",
          assignedAgentId: staffUserId,
          reviewRequestOptInAt: body.reviewRequestOptIn ? new Date() : null,
          reviewRequestOptInSource: body.reviewRequestOptIn
            ? "ADMIN_CONFIRMED"
            : null,
        },
        include: {
          contact: { select: { id: true, name: true, phoneNumber: true } },
          service: { select: { id: true, name: true } },
        },
      });
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "CREATE",
        resource: "Appointment",
        resourceId: created.id,
        newValues: {
          scheduledAt: created.scheduledAt,
          serviceId: service.id,
          assignedAgentId: created.assignedAgentId,
        },
        ...extractRequestMeta(req),
      });

      void enqueueBusinessWhatsAppAlert({
        tenantId: req.tenantId!,
        eventType: "APPOINTMENT_BOOKED",
        referenceId: created.id,
        details: `${service.name} · ${created.scheduledAt.toISOString()}`,
      });
      const staffName = await bookingPersonName(req.tenantId!, created.assignedAgentId).catch(() => null);
      void emitWebhookEvent(req.tenantId!, "APPOINTMENT_BOOKED", {
        appointmentId: created.id,
        contactId: created.contactId,
        serviceId: service.id,
        serviceName: service.name,
        scheduledAt: created.scheduledAt.toISOString(),
        source: "ADMIN",
        // ADR-091: who the booking is with.
        staffUserId: created.assignedAgentId ?? null,
        staffName,
      });
      void dispatchFlowTriggers({
        tenantId: req.tenantId!,
        trigger: "appointment_booked",
        contactId: created.contactId,
        initialVars: {
          appointmentId: created.id,
          serviceName: service.name,
          scheduledAt: created.scheduledAt.toISOString(),
        },
      });

      // Notify the assigned agent (fire-and-forget; never blocks the booking).
      notifyAssignedStaff(req.tenantId!, created.assignedAgentId, service.name, created.contact.name);

      res.status(201).json({ success: true, data: created });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id/status",
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      if (req.userRole !== UserRole.AGENT) {
        throw new ApiError(
          ErrorCodes.FORBIDDEN,
          403,
          "This endpoint is for assigned agents only.",
        );
      }
      const body = agentStatusSchema.parse(req.body);
      const existing = await prisma.appointment.findFirst({
        where: {
          id: req.params.id,
          tenantId: req.tenantId,
          assignedAgentId: req.userId,
        },
      });
      if (!existing) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Appointment not found.");
      }
      const terminal = ["CANCELLED", "COMPLETED", "NO_SHOW"].includes(
        existing.status,
      );
      if (terminal && body.status !== existing.status) {
        throw new ApiError(
          ErrorCodes.BAD_REQUEST,
          400,
          "A completed, cancelled, or no-show appointment cannot be reopened by an agent.",
        );
      }
      const updated = await prisma.appointment.update({
        where: { id: existing.id, tenantId: req.tenantId },
        data: {
          status: body.status,
          ...(body.status === "CANCELLED" && existing.status !== "CANCELLED"
            ? { cancelledAt: new Date() }
            : {}),
          ...(body.status === "COMPLETED" && existing.status !== "COMPLETED"
            ? { completedAt: new Date() }
            : {}),
        },
        include: {
          contact: { select: { id: true, name: true, phoneNumber: true } },
          service: { select: { id: true, name: true, priceInPaisa: true } },
        },
      });
      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "Appointment",
        resourceId: updated.id,
        oldValues: { status: existing.status },
        newValues: { status: body.status, actorScope: "ASSIGNED_AGENT" },
        ...extractRequestMeta(req),
      });
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/:id",
  requirePermission(Permissions.CONTACT_CREATE),
  async (req: RequestWithAuth, res: Response, next: NextFunction) => {
    try {
      const body = updateSchema.parse(req.body);
      if (body.assignedAgentId) {
        await assertAppointmentAssignee(req.tenantId!, body.assignedAgentId, req.userRole!, { forAppointment: true });
      }
      const existing = await prisma.appointment.findFirst({
        where: { id: req.params.id, tenantId: req.tenantId },
      });
      if (!existing) {
        throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Appointment not found.");
      }

      const data: Record<string, unknown> = { ...body };
      if (body.scheduledAt) data.scheduledAt = new Date(body.scheduledAt);
      if (body.status === "CANCELLED" && existing.status !== "CANCELLED") {
        data.cancelledAt = new Date();
      }
      if (body.status === "COMPLETED" && existing.status !== "COMPLETED") {
        data.completedAt = new Date();
      }
      if (body.status === "CONFIRMED" && existing.status === "PENDING") {
        data.confirmationSentAt = null; // worker will send confirmation
      }

      const moving = body.scheduledAt !== undefined && new Date(body.scheduledAt).getTime() !== existing.scheduledAt.getTime();
      const reopening = (existing.status === "CANCELLED" || existing.status === "NO_SHOW") &&
        (body.status === "PENDING" || body.status === "CONFIRMED");
      const startsAt = body.scheduledAt ? new Date(body.scheduledAt) : existing.scheduledAt;
      const finalStatus = body.status ?? existing.status;
      // ADR-091: a new person on an upcoming booking must be free then.
      const reassigning = !!body.assignedAgentId && body.assignedAgentId !== existing.assignedAgentId &&
        (finalStatus === "PENDING" || finalStatus === "CONFIRMED") && startsAt.getTime() > Date.now();
      const updated = await withBookingLock(req.tenantId!, async (tx) => {
        if (moving || reopening || reassigning) {
          const { staffUserId } = await assertSlotBookable(tx, req.tenantId!, {
            startsAt,
            durationMinutes: existing.durationMinutes,
            excludeAppointmentId: existing.id,
            serviceId: existing.serviceId,
            // Keeps its person when they are free; with none, the fairest free person.
            staffUserId: body.assignedAgentId !== undefined ? body.assignedAgentId : existing.assignedAgentId,
            onlyStaffCheck: !moving && !reopening,
          });
          data.assignedAgentId = staffUserId;
        }
        return tx.appointment.update({
          where: { id: existing.id, tenantId: req.tenantId },
          data,
          include: {
            contact: { select: { id: true, name: true, phoneNumber: true } },
            service: { select: { id: true, name: true } },
          },
        });
      });

      await logAudit({
        tenantId: req.tenantId!,
        userId: req.userId!,
        action: "UPDATE",
        resource: "Appointment",
        resourceId: updated.id,
        oldValues: {
          status: existing.status,
          scheduledAt: existing.scheduledAt,
          assignedAgentId: existing.assignedAgentId,
        },
        newValues: { ...body, assignedAgentId: updated.assignedAgentId },
        ...extractRequestMeta(req),
      });

      // Notify on a real reassignment to a new agent (fire-and-forget).
      if (
        updated.assignedAgentId &&
        updated.assignedAgentId !== existing.assignedAgentId
      ) {
        void createNotification({
          tenantId: req.tenantId!,
          userId: updated.assignedAgentId,
          type: "APPOINTMENT_ASSIGNED",
          title: `Appointment assigned: ${updated.service.name}`,
          body: `With ${updated.contact.name}`,
          linkUrl: "/agent/appointments",
        }).catch(() => undefined);
      }

      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
