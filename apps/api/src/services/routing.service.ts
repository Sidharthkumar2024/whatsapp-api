import { prisma } from "@nexaflow/db";
import { getRedis } from "../lib/redis";
import { getEligibleRoutingCandidates } from "./agentWorkforce.service";

/**
 * The inbox a chat belongs to, so it never goes to someone whose role can't
 * open it (ADR-087). Chats with no number count as the primary number's;
 * Telegram has none, which leaves out members limited to certain numbers.
 */
export async function inboxOf(tenantId: string, { conversationId, channel }: { conversationId?: string; channel?: string }) {
  if (!conversationId && !channel) return undefined;
  const chat = conversationId
    ? await prisma.conversation.findFirst({ where: { id: conversationId, tenantId }, select: { channel: true, wabaNumberId: true } })
    : null;
  if ((chat?.channel ?? channel) === "TELEGRAM") return { numberId: null };
  if (chat?.wabaNumberId) return { numberId: chat.wabaNumberId };
  const primary = await prisma.wabaNumber.findFirst({ where: { tenantId, isPrimary: true }, select: { id: true } });
  return { numberId: primary?.id ?? null };
}

/**
 * Pick the next agent using round-robin after workforce eligibility filters:
 * availability, heartbeat, shift, time off, and open-conversation capacity.
 * Uses Redis INCR to advance the cursor atomically.
 *
 * Returns null if no eligible agent is available (caller should leave the
 * conversation unassigned so a team lead can pick it up manually).
 */
export async function pickNextAgent(
  tenantId: string,
  request: { teamId?: string | null; inbox?: { numberId: string | null }; conversationId?: string; channel?: string } = {},
): Promise<string | null> {
  const options = { ...request, inbox: request.inbox ?? await inboxOf(tenantId, request) };
  const agents = options.inbox
    ? await getEligibleRoutingCandidates(tenantId, options.teamId, options.inbox)
    : await getEligibleRoutingCandidates(tenantId, options.teamId);

  if (agents.length === 0) return null;

  let cursor = 0;
  try {
    const r = await getRedis();
    // Hash-tag the tenant id so future Redis Cluster keeps all routing
    // keys for one tenant on the same slot.
    const basePoolKey = options.teamId ? `team:${options.teamId}` : "tenant";
    const poolKey = options.inbox ? `${basePoolKey}:inbox:${options.inbox.numberId ?? "primary"}` : basePoolKey;
    const raw = await r.incr(`routing:{${tenantId}}:${poolKey}:cursor`);
    cursor = (raw - 1) % agents.length;
    if (cursor < 0) cursor += agents.length;
  } catch {
    // Redis unavailable — fall back to random; better than crashing.
    cursor = Math.floor(Math.random() * agents.length);
  }

  return agents[cursor].id;
}
