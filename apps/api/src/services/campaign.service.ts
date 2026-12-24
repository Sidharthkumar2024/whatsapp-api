import { scheduleNextForeverRun } from "./campaignRecurrence.service";
import { cleanOfferValues, isOfferTemplate, offerExpired, offerSendComponents, type OfferValues } from "./limitedTimeOffer";
import { Worker } from "bullmq";
import { z } from "zod";
import {
  prisma,
  CampaignType,
  ConversationChannel,
  ComplianceEscalationStage,
  TemplateStatus,
  TenantStatus,
  type Campaign,
  type Prisma,
} from "@nexaflow/db";
import {
  CampaignStatus,
  MessageDirection,
  MessageStatus,
} from "@nexaflow/shared";
import { sendWhatsAppTemplate } from "./whatsapp.service";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import {
  isReviewCampaign,
  resolveReviewCampaignSender,
} from "./reviewRequest.service";
import { specToWhere, type SegmentFilterSpec } from "./segment.service";
import { canSendNow, recordSend } from "./sendThrottle.service";
import { assertCanAffordMessage, debitMessage } from "./billing.service";
import { resolveWhatsAppMessageBilling } from "./whatsapp/metaBilling";
import { getNativeGifSender } from "./whatsapp/metaMarketingMessages";
import { getTenantFeatures } from "./features.service";
import {
  CAMPAIGN_RECURRENCE_PREFIX,
  encodeCampaignRecurrence,
  readCampaignRecurrence,
  recurringSeriesScope,
  RECURRING_CAMPAIGN_GRACE_MS,
} from "./campaignRecurrence.service";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { META_MARKETING_LIMIT_CODE } from "./whatsappDeliveryStatus.service";
import { variableNumbers } from "./whatsappTemplate.service";
import {
  ComplianceScope,
  complianceStopMessage,
  runComplianceCheck,
} from "./compliance.service";
import { emitWebhookEvent } from "./webhook.service";
import { loadRecipientDetails, needsPersonalization, personalizeParams } from "./campaignPersonalize";
import {
  getCampaignQueue,
  getQueueConnection,
  makeBullJobId,
  QueueNames,
  trackWorker,
  type CampaignJobData,
} from "../lib/queue";

export interface CampaignAudience {
  allContacts?: boolean;
  requireRecordedOptIn?: boolean;
  contactIds?: string[];
  tags?: string[];
  groupIds?: string[]; // saved ContactGroups to broadcast to
  filterSpec?: SegmentFilterSpec;
  numbers?: string[]; // broadcast: raw recipient numbers (CSV upload)
  bodyParams?: string[]; // Meta template body values: fixed text or {{contact.*}} tokens.
  /** Per-recipient values from an uploaded CSV, keyed by phone digits. */
  recipientParams?: Record<string, string[]>;
  retryAfterHours?: number;
  headerMediaUrl?: string;
  headerLocation?: CampaignHeaderLocation;
  optedOut?: false;
}

// Apply the same opt-out and WhatsApp eligibility rules at selection and send.
const campaignRecipientEligibility = {
  optedOut: false,
  whatsappReachable: true,
  channel: ConversationChannel.WHATSAPP,
  whatsappBlockedAt: null,
} satisfies Prisma.ContactWhereInput;

export const recordedCampaignOptIn = { ...campaignRecipientEligibility, optedInAt: { not: null } } satisfies Prisma.ContactWhereInput;

function findEligibleCampaignRecipient(tenantId: string, contact: { id: string; phoneNumber: string }, audience: CampaignAudience) {
  return prisma.contact.findFirst({
    where: { tenantId, id: contact.id, phoneNumber: contact.phoneNumber, ...(audience.allContacts || audience.requireRecordedOptIn ? recordedCampaignOptIn : campaignRecipientEligibility) },
    select: { id: true },
  });
}

export function campaignTemplateIssue(
  template: { status: string; bodyText: string; templateType?: string | null; offer?: unknown; buttons?: unknown },
  bodyParams?: string[],
  /** Limited-time offer values (ADR-075). Undefined means this path can't send offers. */
  offerValues?: OfferValues | null,
  at = Date.now(),
): string | null {
  if (template.status !== TemplateStatus.APPROVED) return "Choose a template approved by Meta before sending.";
  if (isOfferTemplate(template)) {
    if (offerValues === undefined) return "Limited-time offers can only be sent as a one-time broadcast.";
    try {
      cleanOfferValues(template, offerValues, at);
    } catch (error) {
      return error instanceof Error ? error.message : "The offer details are not valid.";
    }
  }
  const variables = variableNumbers(template.bodyText);
  if ((bodyParams !== undefined && !Array.isArray(bodyParams)) || variables.length !== (bodyParams?.length ?? 0) || variables.some((number, index) => {
    const value = bodyParams?.[index];
    return number !== index + 1 || typeof value !== "string" || !value.trim();
  })) {
    return "Enter one message value for each template body variable.";
  }
  return null;
}

export function renderCampaignTemplateBody(bodyText: string, bodyParams?: string[]): string {
  return bodyText.replace(/\{\{\s*(\d+)\s*\}\}/g, (placeholder, number: string) => {
    const value = bodyParams?.[Number(number) - 1];
    return typeof value === "string" ? value : placeholder;
  });
}

export function parseAudience(json: string): CampaignAudience {
  try {
    const parsed: unknown = JSON.parse(json);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as CampaignAudience : {};
  } catch {
    return {};
  }
}

