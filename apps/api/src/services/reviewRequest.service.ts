import {
  CampaignStatus,
  CampaignType,
  MessageDirection,
  MessageStatus,
  Prisma,
  TemplateStatus,
  prisma,
} from "@nexaflow/db";
import { ApiError, ErrorCodes } from "@nexaflow/shared";
import { decryptTokenIfNeeded } from "../lib/tokenCrypto";
import { parseVerifiedMetaBusinessId } from "../lib/metaDirectBilling";
import { META_GRAPH_BASE } from "../lib/metaGraph";
import { normalizeRecipientNumbers } from "./broadcastRecipients.service";
import { getPlatformReviewRequestConfig } from "./platformSettings.service";
import { isChannelAvailable } from "./channelAvailability.service";

export const REVIEW_REQUEST_DESCRIPTION_PREFIX = "[review-request]";

/**
 * Ask-for-Reviews templates follow one platform-wide contract:
 * {{1}} = business name and {{2}} = that tenant's HTTPS review destination.
 * Extra variables are allowed for an operator-approved template.
 */
export function getReviewTemplateVariableCount(bodyText: string): number {
  let max = 0;
  for (const match of bodyText.matchAll(/\{\{(\d+)\}\}/g)) {
    max = Math.max(max, Number(match[1]));
  }
  return max;
}

export function isHttpsReviewDestination(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.includes(".");
  } catch {
    return false;
  }
}

/**
 * Enforce the platform template contract even when a caller invokes the API
 * directly instead of using the web form. The caller may supply variables
 * three onward, but can never replace the workspace business name or its
 * validated review destination URL in slots one and two.
 */
export function buildReviewTemplateParams(
  requiredParams: number,
  businessName: string,
  reviewUrl: string,
  suppliedParams?: string[],
): string[] {
  const params = [businessName, reviewUrl, ...(suppliedParams ?? []).slice(2, requiredParams)];
  if (params.length !== requiredParams || params.some((value) => value.trim().length === 0)) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      `This approved template requires exactly ${requiredParams} body variable${requiredParams === 1 ? "" : "s"}.`,
    );
  }
  return params;
}

export interface ReviewRequestAudience {
  numbers: string[];
  bodyParams: string[];
  reviewUrl: string;
  businessName: string;
  labels?: string[];
}

export function parseReviewRequestAudience(raw: string): ReviewRequestAudience | null {
  try {
    const value = JSON.parse(raw) as Partial<ReviewRequestAudience>;
    const numbers = normalizeRecipientNumbers(value.numbers)
      .map((number) => number.startsWith("+") ? number : `+${number}`);
    if (!value.reviewUrl || !value.businessName || numbers.length === 0) return null;
    return {
      numbers,
      bodyParams: Array.isArray(value.bodyParams)
        ? value.bodyParams.map(String).slice(0, 10)
        : [String(value.businessName), String(value.reviewUrl)],
      reviewUrl: String(value.reviewUrl),
      businessName: String(value.businessName),
      labels: Array.isArray(value.labels) ? value.labels.map(String).slice(0, 20) : [],
    };
  } catch {
    return null;
  }
}

export function isReviewCampaign(campaign: { type: CampaignType; description: string | null }): boolean {
  return (
    campaign.type === CampaignType.REVIEW_REQUEST ||
    campaign.description?.startsWith(REVIEW_REQUEST_DESCRIPTION_PREFIX) === true
  );
}

export function rollupReviewStatuses(statuses: Partial<Record<MessageStatus, number>>) {
  const read = statuses[MessageStatus.READ] ?? 0;
  const deliveredOnly = statuses[MessageStatus.DELIVERED] ?? 0;
  return {
    sent: (statuses[MessageStatus.SENT] ?? 0) + deliveredOnly + read,
    delivered: deliveredOnly + read,
    read,
    failed: statuses[MessageStatus.FAILED] ?? 0,
  };
}

