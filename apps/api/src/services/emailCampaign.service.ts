import { createHash } from "node:crypto";
import { prisma, Prisma, type EmailMarketingCampaign } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, emailDesignSchema, emailDesignText, emailDesignBelongsToTenant, type EmailDesign } from "@nexaflow/shared";
import { z } from "zod";
import { getTenantFeatures } from "./features.service";
import { getMarketingEmailReadiness, sendEmail } from "./email.service";
import { marketingEmailContent } from "./emailMarketing.service";
import { EmailAcceptanceError } from "../lib/emailAcceptance";

export class EmailCampaignStopped extends ApiError { constructor(message: string) { super(ErrorCodes.FORBIDDEN, 403, message); } }
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export interface CreateEmailCampaignInput { tenantId: string; requestedByUserId: string; segmentId: string; subject: string; body: string; design?: EmailDesign | null; mode: "DRAFT" | "SEND" | "SCHEDULE"; scheduledAt?: Date; clientRequestId: string }
async function currentActor(tenantId: string, userId: string) {
  const tenant = await prisma.tenant.findFirst({ where: { id: tenantId, status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }] }, select: { id: true } });
  if (!tenant || !(await getTenantFeatures(tenantId)).campaigns) throw new EmailCampaignStopped("This workspace, partner or campaign access is unavailable.");
  const actor = await prisma.user.findFirst({ where: { id: userId, tenantId, status: "ACTIVE" }, select: { role: true, customRole: { select: { tenantId: true, permissions: true } } } });
  const required = [Permissions.TEAM_MANAGE, Permissions.CAMPAIGN_SEND];
  if (!actor || !required.every(permission => RolePermissions[actor.role].includes(permission)) || ((actor.role === "TEAM_LEAD" || actor.role === "AGENT") && actor.customRole && (actor.customRole.tenantId !== tenantId || !required.every(permission => actor.customRole!.permissions.includes(permission))))) throw new EmailCampaignStopped("The original campaign operator no longer has permission to send.");
}
function dueTime(mode: CreateEmailCampaignInput["mode"], scheduledAt?: Date) {
  if (mode !== "SCHEDULE") return mode === "DRAFT" ? null : new Date();
  if (!scheduledAt || !Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now() || scheduledAt.getTime() > Date.now() + 365 * 86_400_000) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose a future email time within the next year.");
  return scheduledAt;
}
async function assertQueueReadiness(tenantId: string, userId: string) {
  const readiness = await getMarketingEmailReadiness(tenantId);
  // Readiness can await several saved settings. Recheck the original actor
  // before creating any audience snapshot or changing an existing draft.
  await currentActor(tenantId, userId);
  if (!readiness.configured) throw new ApiError(ErrorCodes.EMAIL_DELIVERY_UNAVAILABLE, 503, "Email sending is unavailable. Ask Support to review the saved mail transport and unsubscribe setup. Your draft can still be saved.");
}
export async function createEmailCampaign(input: CreateEmailCampaignInput) {
  await currentActor(input.tenantId, input.requestedByUserId);
  const design = input.design ? emailDesignSchema.parse(input.design) : null;
  if (design && !emailDesignBelongsToTenant(design, input.tenantId)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Choose an image uploaded by this workspace.");
  const body = design ? emailDesignText(design) : input.body.trim();
  if (!input.subject.trim() || !body || body.length > 20000) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Subject and message are required, up to 20,000 message characters.");
  const scheduledAt = dueTime(input.mode, input.scheduledAt);
  const requestHash = hash([input.segmentId, input.subject.trim(), body, design, input.mode, input.scheduledAt?.toISOString() ?? null]);
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`email-campaign:${input.tenantId}:${input.clientRequestId}`}, 0))`;
    const prior = await tx.emailMarketingCampaign.findUnique({ where: { tenantId_clientRequestId: { tenantId: input.tenantId, clientRequestId: input.clientRequestId } } });
    if (prior) { if (prior.requestHash !== requestHash) throw new ApiError(ErrorCodes.CONFLICT, 409, "This email request ID was already used for different content."); return prior; }
    if (input.mode !== "DRAFT") await assertQueueReadiness(input.tenantId, input.requestedByUserId);
    const segment = await tx.segment.findFirst({ where: { id: input.segmentId, tenantId: input.tenantId }, select: { sources: true } });
    if (!segment) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Segment not found.");
    const contacts = await tx.contact.findMany({ where: { tenantId: input.tenantId, optedOut: false, emailOptedOut: false, email: { not: null }, ...(segment.sources.length ? { source: { in: segment.sources } } : {}) }, select: { id: true, email: true }, orderBy: { id: "asc" }, take: 501 });
    if (contacts.length > 500) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Choose an email segment with up to 500 contacts per campaign.");
    const recipients = new Map<string, { contactId: string; email: string }>();
    for (const contact of contacts) if (contact.email && z.string().email().safeParse(contact.email.trim()).success) {
      const email = contact.email.trim().toLowerCase(); const recipientKey = hash(email);
      if (!recipients.has(recipientKey)) recipients.set(recipientKey, { contactId: contact.id, email });
    }
    if (!recipients.size) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This audience has no eligible email addresses.");
    const campaign = await tx.emailMarketingCampaign.create({ data: { tenantId: input.tenantId, requestedByUserId: input.requestedByUserId, segmentId: input.segmentId, subject: input.subject.trim(), body,
      ...(design ? { design: design as Prisma.InputJsonValue } : {}), status: input.mode === "DRAFT" ? "DRAFT" : "SCHEDULED", scheduledAt, clientRequestId: input.clientRequestId, requestHash } });
    await tx.emailMarketingDelivery.createMany({ data: [...recipients].map(([recipientKey, recipient]) => ({ tenantId: input.tenantId, campaignId: campaign.id, ...recipient, recipientKey })) });
    return campaign;
  });
}
export async function listEmailCampaigns(tenantId: string) {
  return prisma.emailMarketingCampaign.findMany({ where: { tenantId }, select: { id: true, subject: true, status: true, scheduledAt: true, createdAt: true, completedAt: true, _count: { select: { deliveries: true } } }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 100 });
}
export async function getEmailCampaign(tenantId: string, id: string) {
  const campaign = await prisma.emailMarketingCampaign.findFirst({ where: { id, tenantId } });
  if (!campaign) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Email campaign not found.");
  const deliveries = await prisma.emailMarketingDelivery.findMany({ where: { tenantId, campaignId: id }, select: { id: true, email: true, status: true, error: true, claimedAt: true, acceptedAt: true }, orderBy: { id: "asc" }, take: 500 });
  return { ...campaign, deliveries };
}
export async function activateEmailCampaign(tenantId: string, id: string, userId: string, scheduledAt?: Date) {
  await currentActor(tenantId, userId);
  const at = dueTime(scheduledAt ? "SCHEDULE" : "SEND", scheduledAt);
  await assertQueueReadiness(tenantId, userId);
  const changed = await prisma.emailMarketingCampaign.updateMany({ where: { id, tenantId, status: "DRAFT", requestedByUserId: userId }, data: { status: "SCHEDULED", scheduledAt: at } });
  if (changed.count !== 1) throw new ApiError(ErrorCodes.CONFLICT, 409, "Only your saved, inactive campaign draft can be started once.");
  return getEmailCampaign(tenantId, id);
}
export async function cancelEmailCampaign(tenantId: string, id: string) {
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "EmailMarketingCampaign" WHERE "id"=${id} AND "tenantId"=${tenantId} FOR UPDATE`;
    const campaign = await tx.emailMarketingCampaign.findFirst({ where: { id, tenantId }, select: { status: true } });
    if (!campaign) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Email campaign not found.");
    if (campaign.status === "CANCELLED") return;
    if (!["DRAFT", "SCHEDULED", "RUNNING"].includes(campaign.status)) throw new ApiError(ErrorCodes.CONFLICT, 409, "This email campaign has already finished.");
    await tx.emailMarketingCampaign.updateMany({ where: { id, tenantId }, data: { status: "CANCELLED", completedAt: new Date() } });
    await tx.emailMarketingDelivery.updateMany({ where: { tenantId, campaignId: id, status: "PENDING" }, data: { status: "CANCELLED" } });
  });
}
async function recipientContext(campaign: EmailMarketingCampaign, delivery: { contactId: string; email: string }) {
  await currentActor(campaign.tenantId, campaign.requestedByUserId);
  const contact = await prisma.contact.findFirst({ where: { id: delivery.contactId, tenantId: campaign.tenantId, email: { equals: delivery.email, mode: "insensitive" }, optedOut: false, emailOptedOut: false }, select: { id: true, name: true, email: true } });
  const addressOptOut = await prisma.contact.findFirst({ where: { tenantId: campaign.tenantId, email: { equals: delivery.email, mode: "insensitive" }, emailOptedOut: true }, select: { id: true } });
  if (!contact?.email || addressOptOut) throw new EmailCampaignStopped("The recipient changed or opted out before sending.");
  return { ...contact, email: delivery.email };
}
export async function refreshEmailCampaign(tenantId: string, id: string) {
  const counts = await prisma.emailMarketingDelivery.groupBy({ by: ["status"], where: { tenantId, campaignId: id }, _count: { _all: true } });
  const byStatus = Object.fromEntries(counts.map(row => [row.status, row._count._all]));
  if (byStatus.PENDING || byStatus.SENDING) return;
  const status = byStatus.UNKNOWN ? "UNKNOWN" : byStatus.ACCEPTED ? Object.keys(byStatus).some(key => key !== "ACCEPTED") ? "PARTIAL" : "COMPLETE" : "FAILED";
  await prisma.emailMarketingCampaign.updateMany({ where: { id, tenantId, status: { in: ["RUNNING", "SCHEDULED"] } }, data: { status, completedAt: new Date() } });
}
export async function processEmailDelivery(tenantId: string, id: string, now = new Date()) {
  const delivery = await prisma.emailMarketingDelivery.findFirst({ where: { id, tenantId, status: "PENDING" }, select: { campaignId: true } });
  if (!delivery) return;
  const claimed = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "EmailMarketingCampaign" WHERE "id"=${delivery.campaignId} AND "tenantId"=${tenantId} FOR UPDATE`;
    const campaign = await tx.emailMarketingCampaign.findFirst({ where: { id: delivery.campaignId, tenantId, status: { in: ["SCHEDULED", "RUNNING"] }, scheduledAt: { lte: now } } });
    if (!campaign) return null;
    const changed = await tx.emailMarketingDelivery.updateMany({ where: { id, tenantId, campaignId: campaign.id, status: "PENDING" }, data: { status: "SENDING", claimedAt: now } });
    if (changed.count !== 1) return null;
    await tx.emailMarketingCampaign.updateMany({ where: { id: campaign.id, tenantId, status: "SCHEDULED" }, data: { status: "RUNNING" } });
    return campaign;
  });
  if (!claimed) return;
  const row = await prisma.emailMarketingDelivery.findFirst({ where: { id, tenantId, status: "SENDING", claimedAt: now } });
  if (!row) return;
  let started = false;
  let result: { status: string; error: string | null; acceptedAt?: Date };
  try {
    const contact = await recipientContext(claimed, row);
    const design = claimed.design === null ? null : emailDesignSchema.parse(claimed.design);
    await sendEmail({ ...marketingEmailContent(contact, tenantId, claimed.subject, claimed.body, design), idempotencyKey: `email-marketing-${id}`, beforeSend: async () => {
      if (!await prisma.emailMarketingDelivery.findFirst({ where: { id, tenantId, status: "SENDING", claimedAt: now }, select: { id: true } })) throw new EmailCampaignStopped("The delivery claim is no longer active.");
      await recipientContext(claimed, row); started = true;
    } });
    result = { status: "ACCEPTED", error: null, acceptedAt: new Date() };
  } catch (error) {
    const responseCode = error && typeof error === "object" && "responseCode" in error ? Number(error.responseCode) : null;
    const rejected = error instanceof EmailAcceptanceError && error.outcome === "REJECTED" || responseCode && responseCode >= 400 && responseCode < 600 || error instanceof Error && /rejected delivery \(4\d\d\)/.test(error.message) && !/\(408\)/.test(error.message);
    result = { status: error instanceof EmailCampaignStopped ? "SKIPPED" : !started || rejected ? "FAILED" : "UNKNOWN", error: error instanceof EmailCampaignStopped ? error.message : started && !rejected ? "Email acceptance could not be confirmed. Check the mail provider before another attempt." : "The mail transport rejected this recipient or is unavailable. Review sender setup and the recipient." };
  }
  // A post-send database failure stays SENDING for conservative reconciliation;
  // it must never become a definite rejection or a retry candidate.
  await prisma.emailMarketingDelivery.updateMany({ where: { id, tenantId, status: "SENDING", claimedAt: now }, data: result });
  await refreshEmailCampaign(tenantId, claimed.id);
}
export async function reconcileEmailCampaigns(now = new Date()) {
  const stalled = await prisma.emailMarketingDelivery.findMany({ where: { status: "SENDING", claimedAt: { lt: new Date(now.getTime() - 60 * 60_000) } }, select: { id: true, tenantId: true, campaignId: true, claimedAt: true }, take: 50 });
  for (const row of stalled) { await prisma.emailMarketingDelivery.updateMany({ where: { id: row.id, tenantId: row.tenantId, status: "SENDING", claimedAt: row.claimedAt }, data: { status: "UNKNOWN", error: "Email dispatch was interrupted. Check the mail provider before another attempt." } }); await refreshEmailCampaign(row.tenantId, row.campaignId); }
  const active = await prisma.emailMarketingCampaign.findMany({ where: { status: "RUNNING" }, select: { tenantId: true, id: true }, take: 50 });
  for (const row of active) await refreshEmailCampaign(row.tenantId, row.id);
}
