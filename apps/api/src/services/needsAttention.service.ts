import { prisma, type Prisma } from "@nexaflow/db";
import { ApiError, ErrorCodes, Permissions, RolePermissions, UserRole, type Permission } from "@nexaflow/shared";
import { customRoleRules, type RequestWithAuth } from "../middleware/auth";
import { conversationScopeConditions, isChatRestricted } from "./conversationAccess";
import { getConversationHistoryChannelAvailability } from "./channelAvailability.service";
import { getUserFeatures } from "./features.service";

import { checkNumberHealth } from "./wabaNumber.service";
import { recheckTenantMetaBilling } from "./metaSignup.service";

const DAY = 86_400_000;
const LIMIT = 5;
export interface AttentionItem { label: string; detail: string; href: string }
export interface AttentionSection {
  status: "ready" | "unavailable" | "error";
  count?: number;
  relatedCount?: number;
  note: string;
  href?: string;
  items: AttentionItem[];
}
type AttentionActor = Awaited<ReturnType<typeof currentAttentionActor>>;
const unavailable = (note: string): AttentionSection => ({ status: "unavailable", note, items: [] });
const can = (actor: AttentionActor, permission: Permission) => RolePermissions[actor.userRole].includes(permission)
  && (!actor.customRole || actor.customRole.permissions.includes(permission));

async function currentAttentionActor(request: RequestWithAuth) {
  if (!request.tenantId || !request.userId) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Customer workspace access is required.");
  const user = await prisma.user.findFirst({
    where: { id: request.userId, tenantId: request.tenantId, status: "ACTIVE", tenant: {
      status: "ACTIVE", OR: [{ parentTenantId: null }, { parentTenant: { status: "ACTIVE" } }],
    } },
    select: { id: true, tenantId: true, role: true, assignedTeamId: true, customRole: { select: {
      tenantId: true, permissions: true, chatScope: true, numberIds: true, maskPhone: true,
      allowExport: true, signReplies: true, sessionHours: true,
    } } },
  });
  if (!user || user.role !== request.userRole || !["BUSINESS_ADMIN", "TEAM_LEAD", "AGENT"].includes(user.role)) {
    throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Workspace access changed. Refresh your session.");
  }
  return { tenantId: user.tenantId!, userId: user.id, userRole: user.role as UserRole,
    customRole: customRoleRules(user.role, user.tenantId, user.customRole, user.assignedTeamId) };
}

async function unread(actor: AttentionActor, now: Date): Promise<AttentionSection> {
  if (!can(actor, Permissions.CONVERSATION_READ)) return unavailable("Your role cannot read conversations.");
  if (!(await getConversationHistoryChannelAvailability(actor.tenantId)).channels.WHATSAPP) return unavailable("WhatsApp conversation history is unavailable for this workspace.");
  const count = await prisma.conversation.count({ where: {
    tenantId: actor.tenantId, channel: "WHATSAPP", AND: [
      ...conversationScopeConditions(actor.userRole, actor.userId, actor.customRole),
      { OR: [{ snoozedUntil: null }, { snoozedUntil: { lte: now } }] },
    ], messages: { some: { direction: "INBOUND", readAt: null, hiddenInInbox: false } },
  } });
  return { status: "ready", count, note: "Unread visible inbound messages, counted once per chat. Future-snoozed chats are excluded. Use Unread in the Inbox to review them.",
    href: `${actor.userRole === UserRole.AGENT ? "/agent/inbox" : "/inbox"}?channel=WHATSAPP`, items: [] };
}

async function failedCampaigns(actor: AttentionActor, since: Date, now: Date): Promise<AttentionSection> {
  if (isChatRestricted(actor.userRole, actor.customRole) || !can(actor, Permissions.CAMPAIGN_CREATE) || !can(actor, Permissions.CONTACT_READ)) {
    return unavailable("Campaign attempt totals require unrestricted campaign-report access.");
  }
  if (!(await getUserFeatures(actor.tenantId, actor.userId)).campaigns) return unavailable("Campaign reports are unavailable for this account.");
  const where: Prisma.MessageWhereInput = { direction: "OUTBOUND", status: "FAILED", createdAt: { gte: since, lte: now },
    campaign: { is: { tenantId: actor.tenantId } }, conversation: { is: { tenantId: actor.tenantId, contact: { is: { tenantId: actor.tenantId } } } } };
  const [count, relatedCount, groups] = await Promise.all([
    prisma.message.count({ where }),
    prisma.campaign.count({ where: { tenantId: actor.tenantId, messages: { some: where } } }),
    prisma.message.groupBy({ by: ["campaignId"], where, _count: { _all: true }, orderBy: { _count: { id: "desc" } }, take: LIMIT }),
  ]);
  const campaigns = groups.length ? await prisma.campaign.findMany({ where: { tenantId: actor.tenantId, id: { in: groups.flatMap(row => row.campaignId ? [row.campaignId] : []) } }, select: { id: true, name: true } }) : [];
  return { status: "ready", count, relatedCount, note: "Failed outbound attempts created in the past 30 days. A later successful retry does not remove an earlier failed attempt. Showing up to five campaigns.", href: "/campaigns",
    items: groups.flatMap(group => { const campaign = campaigns.find(row => row.id === group.campaignId); return campaign ? [{ label: campaign.name, detail: `${group._count._all} failed attempts`, href: `/campaigns/${encodeURIComponent(campaign.id)}/report` }] : []; }) };
}