export async function resolveAudience(
  tenantId: string,
  audience: CampaignAudience,
  /** ADR-086: when given, also collects who the audience names but can't receive it. */
  skips?: AudienceSkip[],
): Promise<Array<{ id: string; phoneNumber: string }>> {
  if (audience.allContacts || audience.requireRecordedOptIn) {
    if (!audience.allContacts && !audience.contactIds?.length) return [];
    return prisma.contact.findMany({
      where: {
        tenantId,
        ...recordedCampaignOptIn,
        ...(!audience.allContacts && { id: { in: audience.contactIds } }),
      },
      select: { id: true, phoneNumber: true },
    });
  }
  // With a skips collector, read the audience once without the eligibility
  // filter and split it in memory (same rows, no extra query).
  const pick = async (where: Prisma.ContactWhereInput) => {
    if (!skips) {
      return prisma.contact.findMany({ where: { ...where, ...campaignRecipientEligibility }, select: { id: true, phoneNumber: true } });
    }
    const rows = await prisma.contact.findMany({ where, select: skipSelect });
    const eligible: Array<{ id: string; phoneNumber: string }> = [];
    for (const row of rows ?? []) {
      if (isEligibleRecipient(row)) eligible.push({ id: row.id, phoneNumber: row.phoneNumber });
      else if (skips.length < MAX_SKIPS_RECORDED) skips.push(toSkip(row));
    }
    return eligible;
  };
  // Prefer rich filter spec when present.
  if (audience.filterSpec) {
    return pick(specToWhere(tenantId, audience.filterSpec));
  }

  // Broadcast to raw numbers (CSV upload): upsert a lightweight contact per
  // number so the rest of the pipeline (opt-out, conversation, delivery
  // counts) works unchanged. Use bounded bulk chunks instead of one upsert
  // query per recipient — a 100k CSV must not create 100k serial DB trips.
  // Existing contacts are reused via the unique (tenantId, phoneNumber) key;
  // opted-out numbers are skipped by the read-back query.
  if (audience.numbers?.length) {
    const resolved: Array<{ id: string; phoneNumber: string }> = [];
    const numbers = [
      ...new Set(
        audience.numbers
          .map(String)
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    ];
    if (skips) skips.push(...duplicateNumbers(audience.numbers).map((phone) => ({ contactId: null, phone, name: null, reason: "duplicate_number" as const })));
    const chunkSize = 1_000;
    for (let offset = 0; offset < numbers.length; offset += chunkSize) {
      const chunk = numbers.slice(offset, offset + chunkSize);
      const alternatePhone = (phone: string) => phone.startsWith("+") ? phone.slice(1) : `+${phone}`;
      const alternatives = await prisma.contact.findMany({
        where: { tenantId, phoneNumber: { in: chunk.map(alternatePhone) } },
        select: skipSelect,
      });
      const byPhone = new Map(alternatives.map((contact) => [contact.phoneNumber, contact]));
      const allowed = chunk.filter((phone) => {
        const alternate = byPhone.get(alternatePhone(phone));
        if (!alternate || isEligibleRecipient(alternate)) return true;
        if (skips && skips.length < MAX_SKIPS_RECORDED) skips.push(toSkip(alternate));
        return false;
      });
      if (!allowed.length) continue;
      await prisma.contact.createMany({
        data: allowed.map((phoneNumber) => ({
          tenantId,
          phoneNumber,
          name: phoneNumber,
          tags: [],
        })),
        skipDuplicates: true,
      });
      const contacts = await pick({ tenantId, phoneNumber: { in: allowed } });
      resolved.push(...contacts);
    }
    if (skips) {
      // A duplicate that is also ineligible is reported once, as ineligible.
      const ineligible = new Set(skips.filter((x) => x.reason !== "duplicate_number").map((x) => x.phone));
      const kept = skips.filter((x) => x.reason !== "duplicate_number" || !ineligible.has(x.phone));
      skips.splice(0, skips.length, ...kept);
    }
    return resolved;
  }

  // Group targeting: expand saved ContactGroups into their member contact ids
  // and union with any explicit contactIds.
  const idSet = new Set(audience.contactIds ?? []);
  if (audience.groupIds?.length) {
    const members = await prisma.contactGroupMember.findMany({
      where: { tenantId, groupId: { in: audience.groupIds } },
      select: { contactId: true },
    });
    for (const m of members) idSet.add(m.contactId);
  }
  // A selected group can be emptied or removed before dispatch. An explicit
  // recipient list resolving to zero must never broaden to a tenant-wide send.
  if (!idSet.size && (audience.contactIds || audience.groupIds || audience.numbers)) return [];

  // Omnichannel guard: WhatsApp broadcasts target WhatsApp contacts only
  // (webchat/IG/FB contacts carry synthetic phones).
  const where: Prisma.ContactWhereInput = { tenantId };
  if (idSet.size) where.id = { in: [...idSet] };
  if (audience.tags?.length) where.tags = { hasSome: audience.tags };
  return pick(where);
}

// Broadcast auto-retry: failed recipients are re-sent once, at the chosen delay
// after the run. One automatic pass keeps transient failures (a bad number
// format, a brief provider blip) from silently dropping recipients, without
// hammering permanently-invalid numbers.
const MAX_AUTO_RETRIES = 1;
// Meta withholds a marketing template from a person who already got too many
// (error 131049). It asks senders to wait at least 24 hours, so these get their
// own, longer retry: up to three passes, a day or more apart.
const MAX_LIMIT_RETRIES = 3;
const LIMIT_RETRY_HOURS = 24;
const META_LIMIT_FAILURE = `Meta ${META_MARKETING_LIMIT_CODE}:`;
export const CAMPAIGN_RETRY_HOURS: readonly number[] = [0, 4, 6, 12, 24, 48];
const retryHours = (audience: CampaignAudience) =>
  audience.retryAfterHours !== undefined && CAMPAIGN_RETRY_HOURS.includes(audience.retryAfterHours) ? audience.retryAfterHours : 24;
const MEDIA_HEADER_TYPES = ["IMAGE", "VIDEO", "DOCUMENT", "GIF"];

export const campaignHeaderLocationSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  name: z.string().trim().max(200).optional(),
  address: z.string().trim().max(500).optional(),
});
export type CampaignHeaderLocation = z.infer<typeof campaignHeaderLocationSchema>;

export function campaignLocationHeader(
  template: { headerType?: string | null },
  value: unknown,
): Record<string, unknown> | undefined {
  if (template.headerType?.toUpperCase() !== "LOCATION") {
    if (value !== undefined) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This template does not use a location header.");
    return undefined;
  }
  const parsed = campaignHeaderLocationSchema.safeParse(value);
  if (!parsed.success) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Enter valid latitude and longitude for the template location header.");
  const { latitude, longitude, name, address } = parsed.data;
  return { type: "header", parameters: [{ type: "location", location: {
    latitude: String(latitude), longitude: String(longitude), ...(name && { name }), ...(address && { address }),
  } }] };
}

export function campaignMediaHeader(
  template: { headerType?: string | null; headerMediaUrl?: string | null },
  override?: string,
): Record<string, unknown> | undefined {
  const type = template.headerType?.toUpperCase() ?? "";
  if (!MEDIA_HEADER_TYPES.includes(type)) {
    if (override) throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "This template does not use a media header.");
    return undefined;
  }
  const link = override ?? template.headerMediaUrl;
  let url: URL;
  try {
    url = new URL(link ?? "");
  } catch {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Add a public HTTPS link for the template media header.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Add a public HTTPS link for the template media header.");
  }
  const mediaType = type.toLowerCase();
  return { type: "header", parameters: [{ type: mediaType, [mediaType]: { link: url.href } }] };
}

export function campaignUsesNativeGif(template: { headerType?: string | null }) {
  return template.headerType?.toUpperCase() === "GIF";
}

function broadcastTemplateComponents(
  template: Parameters<typeof offerSendComponents>[0] & Parameters<typeof campaignMediaHeader>[0] & { category: string },
  offer: OfferValues | null,
  { headerMediaUrl, headerLocation }: Pick<CampaignAudience, "headerMediaUrl" | "headerLocation">,
) {
  if (campaignUsesNativeGif(template) && template.category !== "MARKETING") {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "GIF headers are supported on marketing templates.");
  }
  const parts = offer ? offerSendComponents({ ...template, headerMediaUrl: headerMediaUrl ?? template.headerMediaUrl }, offer) : [];
  const location = campaignLocationHeader(template, headerLocation);
  if (parts.some((part) => part.type === "header")) return parts;
  const header = campaignMediaHeader(template, headerMediaUrl) ?? location;
  if (header) parts.unshift(header);
  return parts.length ? parts : undefined;
}
const DELIVERY_FEE_CAMPAIGN_TYPES = new Set<CampaignType>([
  CampaignType.BROADCAST,
  CampaignType.SCHEDULED,
  CampaignType.A_B_TEST,
]);

