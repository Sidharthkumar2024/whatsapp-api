import { prisma } from "@nexaflow/db";

// =====================================================================
// AI Usage Report — aggregate AiUsage rows into totals + per-feature / per-model
// breakdowns for a time window. summarizeUsage is pure + unit-tested.
// =====================================================================

export interface UsageRow {
  model: string;
  feature: string;
  inputTokens: number;
  outputTokens: number;
  costInCents: number;
  ownKey?: boolean;
}

export interface UsageBucket {
  key: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  tokens: number;
  costCents: number;
}

export interface UsageSummary {
  totalRequests: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costCents: number;
  byBillingSource: UsageBucket[];
  byFeature: UsageBucket[];
  byModel: UsageBucket[];
}

function bump(map: Map<string, UsageBucket>, key: string, r: UsageRow): void {
  let b = map.get(key);
  if (!b) {
    b = { key, requests: 0, inputTokens: 0, outputTokens: 0, tokens: 0, costCents: 0 };
    map.set(key, b);
  }
  b.requests += 1;
  b.inputTokens += r.inputTokens;
  b.outputTokens += r.outputTokens;
  b.tokens += r.inputTokens + r.outputTokens;
  b.costCents += r.costInCents;
}

/** Pure: totals + per-feature/per-model buckets (each sorted by cost desc). */
export function summarizeUsage(rows: UsageRow[]): UsageSummary {
  let totalRequests = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let costCents = 0;
  const byBillingSource = new Map<string, UsageBucket>();
  const byFeature = new Map<string, UsageBucket>();
  const byModel = new Map<string, UsageBucket>();

  for (const r of rows) {
    totalRequests += 1;
    inputTokens += r.inputTokens;
    outputTokens += r.outputTokens;
    costCents += r.costInCents;
    bump(byBillingSource, r.ownKey ? "Own provider key" : "Nexa Flow AI", r);
    bump(byFeature, r.feature || "unknown", r);
    bump(byModel, r.model || "unknown", r);
  }

  const byCost = (a: UsageBucket, b: UsageBucket) => b.costCents - a.costCents;
  return {
    totalRequests,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    costCents,
    byBillingSource: [...byBillingSource.values()].sort(byCost),
    byFeature: [...byFeature.values()].sort(byCost),
    byModel: [...byModel.values()].sort(byCost),
  };
}

/** Pure: cost and requests per UTC day, oldest first, with empty days filled. */
export function usageByDay(rows: Array<{ createdAt: Date; costInCents: number }>, days: number, now = new Date()): Array<{ day: string; requests: number; costCents: number }> {
  const out = new Map<string, { day: string; requests: number; costCents: number }>();
  for (let i = days - 1; i >= 0; i -= 1) {
    const day = new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    out.set(day, { day, requests: 0, costCents: 0 });
  }
  for (const r of rows) {
    const b = out.get(r.createdAt.toISOString().slice(0, 10));
    if (!b) continue;
    b.requests += 1;
    b.costCents += r.costInCents;
  }
  return [...out.values()];
}

export async function getUsageReport(
  tenantId: string,
  sinceDays = 30,
): Promise<UsageSummary & { sinceDays: number; byDay: ReturnType<typeof usageByDay>; labels: Record<string, string> }> {
  const days = Math.min(Math.max(1, Math.trunc(sinceDays || 30)), 365);
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.aiUsage.findMany({
    where: { tenantId, createdAt: { gte: cutoff } },
    select: { model: true, feature: true, inputTokens: true, outputTokens: true, costInCents: true, ownKey: true, createdAt: true },
    take: 50_000,
  });
  const summary = summarizeUsage(rows);
  // Show AI bots by name instead of "ai_agent:<id>" (ADR-077).
  const agentIds = summary.byFeature.map((b) => b.key).filter((k) => k.startsWith("ai_agent:")).map((k) => k.slice(9));
  const agents = agentIds.length
    ? await prisma.aiAgent.findMany({ where: { tenantId, id: { in: agentIds } }, select: { id: true, name: true } })
    : [];
  const labels = Object.fromEntries(agents.map((a) => [`ai_agent:${a.id}`, `AI bot: ${a.name}`]));
  return { sinceDays: days, ...summary, byDay: usageByDay(rows, Math.min(days, 90)), labels };
}
