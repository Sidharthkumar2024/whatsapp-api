import { prisma } from "@nexaflow/db";

// =====================================================================
// Reports → Overview: open-conversation tiles for a tenant, matching the
// reference inbox dashboard. Definitions (no conversation status enum yet):
//   open       = active conversations
//   unassigned = active + no agent
//   unattended = active + received an inbound but never replied to
//   pending    = placeholder (0) until a status model exists
// The where-builders are pure + exported so the buckets are unit-testable.
// =====================================================================

export function openWhere(tenantId: string) {
  return { tenantId, isActive: true };
}

export function unassignedWhere(tenantId: string) {
  return { tenantId, isActive: true, agentId: null };
}

export function unattendedWhere(tenantId: string) {
  // Received at least one inbound message but the team has never replied.
  return {
    tenantId,
    isActive: true,
    lastInboundAt: { not: null },
    lastOutboundAt: null,
  };
}

export interface ConversationOverview {
  open: number;
  unassigned: number;
  unattended: number;
  pending: number;
}

export async function getConversationOverview(
  tenantId: string,
): Promise<ConversationOverview> {
  const [open, unassigned, unattended] = await Promise.all([
    prisma.conversation.count({ where: openWhere(tenantId) }),
    prisma.conversation.count({ where: unassignedWhere(tenantId) }),
    prisma.conversation.count({ where: unattendedWhere(tenantId) }),
  ]);
  return { open, unassigned, unattended, pending: 0 };
}
