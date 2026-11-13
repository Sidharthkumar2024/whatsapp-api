import { prisma, type Prisma } from "@nexaflow/db";
import { Permissions, RolePermissions, UserRole } from "@nexaflow/shared";
import type { CustomRoleRules } from "../lib/redis";

export const conversationReaderRoles = Object.values(UserRole).filter(
  (role) => RolePermissions[role].includes(Permissions.CONVERSATION_READ),
);
const allConversationRoles = conversationReaderRoles.filter((role) => role !== UserRole.AGENT);

/** The parts of a member's custom role (ADR-073/087) that limit which chats they see. */
export type ChatAccess = Pick<CustomRoleRules, "chatScope" | "teamId" | "numberIds">;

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
    conditions.push({ OR: [
      { wabaNumberId: { in: numberIds } },
      { wabaNumberId: null, tenant: { wabaNumbers: { some: { id: { in: numberIds }, isPrimary: true } } } },
    ] });
  }
  return conditions;
}

/** Pure: the same rule as conversationScopeConditions, for one loaded chat. */
export function canSeeConversation(
  member: { id: string; role: string; access: ChatAccess | null },
  convo: { agentId: string | null; teamId: string | null; wabaNumberId: string | null },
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
    const number = convo.wabaNumberId ?? primaryNumberId;
    if (!number || !numberIds.includes(number)) return false;
  }
  return true;
}

/** Members who should get realtime events for a conversation. */
export async function conversationViewerIds(tenantId: string, conversationId: string): Promise<string[]> {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId },
    select: { agentId: true, teamId: true, wabaNumberId: true },
  });
  if (!conversation) return [];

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
      customRole: { select: { tenantId: true, chatScope: true, numberIds: true } },
    },
  });
  const restricted = users.some((u) => u.customRole);
  const primary = restricted && !conversation.wabaNumberId
    ? await prisma.wabaNumber.findFirst({ where: { tenantId, isPrimary: true }, select: { id: true } })
    : null;
  return users.filter((u) => {
    const role = u.customRole;
    // A role from another tenant would be a data error: show nothing.
    if (role && role.tenantId !== tenantId) return false;
    const access: ChatAccess | null = role && (u.role === UserRole.TEAM_LEAD || u.role === UserRole.AGENT)
      ? { chatScope: role.chatScope === "assigned" ? "assigned" : role.chatScope === "team" ? "team" : "all", teamId: u.assignedTeamId, numberIds: role.numberIds }
      : null;
    return canSeeConversation({ id: u.id, role: u.role, access }, conversation, primary?.id ?? null);
  }).map(({ id }) => id);
}
