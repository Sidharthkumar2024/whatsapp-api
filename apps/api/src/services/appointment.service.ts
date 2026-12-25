import { hasOpenReplyWindow } from "./replyWindow.service";
import { Worker } from "bullmq";
import { CampaignStatus, CampaignType, prisma } from "@nexaflow/db";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { sendWhatsAppText } from "./whatsapp.service";
import { canSendNow, recordSend } from "./sendThrottle.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";
import { ApiError } from "@nexaflow/shared";
import {
  getAppointmentQueue,
  getQueueConnection,
  QueueNames,
  trackWorker,
  type AppointmentJobData,
} from "../lib/queue";
import { normalizeReceptionist } from "./receptionist.service";
import {
  REVIEW_REQUEST_DESCRIPTION_PREFIX,
  buildReviewTemplateParams,
  getReviewTemplateVariableCount,
  listAvailableReviewTemplates,
  resolveReviewSendConfig,
  reviewSenderBinding,
} from "./reviewRequest.service";
import { enqueueCampaign } from "./campaign.service";
import { claimDayBeforeAppointmentReminder, hasConfiguredDayBeforeAppointmentReminder, releaseDayBeforeAppointmentReminder } from "./appointmentReminderClaim";
import { getTenantFeatures } from "./features.service";
import { getBookingSettings } from "./booking.service";
import { enqueueBusinessWhatsAppAlert } from "./businessWhatsAppAlerts.service";

/**
 * Background worker for appointment confirmations + reminders.
 *
 * - Confirmation: when an appointment flips to CONFIRMED and we haven't sent
 *   a confirmation yet, send a WhatsApp message and stamp confirmationSentAt.
 * - Reminder: when an appointment is in [now+22h, now+26h], send a reminder
 *   if we haven't already.
 *
 * The worker degrades gracefully when WhatsApp isn't configured for the
 * tenant — it just logs and skips. This lets the booking flow be usable even
 * before WABA credentials are wired up.
 */

/** In the business's own time zone: the server runs on UTC. */
export function formatDateTime(d: Date, timeZone: string): string {
  return d.toLocaleString("en-IN", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

async function sendAppointmentMessage(
  appointmentId: string,
  kind: "confirmation" | "reminder",
): Promise<boolean> {
  const appt = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      contact: { select: { phoneNumber: true, name: true, optedOut: true } },
      service: { select: { name: true } },
      tenant: {
        select: {
          name: true,
          wabaPhoneNumber: true,
          wabaAccessToken: true,
          receptionistConfig: true,
        },
      },
    },
  });
  if (!appt) return false;
  if (appt.contact.optedOut) return false;
  // Outside the window Meta refuses free text; the reminder chatbot sends a template.
  if (!(await hasOpenReplyWindow(appt.tenantId, appt.contactId))) return false;
  if (!appt.tenant.wabaPhoneNumber || !appt.tenant.wabaAccessToken) {
    // No WhatsApp configured — degrade silently.
    return false;
  }

  const when = formatDateTime(appt.scheduledAt, (await getBookingSettings(appt.tenantId)).timezone);
  let body: string;
  switch (kind) {
    case "confirmation":
      body = `Hi ${appt.contact.name}! Your ${appt.service.name} booking at ${appt.tenant.name} is confirmed for ${when}. Message us here if you need to change it.`;
      break;
    case "reminder":
      body = `Reminder: your ${appt.service.name} at ${appt.tenant.name} is coming up on ${when}. See you soon! Message us here if you need to change it.`;
      break;
  }

  try {
    // Respect tenant quota — appointment messages count too.
    const gate = await canSendNow(appt.tenantId, {
      phoneNumberId: appt.tenant.wabaPhoneNumber,
    });
    if (!gate.allowed) {
      console.warn(`[appointments] ${kind} throttled for ${appt.id}: ${gate.reason}`);
      return false; // Don't stamp confirmationSentAt/reminderSentAt; retry next tick.
    }
    const accessToken = decryptTokenIfNeeded(appt.tenant.wabaAccessToken);
    if (!accessToken) {
      console.warn(
        `[appointments] ${kind} skipped for ${appt.id}: access token failed to decrypt`,
      );
      return false;
    }
    const billing = await resolveWhatsAppMessageBilling(appt.tenantId, {
      phoneNumberId: appt.tenant.wabaPhoneNumber,
      accessToken,
    });

    // Wallet pre-check — if the tenant can't afford, leave the appt timer
    // alone so it retries after a top-up.
    try {
      await assertCanAffordMessage(appt.tenantId, billing);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 402) {
        console.warn(`[appointments] ${kind} unfunded for ${appt.id}: ${err.message}`);
        return false;
      }
      throw err;
    }
    const metaMessageId = await sendWhatsAppText({
      ...billing,
      tenantId: appt.tenantId,
      phoneNumberId: appt.tenant.wabaPhoneNumber,
      accessToken,
      to: appt.contact.phoneNumber.replace(/^\+/, ""),
      body,
    });
    await recordSend(appt.tenantId, {
      phoneNumberId: appt.tenant.wabaPhoneNumber,
    });
    await debitMessage(appt.tenantId, metaMessageId, {
      ...billing,
      reason: `Appointment ${kind} for ${appt.id}`,
    });
    return true;
  } catch (err) {
    console.error(`[appointments] ${kind} send failed`, appt.id, err);
    return false;
  }
}

