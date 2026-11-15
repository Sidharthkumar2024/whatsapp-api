import { getRedis } from "../lib/redis";
import { getEligibleRoutingCandidates } from "./agentWorkforce.service";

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
  options: { teamId?: string | null; inbox?: { numberId: string | null } } = {},
): Promise<string | null> {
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