async function subscription(actor: AttentionActor, now: Date): Promise<AttentionSection> {
  if (!can(actor, Permissions.BILLING_VIEW)) return unavailable("Your role cannot view software billing.");
  const saved = await prisma.subscription.findFirst({ where: { tenantId: actor.tenantId, status: { in: ["ACTIVE", "PAST_DUE"] } },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }], select: { status: true, isTrial: true, trialEndsAt: true, currentPeriodEnd: true, plan: { select: { priceInPaisa: true } } } });
  if (!saved) return { status: "ready", count: 0, note: "No current software subscription is recorded. Review Billing for your account status.", href: "/dashboard/billing", items: [] };
  if (!saved.isTrial && saved.plan.priceInPaisa === 0 && saved.status === "ACTIVE") return { status: "ready", count: 0, note: "The current free software plan has no paid renewal alert.", href: "/dashboard/billing", items: [] };
  const expiresAt = saved.isTrial && saved.trialEndsAt ? saved.trialEndsAt : saved.currentPeriodEnd;
  const due = saved.status === "PAST_DUE" || expiresAt.getTime() <= now.getTime() + 7 * DAY;
  return { status: "ready", count: due ? 1 : 0, note: "Current software subscription only; shows an expiry within seven days or an overdue period. Meta message billing is separate.", href: "/dashboard/billing",
    items: due ? [{ label: saved.isTrial ? "Software trial" : "Software subscription", detail: `${saved.status === "PAST_DUE" || expiresAt <= now ? "Overdue since" : "Period ends"} ${expiresAt.toISOString()}`, href: "/dashboard/billing" }] : [] };
}

async function numbers(actor: AttentionActor): Promise<AttentionSection> {
  if (!can(actor, Permissions.WABA_CONFIGURE)) return unavailable("Your role cannot manage WhatsApp numbers.");
  if (!(await getConversationHistoryChannelAvailability(actor.tenantId)).channels.WHATSAPP) return unavailable("WhatsApp number history is unavailable for this workspace.");
  const numberIds = actor.customRole?.numberIds ?? [];
  const scope: Prisma.WabaNumberWhereInput = { tenantId: actor.tenantId, ...(numberIds.length ? { id: { in: numberIds } } : {}) };
  const where: Prisma.WabaNumberWhereInput = { ...scope, OR: [{ status: { not: "ACTIVE" } }, { qualityRating: { equals: "RED", mode: "insensitive" } },
    { accountStatus: { in: ["PENDING", "FLAGGED", "RESTRICTED", "DISCONNECTED", "BANNED", "BLOCKED"], mode: "insensitive" } }] };
  const [count, total, unknown, saved] = await Promise.all([
    prisma.wabaNumber.count({ where }), prisma.wabaNumber.count({ where: scope }),
    prisma.wabaNumber.count({ where: { ...scope, qualityRating: null, accountStatus: null } }),
    prisma.wabaNumber.findMany({ where, orderBy: [{ updatedAt: "desc" }, { id: "asc" }], take: LIMIT, select: { label: true, status: true, qualityRating: true, accountStatus: true } }),
  ]);
  return { status: "ready", count, note: `${total} saved numbers; ${unknown} have no saved health result. This is saved state, not a live Meta check. Showing up to five requiring action.`, href: total ? "/whatsapp-numbers" : "/whatsapp-settings",
    items: saved.map(number => ({ label: number.label || "WhatsApp number", detail: [number.status !== "ACTIVE" ? "Number disabled" : "", number.qualityRating?.toUpperCase() === "RED" ? "Low quality rating" : "", ["PENDING", "FLAGGED", "RESTRICTED", "DISCONNECTED", "BANNED", "BLOCKED"].includes(number.accountStatus?.toUpperCase() ?? "") ? `Saved account status: ${number.accountStatus!.toLowerCase()}` : ""].filter(Boolean).join(" · "), href: "/whatsapp-numbers" })) };
}

