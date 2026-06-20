import { prisma } from "@nexaflow/db";

// =====================================================================
// Reports → SLA. Hit rate over conversations that started an SLA clock
// (received an inbound) in the window. A "miss" is a conversation stamped
// slaBreachedAt (last-inbound exceeded the SLA without an agent reply).
// =====================================================================

export interface SlaSummary {
  total: number;
  misses: number;
  hitRatePct: number;
}

/** Pure: hit rate from totals. Empty window = 100% (nothing to miss). */
export function computeSlaSummary(total: number, misses: number): SlaSummary {
  const safeTotal = Math.max(0, Math.floor(total));
  const safeMisses = Math.min(Math.max(0, Math.floor(misses)), safeTotal);
  const hitRatePct =
    safeTotal === 0 ? 100 : Math.round(((safeTotal - safeMisses) / safeTotal) * 100);
  return { total: safeTotal, misses: safeMisses, hitRatePct };
}

export async function getSlaReport(tenantId: string, since: Date): Promise<SlaSummary> {
  const base = { tenantId, lastInboundAt: { gte: since } };
  const [total, misses] = await Promise.all([
    prisma.conversation.count({ where: base }),
    prisma.conversation.count({ where: { ...base, slaBreachedAt: { not: null } } }),
  ]);
  return computeSlaSummary(total, misses);
}
