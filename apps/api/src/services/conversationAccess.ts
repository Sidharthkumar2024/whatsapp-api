import { prisma } from "@nexaflow/db";
import { Permissions, RolePermissions, UserRole } from "@nexaflow/shared";

export const conversationReaderRoles = Object.values(UserRole).filter(
  (role) => RolePermissions[role].includes(Permissions.CONVERSATION_READ),
);
const allConversationRoles = conversationReaderRoles.filter((role) => role !== UserRole.AGENT);

/**
 * Which conversations a member may see. Agents see chats assigned to them.
 * A custom role with chat scope "assigned" (ADR-073) narrows a team lead the
 * same way; it can never widen an agent's view.
 */
export function conversationAssignmentScope(userRole?: string, userId?: string, chatScope?: "all" | "assigned") {
  return userRole === UserRole.AGENT || chatScope === "assigned" ? { agentId: userId ?? "" } : {};
}

export async function conversationViewerIds(tenantId: string, conversationId: string): Promise<string[]> {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, tenantId },
    select: { agentId: true },
  });
  if (!conversation) return [];

  const users = await prisma.user.findMany({
    where: {
      tenantId,
      status: "ACTIVE",
      OR: [
        // Members whose custom role limits them to assigned chats only get
        // events for their own chats (matched by the agentId branch below).
        { role: { in: allConversationRoles }, OR: [{ customRoleId: null }, { customRole: { chatScope: { not: "assigned" } } }] },
        ...(conversation.agentId ? [{ id: conversation.agentId, role: { in: [UserRole.AGENT, ...allConversationRoles] } }] : []),
      ],
    },
    select: { id: true },
  });
  return users.map(({ id }) => id);
}