export async function resolveReviewSendConfig(tenantId: string) {
  if (!await isChannelAvailable("WHATSAPP", tenantId)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "WhatsApp is unavailable in this workspace.");
  }
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      name: true,
      wabaId: true,
      metaBusinessId: true,
      wabaPhoneNumber: true,
      wabaDisplayPhoneNumber: true,
      wabaAccessToken: true,
      wabaTokenExpiresAt: true,
    },
  });
  if (!tenant) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Account not found.");

  const accessToken = tenant.wabaAccessToken
    ? decryptTokenIfNeeded(tenant.wabaAccessToken)
    : null;
  if (!tenant.wabaId || !parseVerifiedMetaBusinessId(tenant.metaBusinessId) || !tenant.wabaPhoneNumber || !accessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Connect your own WhatsApp Business account in WhatsApp settings. Meta bills that account directly.",
    );
  }
  if (tenant.wabaTokenExpiresAt && tenant.wabaTokenExpiresAt.getTime() <= Date.now()) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Reconnect your WhatsApp Business account to refresh its expired Meta access.");
  }
  return {
    wabaId: tenant.wabaId,
    phoneNumberId: tenant.wabaPhoneNumber,
    displayPhoneNumber: tenant.wabaDisplayPhoneNumber,
    accessToken,
    billing: "META_DIRECT" as const,
  };
}

type ReviewSender = Awaited<ReturnType<typeof resolveReviewSendConfig>>;

export function reviewSenderBinding(sender: Pick<ReviewSender, "wabaId" | "phoneNumberId">) {
  return { wabaId: sender.wabaId, phoneNumberId: sender.phoneNumberId };
}

export function readReviewSenderBinding(description: string | null): { wabaId: string; phoneNumberId: string } | null {
  if (!description?.startsWith(REVIEW_REQUEST_DESCRIPTION_PREFIX)) return null;
  try {
    const bound = JSON.parse(description.slice(REVIEW_REQUEST_DESCRIPTION_PREFIX.length))?.reviewSender;
    if (typeof bound?.wabaId === "string" && typeof bound.phoneNumberId === "string") {
      return reviewSenderBinding(bound);
    }
  } catch {
    // Older requests did not store a customer-owned sender.
  }
  return null;
}

export function assertReviewSenderBinding(description: string | null, sender: ReviewSender): void {
  const bound = readReviewSenderBinding(description);
  if (bound?.wabaId !== sender.wabaId || bound?.phoneNumberId !== sender.phoneNumberId) {
    throw new ApiError(ErrorCodes.CONFLICT, 409, "Create a new review request for the currently connected WhatsApp number.");
  }
}

export async function verifyReviewTemplateOnMeta(
  sender: ReviewSender,
  template: { metaTemplateId: string | null; name: string; language: string },
): Promise<void> {
  const query = new URLSearchParams({ name: template.name, fields: "id,name,language,status", limit: "100" });
  const response = await fetch(`${META_GRAPH_BASE}/${encodeURIComponent(sender.wabaId)}/message_templates?${query}`, {
    headers: { Authorization: `Bearer ${sender.accessToken}` },
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  const result = await response.json().catch(() => null) as { data?: Record<string, unknown>[] } | null;
  if (!response.ok || !template.metaTemplateId ||
    !Array.isArray(result?.data) || !result.data.some(item =>
      item?.id === template.metaTemplateId && item.name === template.name &&
      item.language === template.language && item.status === "APPROVED")) {
    throw new ApiError(ErrorCodes.BAD_REQUEST, 400, "Sync Templates and select a review template approved on the connected Meta account.");
  }
}

export async function testPlatformReviewConnection() {
  const config = await getPlatformReviewRequestConfig();
  if (!config.enabled || !config.phoneNumberId || !config.accessToken) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Enable Ask for Reviews and save the platform phone number ID and permanent access token first.",
    );
  }
  const graphBase = process.env.META_GRAPH_BASE_URL ?? "https://graph.facebook.com/v20.0";
  const fields = "id,display_phone_number,verified_name,quality_rating,code_verification_status";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  let response: Response;
  try {
    response = await fetch(
      `${graphBase}/${encodeURIComponent(config.phoneNumberId)}?fields=${encodeURIComponent(fields)}`,
      {
        headers: { Authorization: `Bearer ${config.accessToken}` },
        signal: controller.signal,
      },
    );
  } finally {
    clearTimeout(timer);
  }
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    const error = payload.error as { message?: string } | undefined;
    throw new ApiError(
      ErrorCodes.INTERNAL_SERVER_ERROR,
      502,
      error?.message || "Meta could not verify the platform WhatsApp sender.",
    );
  }
  return {
    connected: true,
    phoneNumberId: String(payload.id ?? config.phoneNumberId),
    displayPhoneNumber: typeof payload.display_phone_number === "string" ? payload.display_phone_number : null,
    verifiedName: typeof payload.verified_name === "string" ? payload.verified_name : null,
    qualityRating: typeof payload.quality_rating === "string" ? payload.quality_rating : null,
    codeVerificationStatus:
      typeof payload.code_verification_status === "string"
        ? payload.code_verification_status
        : null,
    enabledTemplates: config.templateIds.length,
  };
}