/**
 * Queue one Meta-approved review template after a completed, opted-in visit.
 * postVisitSentAt is transactionally claimed so duplicate scheduler ticks
 * cannot create duplicate campaigns.
 */
export async function queueAppointmentReviewRequest(
  appointmentId: string,
): Promise<string | null> {
  const appointment = await prisma.appointment.findUnique({
    where: { id: appointmentId },
    include: {
      contact: {
        select: {
          id: true,
          optedOut: true,
          whatsappReachable: true,
          channel: true,
        },
      },
      tenant: { select: { id: true, name: true, receptionistConfig: true } },
    },
  });
  if (
    !appointment ||
    appointment.status !== "COMPLETED" ||
    !appointment.completedAt ||
    !appointment.reviewRequestOptInAt ||
    appointment.reviewRequestCampaignId ||
    appointment.postVisitSentAt ||
    appointment.contact.optedOut ||
    !appointment.contact.whatsappReachable ||
    appointment.contact.channel !== "WHATSAPP"
  ) return null;

  const receptionist = normalizeReceptionist(appointment.tenant.receptionistConfig);
  if (!receptionist.enabled || !receptionist.reviewRequest || !receptionist.reviewLink) {
    return null;
  }
  const sender = await resolveReviewSendConfig(appointment.tenantId).catch((error: unknown) => {
    if (error instanceof ApiError && error.statusCode < 500) return null;
    throw error;
  });
  if (!sender) return null;
  const templates = await listAvailableReviewTemplates(appointment.tenantId, sender);
  const template = templates.find(
    (item) => getReviewTemplateVariableCount(item.bodyText) === 2,
  );
  if (!template) return null;

  const scheduledFor = new Date(
    appointment.completedAt.getTime() + receptionist.reviewDelayHours * 60 * 60 * 1000,
  );
  const sendNow = scheduledFor.getTime() <= Date.now();
  const bodyParams = buildReviewTemplateParams(
    2,
    appointment.tenant.name,
    receptionist.reviewLink,
  );
  const metadata = {
    appointmentId: appointment.id,
    reviewUrl: receptionist.reviewLink,
    businessName: appointment.tenant.name,
    consentConfirmed: true,
    consentAt: appointment.reviewRequestOptInAt.toISOString(),
    consentSource: appointment.reviewRequestOptInSource,
    automation: "POST_VISIT",
    reviewSender: reviewSenderBinding(sender),
  };

  const campaign = await prisma.$transaction(async (tx) => {
    const claim = await tx.appointment.updateMany({
      where: {
        id: appointment.id,
        status: "COMPLETED",
        postVisitSentAt: null,
        reviewRequestCampaignId: null,
        reviewRequestOptInAt: { not: null },
      },
      data: { postVisitSentAt: new Date() },
    });
    if (claim.count !== 1) return null;
    const created = await tx.campaign.create({
      data: {
        tenantId: appointment.tenantId,
        name: `Post-visit review · ${appointment.tenant.name}`,
        description: `${REVIEW_REQUEST_DESCRIPTION_PREFIX}${JSON.stringify(metadata)}`,
        type: CampaignType.REVIEW_REQUEST,
        // Keep even immediately-due automation SCHEDULED so the campaign
        // scanner recovers it if Redis enqueue fails after this transaction.
        status: CampaignStatus.SCHEDULED,
        templateId: template.id,
        targetContacts: JSON.stringify({
          contactIds: [appointment.contact.id],
          bodyParams,
          reviewUrl: receptionist.reviewLink,
          businessName: appointment.tenant.name,
        }),
        totalContacts: 1,
        scheduledFor,
      },
    });
    await tx.appointment.update({
      where: { id: appointment.id },
      data: { reviewRequestCampaignId: created.id },
    });
    return created;
  });
  if (!campaign) return null;
  if (sendNow) await enqueueCampaign(campaign.id);
  return campaign.id;
}