interface CampaignForRecord {
  id: string;
  tenantId: string;
  templateId: string | null;
  /** ADR-086: false keeps the message out of inbox threads. */
  showInInbox?: boolean;
}

/** Upsert the contact's active conversation + persist an outbound campaign
 *  message (SENT or FAILED). One place both the initial dispatch and the retry
 *  record delivery, so a FAILED row always marks who to re-send to. */
async function recordCampaignMessage(
  campaign: CampaignForRecord,
  contactId: string,
  opts: {
    status: MessageStatus;
    content: string;
    metaMessageId?: string;
    failureReason?: string;
  },
): Promise<void> {
  const hidden = campaign.showInInbox === false;
  const existing = await prisma.conversation.findFirst({
    where: { tenantId: campaign.tenantId, contactId, isActive: true },
    select: { id: true },
  });
  // Hidden campaign messages (ADR-086) don't move a chat up the inbox and
  // don't open a new chat: they are kept on a closed conversation the inbox
  // leaves out because it has no visible messages.
  const hiddenHome = hidden && !existing
    ? await prisma.conversation.findFirst({ where: { tenantId: campaign.tenantId, contactId }, orderBy: { lastMessageAt: "desc" }, select: { id: true } })
    : null;
  const convoId = existing
    ? hidden
      ? existing.id
      : (
          await prisma.conversation.update({
            where: { id: existing.id },
            data: { lastMessageAt: new Date() },
            select: { id: true },
          })
        ).id
    : hiddenHome
      ? hiddenHome.id
      : (
          await prisma.conversation.create({
            data: {
              tenantId: campaign.tenantId,
              contactId,
              isActive: !hidden,
              lastMessageAt: new Date(),
            },
            select: { id: true },
          })
        ).id;
  await prisma.message.create({
    data: {
      conversationId: convoId,
      direction: MessageDirection.OUTBOUND,
      status: opts.status,
      content: opts.content,
      templateId: campaign.templateId,
      campaignId: campaign.id,
      metaMessageId: opts.metaMessageId ?? null,
      failureReason: opts.failureReason ?? null,
      hiddenInInbox: hidden,
    },
  });
}

// ---------------------------------------------------------------------------
// Skipped recipients (ADR-086)
// ---------------------------------------------------------------------------

const MAX_SKIPS_RECORDED = 10_000;
export type SkipReason = "opted_out" | "not_on_whatsapp" | "not_whatsapp_contact" | "duplicate_number" | "opted_out_before_send" | "personalized_compliance" | "blocked" | "marketing_limit";

/** Pure: why a contact can't receive a campaign. */
export function skipReason(c: { optedOut: boolean; whatsappReachable: boolean; channel: string; whatsappBlockedAt?: Date | null }): SkipReason {
  if (c.optedOut) return "opted_out";
  if (c.channel !== ConversationChannel.WHATSAPP) return "not_whatsapp_contact";
  if (c.whatsappBlockedAt) return "blocked";
  return "not_on_whatsapp";
}

/** Pure: numbers that appear more than once in an upload (one entry each). */
export function duplicateNumbers(numbers: string[]): string[] {
  const seen = new Set<string>();
  const dups = new Set<string>();
  for (const raw of numbers) {
    const n = String(raw).trim();
    if (!n) continue;
    if (seen.has(n)) dups.add(n);
    seen.add(n);
  }
  return [...dups];
}

/** Pure: the in-memory twin of campaignRecipientEligibility. */
export function isEligibleRecipient(c: { optedOut?: boolean | null; whatsappReachable?: boolean | null; channel?: string | null; whatsappBlockedAt?: Date | null }): boolean {
  return c.optedOut !== true && !c.whatsappBlockedAt && c.whatsappReachable !== false && (c.channel ?? ConversationChannel.WHATSAPP) === ConversationChannel.WHATSAPP;
}

export interface AudienceSkip { contactId: string | null; phone: string; name: string | null; reason: SkipReason }
const skipSelect = { id: true, phoneNumber: true, name: true, optedOut: true, whatsappReachable: true, channel: true, whatsappBlockedAt: true } as const;
const toSkip = (c: { id: string; phoneNumber: string; name: string | null; optedOut: boolean; whatsappReachable: boolean; channel: string; whatsappBlockedAt?: Date | null }): AudienceSkip =>
  ({ contactId: c.id, phone: c.phoneNumber, name: c.name, reason: skipReason(c) });

export const MARKETING_LIMIT_DAYS = 7;

/**
 * True when this customer already got the workspace's weekly number of
 * marketing broadcasts (ADR-129). Failed sends don't count; utility templates
 * and one-to-one replies are never limited.
 */
async function overMarketingLimit(campaign: { tenantId: string; tenant: { marketingWeeklyLimit?: number | null }; template: { category?: string | null } | null }, contactId: string) {
  const limit = campaign.tenant.marketingWeeklyLimit;
  if (!limit || campaign.template?.category !== "MARKETING") return false;
  const received = await prisma.message.count({
    where: {
      direction: MessageDirection.OUTBOUND, status: { not: MessageStatus.FAILED },
      createdAt: { gte: new Date(Date.now() - MARKETING_LIMIT_DAYS * 86_400_000) },
      conversation: { tenantId: campaign.tenantId, contactId }, campaign: { template: { category: "MARKETING" } },
    },
  });
  return received >= limit;
}

/** Best-effort: never affects sending. */
async function recordSkips(campaign: { id: string; tenantId: string }, skips: AudienceSkip[]) {
  if (!skips.length) return;
  try {
    await prisma.campaignSkip.createMany({
      data: skips.map((s) => ({ tenantId: campaign.tenantId, campaignId: campaign.id, contactId: s.contactId, phone: s.phone.slice(0, 40), name: s.name?.slice(0, 120) ?? null, reason: s.reason })),
      skipDuplicates: true,
    });
  } catch (err) {
    console.warn(`[campaign:${campaign.id}] skipped list not recorded`, err instanceof Error ? err.message : err);
  }
}

async function allowPersonalizedSend(campaign: { id: string; tenantId: string }, contact: { id: string; phoneNumber: string }, body: string, sharedBody: string) {
  if (body === sharedBody) return true;
  const result = await runComplianceCheck({
    tenantId: campaign.tenantId, scope: ComplianceScope.CAMPAIGN, refId: campaign.id, content: body, useAi: false,
  });
  if (result.decision.allowed) return true;
  await recordSkips(campaign, [{ contactId: contact.id, phone: contact.phoneNumber, name: null, reason: "personalized_compliance" }]);
  return false;
}

/** Contacts to send again. Two groups qualify: sends that failed before Meta
 * accepted them, and sends Meta later withheld under its marketing limit at
 * least a day ago. Anyone with any other accepted message is left alone. */
