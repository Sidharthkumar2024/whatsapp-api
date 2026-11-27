import { prisma, type AppointmentStatus } from "@nexaflow/db";
import { ruleConfigSchemas } from "./reminderRules";

export const DAY_BEFORE_APPOINTMENT_MINUTES = -24 * 60;

/** A configured 24-hour rule owns the reminder for confirmed appointments. */
export async function hasConfiguredDayBeforeAppointmentReminder(tenantId: string): Promise<boolean> {
  const rules = await prisma.reminderRule.findMany({
    where: { tenantId, kind: "appointment", enabled: true },
    select: { config: true },
  });
  return rules.some(({ config }) => {
    const parsed = ruleConfigSchemas.appointment.safeParse(config);
    return parsed.success && parsed.data.offsetsMinutes.includes(DAY_BEFORE_APPOINTMENT_MINUTES) && parsed.data.statuses.includes("CONFIRMED");
  });
}

/** Both appointment workers claim the same 24-hour reminder before sending. */
export async function claimDayBeforeAppointmentReminder(input: {
  tenantId: string;
  id: string;
  scheduledAt: Date;
  statuses: AppointmentStatus[];
}): Promise<Date | null> {
  const claimedAt = new Date();
  const result = await prisma.appointment.updateMany({
    where: {
      id: input.id,
      tenantId: input.tenantId,
      scheduledAt: input.scheduledAt,
      status: { in: input.statuses },
      reminderSentAt: null,
      tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] },
    },
    data: { reminderSentAt: claimedAt },
  });
  return result.count ? claimedAt : null;
}

export async function releaseDayBeforeAppointmentReminder(tenantId: string, id: string, claimedAt: Date): Promise<void> {
  await prisma.appointment.updateMany({
    where: { id, tenantId, reminderSentAt: claimedAt },
    data: { reminderSentAt: null },
  });
}
