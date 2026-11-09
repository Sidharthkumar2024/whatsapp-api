import { prisma } from "@nexaflow/db";
import { Permissions, RolePermissions, UserRole } from "@nexaflow/shared";

export const conversationReaderRoles = Object.values(UserRole).filter(
  (role) => RolePermissions[role].includes(Permissions.CONVERSATION_READ),
);
const allConversationRoles = conversationReaderRoles.filter((role) => role !== UserRole.AGENT);

export function conversationAssignmentScope(userRole?: string, userId?: string) {
  return userRole === UserRole.AGENT ? { agentId: userId ?? "" } : {};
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
        { role: { in: allConversationRoles } },
        ...(conversation.agentId ? [{ id: conversation.agentId, role: UserRole.AGENT }] : []),
      ],
    },
    select: { id: true },
  });
  return users.map(({ id }) => id);
}