export async function findFailedRecipients(
  tenantId: string,
  campaignId: string,
  opts: { local: boolean } = { local: true },
): Promise<Array<{ id: string; phoneNumber: string; withheld: boolean }>> {
  const rows = await prisma.message.findMany({
    where: { campaignId, direction: MessageDirection.OUTBOUND },
    select: {
      status: true,
      metaMessageId: true,
      failureReason: true,
      createdAt: true,
      conversation: { select: { contactId: true } },
    },
  });
  const waitedSince = Date.now() - LIMIT_RETRY_HOURS * 3_600_000;
  const failed = new Set<string>();
  const accepted = new Set<string>();
  const withheld = new Map<string, number>();
  for (const m of rows) {
    const contactId = m.conversation?.contactId;
    if (!contactId) continue;
    if (m.metaMessageId && m.status === MessageStatus.FAILED && m.failureReason?.startsWith(META_LIMIT_FAILURE)) {
      withheld.set(contactId, Math.max(withheld.get(contactId) ?? 0, m.createdAt.getTime()));
    } else if (m.metaMessageId) accepted.add(contactId);
    else if (m.status === MessageStatus.FAILED) failed.add(contactId);
  }
  const retryIds = [...new Set([...(opts.local ? failed : []), ...withheld.keys()])]
    .filter((id) => !accepted.has(id) && (withheld.get(id) ?? 0) <= waitedSince);
  if (retryIds.length === 0) return [];
  const contacts = await prisma.contact.findMany({
    where: {
      tenantId,
      id: { in: retryIds },
      ...campaignRecipientEligibility,
    },
    select: { id: true, phoneNumber: true },
  });
  return contacts.map((contact) => ({ ...contact, withheld: withheld.has(contact.id) }));
}

/** Plan the next pass for messages Meta withheld. Safe to call for every
 * delivery report: a pass that is already planned is never moved. */