async function dispatchConfirmations(): Promise<void> {
  const due = await prisma.appointment.findMany({
    where: {
      status: "CONFIRMED",
      confirmationSentAt: null,
      scheduledAt: { gt: new Date() }, // don't bother confirming past appts
      // Only customers who can receive free text now, so the rest never fill the batch.
      contact: { conversations: { some: { channel: "WHATSAPP", lastInboundAt: { gt: new Date(Date.now() - 24 * 60 * 60 * 1000) } } } },
    },
    select: { id: true },
    take: 20,
  });
  for (const a of due) {
    const ok = await sendAppointmentMessage(a.id, "confirmation");
    if (ok) {
      await prisma.appointment.update({
        where: { id: a.id },
        data: { confirmationSentAt: new Date() },
      });
    }
  }
}

/**
 * Flip CONFIRMED appointments that have clearly already happened to COMPLETED
 * so the post-visit dispatcher can pick them up. We wait 30 min past the
 * appointment's scheduled end (scheduledAt + durationMinutes) before marking
 * complete — that gives operators time to manually mark NO_SHOW for clients
 * who didn't turn up. Cancelled / no-show / already-completed appointments
 * are excluded.
 */
async function dispatchAutoCompletions(): Promise<void> {
  const now = new Date();
  // Postgres doesn't let us mix two columns in a literal where clause without
  // raw SQL, so we fetch a generous window of past CONFIRMED appointments and
  // filter the end-time check in JS. Bounded TAKE keeps the scan cheap.
  const candidates = await prisma.appointment.findMany({
    where: {
      status: "CONFIRMED",
      scheduledAt: { lt: new Date(now.getTime() - 30 * 60 * 1000) },
    },
    select: { id: true, scheduledAt: true, durationMinutes: true },
    orderBy: { scheduledAt: "asc" },
    take: 100,
  });
  const due = candidates.filter((a) => {
    const endAt = a.scheduledAt.getTime() + a.durationMinutes * 60 * 1000;
    return endAt + 30 * 60 * 1000 <= now.getTime();
  });
  for (const a of due) {
    await prisma.appointment.update({
      where: { id: a.id },
      data: { status: "COMPLETED", completedAt: new Date() },
    });
  }
}

/**
 * Post-visit follow-up. Fires roughly 1-6 hours after the appointment was
 * marked COMPLETED — long enough that the customer's done with the
 * experience, short enough that the moment is still fresh. The
 * postVisitSentAt stamp makes it one-shot per appointment.
 */
async function dispatchPostVisitFollowUps(): Promise<void> {
  const now = Date.now();
  const candidates = await prisma.appointment.findMany({
    where: {
      status: "COMPLETED",
      postVisitSentAt: null,
      reviewRequestCampaignId: null,
      reviewRequestOptInAt: { not: null },
      completedAt: {
        // A seven-day bounded window lets a temporarily unavailable provider
        // recover without surprising customers weeks later.
        gte: new Date(now - 7 * 24 * 60 * 60 * 1000),
        lte: new Date(now),
      },
    },
    select: { id: true },
    take: 50,
  });
  for (const a of candidates) {
    await queueAppointmentReviewRequest(a.id).catch((error) => {
      console.error("[appointments] post-visit review queue failed", a.id, error);
    });
  }
}

