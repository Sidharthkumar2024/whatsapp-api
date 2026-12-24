import { prisma, type Prisma } from "@nexaflow/db";
import { Permissions, RolePermissions, UserRole } from "@nexaflow/shared";
import type { CustomRoleRules } from "../lib/redis";
import { isChannelAvailable } from "./channelAvailability.service";

export const conversationReaderRoles = Object.values(UserRole).filter(
  (role) => RolePermissions[role].includes(Permissions.CONVERSATION_READ),
);
const allConversationRoles = conversationReaderRoles.filter((role) => role !== UserRole.AGENT);

/** The parts of a member's custom role (ADR-073/087) that limit which chats they see. */
export type ChatAccess = Pick<CustomRoleRules, "chatScope" | "teamId" | "numberIds">;
type ConversationReader = {
  id: string;
  role: string;
  assignedTeamId: string | null;
  customRole: { tenantId: string; permissions: string[]; chatScope: string; numberIds: string[] } | null;
};

/** Pure: does this member see only part of the inbox? */
export function isChatRestricted(userRole?: string, access?: ChatAccess | null): boolean {
  return userRole === UserRole.AGENT || (!!access && (access.chatScope !== "all" || (access.numberIds?.length ?? 0) > 0));
}

/**
 * Which conversations a member may see (ADR-073, ADR-087).
 *   - Agents, and roles limited to assigned chats: chats assigned to them.
 *   - "team": chats assigned to them or to their team (no team = own only).
 *   - Number access: chats on those WhatsApp numbers; chats with no number
 *     belong to the primary number.
 * Spread into a `where` that has no `agentId`, `OR` or `AND` of its own.
 * Plain own-chat access stays `{ agentId }`; anything more is `{ AND }`.
 * Where a caller adds its own agent/OR/AND filters (inbox list, read-all),
 * use conversationScopeConditions() and append them to its AND list.
 */
export function conversationAssignmentScope(
  userRole?: string,
  userId?: string,
  access?: ChatAccess | null,
): { agentId?: string; AND?: Prisma.ConversationWhereInput[] } {
  const conditions = conversationScopeConditions(userRole, userId, access);
  if (!conditions.length) return {};
  const only = conditions[0];
  if (conditions.length === 1 && typeof only.agentId === "string" && Object.keys(only).length === 1) return { agentId: only.agentId };
  return { AND: conditions };
}

export function conversationScopeConditions(userRole?: string, userId?: string, access?: ChatAccess | null): Prisma.ConversationWhereInput[] {
  const conditions: Prisma.ConversationWhereInput[] = [];
  const me = userId ?? "";
  if (userRole === UserRole.AGENT || access?.chatScope === "assigned") {
    conditions.push({ agentId: me });
  } else if (access?.chatScope === "team") {
    conditions.push(access.teamId ? { OR: [{ agentId: me }, { teamId: access.teamId }] } : { agentId: me });
  }
  const numberIds = access?.numberIds ?? [];
  if (numberIds.length) {
    conditions.push({ channel: { not: "TELEGRAM" }, OR: [
      { wabaNumberId: { in: numberIds } },
      { wabaNumberId: null, tenant: { wabaNumbers: { some: { id: { in: numberIds }, isPrimary: true } } } },
    ] });
  }
  return conditions;
}

/** Pure: the same rule as conversationScopeConditions, for one loaded chat. */
export function canSeeConversation(
  member: { id: string; role: string; access: ChatAccess | null },
  convo: { agentId: string | null; teamId: string | null; wabaNumberId: string | null; channel?: string },
  primaryNumberId: string | null,
): boolean {
  const { access } = member;
  if (member.role === UserRole.AGENT || access?.chatScope === "assigned") {
    if (convo.agentId !== member.id) return false;
  } else if (access?.chatScope === "team") {
    if (convo.agentId !== member.id && !(access.teamId && convo.teamId === access.teamId)) return false;
  }
  const numberIds = access?.numberIds ?? [];
  if (numberIds.length) {
    if (convo.channel === "TELEGRAM") return false;
    const number = convo.wabaNumberId ?? primaryNumberId;
    if (!number || !numberIds.includes(number)) return false;
  }
  return true;
}

export function canReadConversationAsMember(
  tenantId: string,
  member: ConversationReader,
  conversation: Parameters<typeof canSeeConversation>[1],
  primaryNumberId: string | null,
) {
  const role = member.customRole;
  if (role && (role.tenantId !== tenantId || !role.permissions.includes(Permissions.CONVERSATION_READ))) return false;
  const access: ChatAccess | null = role && (member.role === UserRole.TEAM_LEAD || member.role === UserRole.AGENT)
    ? { chatScope: role.chatScope === "assigned" ? "assigned" : role.chatScope === "team" ? "team" : "all", teamId: member.assignedTeamId, numberIds: role.numberIds }
    : null;
  return canSeeConversation({ id: member.id, role: member.role, access }, conversation, primaryNumberId);
}

/**
 * An active member who could open this chat once it is theirs, else null.
 * Without this a chat can be given to someone whose role hides it (ADR-087).
 */
export async function findChatAssignee(tenantId: string, userId: string, conversationId: string): Promise<{ id: string } | null> {
  const [member, chat] = await Promise.all([
    prisma.user.findFirst({
      where: { id: userId, tenantId, status: "ACTIVE", role: { in: conversationReaderRoles } },
      select: {
        id: true, role: true, assignedTeamId: true,
        customRole: { select: { tenantId: true, permissions: true, chatScope: true, numberIds: true } },
      },
    }),
    prisma.conversation.findFirst({ where: { id: conversationId, tenantId }, select: { teamId: true, wabaNumberId: true, channel: true } }),
  ]);
  if (!member || !chat) return null;
  const primary = member.customRole?.numberIds.length && !chat.wabaNumberId
    ? await prisma.wabaNumber.findFirst({ where: { tenantId, isPrimary: true }, select: { id: true } })
    : null;
  return canReadConversationAsMember(tenantId, member, { ...chat, agentId: member.id }, primary?.id ?? null) ? { id: member.id } : null;
}

/** Members who can receive this conversation's events and notification previews. */
export async function conversationViewers(tenantId: string, conversationId: string): Promise<Array<{ id: string; maskPhone: boolean }>> {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId },
    select: { agentId: true, teamId: true, wabaNumberId: true, channel: true },
  });
  if (!conversation) return [];
  // Persist signed inbound traffic while suppressing disabled-channel realtime
  // and push previews, which share this tenant-qualified audience resolver.
  if (!await isChannelAvailable(conversation.channel, tenantId)) return [];

  const users = await prisma.user.findMany({
    where: {
      tenantId,
      status: "ACTIVE",
      OR: [
        { role: { in: allConversationRoles } },
        ...(conversation.agentId ? [{ id: conversation.agentId, role: UserRole.AGENT }] : []),
      ],
    },
    select: {
      id: true, role: true, assignedTeamId: true,
      customRole: { select: { tenantId: true, permissions: true, chatScope: true, numberIds: true, maskPhone: true } },
    },
  });
  const restricted = users.some((u) => u.customRole);
  const primary = restricted && !conversation.wabaNumberId
    ? await prisma.wabaNumber.findFirst({ where: { tenantId, isPrimary: true }, select: { id: true } })
    : null;
  return users
    .filter((member) => canReadConversationAsMember(tenantId, member, conversation, primary?.id ?? null))
    .map(({ id, customRole }) => ({ id, maskPhone: customRole?.maskPhone ?? false }));
}