export async function scheduleLimitRetry(campaignId: string): Promise<void> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { tenantId: true, type: true, description: true, status: true, runEvery: true, retryCount: true, nextRetryAt: true, targetContacts: true },
  });
  if (!campaign || campaign.nextRetryAt || campaign.status !== CampaignStatus.COMPLETED || campaign.retryCount >= MAX_LIMIT_RETRIES) return;
  if (isReviewCampaign(campaign) || readCampaignRecurrence(campaign.runEvery)) return;
  const hours = retryHours(parseAudience(campaign.targetContacts));
  if (hours === 0) return;
  const last = await prisma.message.findFirst({
    where: { campaignId, direction: MessageDirection.OUTBOUND, status: MessageStatus.FAILED, failureReason: { startsWith: META_LIMIT_FAILURE } },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (!last) return;
  // A little over the wait, so a pass never lands just inside Meta's 24 hours.
  const wait = Math.max(hours, LIMIT_RETRY_HOURS) * 3_600_000 + 10 * 60_000;
  await prisma.campaign.updateMany({
    where: { id: campaignId, tenantId: campaign.tenantId, status: CampaignStatus.COMPLETED, retryCount: campaign.retryCount, nextRetryAt: null },
    data: { nextRetryAt: new Date(Math.max(last.createdAt.getTime(), Date.now() - 3_600_000) + wait) },
  });
}

/** Contacts Meta has already accepted for this campaign. A paused campaign can
 * be resumed after a wallet top-up or throttle reset, but these recipients must
 * never receive the same review request twice. */
export async function findProviderAcceptedRecipientIds(
  campaignId: string,
): Promise<Set<string>> {
  const rows = await prisma.message.findMany({
    where: {
      campaignId,
      direction: MessageDirection.OUTBOUND,
      metaMessageId: { not: null },
    },
    select: { conversation: { select: { contactId: true } } },
  });
  return new Set(
    rows
      .map((row) => row.conversation?.contactId)
      .filter((contactId): contactId is string => Boolean(contactId)),
  );
}

type CampaignDispatchSnapshot = Pick<Campaign, "id" | "tenantId" | "status" | "updatedAt">;

function dispatchSnapshotScope(campaign: CampaignDispatchSnapshot): Prisma.CampaignWhereInput {
  const { id, tenantId, status, updatedAt } = campaign;
  return { id, tenantId, status, updatedAt };
}

/** Claim an initial execution only while the preflight snapshot is current. */
export async function claimCampaignDispatch(
  campaign: CampaignDispatchSnapshot,
  totalContacts: number,
  db: Pick<Prisma.TransactionClient, "campaign"> = prisma,
): Promise<boolean> {
  const claimed = await db.campaign.updateMany({
    where: dispatchSnapshotScope(campaign),
    data: {
      status: CampaignStatus.RUNNING,
      startedAt: new Date(),
      totalContacts,
    },
  });
  return claimed.count === 1;
}

export async function stopCampaignSchedule(args: {
  campaignId: string; tenantId: string; userId: string; ipAddress: string; userAgent: string;
}): Promise<void> {
  const { campaignId, tenantId, userId, ipAddress, userAgent } = args;
  const scope = { id: campaignId, tenantId };
  await prisma.$transaction(async (tx) => {
    const current = await tx.campaign.findFirst({ where: scope, select: { runEvery: true } });
    if (!current) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Campaign not found.");
    const recurrence = readCampaignRecurrence(current.runEvery);
    if (recurrence) {
      const candidates = await tx.campaign.findMany({
        where: { ...recurringSeriesScope(tenantId, recurrence.seriesId), status: CampaignStatus.SCHEDULED },
        select: { id: true, runEvery: true },
        orderBy: { id: "asc" },
      });
      const stoppedAt = new Date().toISOString();
      let stoppedRuns = 0;
      for (const candidate of candidates) {
        const occurrence = readCampaignRecurrence(candidate.runEvery);
        if (!occurrence) continue;
        const result = await tx.campaign.updateMany({
          where: { id: candidate.id, tenantId, status: CampaignStatus.SCHEDULED, runEvery: candidate.runEvery },
          data: { status: CampaignStatus.PAUSED, runEvery: encodeCampaignRecurrence({ ...occurrence, stoppedAt }) },
        });
        stoppedRuns += result.count;
      }
      if (!stoppedRuns) throw new ApiError(ErrorCodes.CONFLICT, 409, "This broadcast has no future runs to stop.");
      await tx.auditLog.create({ data: {
        tenantId, userId, ipAddress, userAgent,
        action: "UPDATE", resource: "Campaign", resourceId: campaignId,
        newValues: JSON.stringify({ seriesId: recurrence.seriesId, stoppedAt, stoppedRuns }),
      } });
      return;
    }
    const stopped = await tx.campaign.updateMany({
      where: { ...scope, status: CampaignStatus.SCHEDULED },
      data: { status: CampaignStatus.PAUSED, scheduledFor: null },
    });
    if (!stopped.count) {
      throw new ApiError(ErrorCodes.CONFLICT, 409, "The campaign is no longer scheduled.");
    }
    await tx.auditLog.create({ data: {
      tenantId, userId, ipAddress, userAgent,
      action: "UPDATE", resource: "Campaign", resourceId: campaignId,
      oldValues: JSON.stringify({ status: CampaignStatus.SCHEDULED }),
      newValues: JSON.stringify({ status: CampaignStatus.PAUSED, scheduledFor: null }),
    } });
  });
}

/** Database compare-and-swap for the campaign's single automatic retry. */
export async function claimCampaignRetry(
  campaignId: string,
  retryCount: number,
  nextRetryAt: Date,
): Promise<boolean> {
  const claimed = await prisma.campaign.updateMany({
    where: { id: campaignId, retryCount, nextRetryAt },
    data: { retryCount: { increment: 1 }, nextRetryAt: null },
  });
  return claimed.count === 1;
}

type DispatchIntent = { kind: "manual" | "resume" } | { kind: "scheduled"; scheduledFor: number };

function runningRecurringCampaign(
  tenantId: string, seriesId: string,
  db: Pick<Prisma.TransactionClient, "campaign"> = prisma,
) {
  return db.campaign.findFirst({
    where: { ...recurringSeriesScope(tenantId, seriesId), status: CampaignStatus.RUNNING },
    select: { id: true },
  });
}

// Queue workers run outside the authenticated request that scheduled a send.
async function campaignWorkspaceAvailable(tenantId: string): Promise<boolean> {
  const workspace = await prisma.tenant.findFirst({
    where: { id: tenantId, status: TenantStatus.ACTIVE, OR: [{ parentTenantId: null }, { parentTenant: { status: TenantStatus.ACTIVE } }] },
    select: { id: true },
  });
  return !!workspace && (await getTenantFeatures(tenantId)).campaigns;
}

async function findBlockingCampaignEscalation(tenantId: string) {
  const escalation = await prisma.complianceEscalation.findUnique({
    where: { tenantId },
    select: { stage: true, reason: true },
  });
  return escalation?.stage === ComplianceEscalationStage.BLOCK || escalation?.stage === ComplianceEscalationStage.SUSPEND
    ? escalation
    : null;
}

export async function dispatchCampaign(campaignId: string, intent: DispatchIntent = { kind: "manual" }): Promise<void> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: { template: true, tenant: true },
  });
  if (!campaign) return;
  const recurrence = readCampaignRecurrence(campaign.runEvery);
  if (recurrence && (intent.kind !== "scheduled" || recurrence.stoppedAt)) return;
  switch (intent.kind) {
    case "scheduled":
      if (campaign.status !== CampaignStatus.SCHEDULED ||
        campaign.scheduledFor?.getTime() !== intent.scheduledFor || intent.scheduledFor > Date.now()) return;
      break;
    case "resume":
      if (campaign.status !== CampaignStatus.PAUSED) return;
      break;
    case "manual":
      if (campaign.status !== CampaignStatus.DRAFT && campaign.status !== CampaignStatus.SCHEDULED) return;
      break;
  }
  const setPreflightStatus = (status: typeof CampaignStatus.FAILED | typeof CampaignStatus.PAUSED) =>
    prisma.campaign.updateMany({ where: dispatchSnapshotScope(campaign), data: { status } });

  const skipMissedOccurrence = async () => {
    if (!recurrence || intent.kind !== "scheduled" || Date.now() - intent.scheduledFor < RECURRING_CAMPAIGN_GRACE_MS) return false;
    await prisma.campaign.updateMany({
      where: dispatchSnapshotScope(campaign),
      data: {
        status: CampaignStatus.FAILED,
        runEvery: encodeCampaignRecurrence({ ...recurrence, skippedAt: new Date().toISOString() }),
      },
    });
    // A missed run of a forever series still schedules the next one (ADR-086).
    await scheduleNextForeverRun(campaign).catch((err) => console.warn(`[campaign:${campaign.id}] next forever run not created`, err instanceof Error ? err.message : err));
    return true;
  };
  if (recurrence) {
    if (await skipMissedOccurrence()) return;
    if (await runningRecurringCampaign(campaign.tenantId, recurrence.seriesId)) return;
  }
  if (!(await campaignWorkspaceAvailable(campaign.tenantId))) {
    await setPreflightStatus(CampaignStatus.FAILED);
    return;
  }

  const escalation = await findBlockingCampaignEscalation(campaign.tenantId);
  if (escalation) {
    await setPreflightStatus(CampaignStatus.FAILED);
    console.warn(
      `[campaign] tenant ${campaign.tenantId} campaign ${campaign.id} blocked by compliance escalation stage=${escalation.stage} (${escalation.reason})`,
    );
    return;
  }

  const reviewCampaign = isReviewCampaign(campaign);
  const deliveryFee = !reviewCampaign && DELIVERY_FEE_CAMPAIGN_TYPES.has(campaign.type)
    ? { templateId: campaign.template.id, source: "CAMPAIGN" as const }
    : undefined;
  const audience = parseAudience(campaign.targetContacts);
  // Limited-time offer: end time + coupon go with every send (ADR-075).
  const offerValues = isOfferTemplate(campaign.template) ? (campaign.templateOffer as OfferValues | null) : null;
  if (!reviewCampaign && campaignTemplateIssue(campaign.template, audience.bodyParams, offerValues)) {
    await setPreflightStatus(CampaignStatus.FAILED);
    return;
  }
  let offerParts: Array<Record<string, unknown>> | undefined;
  try {
    offerParts = reviewCampaign ? undefined : broadcastTemplateComponents(campaign.template, offerValues, audience);
  } catch (error) {
    await setPreflightStatus(CampaignStatus.FAILED);
    console.warn(`[campaign:${campaign.id}] template header or offer not sendable: ${error instanceof Error ? error.message : error}`);
    return;
  }
  let reviewConfig = null;
  if (reviewCampaign) {
    try {
      reviewConfig = await resolveReviewCampaignSender(campaign);
    } catch (error) {
      await setPreflightStatus(CampaignStatus.FAILED);
      console.error(
        `[campaign:${campaign.id}] review sender unavailable`,
        error,
      );
      return;
    }
  }
  const phoneNumberId =
    reviewConfig?.phoneNumberId ?? campaign.tenant.wabaPhoneNumber;
  const accessToken =
    reviewConfig?.accessToken ??
    (campaign.tenant.wabaAccessToken
      ? decryptTokenIfNeeded(campaign.tenant.wabaAccessToken)
      : null);
  if (!phoneNumberId || !accessToken) {
    await setPreflightStatus(CampaignStatus.FAILED);
    return;
  }

  const nativeGif = !reviewCampaign && campaignUsesNativeGif(campaign.template);
  const marketingMessages = nativeGif ? await getNativeGifSender(campaign.tenantId, { phoneNumberId, accessToken }) : null;
  if (nativeGif && !marketingMessages) {
    await setPreflightStatus(CampaignStatus.FAILED);
    console.warn(`[campaign:${campaign.id}] the configured sender cannot send native GIF templates.`);
    return;
  }

  const billing = marketingMessages || reviewConfig
    ? { metaBillingDirect: true }
    : await resolveWhatsAppMessageBilling(campaign.tenantId, { phoneNumberId, accessToken });

  const renderedBody = renderCampaignTemplateBody(campaign.template.bodyText, audience.bodyParams);
  const compliance = await runComplianceCheck({
    tenantId: campaign.tenantId,
    scope: ComplianceScope.CAMPAIGN,
    refId: campaign.id,
    content: renderedBody,
    useAi: true,
  });
  if (!compliance.decision.allowed) {
    await setPreflightStatus(compliance.decision.requiresOverride ? CampaignStatus.PAUSED : CampaignStatus.FAILED);
    console.warn(
      `[campaign:${campaign.id}] ${complianceStopMessage(compliance)}`,
    );
    return;
  }

  // Who the audience names but won't get this run (ADR-086).
  const audienceSkips: AudienceSkip[] = [];
  const resolvedContacts = await resolveAudience(campaign.tenantId, audience, audienceSkips);
  await recordSkips(campaign, audienceSkips);
  const acceptedContactIds = await findProviderAcceptedRecipientIds(
    campaign.id,
  );
  const contacts = resolvedContacts.filter(
    (contact) => !acceptedContactIds.has(contact.id),
  );

  // Atomically claim the campaign. Queue job-id de-duplication is the first
  // guard; this compare-and-swap is the database guard when multiple worker
  // replicas receive the same job or a user double-clicks Send.
  const totalContacts =
    campaign.status === CampaignStatus.PAUSED && campaign.startedAt
      ? campaign.totalContacts
      : contacts.length;
  if (await skipMissedOccurrence()) return;
  const claimed = recurrence
    ? await prisma.$transaction(async (tx) => {
        if (await runningRecurringCampaign(campaign.tenantId, recurrence.seriesId, tx)) return false;
        return claimCampaignDispatch(campaign, totalContacts, tx);
      }, { isolationLevel: "Serializable" })
    : await claimCampaignDispatch(campaign, totalContacts);
  if (!claimed) return;
  if (recurrence?.forever) {
    // Forever series (ADR-086): this run creates the next one.
    const next = await scheduleNextForeverRun(campaign).catch((err) => {
      console.warn(`[campaign:${campaign.id}] next forever run not created`, err instanceof Error ? err.message : err);
      return "error";
    });
    if (next === "limit") console.warn(`[campaign:${campaign.id}] forever series ended: campaign limit reached`);
  }

  let sent = 0;
  let failed = 0;
  let paused = false;
  let offerEnded = false;
  // Per-recipient values (contact fields / CSV columns), loaded only when used.
  const personal = needsPersonalization(audience);
  const details = personal ? await loadRecipientDetails(campaign.tenantId, contacts.map((c) => c.id)) : null;
  for (const contact of contacts) {
    const params = personal ? personalizeParams(audience, details!.get(contact.id) ?? contact) : audience.bodyParams;
    const body = personal ? renderCampaignTemplateBody(campaign.template.bodyText, params) : renderedBody;
    let acceptedMessageId: string | undefined;
    if (offerValues && offerExpired(offerValues)) {
      // The offer ended mid-run: the rest would see an expired countdown.
      offerEnded = true;
      console.warn(`[campaign:${campaign.id}] offer ended; stopping`);
      break;
    }
    try {
      // Throttle gate: respects per-second/provider smoothing. If the per-second
      // window is full, wait briefly and re-check (campaigns are background work
      // and can absorb the smoothing delay).
      const throttleOpts = { phoneNumberId };
      let gate = await canSendNow(campaign.tenantId, throttleOpts);
      if (!gate.allowed && gate.retryAfterMs) {
        await new Promise((r) => setTimeout(r, gate.retryAfterMs));
        gate = await canSendNow(campaign.tenantId, throttleOpts);
      }
      if (!gate.allowed) {
        // Provider smoothing or an explicitly enabled safety cap is exhausted:
        // stop the campaign so the rest doesn't fail.
        paused = true;
        console.warn(`[campaign:${campaign.id}] halted: ${gate.reason}`);
        break;
      }

      // Wallet pre-check. If the tenant can't afford this send, halt the
      // campaign (don't fail individual messages) so the remaining contacts
      // can be picked up after a top-up.
      try {
        if (!reviewConfig) await assertCanAffordMessage(campaign.tenantId, billing);
      } catch (err) {
        if (err instanceof ApiError && err.statusCode === 402) {
          paused = true;
          console.warn(`[campaign:${campaign.id}] halted: ${err.message}`);
          break;
        }
        throw err;
      }

      // Check the exact tenant contact again at the send boundary.
      if (!(await findEligibleCampaignRecipient(campaign.tenantId, contact, audience))) {
        await recordSkips(campaign, [{ contactId: contact.id, phone: contact.phoneNumber, name: null, reason: "opted_out_before_send" }]);
        continue;
      }
      if (!reviewConfig && await overMarketingLimit(campaign, contact.id)) {
        await recordSkips(campaign, [{ contactId: contact.id, phone: contact.phoneNumber, name: null, reason: "marketing_limit" }]);
        continue;
      }
      if (personal && !(await allowPersonalizedSend(campaign, contact, body, renderedBody))) continue;
      // Request/preflight access can be revoked while per-recipient checks wait.
      if (!(await campaignWorkspaceAvailable(campaign.tenantId))) {
        paused = true;
        break;
      }
      const metaMessageId = await sendWhatsAppTemplate({
        ...billing,
        tenantId: campaign.tenantId,
        phoneNumberId,
        accessToken,
        to: contact.phoneNumber.replace(/^\+/, ""),
        templateName: campaign.template.name,
        languageCode: campaign.template.language ?? "en_US",
        bodyParams: params,
        extraComponents: offerParts,
        ...(marketingMessages && { marketingMessages }),
        deliveryFee,
      });
      acceptedMessageId = metaMessageId;
      await recordSend(campaign.tenantId, throttleOpts);
      if (!reviewConfig) await debitMessage(campaign.tenantId, metaMessageId, {
        ...billing,
        reason: `Campaign ${campaign.id}`,
      });
      await recordCampaignMessage(campaign, contact.id, {
        content: body,
        status: MessageStatus.SENT,
        metaMessageId,
      });
      sent += 1;
    } catch (err) {
      failed += 1;
      // Record a FAILED message so the auto-retry knows exactly who to re-send
      // to. Best-effort: a recording hiccup must not abort the whole batch.
      const reason =
        err instanceof Error ? err.message.slice(0, 500) : "send failed";
      await recordCampaignMessage(campaign, contact.id, {
        content: body,
        status: MessageStatus.FAILED,
        metaMessageId: acceptedMessageId,
        failureReason: reason,
      }).catch((e) => console.error("[campaign] failed to record failure", e));
      console.error("[campaign] send failed for contact", contact.id, err);
    }
  }

  const finalStatus =
    paused
      ? CampaignStatus.PAUSED
      : (sent === 0 && failed > 0) || (offerEnded && sent === 0 && acceptedContactIds.size === 0)
        ? CampaignStatus.FAILED
        : CampaignStatus.COMPLETED;

  // Schedule one automatic retry pass when some sends failed and we haven't
  // already retried. The retry scan re-dispatches only the failed recipients.
  const delayHours = retryHours(audience);
  const shouldRetry = !paused && !recurrence && !offerEnded && delayHours > 0 && failed > 0 && campaign.retryCount < MAX_AUTO_RETRIES;
  const nextRetryAt = shouldRetry
    ? new Date(Date.now() + delayHours * 60 * 60 * 1000)
    : null;

  await prisma.campaign.update({
    where: { id: campaign.id },
    data: {
      status: finalStatus,
      completedAt: finalStatus === CampaignStatus.COMPLETED ? new Date() : null,
      sentCount: acceptedContactIds.size + sent,
      failedCount: failed,
      nextRetryAt,
    },
  });
  if (finalStatus === CampaignStatus.COMPLETED) {
    void emitWebhookEvent(campaign.tenantId, "CAMPAIGN_COMPLETED", { campaignId: campaign.id, name: campaign.name, sentCount: acceptedContactIds.size + sent, failedCount: failed });
  }
  // A delivery report can arrive before the broadcast finishes.
  if (!nextRetryAt) await scheduleLimitRetry(campaign.id);
}

