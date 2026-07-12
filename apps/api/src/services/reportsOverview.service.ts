import { prisma } from "@nexaflow/db";

// =====================================================================
// Reports → Overview: open-conversation tiles for a tenant, matching the
// reference inbox dashboard. Definitions (no conversation status enum yet):
//   open       = active conversations
//   unassigned = active + no agent
//   unattended = active + received an inbound but never replied to
//   pending    = active + the agent's reply is the latest message (awaiting
//                the customer's next reply)
// The where-builders are pure + exported so the buckets are unit-testable.
// `pending` needs a lastOutboundAt > lastInboundAt column-to-column
// comparison, which Prisma's `where` API can't express — it's the one
// bucket computed via a parameterized $queryRaw instead of a where-builder.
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

export async function pendingCount(tenantId: string): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(*)::bigint AS count
    FROM "Conversation"
    WHERE "tenantId" = ${tenantId}
      AND "isActive" = true
      AND "lastOutboundAt" IS NOT NULL
      AND ("lastInboundAt" IS NULL OR "lastOutboundAt" > "lastInboundAt")
  `;
  return Number(rows[0]?.count ?? 0);
}

export async function getConversationOverview(
  tenantId: string,
): Promise<ConversationOverview> {
  const [open, unassigned, unattended, pending] = await Promise.all([
    prisma.conversation.count({ where: openWhere(tenantId) }),
    prisma.conversation.count({ where: unassignedWhere(tenantId) }),
    prisma.conversation.count({ where: unattendedWhere(tenantId) }),
    pendingCount(tenantId),
  ]);
  return { open, unassigned, unattended, pending };
}