export async function dispatchReminders(): Promise<void> {
  // Look for CONFIRMED appointments in the [now+22h, now+26h] window.
  const now = Date.now();
  const window = await prisma.appointment.findMany({
    where: {
      status: "CONFIRMED",
      reminderSentAt: null,
      tenant: { status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] },
      scheduledAt: {
        gte: new Date(now + 22 * 60 * 60 * 1000),
        lte: new Date(now + 26 * 60 * 60 * 1000),
      },
    },
    select: { id: true, tenantId: true, scheduledAt: true },
    take: 50,
  });
  const allowedByTenant = new Map<string, boolean>();
  for (const a of window) {
    let allowed = allowedByTenant.get(a.tenantId);
    if (allowed === undefined) {
      const features = await getTenantFeatures(a.tenantId);
      allowed = features.appointments && !(features.flows && await hasConfiguredDayBeforeAppointmentReminder(a.tenantId));
      allowedByTenant.set(a.tenantId, allowed);
    }
    if (!allowed) continue;
    const claimedAt = await claimDayBeforeAppointmentReminder({ ...a, statuses: ["CONFIRMED"] });
    if (!claimedAt) continue;
    const ok = await sendAppointmentMessage(a.id, "reminder");
    if (!ok) await releaseDayBeforeAppointmentReminder(a.tenantId, a.id, claimedAt);
  }
}

// ----------------------------------------------------------------------------
// BullMQ worker — replaces the old setInterval. A single repeatable "scan"
// job runs every SCAN_INTERVAL_MS; the worker tick dispatches confirmations
// then reminders. Idempotent at the DB level (confirmationSentAt /
// reminderSentAt stamps), so a duplicate tick from a race is safe.
// ----------------------------------------------------------------------------

const SCAN_INTERVAL_MS = 5 * 60 * 1000; // every 5 minutes
const SCAN_JOB_NAME = "scan";

async function queueAppointmentAlerts(): Promise<void> {
  const now = Date.now();
  // Independent of the customer's reminder, which may be sent by an Auto Reminder rule.
  const scheduledAt = {
    gte: new Date(now + 22 * 60 * 60 * 1000),
    lte: new Date(now + 24 * 60 * 60 * 1000),
  };
  let lastId: string | undefined;
  for (;;) {
    const appointments = await prisma.appointment.findMany({
      where: {
        status: "CONFIRMED",
        scheduledAt,
        id: { gt: lastId },
        tenant: { whatsappNotificationPreferences: { some: { appointmentReminder: true } } },
      },
      orderBy: { id: "asc" },
      take: 100,
      select: { id: true, tenantId: true, scheduledAt: true, service: { select: { name: true } } },
    });
    if (appointments.length === 0) return;
    for (const appointment of appointments) {
      const at = appointment.scheduledAt.toISOString();
      await enqueueBusinessWhatsAppAlert({
        tenantId: appointment.tenantId,
        eventType: "APPOINTMENT_REMINDER",
        referenceId: `${appointment.id}:${at}`,
        details: `${appointment.service.name} · ${at}`,
        appointment: { id: appointment.id, scheduledAt: at },
      });
    }
    if (appointments.length < 100) return;
    lastId = appointments.at(-1)?.id;
  }
}

let appointmentWorker: Worker<AppointmentJobData> | null = null;

export async function startAppointmentWorker(): Promise<void> {
  if (appointmentWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn(
      "[appointment-worker] database unavailable; worker not started.",
    );
    return;
  }

  const q = getAppointmentQueue();
  try {
    await q.removeJobScheduler(SCAN_JOB_NAME).catch(() => undefined);
    await q.upsertJobScheduler(
      SCAN_JOB_NAME,
      { every: SCAN_INTERVAL_MS },
      { name: SCAN_JOB_NAME, data: { kind: "scan" } },
    );
  } catch (err) {
    console.warn(
      "[appointment-worker] could not register scan scheduler (Redis unavailable?)",
      (err as Error).message,
    );
    return;
  }

  appointmentWorker = new Worker<AppointmentJobData>(
    QueueNames.APPOINTMENT_DISPATCH,
    async () => {
      // Order matters: auto-complete first so post-visit can see the new
      // COMPLETED rows on the same tick; confirmations + reminders are
      // independent of each other and the COMPLETED path.
      await dispatchAutoCompletions();
      await dispatchConfirmations();
      await dispatchReminders();
      await queueAppointmentAlerts();
      await dispatchPostVisitFollowUps();
    },
    {
      connection: getQueueConnection(),
      concurrency: 1,
    },
  );

  appointmentWorker.on("failed", (job, err) => {
    console.error(
      `[appointment-worker] job ${job?.id} failed:`,
      err?.message,
    );
  });
  appointmentWorker.on("error", (err) => {
    console.error("[appointment-worker] worker error:", err.message);
  });

  trackWorker(appointmentWorker);
}

export function stopAppointmentWorker(): void {
  if (appointmentWorker) {
    void appointmentWorker.close();
    appointmentWorker = null;
  }
}