/**
 * Automatic retry pass: re-send the broadcast to the recipients whose first
 * send failed or was withheld by Meta. retryCount caps the passes. Records a SENT
 * message on recovery so the contact drops out of the failed set, and always
 * clears nextRetryAt so it can't loop. Halts cleanly on throttle/wallet limits.
 */
export async function retryCampaign(campaignId: string): Promise<void> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: { template: true, tenant: true },
  });
  if (!campaign || !campaign.nextRetryAt) return;

  // Clear the retry marker up-front for the guard cases so a bad campaign
  // can't be re-scanned forever.
  const clear = () =>
    prisma.campaign.updateMany({
      where: { id: campaign.id, tenantId: campaign.tenantId, retryCount: campaign.retryCount, nextRetryAt: campaign.nextRetryAt },
      data: { nextRetryAt: null },
    });
  if (readCampaignRecurrence(campaign.runEvery) || campaign.retryCount >= MAX_LIMIT_RETRIES) return void (await clear());
  const audience = parseAudience(campaign.targetContacts);
  if (retryHours(audience) === 0 || campaign.status === CampaignStatus.PAUSED) return void (await clear());
  if (!(await campaignWorkspaceAvailable(campaign.tenantId))) return void (await clear());
  const escalation = await findBlockingCampaignEscalation(campaign.tenantId);
  if (escalation) {
    await clear();
    console.warn(`[campaign] tenant ${campaign.tenantId} campaign ${campaign.id} retry blocked by compliance escalation stage=${escalation.stage} (${escalation.reason})`);
    return;
  }
  const reviewCampaign = isReviewCampaign(campaign);
  const deliveryFee = !reviewCampaign && DELIVERY_FEE_CAMPAIGN_TYPES.has(campaign.type)
    ? { templateId: campaign.template.id, source: "CAMPAIGN" as const }
    : undefined;
  const offerValues = isOfferTemplate(campaign.template) ? (campaign.templateOffer as OfferValues | null) : null;
  if (!reviewCampaign && campaignTemplateIssue(campaign.template, audience.bodyParams, offerValues)) {
    return void (await clear());
  }
  let offerParts: Array<Record<string, unknown>> | undefined;
  try {
    offerParts = reviewCampaign ? undefined : broadcastTemplateComponents(campaign.template, offerValues, audience);
  } catch {
    return void (await clear());
  }
  let reviewConfig = null;
  if (reviewCampaign) {
    try {
      reviewConfig = await resolveReviewCampaignSender(campaign);
    } catch (error) {
      console.error(
        `[campaign:${campaign.id}] review retry sender unavailable`,
        error,
      );
      return void (await clear());
    }
  }
  const phoneNumberId =
    reviewConfig?.phoneNumberId ?? campaign.tenant.wabaPhoneNumber;
  const accessToken =
    reviewConfig?.accessToken ??
    (campaign.tenant.wabaAccessToken
      ? decryptTokenIfNeeded(campaign.tenant.wabaAccessToken)
      : null);
  if (!phoneNumberId || !accessToken) return void (await clear());
  const nativeGif = !reviewCampaign && campaignUsesNativeGif(campaign.template);
  const marketingMessages = nativeGif ? await getNativeGifSender(campaign.tenantId, { phoneNumberId, accessToken }) : null;
  if (nativeGif && !marketingMessages) return void (await clear());
  const billing = marketingMessages || reviewConfig
    ? { metaBillingDirect: true }
    : await resolveWhatsAppMessageBilling(campaign.tenantId, { phoneNumberId, accessToken });

  // Claim the one allowed retry before reading recipients. Losing a retry on
  // a process crash is safer than sending duplicate review requests; an
  // operator can inspect the preserved FAILED rows and launch a new batch.
  if (
    !(await claimCampaignRetry(
      campaign.id,
      campaign.retryCount,
      campaign.nextRetryAt,
    ))
  )
    return;

  const recipients = await findFailedRecipients(campaign.tenantId, campaign.id, { local: campaign.retryCount < MAX_AUTO_RETRIES });
  const throttleOpts = { phoneNumberId };
  const renderedBody = renderCampaignTemplateBody(campaign.template.bodyText, audience.bodyParams);
  let recovered = 0;
  let newlySent = 0; // withheld messages were already counted as sent

  const personal = needsPersonalization(audience);
  const details = personal ? await loadRecipientDetails(campaign.tenantId, recipients.map((c) => c.id)) : null;
  for (const contact of recipients) {
    const params = personal ? personalizeParams(audience, details!.get(contact.id) ?? contact) : audience.bodyParams;
    const body = personal ? renderCampaignTemplateBody(campaign.template.bodyText, params) : renderedBody;
    let acceptedMessageId: string | undefined;
    if (offerValues && offerExpired(offerValues)) break; // offer ended
    let gate = await canSendNow(campaign.tenantId, throttleOpts);
    if (!gate.allowed && gate.retryAfterMs) {
      await new Promise((r) => setTimeout(r, gate.retryAfterMs));
      gate = await canSendNow(campaign.tenantId, throttleOpts);
    }
    if (!gate.allowed) break; // throttle exhausted — stop this pass
    try {
      if (!reviewConfig) await assertCanAffordMessage(campaign.tenantId, billing);
    } catch (err) {
      if (err instanceof ApiError && err.statusCode === 402) break; // unfunded — stop
      throw err;
    }
    try {
      if (!(await findEligibleCampaignRecipient(campaign.tenantId, contact, audience))) {
        await recordSkips(campaign, [{ contactId: contact.id, phone: contact.phoneNumber, name: null, reason: "opted_out_before_send" }]);
        continue;
      }
      if (!reviewConfig && await overMarketingLimit(campaign, contact.id)) {
        await recordSkips(campaign, [{ contactId: contact.id, phone: contact.phoneNumber, name: null, reason: "marketing_limit" }]);
        continue;
      }
      if (personal && !(await allowPersonalizedSend(campaign, contact, body, renderedBody))) continue;
      if (!(await campaignWorkspaceAvailable(campaign.tenantId))) break;
      const metaMessageId = await sendWhatsAppTemplate({
        ...billing,
        tenantId: campaign.tenantId,
        phoneNumberId,
        accessToken,
        to: contact.phoneNumber.replace(/^\+/, ""),
        templateName: campaign.template.name,
        languageCode: campaign.template.language ?? "en_US",
        bodyParams: params,
        extraComponents: offerParts,
        ...(marketingMessages && { marketingMessages }),
        deliveryFee,
      });
      acceptedMessageId = metaMessageId;
      await recordSend(campaign.tenantId, throttleOpts);
      if (!reviewConfig) await debitMessage(campaign.tenantId, metaMessageId, {
        ...billing,
        reason: `Campaign ${campaign.id} retry`,
      });
      await recordCampaignMessage(campaign, contact.id, {
        content: body,
        status: MessageStatus.SENT,
        metaMessageId,
      });
      recovered += 1;
      if (!contact.withheld) newlySent += 1;
    } catch (err) {
      const reason =
        err instanceof Error ? err.message.slice(0, 500) : "retry failed";
      await recordCampaignMessage(campaign, contact.id, {
        content: body,
        status: MessageStatus.FAILED,
        metaMessageId: acceptedMessageId,
        failureReason: reason,
      }).catch(() => undefined);
    }
  }

  await prisma.campaign.update({
    where: { id: campaign.id },
    data: {
      sentCount: { increment: newlySent },
      failedCount: recovered > 0 ? { decrement: recovered } : undefined,
    },
  });
  await scheduleLimitRetry(campaign.id);
}