// Bound provider traffic independently of workspace size; never infer healthy from an unknown check.
async function connectionChecks(actor: AttentionActor): Promise<AttentionSection> {
  if (!can(actor, Permissions.WABA_CONFIGURE)) return unavailable("Your role cannot manage WhatsApp connections.");
  if (!(await getConversationHistoryChannelAvailability(actor.tenantId)).channels.WHATSAPP) return unavailable("WhatsApp is unavailable for this workspace.");
  const numberIds = actor.customRole?.numberIds ?? [];
  const scope: Prisma.WabaNumberWhereInput = { tenantId: actor.tenantId, status: "ACTIVE", ...(numberIds.length ? { id: { in: numberIds } } : {}) };
  const visible = await prisma.wabaNumber.findMany({ where: scope, orderBy: [{ isPrimary: "desc" }, { id: "asc" }], take: LIMIT + 1, select: { id: true, label: true, isPrimary: true } });
  const targets = visible.slice(0, LIMIT);
  if (!targets.length) return { status: "ready", count: 0, note: "No active numbers are available to check. Connect a number in WhatsApp Settings.", href: "/whatsapp-settings", items: [] };
  const items: AttentionItem[] = [];
  let unknown = 0;
  for (let offset = 0; offset < targets.length; offset += 3) {
    const results = await Promise.allSettled(targets.slice(offset, offset + 3).map(async number => {
      const health = await checkNumberHealth(actor.tenantId, number.id);
      if (health.status !== "available") return null;
      const reasons = [
        health.messagingStatus === "BLOCKED" ? "Meta reports messaging blocked" : health.messagingStatus === "LIMITED" ? "Meta reports messaging limited" : "",
        health.verificationStatus === "EXPIRED" ? "Phone code verification expired; review the number in WhatsApp Manager" : "",
        ...(health.entities ?? []).filter(entity => entity.messagingStatus !== "AVAILABLE").map(entity => `${entity.type === "WABA" ? "WhatsApp account" : entity.type === "BUSINESS" ? "Business portfolio" : entity.type === "APP" ? "Meta app" : "Phone number"}: ${entity.messagingStatus.toLowerCase()}`),
      ].filter(Boolean);
      return { unknown: health.messagingStatus == null, item: reasons.length ? { label: number.label || "WhatsApp number", detail: reasons.join(" · "), href: "/whatsapp-numbers" } : undefined };
    }));
    for (const result of results) {
      if (result.status === "rejected" || result.value === null) unknown++;
      else {
        if (result.value.unknown) unknown++;
        if (result.value.item) items.push(result.value.item);
      }
    }
  }
  // Tenant billing describes only the primary connection: never reveal it to a role limited to secondary numbers.
  if (targets.some(number => number.isPrimary)) {
    const billing = await recheckTenantMetaBilling(actor.tenantId).catch(() => ({ status: "unknown" as const }));
    if (billing.status === "action_required") items.push({ label: "Meta payment needs attention", detail: `Meta reports payment error ${billing.errorCode}. Review your payment method in WhatsApp Settings. This can block business-initiated messages; it does not establish why an incoming message is missing.`, href: "/whatsapp-settings" });
    else if (billing.status === "unknown") unknown++;
  }
  return { status: unknown && !items.length ? "error" : "ready", ...(unknown && !items.length ? {} : { count: items.length }), items, href: "/whatsapp-numbers", note: `Live Meta checks for ${targets.length} active numbers. ${unknown} checks could not confirm current status.${visible.length > LIMIT ? " More numbers remain unchecked; use WhatsApp Numbers to check all." : ""} The count is detected issues, not a count of all connected numbers. Phone code verification is separate from Cloud API registration. These checks are read-only.` };
}

export async function getNeedsAttention(request: RequestWithAuth, now = new Date()) {
  const actor = await currentAttentionActor(request);
  const since = new Date(now.getTime() - 30 * DAY);
  const tasks = [unread(actor, now), failedCampaigns(actor, since, now), subscription(actor, now), numbers(actor), connectionChecks(actor)];
  const sections = await Promise.allSettled(tasks);
  // A role/number/assignment revocation during aggregation must discard the response.
  const latest = await currentAttentionActor(request);
  if (JSON.stringify(actor) !== JSON.stringify(latest)) throw new ApiError(ErrorCodes.FORBIDDEN, 403, "Workspace access changed. Refresh your session.");
  const result = (index: number): AttentionSection => sections[index].status === "fulfilled" ? sections[index].value : { status: "error", note: "This section could not be loaded. Refresh to try again.", items: [] };
  return { generatedAt: now.toISOString(), campaignPeriod: { from: since.toISOString(), through: now.toISOString() },
    unread: result(0), campaigns: result(1), subscription: result(2), numbers: result(3), connection: result(4) };
}