export async function listAvailableReviewTemplates(tenantId: string, sender?: ReviewSender) {
  if (!sender) await resolveReviewSendConfig(tenantId);
  const templates = await prisma.whatsAppTemplate.findMany({
    where: {
      tenantId,
      status: TemplateStatus.APPROVED,
      metaTemplateId: { not: null },
      bodyText: { contains: "{{2}}" },
      category: { not: "AUTHENTICATION" },
      AND: [
        { OR: [{ headerType: null }, { headerType: "NONE" }] },
        { OR: [{ templateType: null }, { templateType: "CUSTOM" }] },
      ],
    },
    select: {
      id: true,
      metaTemplateId: true,
      name: true,
      language: true,
      category: true,
      bodyText: true,
      footerText: true,
      buttons: true,
      samples: true,
    },
    orderBy: { name: "asc" },
    take: 100,
  });
  return templates.filter(template => {
    const variables = [...new Set(Array.from(template.bodyText.matchAll(/\{\{(\d+)\}\}/g), match => Number(match[1])))].sort((a, b) => a - b);
    const buttons = Array.isArray(template.buttons) ? template.buttons : [];
    return variables.length >= 2 && variables.length <= 10 &&
      variables.every((number, index) => number === index + 1) &&
      buttons.every(button => {
        if (!button || typeof button !== "object" || Array.isArray(button)) return false;
        return button.type !== "COPY_CODE" && !(typeof button.url === "string" && button.url.includes("{{"));
      });
  });
}

export async function assertReviewTemplateAllowed(tenantId: string, templateId: string, sender?: ReviewSender) {
  const templates = await listAvailableReviewTemplates(tenantId, sender);
  const template = templates.find((item) => item.id === templateId);
  if (!template) {
    throw new ApiError(
      ErrorCodes.BAD_REQUEST,
      400,
      "Choose an active Meta-approved Ask for Reviews template.",
    );
  }
  return template;
}

export async function resolveReviewCampaignSender(campaign: {
  tenantId: string; description: string | null; templateId: string;
}) {
  const sender = await resolveReviewSendConfig(campaign.tenantId);
  assertReviewSenderBinding(campaign.description, sender);
  const template = await assertReviewTemplateAllowed(campaign.tenantId, campaign.templateId, sender);
  await verifyReviewTemplateOnMeta(sender, template);
  return sender;
}