// ----------------------------------------------------------------------------
// Producer API — both the API route ("send now") and the scan scheduler
// enqueue distinct intent. BullMQ deduplicates jobs for the same intent,
// and the database claim arbitrates when a manual send and a schedule race.
// ----------------------------------------------------------------------------

export async function enqueueCampaign(campaignId: string): Promise<void> {
  const q = getCampaignQueue();
  await q.add(
    "dispatch",
    { campaignId },
    {
      // Idempotency: same campaign enqueued twice collapses into one job.
      jobId: makeBullJobId("dispatch", campaignId),
    },
  );
}

/** A completed BullMQ dispatch job keeps its deterministic id, so a manual
 * resume needs a fresh queue id. The database PAUSED -> RUNNING claim remains
 * the authoritative double-click / multi-worker guard. */
export async function enqueueCampaignResume(campaignId: string): Promise<void> {
  const q = getCampaignQueue();
  await q.add(
    "dispatch",
    { campaignId, kind: "resume" },
    { jobId: makeBullJobId("resume", campaignId, Date.now()) },
  );
}

export async function scanScheduledCampaigns(): Promise<number> {
  const now = new Date();
  const scan = (filter: Prisma.CampaignWhereInput) => prisma.campaign.findMany({
    where: { status: CampaignStatus.SCHEDULED, scheduledFor: { lte: now }, ...filter },
    select: { id: true, scheduledFor: true, runEvery: true },
    orderBy: [{ scheduledFor: "asc" }, { id: "asc" }],
    take: 100,
  });
  // A retained failed one-time BullMQ job can occupy its own scan batch.
  // Give recoverable series their own batch so they can still get queued.
  const recurring = { runEvery: { startsWith: CAMPAIGN_RECURRENCE_PREFIX } };
  const batches = await Promise.all([
    scan(recurring),
    scan({ OR: [{ runEvery: null }, { NOT: recurring }] }),
  ]);
  const due = batches.flat();
  const queue = getCampaignQueue();
  for (const c of due) {
    if (!c.scheduledFor) continue;
    const scheduledFor = c.scheduledFor.getTime();
    const occurrence = readCampaignRecurrence(c.runEvery);
    await queue.add("dispatch", { campaignId: c.id, kind: "scheduled", scheduledFor }, {
      jobId: makeBullJobId("scheduled", c.id, scheduledFor),
      // A scan can recover pre-claim failures or waiting occurrences. After a
      // claim, the database state prevents a stalled job from sending again.
      ...(occurrence && { attempts: 1, removeOnComplete: true, removeOnFail: true }),
    });
  }
  return due.length;
}

