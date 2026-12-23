import { createHash } from "node:crypto";
import { prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { dispatchToGateway, isNativeSmsRecipient, normalizeSmsRecipient, smsSegments } from "./sms.service";
import { currentSmsContext as currentContext, smsConfigFingerprint as configKey, SmsDispatchStopped as SmsScheduleStopped } from "./smsAccess.service";

export interface SmsScheduleInput { tenantId: string; requestedByUserId: string; to?: string; segmentId?: string; body: string; scheduledAt: Date; clientRequestId: string }
const fingerprint = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export async function scheduleSms(input: SmsScheduleInput) {
  const now = Date.now();
  if (!Number.isFinite(input.scheduledAt.getTime()) || input.scheduledAt.getTime() <= now || input.scheduledAt.getTime() > now + 365 * 86_400_000) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a future SMS time within the next year.");
  if (Boolean(input.to) === Boolean(input.segmentId) || !input.body.trim() || input.body.length > 1600) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose one recipient or one existing segment and enter a message up to 1,600 characters.");
  const to = input.to ? normalizeSmsRecipient(input.to) : null;
  if (input.to && !to) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter a valid SMS recipient.");
  const config = await currentContext({ tenantId: input.tenantId, requestedByUserId: input.requestedByUserId, to: to ?? "", contactId: null });
  const hash = fingerprint([to, input.segmentId ?? null, input.body, input.scheduledAt.toISOString()]);
  const prefix = `${input.clientRequestId}:`;
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`sms-schedule:${input.tenantId}:${input.clientRequestId}`}, 0))`;
    const prior = await tx.smsMessage.findMany({ where: { tenantId: input.tenantId, requestKey: { startsWith: prefix } }, orderBy: { id: "asc" } });
    if (prior.length) {
      if (prior.some(row => !row.requestKey?.startsWith(`${prefix}${hash}:`))) throw new ApiError(ErrorCodes.CONFLICT, 409, "This schedule request ID was already used for different content.");
      return { total: prior.length, scheduled: prior.length, skipped: 0, messages: prior };
    }
    // Replays above return existing records; only fresh native work must meet
    // the selected provider's number contract before a durable enqueue.
    if (to && config.provider === "TWILIO_NATIVE" && !isNativeSmsRecipient(to)) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Twilio native scheduled recipients must include + and their international country code.");
    let recipients: Array<{ id: string | null; to: string }> = to ? [{ id: null, to }] : [];
    let total = recipients.length;
    if (input.segmentId) {
      const segment = await tx.segment.findFirst({ where: { id: input.segmentId, tenantId: input.tenantId }, select: { sources: true } });
      if (!segment) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Segment not found.");
      const contacts = await tx.contact.findMany({ where: { tenantId: input.tenantId, optedOut: false, ...(segment.sources.length ? { source: { in: segment.sources } } : {}) }, select: { id: true, phoneNumber: true }, orderBy: { id: "asc" }, take: 501 });
      if (contacts.length > 500) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a segment with up to 500 recipients for one schedule.");
      total = contacts.length;
      recipients = contacts.flatMap(contact => { const number = normalizeSmsRecipient(contact.phoneNumber); return number && (config.provider !== "TWILIO_NATIVE" || isNativeSmsRecipient(number)) ? [{ id: contact.id, to: number }] : []; });
    }
    if (!recipients.length) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, config.provider === "TWILIO_NATIVE" ? "This audience has no eligible Twilio native recipients in +country-code format." : "This audience has no eligible SMS recipients.");
    await tx.smsMessage.createMany({ data: recipients.map(recipient => ({ tenantId: input.tenantId, to: recipient.to, body: input.body, segments: smsSegments(input.body), status: "SCHEDULED", scheduledAt: input.scheduledAt, requestedByUserId: input.requestedByUserId, contactId: recipient.id, provider: config.provider, requestKey: `${prefix}${hash}:${recipient.id ?? "single"}` })) });
    const messages = await tx.smsMessage.findMany({ where: { tenantId: input.tenantId, requestKey: { startsWith: prefix } }, orderBy: { id: "asc" } });
    return { total, scheduled: messages.length, skipped: total - messages.length, messages };
  });
}

export async function listSmsSchedules(tenantId: string) {
  return prisma.smsMessage.findMany({ where: { tenantId, scheduledAt: { not: null } }, orderBy: [{ scheduledAt: "desc" }, { id: "asc" }], take: 100 });
}
export async function cancelSmsSchedule(tenantId: string, id: string) {
  const row = await prisma.smsMessage.findFirst({ where: { id, tenantId, scheduledAt: { not: null } }, select: { status: true } });
  if (!row) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Scheduled SMS not found.");
  if (row.status === "CANCELLED") return;
  const changed = await prisma.smsMessage.updateMany({ where: { id, tenantId, status: "SCHEDULED" }, data: { status: "CANCELLED", error: null } });
  if (!changed.count) throw new ApiError(ErrorCodes.CONFLICT, 409, "This SMS has already been claimed or completed and cannot be cancelled.");
}

export async function processScheduledSms(tenantId: string, id: string, now = new Date()): Promise<void> {
  const claimed = await prisma.smsMessage.updateMany({ where: { id, tenantId, status: "SCHEDULED", scheduledAt: { lte: now } }, data: { status: "SENDING", claimedAt: now } });
  if (claimed.count !== 1) return;
  const row = await prisma.smsMessage.findFirst({ where: { id, tenantId, status: "SENDING", claimedAt: now } });
  if (!row) return;
  let providerAttempted = false;
  try {
    const config = await currentContext(row);
    const expectedConfig = configKey(config);
    const result = await dispatchToGateway(config, row.to, row.body, async () => {
      const stillClaimed = await prisma.smsMessage.findFirst({ where: { id, tenantId, status: "SENDING", claimedAt: now }, select: { id: true } });
      if (!stillClaimed || configKey(await currentContext(row)) !== expectedConfig) throw new SmsScheduleStopped("The SMS claim, recipient, operator or gateway changed before sending.");
      providerAttempted = true;
    });
    await prisma.smsMessage.updateMany({ where: { id, tenantId, status: "SENDING", claimedAt: now }, data: { ...result, provider: config.provider } });
  } catch (error) {
    await prisma.smsMessage.updateMany({ where: { id, tenantId, status: "SENDING", claimedAt: now }, data: { status: providerAttempted ? "UNKNOWN" : "FAILED", error: providerAttempted ? "The provider result could not be saved. Check the gateway before another attempt." : error instanceof SmsScheduleStopped ? error.message : "The scheduled SMS could not start. Review the gateway and recipient." } });
  }
}
export async function reconcileStaleSmsSends(now = new Date()): Promise<void> {
  const rows = await prisma.smsMessage.findMany({ where: { status: "SENDING", claimedAt: { lt: new Date(now.getTime() - 60 * 60_000) } }, select: { id: true, tenantId: true, claimedAt: true }, take: 50 });
  for (const row of rows) await prisma.smsMessage.updateMany({ where: { id: row.id, tenantId: row.tenantId, status: "SENDING", claimedAt: row.claimedAt }, data: { status: "UNKNOWN", error: "Dispatch was interrupted. Check the gateway before starting another attempt." } });
}
