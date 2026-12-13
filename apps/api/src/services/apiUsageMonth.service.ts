// This calendar month's public API calls (UTC), for the developer page
// meter: total, errors (HTTP 4xx/5xx) and a split per API key. Counts run on
// the ApiRequestLog (tenantId, createdAt) index; rows are never loaded.

import { prisma } from "@nexaflow/db";

export interface ApiMonthUsage {
  /** First moment of the month counted (UTC). */
  since: string;
  total: number;
  errors: number;
  byKey: Array<{ apiKeyId: string; name: string; count: number }>;
}

export function monthStartUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export async function getApiMonthUsage(tenantId: string, now = new Date()): Promise<ApiMonthUsage> {
  const since = monthStartUtc(now);
  const where = { tenantId, createdAt: { gte: since } };
  const [total, errors, grouped, keys] = await Promise.all([
    prisma.apiRequestLog.count({ where }),
    prisma.apiRequestLog.count({ where: { ...where, statusCode: { gte: 400 } } }),
    prisma.apiRequestLog.groupBy({ by: ["apiKeyId"], where, _count: { _all: true } }),
    prisma.apiKey.findMany({ where: { tenantId }, select: { id: true, name: true } }),
  ]);
  const names = new Map(keys.map((key) => [key.id, key.name]));
  const byKey = grouped
    .filter((row) => names.has(row.apiKeyId))
    .map((row) => ({ apiKeyId: row.apiKeyId, name: names.get(row.apiKeyId)!, count: row._count._all }))
    .sort((a, b) => b.count - a.count);
  return { since: since.toISOString(), total, errors, byKey };
}