/** Enqueue a retry pass for a campaign (deduped like dispatch). */
export async function enqueueCampaignRetry(campaignId: string): Promise<void> {
  const q = getCampaignQueue();
  await q.add(
    "dispatch",
    { campaignId, kind: "retry" },
    { jobId: makeBullJobId("retry", campaignId) },
  );
}

/** Find campaigns whose auto-retry is due and enqueue a retry pass for each. */
async function scanDueRetries(): Promise<number> {
  const due = await prisma.campaign.findMany({
    where: { nextRetryAt: { lte: new Date() } },
    select: { id: true },
    take: 100,
  });
  for (const c of due) {
    await enqueueCampaignRetry(c.id);
  }
  return due.length;
}

// ----------------------------------------------------------------------------
// Worker lifecycle — replaces the old setInterval polling loop. The worker
// processes two job kinds on the same queue:
//
//   1. "scan"     — repeated by BullMQ every SCAN_INTERVAL_MS; queries
//                   SCHEDULED campaigns whose scheduledFor <= now and
//                   enqueues a "dispatch" job for each.
//   2. "dispatch" — runs dispatchCampaign(campaignId). One concurrent
//                   per worker instance; horizontal scale comes from running
//                   APP_MODE=worker on multiple boxes.
//
// On Redis outage we log + degrade to no-op rather than crashing the API.
// ----------------------------------------------------------------------------

const SCAN_INTERVAL_MS = 30_000;
const SCAN_JOB_NAME = "scan";

let campaignWorker: Worker<CampaignJobData> | null = null;

export async function startCampaignWorker(): Promise<void> {
  if (campaignWorker) return;
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.warn(
      "[campaign-worker] database unavailable; worker not started. Start Postgres and restart the API to enable scheduled campaigns.",
    );
    return;
  }

  const q = getCampaignQueue();

  // Reset any pre-existing scan schedule so we don't accumulate duplicates
  // on a redeploy with a different interval. Failures are non-fatal — the
  // first scheduler.add below will overwrite.
  try {
    await q.removeJobScheduler(SCAN_JOB_NAME).catch(() => undefined);
    await q.upsertJobScheduler(
      SCAN_JOB_NAME,
      { every: SCAN_INTERVAL_MS },
      { name: SCAN_JOB_NAME, data: { kind: "scan-scheduled" } },
    );
  } catch (err) {
    console.warn(
      "[campaign-worker] could not register scan scheduler (Redis unavailable?)",
      (err as Error).message,
    );
    return;
  }

  campaignWorker = new Worker<CampaignJobData>(
    QueueNames.CAMPAIGN_DISPATCH,
    async (job) => {
      if (job.name === SCAN_JOB_NAME) {
        const enqueued = await scanScheduledCampaigns();
        const retries = await scanDueRetries();
        return { enqueued, retries };
      }
      const data = job.data;
      if (!("campaignId" in data)) return;
      if (data.kind === "retry") {
        await retryCampaign(data.campaignId);
        return { retried: data.campaignId };
      }
      const intent = data.kind === "scheduled" ? data : {
        // Old resume jobs remain executable after deploy. Unmarked dispatch
        // jobs were also emitted by the old scanner, so they cannot resume.
        kind: data.kind === "resume" || job.id?.startsWith("resume-") ? "resume" as const : "manual" as const,
      };
      await dispatchCampaign(data.campaignId, intent);
      return { dispatched: data.campaignId };
    },
    {
      connection: getQueueConnection(),
      // One dispatch at a time per worker; horizontal concurrency comes from
      // running multiple worker processes. Bumping this risks tripping the
      // per-tenant throttle inside dispatchCampaign.
      concurrency: 1,
    },
  );

  campaignWorker.on("failed", (job, err) => {
    console.error(
      `[campaign-worker] job ${job?.id} (${job?.name}) failed:`,
      err?.message,
    );
  });
  campaignWorker.on("error", (err) => {
    // Redis disconnects bubble here; BullMQ will reconnect.
    console.error("[campaign-worker] worker error:", err.message);
  });

  trackWorker(campaignWorker);
}

export function stopCampaignWorker(): void {
  if (campaignWorker) {
    void campaignWorker.close();
    campaignWorker = null;
  }
}
