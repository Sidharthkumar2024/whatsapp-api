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
  const byFeature = new Map<string, UsageBucket>();
  const byModel = new Map<string, UsageBucket>();

  for (const r of rows) {
    totalRequests += 1;
    inputTokens += r.inputTokens;
    outputTokens += r.outputTokens;
    costCents += r.costInCents;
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
    byFeature: [...byFeature.values()].sort(byCost),
    byModel: [...byModel.values()].sort(byCost),
  };
}

export async function getUsageReport(
  tenantId: string,
  sinceDays = 30,
): Promise<UsageSummary & { sinceDays: number }> {
  const days = Math.min(Math.max(1, Math.trunc(sinceDays || 30)), 365);
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.aiUsage.findMany({
    where: { tenantId, createdAt: { gte: cutoff } },
    select: { model: true, feature: true, inputTokens: true, outputTokens: true, costInCents: true },
    take: 50_000,
  });
  return { sinceDays: days, ...summarizeUsage(rows) };
}