export async function getReviewRequestSummary(tenantId?: string | null) {
  const campaignWhere = {
    ...(tenantId ? { tenantId } : {}),
    type: CampaignType.REVIEW_REQUEST,
  } as const;
  const [campaigns, campaignTotals, scheduled, grouped] = await Promise.all([
    prisma.campaign.findMany({
      where: campaignWhere,
      include: { template: { select: { id: true, name: true, language: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.campaign.aggregate({
      where: campaignWhere,
      _count: { _all: true },
      _sum: { totalContacts: true },
    }),
    prisma.campaign.count({
      where: { ...campaignWhere, status: CampaignStatus.SCHEDULED },
    }),
    getReviewStatusCountsByTenant(tenantId ? [tenantId] : undefined),
  ]);
  const campaignStatusCounts = await getReviewStatusCountsByCampaign(
    campaigns.map((campaign) => campaign.id),
  );
  const statuses: Partial<Record<MessageStatus, number>> = {};
  for (const row of grouped) {
    statuses[row.status] = (statuses[row.status] ?? 0) + row.count;
  }
  const rollup = rollupReviewStatuses(statuses);
  return {
    campaigns: campaigns.map((campaign) => {
      const currentStatuses = Object.fromEntries(
        campaignStatusCounts
          .filter((row) => row.campaignId === campaign.id)
          .map((row) => [row.status, row.count]),
      );
      return { ...campaign, ...rollupReviewStatuses(currentStatuses) };
    }),
    totals: {
      batches: campaignTotals._count._all,
      recipients: campaignTotals._sum.totalContacts ?? 0,
      ...rollup,
      scheduled,
    },
  };
}

export interface ReviewTenantStatusCount {
  tenantId: string;
  status: MessageStatus;
  count: number;
}

export interface ReviewCampaignStatusCount {
  campaignId: string;
  status: MessageStatus;
  count: number;
}

/** One grouped query for admin/partner usage tables; avoids one query per tenant. */
export async function getReviewStatusCountsByTenant(
  tenantIds?: string[],
): Promise<ReviewTenantStatusCount[]> {
  if (tenantIds && tenantIds.length === 0) return [];
  return prisma.$queryRaw<ReviewTenantStatusCount[]>(Prisma.sql`
    SELECT latest."tenantId", latest."status", COUNT(*)::int AS "count"
    FROM (
      SELECT DISTINCT ON (m."campaignId", conversation."contactId")
        campaign."tenantId", m."status", m."campaignId", conversation."contactId"
      FROM "Message" m
      INNER JOIN "Campaign" campaign ON campaign."id" = m."campaignId"
      INNER JOIN "Conversation" conversation ON conversation."id" = m."conversationId"
      WHERE campaign."type" = 'REVIEW_REQUEST'
        AND m."direction" = 'OUTBOUND'
        ${tenantIds ? Prisma.sql`AND campaign."tenantId" IN (${Prisma.join(tenantIds)})` : Prisma.empty}
      ORDER BY m."campaignId", conversation."contactId", m."createdAt" DESC, m."id" DESC
    ) latest
    GROUP BY latest."tenantId", latest."status"
  `);
}

/** Current recipient state per campaign. A retry creates another Message row;
 * only the latest attempt for each contact is counted in the live report. */
export async function getReviewStatusCountsByCampaign(
  campaignIds: string[],
): Promise<ReviewCampaignStatusCount[]> {
  if (campaignIds.length === 0) return [];
  return prisma.$queryRaw<ReviewCampaignStatusCount[]>(Prisma.sql`
    SELECT latest."campaignId", latest."status", COUNT(*)::int AS "count"
    FROM (
      SELECT DISTINCT ON (m."campaignId", conversation."contactId")
        m."campaignId", m."status", conversation."contactId"
      FROM "Message" m
      INNER JOIN "Conversation" conversation ON conversation."id" = m."conversationId"
      WHERE m."campaignId" IN (${Prisma.join(campaignIds)})
        AND m."direction" = 'OUTBOUND'
      ORDER BY m."campaignId", conversation."contactId", m."createdAt" DESC, m."id" DESC
    ) latest
    GROUP BY latest."campaignId", latest."status"
  `);
}

export async function getReviewRequestDetail(
  tenantId: string,
  campaignId: string,
  page = 1,
  pageSize = 100,
) {
  const campaign = await prisma.campaign.findFirst({
    where: { id: campaignId, tenantId, type: CampaignType.REVIEW_REQUEST },
    include: {
      template: { select: { id: true, name: true, language: true, bodyText: true } },
      _count: {
        select: { messages: { where: { direction: MessageDirection.OUTBOUND } } },
      },
      messages: {
        where: { direction: MessageDirection.OUTBOUND },
        include: {
          conversation: { select: { contact: { select: { phoneNumber: true, name: true } } } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      },
    },
  });
  if (!campaign) throw new ApiError(ErrorCodes.NOT_FOUND, 404, "Review request not found.");
  return {
    ...campaign,
    pagination: {
      page,
      pageSize,
      total: campaign._count.messages,
      totalPages: Math.max(1, Math.ceil(campaign._count.messages / pageSize)),
    },
  };
}
